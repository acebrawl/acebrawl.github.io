import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import {
  MATCH,
  PILOT_COLORS,
  TICK_MS,
  WEAPON,
  WORLD,
  type ClientMessage,
  type EntityState,
  type ServerMessage,
} from '@ace-brawl/shared';
import { validateHitClaim } from './CollisionValidator.js';

interface Player extends EntityState {
  socket: WebSocket;
  lastSeen: number;
  lastClaimAt: number;
  respawnAt: number;
}

const SPAWN_POINTS = Array.from({ length: 8 }, (_, i) => {
  const angle = (i / 8) * Math.PI * 2;
  return { x: Math.cos(angle) * 620, y: WORLD.SPAWN_Y + (i % 3) * 35, z: Math.sin(angle) * 620 };
});

function facingQuaternion(x: number, z: number): { x: number; y: number; z: number; w: number } {
  const yaw = Math.atan2(-x, -z) * 0.5;
  return { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) };
}

function publicState(p: Player): EntityState {
  return {
    id: p.id,
    name: p.name,
    colorIndex: p.colorIndex,
    pos: { ...p.pos },
    quat: { ...p.quat },
    vel: { ...p.vel },
    speed: p.speed,
    throttle: p.throttle,
    boosting: p.boosting,
    firing: p.firing,
    hp: p.hp,
    kills: p.kills,
    deaths: p.deaths,
    alive: p.alive,
    timestamp: p.timestamp,
  };
}

/** Authoritative 20Hz room: join/leave, scoring, respawns and hit validation. */
export class GameRoom {
  private readonly players = new Map<WebSocket, Player>();
  private readonly byId = new Map<string, Player>();
  private matchStart = Date.now();
  private matchEnded = false;
  private matchEndAt = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  handleConnection(socket: WebSocket): void {
    socket.on('message', (raw) => this.onMessage(socket, raw.toString()));
    socket.on('close', () => this.removePlayer(socket));
    socket.on('error', () => this.removePlayer(socket));
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  private broadcast(message: ServerMessage): void {
    const encoded = JSON.stringify(message);
    for (const player of this.players.values()) {
      if (player.socket.readyState === WebSocket.OPEN) player.socket.send(encoded);
    }
  }

  private onMessage(socket: WebSocket, raw: string): void {
    let message: ClientMessage;
    try {
      message = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }

    if (message.type === 'JOIN') {
      if (this.players.has(socket)) return;
      this.addPlayer(socket, message.name);
      return;
    }

    const player = this.players.get(socket);
    if (!player) return;

    switch (message.type) {
      case 'PLAYER_UPDATE': {
        player.pos = message.pos;
        player.quat = message.quat;
        player.vel = message.vel;
        player.speed = message.speed;
        player.throttle = message.input.throttle;
        player.boosting = message.input.boost;
        player.firing = message.input.fire;
        player.timestamp = message.timestamp;
        player.lastSeen = Date.now();
        break;
      }
      case 'HIT_CLAIM': {
        if (this.matchEnded) break;
        const target = this.byId.get(message.targetId);
        if (!target) break;
        const now = Date.now();
        const result = validateHitClaim(message, player, target, now, player.lastClaimAt);
        this.send(socket, { type: 'HIT_ACK', targetId: message.targetId, confirmed: result.valid });
        if (!result.valid) break;

        player.lastClaimAt = now;
        target.hp = Math.max(0, target.hp - WEAPON.DAMAGE);
        if (target.hp === 0) this.kill(target, player, now);
        break;
      }
      case 'PING':
        this.send(socket, { type: 'PONG', timestamp: message.timestamp });
        break;
    }
  }

  private addPlayer(socket: WebSocket, rawName: string): void {
    const id = randomUUID();
    const index = this.players.size;
    const spawn = SPAWN_POINTS[index % SPAWN_POINTS.length];
    const name = (rawName || `Pilot${index + 1}`).slice(0, 16);
    const now = Date.now();

    const player: Player = {
      id,
      name,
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
      socket,
      lastSeen: now,
      lastClaimAt: 0,
      respawnAt: 0,
    };

    this.players.set(socket, player);
    this.byId.set(id, player);
    this.send(socket, { type: 'WELCOME', id, colorIndex: player.colorIndex, worldTime: now });
    console.log(`[Ace Brawl] ${name} joined (${this.players.size} pilot${this.players.size === 1 ? '' : 's'})`);
  }

  private removePlayer(socket: WebSocket): void {
    const player = this.players.get(socket);
    if (!player) return;
    this.players.delete(socket);
    this.byId.delete(player.id);
    this.broadcast({ type: 'PLAYER_LEFT', id: player.id });
    console.log(`[Ace Brawl] ${player.name} left`);
  }

  private kill(victim: Player, killer: Player, now: number): void {
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnAt = now + MATCH.RESPAWN_MS;
    killer.kills++;
    this.broadcast({
      type: 'PLAYER_DIED',
      victimId: victim.id,
      killerId: killer.id,
      victimName: victim.name,
      killerName: killer.name,
    });
  }

  private tick(): void {
    const now = Date.now();

    if (!this.matchEnded && now - this.matchStart >= MATCH.DURATION_MS) {
      this.matchEnded = true;
      this.matchEndAt = now + MATCH.PODIUM_MS;
      const standings = Array.from(this.players.values(), (p) => ({
        id: p.id,
        name: p.name,
        kills: p.kills,
        deaths: p.deaths,
      })).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      this.broadcast({ type: 'MATCH_END', standings, serverTime: now });
      console.log('[Ace Brawl] Match ended — podium shown');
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
      this.broadcast({ type: 'MATCH_START', serverTime: now });
      console.log('[Ace Brawl] New match started');
    }

    if (this.matchEnded) return;

    for (const player of this.players.values()) {
      if (player.alive || now < player.respawnAt) continue;
      const spawn = SPAWN_POINTS[player.colorIndex % SPAWN_POINTS.length];
      player.alive = true;
      player.hp = MATCH.MAX_HP;
      player.pos = { ...spawn };
      player.quat = facingQuaternion(spawn.x, spawn.z);
      player.vel = { x: 0, y: 0, z: 0 };
      player.speed = 0;
      player.firing = false;
    }

    const states = Array.from(this.players.values(), publicState);
    this.broadcast({
      type: 'WORLD_STATE',
      players: states,
      serverTime: now,
      matchRemainingMs: Math.max(0, MATCH.DURATION_MS - (now - this.matchStart)),
    });
  }
}
