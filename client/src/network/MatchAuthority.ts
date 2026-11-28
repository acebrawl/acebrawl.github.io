import {
  MATCH,
  PILOT_COLORS,
  TICK_MS,
  WEAPON,
  WORLD,
  type EntityState,
  type MatchStanding,
} from '@ace-brawl/shared';
import { validateHitClaim } from '@ace-brawl/shared';

interface AuthorityPlayer extends EntityState {
  lastClaimAt: number;
  respawnAt: number;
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
  };
}

/** Authoritative match logic, run locally by the room host in the browser. */
export class MatchAuthority {
  private readonly players = new Map<string, AuthorityPlayer>();
  private readonly events: AuthorityEvents;
  private matchStart = Date.now();
  private matchEnded = false;
  private matchEndAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(events: AuthorityEvents) {
    this.events = events;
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

  addPlayer(id: string, name: string): number {
    const index = this.players.size;
    const spawn = SPAWN_POINTS[index % SPAWN_POINTS.length];
    const now = Date.now();
    this.players.set(id, {
      id,
      name: (name || `Pilot${index + 1}`).slice(0, 16),
      colorIndex: index % PILOT_COLORS.length,
      pos: { ...spawn },
      quat: facingQuaternion(spawn.x, spawn.z),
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
    });
    return index % PILOT_COLORS.length;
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
    player.timestamp = state.timestamp;
  }

  claimHit(shooterId: string, targetId: string, timestamp: number): void {
    if (this.matchEnded) return;
    const shooter = this.players.get(shooterId);
    const target = this.players.get(targetId);
    if (!shooter || !target) return;

    const now = Date.now();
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
        const spawn = SPAWN_POINTS[index++ % SPAWN_POINTS.length];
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
      const spawn = SPAWN_POINTS[player.colorIndex % SPAWN_POINTS.length];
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
    })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  }
}
