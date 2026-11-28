import type {
  ClientMessage,
  InputPayload,
  QuatData,
  ServerMessage,
  Vec3Data,
} from '@ace-brawl/shared';

export type WelcomeMessage = Extract<ServerMessage, { type: 'WELCOME' }>;
export type WorldStateMessage = Extract<ServerMessage, { type: 'WORLD_STATE' }>;
export type PlayerDiedMessage = Extract<ServerMessage, { type: 'PLAYER_DIED' }>;
export type PlayerLeftMessage = Extract<ServerMessage, { type: 'PLAYER_LEFT' }>;
export type HitAckMessage = Extract<ServerMessage, { type: 'HIT_ACK' }>;
export type MatchEndMessage = Extract<ServerMessage, { type: 'MATCH_END' }>;
export type MatchStartMessage = Extract<ServerMessage, { type: 'MATCH_START' }>;

export interface NetworkHandlers {
  onWelcome(message: WelcomeMessage): void;
  onWorldState(message: WorldStateMessage): void;
  onPlayerDied(message: PlayerDiedMessage): void;
  onPlayerLeft(message: PlayerLeftMessage): void;
  onHitAck(message: HitAckMessage): void;
  onMatchEnd(message: MatchEndMessage): void;
  onMatchStart(message: MatchStartMessage): void;
}

/** Thin WebSocket transport; all game logic stays outside this class. */
export class NetworkClient {
  private socket: WebSocket | null = null;
  private handlers: NetworkHandlers | null = null;
  private name = '';
  private connectedFlag = false;

  get connected(): boolean {
    return this.connectedFlag;
  }

  connect(url: string, name: string, handlers: NetworkHandlers): void {
    this.dispose();
    this.name = name;
    this.handlers = handlers;
    const socket = new WebSocket(url);
    this.socket = socket;

    socket.onopen = () => {
      this.connectedFlag = true;
      this.send({ type: 'JOIN', name: this.name });
    };
    socket.onclose = () => {
      this.connectedFlag = false;
    };
    socket.onerror = () => {
      this.connectedFlag = false;
    };
    socket.onmessage = (event: MessageEvent<string>) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      this.dispatch(message);
    };
  }

  private dispatch(message: ServerMessage): void {
    const handlers = this.handlers;
    if (!handlers) return;
    switch (message.type) {
      case 'WELCOME': handlers.onWelcome(message); break;
      case 'WORLD_STATE': handlers.onWorldState(message); break;
      case 'PLAYER_DIED': handlers.onPlayerDied(message); break;
      case 'PLAYER_LEFT': handlers.onPlayerLeft(message); break;
      case 'HIT_ACK': handlers.onHitAck(message); break;
      case 'MATCH_END': handlers.onMatchEnd(message); break;
      case 'MATCH_START': handlers.onMatchStart(message); break;
      case 'PONG': break;
    }
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  sendPlayerUpdate(
    input: InputPayload,
    pos: Vec3Data,
    quat: QuatData,
    vel: Vec3Data,
    speed: number,
  ): void {
    this.send({
      type: 'PLAYER_UPDATE',
      input,
      pos,
      quat,
      vel,
      speed,
      timestamp: Date.now(),
    });
  }

  sendHitClaim(targetId: string): void {
    this.send({ type: 'HIT_CLAIM', targetId, timestamp: Date.now() });
  }

  sendPing(): void {
    this.send({ type: 'PING', timestamp: Date.now() });
  }

  dispose(): void {
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.onmessage = null;
      this.socket.close();
      this.socket = null;
    }
    this.connectedFlag = false;
  }
}
