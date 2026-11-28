import { joinRoom, roles, type MessageAction, type Room, type SharedState, type UserState } from 'trystero';
import {
  type EntityState,
  type GameMode,
  type InputPayload,
  type MatchStanding,
  type QuatData,
  type Team,
  type Vec3Data,
} from '@ace-brawl/shared';
import { MatchAuthority } from './MatchAuthority';

const APP_ID = 'acebrawl.github.io';
const LOBBY_ROOM = 'ace-brawl-lobby-v1';

// Short, pronounceable codes that survive being read aloud.
const ROOM_WORDS = [
  'EAGLE', 'TIGER', 'RIVER', 'STORM', 'CLOUD', 'FALCON', 'HAWK', 'WOLF',
  'LION', 'BEAR', 'COBRA', 'SHARK', 'WHALE', 'ECHO', 'COMET', 'NOVA',
  'ORBIT', 'ROCKET', 'THUNDER', 'BLAZE', 'EMBER', 'FROST', 'STONE', 'IRON',
  'GOLD', 'SILVER', 'COPPER', 'MARBLE', 'BAMBOO', 'CEDAR', 'MAPLE', 'OLIVE',
  'PALM', 'VIOLET', 'INDIGO', 'CRIMSON', 'AZURE', 'AMBER', 'IVORY', 'ONYX',
];

interface HelloPayload {
  id: string;
  name: string;
}

interface WelcomePayload {
  id: string;
  colorIndex: number;
  mode: GameMode;
  team?: Team;
}

interface PlayerUpdatePayload {
  id: string;
  state: EntityState;
}

interface WorldPayload {
  players: EntityState[];
  serverTime: number;
  matchRemainingMs: number;
}

interface ClaimPayload {
  targetId: string;
  timestamp: number;
}

interface DeathPayload {
  victimId: string;
  killerId: string | null;
  victimName: string;
  killerName: string | null;
}

interface MatchEndPayload {
  standings: MatchStanding[];
}

export interface RoomListing {
  code: string;
  roomId: string;
  hostName: string;
  players: number;
  mode: GameMode;
}

export interface PeerHandlers {
  onWelcome(id: string, colorIndex: number, isHost: boolean, roomCode: string, mode: GameMode, team?: Team): void;
  onWorldState(states: EntityState[], hostTime: number, matchRemainingMs: number): void;
  onDeath(victimId: string, killerId: string | null, victimName: string, killerName: string | null): void;
  onMatchEnd(standings: MatchStanding[]): void;
  onMatchStart(): void;
  onHostLeft(): void;
  onError(message: string): void;
  onLobbyChange(): void;
}

/** Trystero transport with a public lobby and short, speakable room codes. */
export class PeerNetwork {
  private room: Room | null = null;
  private lobby: Room | null = null;
  private authority: MatchAuthority | null = null;
  private listings: UserState<RoomListing | null> | null = null;
  private readonly handlers: PeerHandlers;

  private selfId = '';
  private hostId = '';
  private shortCode = '';
  private isHost = false;
  private clockOffset = 0;
  private clockSamples = 0;
  private disposed = false;
  private lastLobbyUpdate = 0;

  private hello: MessageAction<HelloPayload> | null = null;
  private welcome: MessageAction<WelcomePayload> | null = null;
  private updates: MessageAction<PlayerUpdatePayload> | null = null;
  private world: MessageAction<WorldPayload> | null = null;
  private claims: MessageAction<ClaimPayload> | null = null;
  private deaths: MessageAction<DeathPayload> | null = null;
  private matchEnds: MessageAction<MatchEndPayload> | null = null;
  private matchStarts: MessageAction<null> | null = null;
  private collisions: MessageAction<{ id: string }> | null = null;

  constructor(handlers: PeerHandlers) {
    this.handlers = handlers;
  }

  get hostTime(): number {
    return Date.now() + this.clockOffset;
  }

  get code(): string {
    return this.shortCode;
  }

  private get ephemeral(): boolean {
    return location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      new URLSearchParams(location.search).has('ephemeral');
  }

