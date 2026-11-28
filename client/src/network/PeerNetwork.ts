import { joinRoom, roles, type MessageAction, type Room, type SharedState } from 'trystero';
import { type EntityState, type InputPayload, type MatchStanding, type QuatData, type Vec3Data } from '@ace-brawl/shared';
import { MatchAuthority } from './MatchAuthority';

const APP_ID = 'ace-brawl.jacopocolangelo.github.io';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface HelloPayload {
  id: string;
  name: string;
}

interface WelcomePayload {
  id: string;
  colorIndex: number;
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

export interface PeerHandlers {
  onWelcome(id: string, colorIndex: number, isHost: boolean, roomCode: string): void;
  onWorldState(states: EntityState[], hostTime: number, matchRemainingMs: number): void;
  onDeath(victimId: string, killerId: string | null, victimName: string, killerName: string | null): void;
  onMatchEnd(standings: MatchStanding[]): void;
  onMatchStart(): void;
  onHostLeft(): void;
  onError(message: string): void;
}

function makeRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  return `ACE-${code}`;
}

/** Trystero-backed transport. The room creator runs the authoritative match. */
export class PeerNetwork {
  private room: Room | null = null;
  private authority: MatchAuthority | null = null;
  private readonly handlers: PeerHandlers;

  private selfId = '';
  private hostId = '';
  private roomCode = '';
  private isHost = false;
  private clockOffset = 0;
  private clockSamples = 0;
  private disposed = false;

  private hello: MessageAction<HelloPayload> | null = null;
  private welcome: MessageAction<WelcomePayload> | null = null;
  private updates: MessageAction<PlayerUpdatePayload> | null = null;
  private world: MessageAction<WorldPayload> | null = null;
  private claims: MessageAction<ClaimPayload> | null = null;
  private deaths: MessageAction<DeathPayload> | null = null;
  private matchEnds: MessageAction<MatchEndPayload> | null = null;
  private matchStarts: MessageAction<null> | null = null;

  constructor(handlers: PeerHandlers) {
    this.handlers = handlers;
  }

  get hostTime(): number {
    return Date.now() + this.clockOffset;
  }

  get code(): string {
    return this.roomCode;
  }

  async create(name: string): Promise<string> {
    // With roles() enabled the host's usable invite code is self.roomId,
    // which includes the admin identity suffix.
    return this.open(makeRoomCode(), name, true);
  }

  async join(code: string, name: string): Promise<void> {
    const normalised = code.trim();
    if (normalised.length < 4 || normalised.length > 120) {
      this.handlers.onError('That room code looks invalid');
      return;
    }
    await this.open(normalised, name, false);
  }

  private async open(code: string, name: string, asHost: boolean): Promise<string> {
    this.disposed = false;
    this.roomCode = code;
    // Same-browser tabs share an identity by default; ephemeral IDs let us
    // simulate two real players locally. Real deployments keep stable IDs.
    const localTest =
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      new URLSearchParams(location.search).has('ephemeral');
    const room = joinRoom(
      {
        appId: APP_ID,
        use: [roles(asHost ? { selfAsAdmin: true } : {})],
        identity: localTest ? 'none' : 'local',
      },
      code,
    );
    this.room = room;
    await room.ready;
    if (this.disposed) return '';

    const self = await room.getSelf();
    this.selfId = self.userId;
    this.isHost = self.isAdmin;
    this.roomCode = self.roomId;

    this.hello = room.makeAction<HelloPayload>('hello');
    this.welcome = room.makeAction<WelcomePayload>('welcome');
    this.updates = room.makeAction<PlayerUpdatePayload>('player-update');
    this.world = room.makeAction<WorldPayload>('world-state');
    this.claims = room.makeAction<ClaimPayload>('hit-claim');
    this.deaths = room.makeAction<DeathPayload>('death');
    this.matchEnds = room.makeAction<MatchEndPayload>('match-end');
    this.matchStarts = room.makeAction<null>('match-start');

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
      });
      const colorIndex = this.authority.addPlayer(this.selfId, name);
      this.authority.start();
      this.handlers.onWelcome(this.selfId, colorIndex, true, this.roomCode);
    } else {
      const knownHost = hostState.get();
      if (knownHost) {
        this.hostId = knownHost;
        void this.hello?.send({ id: this.selfId, name }, { target: knownHost });
      }
    }

    this.welcome.onMessage((payload) => {
      if (payload.id !== this.selfId) return;
      this.handlers.onWelcome(payload.id, payload.colorIndex, false, this.roomCode);
    });

    this.updates.onMessage((payload) => {
      if (!this.isHost) return;
      this.authority?.updatePlayer(payload.id, payload.state);
    });

    this.hello.onMessage((payload) => {
      if (!this.isHost || !this.authority) return;
      if (!this.authority.hasPlayer(payload.id)) {
        const colorIndex = this.authority.addPlayer(payload.id, payload.name);
        void this.welcome?.send({ id: payload.id, colorIndex }, { target: payload.id });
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
      if (!this.isHost) return;
      this.authority?.claimHit(context.userId, payload.targetId, payload.timestamp);
    });

    this.deaths.onMessage((payload) => {
      if (this.isHost) return;
      this.handlers.onDeath(payload.victimId, payload.killerId, payload.victimName, payload.killerName);
    });

    this.matchEnds.onMessage((payload) => {
      if (this.isHost) return;
      this.handlers.onMatchEnd(payload.standings);
    });

    this.matchStarts.onMessage(() => {
      if (this.isHost) return;
      this.handlers.onMatchStart();
    });

    room.onUserLeave(({ userId }) => {
      if (this.isHost) {
        this.authority?.removePlayer(userId);
      } else if (userId === this.hostId) {
        this.handlers.onHostLeft();
      }
    });

    room.onError((error) => this.handlers.onError(error.message));
    return this.roomCode;
  }

  sendPlayerUpdate(
    input: InputPayload,
    pos: Vec3Data,
    quat: QuatData,
    vel: Vec3Data,
    speed: number,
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
    };
    if (this.isHost) {
      this.authority?.updatePlayer(this.selfId, state);
    } else if (this.hostId && this.updates) {
      void this.updates.send({ id: this.selfId, state }, { target: this.hostId });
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
    void this.room?.leave();
    this.room = null;
  }
}
