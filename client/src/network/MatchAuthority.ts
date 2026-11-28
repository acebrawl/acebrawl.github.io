import {
  MATCH,
  PILOT_COLORS,
  TICK_MS,
  WEAPON,
  WORLD,
  type EntityState,
  type GameMode,
  type MatchStanding,
  type Team,
} from '@ace-brawl/shared';
import { validateHitClaim } from '@ace-brawl/shared';

interface AuthorityPlayer extends EntityState {
  lastClaimAt: number;
  respawnAt: number;
  invulnerableUntil: number;
  spawnIndex: number;
}

export interface AuthorityEvents {
  onWorldState(states: EntityState[], serverTime: number, matchRemainingMs: number): void;
  onDeath(victimId: string, killerId: string | null, victimName: string, killerName: string | null): void;
  onMatchEnd(standings: MatchStanding[]): void;
  onMatchStart(): void;
}

const SPAWN_POINTS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return { x: Math.cos(angle) * 620, y: WORLD.SPAWN_Y + (i % 3) * 35, z: Math.sin(angle) * 620 };
});

// Team Deathmatch spawns squadrons on opposite sides of the arena.
const TEAM_SPAWNS: Record<Team, { x: number; y: number; z: number }[]> = {
  blue: [
    { x: -640, y: WORLD.SPAWN_Y, z: -300 },
    { x: -640, y: WORLD.SPAWN_Y + 35, z: 300 },
    { x: -400, y: WORLD.SPAWN_Y, z: -460 },
    { x: -400, y: WORLD.SPAWN_Y + 35, z: 460 },
  ],
  red: [
    { x: 640, y: WORLD.SPAWN_Y, z: 300 },
    { x: 640, y: WORLD.SPAWN_Y + 35, z: -300 },
    { x: 400, y: WORLD.SPAWN_Y, z: 460 },
    { x: 400, y: WORLD.SPAWN_Y + 35, z: -460 },
  ],
};

function spawnFor(player: AuthorityPlayer, mode: GameMode): { x: number; y: number; z: number } {
  if (mode === 'tdm' && player.team) {
    const points = TEAM_SPAWNS[player.team];
    return points[player.spawnIndex++ % points.length];
  }
  return SPAWN_POINTS[player.spawnIndex++ % SPAWN_POINTS.length];
}

function facingQuaternion(x: number, z: number): { x: number; y: number; z: number; w: number } {
  const yaw = Math.atan2(-x, -z) * 0.5;
  return { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) };
}

function publicState(player: AuthorityPlayer): EntityState {
  return {
    id: player.id,
    name: player.name,
    colorIndex: player.colorIndex,
    pos: { ...player.pos },
    quat: { ...player.quat },
    vel: { ...player.vel },
    speed: player.speed,
    throttle: player.throttle,
    boosting: player.boosting,
    firing: player.firing,
    hp: player.hp,
    kills: player.kills,
    deaths: player.deaths,
    alive: player.alive,
    timestamp: player.timestamp,
    team: player.team,
    level: player.level,
    invulnerable: player.invulnerableUntil > Date.now(),
  };
}

/** Authoritative match logic, run locally by the room host in the browser. */
export class MatchAuthority {
  private readonly players = new Map<string, AuthorityPlayer>();
  private readonly events: AuthorityEvents;
  private readonly mode: GameMode;
  private matchStart = Date.now();
  private matchEnded = false;
  private matchEndAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(events: AuthorityEvents, mode: GameMode = 'ffa') {
    this.events = events;
    this.mode = mode;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.players.clear();
  }

  addPlayer(id: string, name: string): { colorIndex: number; team?: Team } {
    const index = this.players.size;
    const team: Team | undefined = this.mode === 'tdm' ? (index % 2 === 0 ? 'blue' : 'red') : undefined;
    const now = Date.now();
    const player: AuthorityPlayer = {
      id,
      name: (name || `Pilot${index + 1}`).slice(0, 16),
      colorIndex: index % PILOT_COLORS.length,
      team,
      level: 1,
      pos: { x: 0, y: WORLD.SPAWN_Y, z: 0 },
      quat: { x: 0, y: 0, z: 0, w: 1 },
      vel: { x: 0, y: 0, z: 0 },
      speed: 0,
      throttle: 0,
      boosting: false,
      firing: false,
      hp: MATCH.MAX_HP,
      kills: 0,
      deaths: 0,
      alive: true,
      timestamp: now,
      lastClaimAt: 0,
      respawnAt: 0,
      invulnerableUntil: now + MATCH.RESPAWN_INVULNERABILITY_MS,
      spawnIndex: index,
    };
    player.pos = { ...spawnFor(player, this.mode) };
    player.quat = facingQuaternion(player.pos.x, player.pos.z);
    this.players.set(id, player);
    return { colorIndex: player.colorIndex, team: player.team };
  }

