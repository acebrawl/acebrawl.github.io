/** Compact, renderer-agnostic data shapes shared across the network boundary. */

export type GameMode = 'ffa' | 'tdm';
export type Team = 'blue' | 'red';

export interface Vec3Data {
  x: number;
  y: number;
  z: number;
}

export interface QuatData {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Player intent, sampled every client frame and/or sent to the server. */
export interface InputPayload {
  /** Normalised aim cursor in [-1, 1] screen space. */
  cursorX: number;
  cursorY: number;
  /** -1 = airbrake, 0 = hold, +1 = throttle up. */
  throttle: number;
  /** -1 = roll left, +1 = roll right. */
  roll: number;
  boost: boolean;
  fire: boolean;
}

export const EMPTY_INPUT: Readonly<InputPayload> = Object.freeze({
  cursorX: 0,
  cursorY: 0,
  throttle: 0,
  roll: 0,
  boost: false,
  fire: false,
});

export interface EntityState {
  id: string;
  name: string;
  colorIndex: number;
  pos: Vec3Data;
  quat: QuatData;
  vel: Vec3Data;
  speed: number;
  throttle: number;
  boosting: boolean;
  firing: boolean;
  hp: number;
  kills: number;
  deaths: number;
  alive: boolean;
  timestamp: number;
  /** Present in Team Deathmatch; absent in Free For All. */
  team?: Team;
  /** Pilot level from the player's encrypted local vault, shared with the room. */
  level?: number;
  /** True during the brief post-respawn damage immunity. */
  invulnerable?: boolean;
}

export type ClientMessage =
  | { type: 'JOIN'; name: string }
  | { type: 'PLAYER_UPDATE'; input: InputPayload; pos: Vec3Data; quat: QuatData; vel: Vec3Data; speed: number; timestamp: number }
  | { type: 'HIT_CLAIM'; targetId: string; timestamp: number }
  | { type: 'PING'; timestamp: number };

export type ServerMessage =
  | { type: 'WELCOME'; id: string; colorIndex: number; worldTime: number; mode: GameMode; team?: Team }
  | { type: 'WORLD_STATE'; players: EntityState[]; serverTime: number; matchRemainingMs: number }
  | { type: 'PLAYER_DIED'; victimId: string; killerId: string | null; victimName: string; killerName: string | null }
  | { type: 'PLAYER_LEFT'; id: string }
  | { type: 'HIT_ACK'; targetId: string; confirmed: boolean }
  | { type: 'MATCH_END'; standings: MatchStanding[]; serverTime: number }
  | { type: 'MATCH_START'; serverTime: number }
  | { type: 'PONG'; timestamp: number };

export interface MatchStanding {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  team?: Team;
}

export interface CollisionSphere {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Island cone depth below the cap; absent means a plain sphere. */
  height?: number;
}