  /** Joins the public discovery room used for open-match listings. */
  async initLobby(): Promise<void> {
    if (this.lobby) return;
    const lobby = joinRoom({ appId: APP_ID, identity: this.ephemeral ? 'none' : 'local' }, LOBBY_ROOM);
    this.lobby = lobby;
    await lobby.ready;
    this.listings = lobby.makeUserState<RoomListing>('open-rooms', null);
    this.listings.onChange(() => this.handlers.onLobbyChange());
    this.handlers.onLobbyChange();
  }

  getRooms(): { userId: string; listing: RoomListing }[] {
    const all = this.listings?.getAll() ?? {};
    return Object.entries(all)
      .filter(([, value]) => value !== null)
      .map(([userId, value]) => ({ userId, listing: value as RoomListing }));
  }

  async create(name: string, mode: GameMode): Promise<string> {
    const used = new Set(this.getRooms().map((room) => room.listing.code));
    const available = ROOM_WORDS.filter((word) => !used.has(word));
    const code = available[Math.floor(Math.random() * available.length)] ?? 'ACE1';
    this.shortCode = code;
    const fullRoomId = await this.open(code, name, true, mode);
    await this.listings?.set({ code, roomId: fullRoomId, hostName: name, players: 1, mode });
    return code;
  }

  /** Returns false when no open room has that code; nothing is joined. */
  async joinCode(code: string, name: string): Promise<boolean> {
    const normalised = code.trim().toUpperCase();
    const match = this.getRooms().find((room) => room.listing.code === normalised);
    if (!match) {
      this.handlers.onError('That room is not open right now');
      return false;
    }
    this.shortCode = normalised;
    await this.open(match.listing.roomId, name, false, match.listing.mode ?? 'ffa');
    return true;
  }

  private async open(code: string, name: string, asHost: boolean, mode: GameMode): Promise<string> {
    this.disposed = false;
    const room = joinRoom(
      {
        appId: APP_ID,
        use: [roles(asHost ? { selfAsAdmin: true } : {})],
        identity: this.ephemeral ? 'none' : 'local',
      },
      code,
    );
    this.room = room;
    await room.ready;
    if (this.disposed) return '';

    const self = await room.getSelf();
    this.selfId = self.userId;
    this.isHost = self.isAdmin;

    this.hello = room.makeAction<HelloPayload>('hello');
    this.welcome = room.makeAction<WelcomePayload>('welcome');
    this.updates = room.makeAction<PlayerUpdatePayload>('player-update');
    this.world = room.makeAction<WorldPayload>('world-state');
    this.claims = room.makeAction<ClaimPayload>('hit-claim');
    this.deaths = room.makeAction<DeathPayload>('death');
    this.matchEnds = room.makeAction<MatchEndPayload>('match-end');
    this.matchStarts = room.makeAction<null>('match-start');
    this.collisions = room.makeAction<{ id: string }>('collision');

    const hostState: SharedState<string | null> = room.makeState<string>('host-id', null, { roles: 'admin' });
    if (this.isHost) {
      this.hostId = self.userId;
      void hostState.set(self.userId);
    }
    hostState.onChange((id) => {
      if (!id) return;
      this.hostId = id;
      if (!this.isHost && this.hello) void this.hello.send({ id: this.selfId, name }, { target: id });
    });

    if (this.isHost) {
      this.authority = new MatchAuthority({
        onWorldState: (players, serverTime, matchRemainingMs) => {
          void this.world?.send({ players, serverTime, matchRemainingMs });
          this.handlers.onWorldState(players, serverTime, matchRemainingMs);
          if (Date.now() - this.lastLobbyUpdate > 1000) {
            this.lastLobbyUpdate = Date.now();
            void this.listings?.set({
              code: this.shortCode,
              roomId: self.roomId,
              hostName: name,
              players: players.length,
              mode,
            });
          }
        },
        onDeath: (victimId, killerId, victimName, killerName) => {
          const payload = { victimId, killerId, victimName, killerName };
          void this.deaths?.send(payload);
          this.handlers.onDeath(victimId, killerId, victimName, killerName);
        },
        onMatchEnd: (standings) => {
          void this.matchEnds?.send({ standings });
          this.handlers.onMatchEnd(standings);
        },
        onMatchStart: () => {
          void this.matchStarts?.send(null);
          this.handlers.onMatchStart();
        },
      }, mode);
      const identity = this.authority.addPlayer(this.selfId, name);
      this.authority.start();
      this.handlers.onWelcome(this.selfId, identity.colorIndex, true, this.shortCode, mode, identity.team);
    } else {
      const knownHost = hostState.get();
      if (knownHost) {
        this.hostId = knownHost;
        void this.hello?.send({ id: this.selfId, name }, { target: knownHost });
      }
    }

    this.welcome.onMessage((payload) => {
      if (payload.id !== this.selfId) return;
      this.handlers.onWelcome(payload.id, payload.colorIndex, false, this.shortCode, payload.mode, payload.team);
    });
    this.updates.onMessage((payload) => {
      if (this.isHost) this.authority?.updatePlayer(payload.id, payload.state);
    });
    this.hello.onMessage((payload) => {
      if (!this.isHost || !this.authority) return;
      if (!this.authority.hasPlayer(payload.id)) {
        const identity = this.authority.addPlayer(payload.id, payload.name);
        void this.welcome?.send(
          { id: payload.id, colorIndex: identity.colorIndex, mode, team: identity.team },
          { target: payload.id },
        );
      }
    });
    this.world.onMessage((payload) => {
      if (this.isHost) return;
      const sample = payload.serverTime - Date.now();
      this.clockOffset = this.clockSamples === 0 ? sample : this.clockOffset + (sample - this.clockOffset) * 0.25;
      this.clockSamples++;
      this.handlers.onWorldState(payload.players, this.hostTime, payload.matchRemainingMs);
    });
    this.claims.onMessage((payload, context) => {
      if (this.isHost) this.authority?.claimHit(context.userId, payload.targetId, payload.timestamp);
    });
    this.deaths.onMessage((payload) => {
      if (!this.isHost) this.handlers.onDeath(payload.victimId, payload.killerId, payload.victimName, payload.killerName);
    });
    this.matchEnds.onMessage((payload) => {
      if (!this.isHost) this.handlers.onMatchEnd(payload.standings);
    });
    this.matchStarts.onMessage(() => {
      if (!this.isHost) this.handlers.onMatchStart();
    });
    this.collisions.onMessage((payload) => {
      if (this.isHost) this.authority?.killPlayer(payload.id);
    });

    room.onUserLeave(({ userId }) => {
      if (this.isHost) {
        this.authority?.removePlayer(userId);
      } else if (userId === this.hostId) {
        this.handlers.onHostLeft();
      }
    });
    room.onError((error) => this.handlers.onError(error.message));

    return self.roomId;
  }