  hasPlayer(id: string): boolean {
    return this.players.has(id);
  }

  removePlayer(id: string): void {
    this.players.delete(id);
  }

  updatePlayer(id: string, state: EntityState): void {
    const player = this.players.get(id);
    if (!player) return;
    player.pos = state.pos;
    player.quat = state.quat;
    player.vel = state.vel;
    player.speed = state.speed;
    player.throttle = state.throttle;
    player.boosting = state.boosting;
    player.firing = state.firing;
    if (Number.isFinite(state.level)) player.level = state.level;
    player.timestamp = state.timestamp;
  }

  claimHit(shooterId: string, targetId: string, timestamp: number): void {
    if (this.matchEnded) return;
    const shooter = this.players.get(shooterId);
    const target = this.players.get(targetId);
    if (!shooter || !target) return;
    // Squadron mates are immune in Team Deathmatch.
    if (this.mode === 'tdm' && shooter.team && shooter.team === target.team) return;

    const now = Date.now();
    if (now < target.invulnerableUntil) return;
    const result = validateHitClaim({ targetId, timestamp }, shooter, target, now, shooter.lastClaimAt);
    if (!result.valid) return;

    shooter.lastClaimAt = now;
    target.hp = Math.max(0, target.hp - WEAPON.DAMAGE);
    if (target.hp === 0) {
      target.alive = false;
      target.deaths++;
      target.respawnAt = now + MATCH.RESPAWN_MS;
      shooter.kills++;
      this.events.onDeath(shooter.id, target.id, shooter.name, target.name);
    }
  }

  /** Collision deaths are reported by the client and validated as a self-kill. */
  killPlayer(id: string): void {
    if (this.matchEnded) return;
    const player = this.players.get(id);
    if (!player || !player.alive) return;
    const now = Date.now();
    if (now < player.invulnerableUntil) return;
    player.hp = 0;
    player.alive = false;
    player.deaths++;
    player.respawnAt = now + MATCH.RESPAWN_MS;
    this.events.onDeath(player.id, null, player.name, null);
  }

  private tick(): void {
    const now = Date.now();

    if (!this.matchEnded && now - this.matchStart >= MATCH.DURATION_MS) {
      this.matchEnded = true;
      this.matchEndAt = now + MATCH.PODIUM_MS;
      this.events.onMatchEnd(this.standings());
    }
    if (this.matchEnded && now >= this.matchEndAt) {
      this.matchEnded = false;
      this.matchStart = now;
      let index = 0;
      for (const player of this.players.values()) {
        player.kills = 0;
        player.deaths = 0;
        player.hp = MATCH.MAX_HP;
        player.alive = true;
        player.invulnerableUntil = now + MATCH.RESPAWN_INVULNERABILITY_MS;
        player.spawnIndex = index++;
        const spawn = spawnFor(player, this.mode);
        player.pos = { ...spawn };
        player.quat = facingQuaternion(spawn.x, spawn.z);
        player.vel = { x: 0, y: 0, z: 0 };
        player.speed = 0;
        player.firing = false;
      }
      this.events.onMatchStart();
    }
    if (this.matchEnded) return;

    for (const player of this.players.values()) {
      if (player.alive || now < player.respawnAt) continue;
      player.alive = true;
      player.hp = MATCH.MAX_HP;
      player.invulnerableUntil = now + MATCH.RESPAWN_INVULNERABILITY_MS;
      const spawn = spawnFor(player, this.mode);
      player.pos = { ...spawn };
      player.quat = facingQuaternion(spawn.x, spawn.z);
      player.vel = { x: 0, y: 0, z: 0 };
      player.speed = 0;
      player.firing = false;
    }

    this.events.onWorldState(
      Array.from(this.players.values(), publicState),
      now,
      Math.max(0, MATCH.DURATION_MS - (now - this.matchStart)),
    );
  }

  private standings(): MatchStanding[] {
    return Array.from(this.players.values(), (p) => ({
      id: p.id,
      name: p.name,
      kills: p.kills,
      deaths: p.deaths,
      team: p.team,
    })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }
}