  sendPlayerUpdate(
    input: InputPayload,
    pos: Vec3Data,
    quat: QuatData,
    vel: Vec3Data,
    speed: number,
    level = 1,
  ): void {
    const state: EntityState = {
      id: this.selfId,
      name: '',
      colorIndex: 0,
      pos,
      quat,
      vel,
      speed,
      throttle: input.throttle,
      boosting: input.boost,
      firing: input.fire,
      hp: 0,
      kills: 0,
      deaths: 0,
      alive: true,
      timestamp: Date.now(),
      level,
    };
    if (this.isHost) {
      this.authority?.updatePlayer(this.selfId, state);
    } else if (this.hostId && this.updates) {
      void this.updates.send({ id: this.selfId, state }, { target: this.hostId });
    }
  }

  /** Reports a local plane/object collision to the host as a death. */
  sendCollisionDeath(): void {
    if (this.isHost) {
      this.authority?.killPlayer(this.selfId);
    } else if (this.hostId) {
      void this.collisions?.send({ id: this.selfId }, { target: this.hostId });
    }
  }

  sendHitClaim(targetId: string): void {
    const payload: ClaimPayload = { targetId, timestamp: Date.now() };
    if (this.isHost) {
      this.authority?.claimHit(this.selfId, targetId, payload.timestamp);
    } else if (this.hostId) {
      void this.claims?.send(payload, { target: this.hostId });
    }
  }

  dispose(): void {
    this.disposed = true;
    this.authority?.stop();
    this.authority = null;
    if (this.isHost) void this.listings?.clear();
    void this.room?.leave();
    this.room = null;
    this.isHost = false;
    this.hostId = '';
    this.clockOffset = 0;
    this.clockSamples = 0;
  }
}
