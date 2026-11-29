import * as THREE from 'three';
import {
  CAMERA,
  MATCH,
  PILOT_COLORS,
  WEAPON,
  WORLD,
  type EntityState,
  type GameMode,
  type Team,
} from '@ace-brawl/shared';
import { Engine } from './core/Engine';
import { InputManager } from './core/InputManager';
import { PilotProfiles, XP_PER_BOT_KILL, XP_PER_PLAYER_KILL } from './core/PilotProfiles';
import { SoundSynth } from './core/SoundSynth';
import { Aircraft } from './entities/Aircraft';
import { ProjectilePool, type DamageableTarget } from './entities/ProjectilePool';
import { RemoteAircraft } from './entities/RemoteAircraft';
import { TargetDrone } from './entities/TargetDrone';
import { WorldBuilder } from './graphics/WorldBuilder';
import { VFXManager } from './graphics/VFXManager';
import { PeerNetwork } from './network/PeerNetwork';
import { HUDManager, type EnemyLabelTarget, type MinimapBlip } from './ui/HUDManager';

const app = document.getElementById('app');
const hudRoot = document.getElementById('hud');
if (!app || !hudRoot) throw new Error('Ace Brawl: missing #app or #hud root element');

const engine = new Engine(app);
const world = new WorldBuilder(engine.scene);
const aircraft = new Aircraft(engine.scene, PILOT_COLORS[1], world.colliders);
const vfx = new VFXManager(engine.scene, engine.camera, aircraft.wingtips);
const projectiles = new ProjectilePool(engine.scene);
const drones = Array.from({ length: 8 }, (_, i) => new TargetDrone(engine.scene, i));
const input = new InputManager(engine.renderer.domElement);
const sound = new SoundSynth();
const profiles = new PilotProfiles();
const hud = new HUDManager(hudRoot, profiles);
hud.setMinimapWorld(world.colliders);
const remotes = new Map<string, RemoteAircraft>();
const combatTargets: DamageableTarget[] = [];

// Pre-allocated radar blips — no per-frame allocations in the hot loop.
const mapBlips: MinimapBlip[] = Array.from({ length: 16 }, () => ({
  x: 0, z: 0, colorIndex: 0, type: 'drone' as const,
}));
let mapBlipCount = 0;
function addMapBlip(
  x: number,
  z: number,
  colorIndex: number,
  type: MinimapBlip['type'],
  team?: Team,
  outOfBounds = false,
): void {
  if (mapBlipCount >= mapBlips.length) return;
  const blip = mapBlips[mapBlipCount++];
  blip.x = x;
  blip.z = z;
  blip.colorIndex = colorIndex;
  blip.type = type;
  blip.team = team;
  blip.outOfBounds = outOfBounds;
}

// Pre-allocated slots for enemy nameplates and short-lived hit labels.
interface RecentLabel {
  id: string;
  pos: THREE.Vector3;
  name: string;
  isBot: boolean;
  until: number;
  active: boolean;
}
const enemyLabels: EnemyLabelTarget[] = Array.from({ length: 8 }, () => ({
  pos: new THREE.Vector3(), name: '', isBot: false,
}));
let enemyLabelCount = 0;
function addEnemyLabel(pos: THREE.Vector3, labelName: string, isBot: boolean): void {
  if (enemyLabelCount >= enemyLabels.length) return;
  const slot = enemyLabels[enemyLabelCount++];
  slot.pos = pos;
  slot.name = labelName;
  slot.isBot = isBot;
}

const recentLabels: RecentLabel[] = Array.from({ length: 8 }, () => ({
  id: '', pos: new THREE.Vector3(), name: '', isBot: false, until: 0, active: false,
}));
function recordHitLabel(id: string, pos: THREE.Vector3, hitName: string, isBot: boolean): void {
  const now = performance.now();
  let slot = recentLabels.find((entry) => !entry.active || entry.until < now);
  if (!slot) {
    slot = recentLabels.reduce((oldest, entry) => (entry.until < oldest.until ? entry : oldest));
  }
  slot.id = id;
  slot.pos = pos;
  slot.name = hitName;
  slot.isBot = isBot;
  slot.until = now + 1500;
  slot.active = true;
}

let name = `Pilot${Math.floor(1000 + Math.random() * 9000)}`;
let mode: GameMode = 'ffa';
let localTeam: Team | undefined;
let localId = '';
let localColor = 1;
let localHp: number = MATCH.MAX_HP;
let localAlive = true;
let localInvulnerable = false;
let gameStarted = false;
let matchMenuOpen = false;
function isOutOfBounds(pos: THREE.Vector3): boolean {
  return pos.y < WORLD.WATER_Y || pos.y > WORLD.CEILING_Y ||
    Math.abs(pos.x) > WORLD.HALF_X || Math.abs(pos.z) > WORLD.HALF_Z;
}

const OUT_OF_BOUNDS_LIMIT_S = 5;
const BOUNDS_WARNING_MARGIN = 80;
let outOfBoundsTime = 0;
// Start the menu camera looking toward +Z, where the sun sits.
let orbitTime = -Math.PI / 2 / 0.08;
let matchRemainingMs = MATCH.DURATION_MS;
let matchEnded = false;
let podiumEndAt = 0;
let latestPlayers: EntityState[] = [];

const _forward = new THREE.Vector3();
const _aimPoint = new THREE.Vector3();
const _camStart = new THREE.Vector3();
const _camDelta = new THREE.Vector3();
const _camSaved = new THREE.Vector3();
const _shake = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _interceptDir = new THREE.Vector3();
const _spread = new THREE.Vector3();
const _mapFwd = new THREE.Vector3();
const _damageProject = new THREE.Vector3();
const _shakeEuler = new THREE.Euler();
const _shakeQuat = new THREE.Quaternion();
const _camQuatSaved = new THREE.Quaternion();

// Browsers require a user gesture before audio can start.
const unlockAudio = (): void => {
  void sound.init();
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown', unlockAudio);
};
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

function snapCamera(): void {
  _camStart.set(CAMERA.OFFSET.x, CAMERA.OFFSET.y, CAMERA.OFFSET.z)
    .applyQuaternion(aircraft.quat)
    .add(aircraft.pos);
  engine.camera.position.copy(_camStart);
  aircraft.getForward(_forward);
  engine.camera.lookAt(_aimPoint.copy(aircraft.pos).addScaledVector(_forward, CAMERA.LOOK_AHEAD));
  engine.camera.updateMatrixWorld();
}
snapCamera();

function clearRemotes(): void {
  for (const remote of remotes.values()) remote.dispose();
  remotes.clear();
}

function lobby(code = ''): void {
  peer.dispose();
  clearRemotes();
  gameStarted = false;
  matchEnded = false;
  outOfBoundsTime = 0;
  hud.hideBoundsWarning();
  matchMenuOpen = false;
  localTeam = undefined;
  input.enabled = true;
  input.reset();
  localAlive = true;
  aircraft.respawn();
  vfx.reset();
  hud.showTitle(createRoom, joinRoom, browseLobby, code, (color) => aircraft.setColor(color));
}

function beginMatch(): void {
  gameStarted = true;
  outOfBoundsTime = 0;
  hud.hideBoundsWarning();
  matchMenuOpen = false;
  snapCamera();
}

function closeMatchMenu(): void {
  matchMenuOpen = false;
  input.enabled = true;
  input.reset();
}

/** Escape opens a menu in multiplayer, but the match itself keeps running. */
function openMatchMenu(): void {
  if (!gameStarted || matchEnded || matchMenuOpen) return;
  matchMenuOpen = true;
  input.enabled = false;
  input.reset();
  hud.showPauseMenu(closeMatchMenu, quitMatch);
}

/** Local plane/object impact: fatal, reported to the host, counted as a death. */
function reportCollisionDeath(reason = 'CRASHED'): void {
  if (!localAlive || matchEnded) return;
  localAlive = false;
  localInvulnerable = false;
  hud.setInvulnerability(false);
  aircraft.kill();
  vfx.reset();
  vfx.spawnExplosion(aircraft.pos, PILOT_COLORS[localColor % PILOT_COLORS.length], 10);
  vfx.spawnPlaneBreak(aircraft.pos, PILOT_COLORS[localColor % PILOT_COLORS.length]);
  sound.explosion();
  hud.showRespawn(reason);
  peer.sendCollisionDeath();
}

function quitMatch(): void {
  matchMenuOpen = false;
  input.enabled = true;
  input.reset();
  lobby();
}

hud.setEscapeHandler(() => {
  if (!matchMenuOpen) openMatchMenu();
});

// Holding Tab shows the live match leaderboard without stealing game focus.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'Tab' || !gameStarted || matchMenuOpen || matchEnded) return;
  event.preventDefault();
  hud.showLeaderboard();
});
window.addEventListener('keyup', (event) => {
  if (event.code !== 'Tab') return;
  event.preventDefault();
  hud.hideLeaderboard();
});
window.addEventListener('blur', () => hud.hideLeaderboard());

async function createRoom(pilotName: string, selectedMode: GameMode): Promise<void> {
  name = pilotName;
  mode = selectedMode;
  beginMatch();
  const code = await peer.create(name, mode);
  hud.setRoomCode(code);
  history.replaceState(null, '', `${location.pathname}?room=${encodeURIComponent(code)}`);
}

async function joinRoom(pilotName: string, code: string): Promise<boolean> {
  const normalised = code.trim().toUpperCase();
  const joined = await peer.joinCode(normalised, pilotName);
  if (!joined) {
    hud.showJoinError(normalised);
    return false;
  }
  name = pilotName;
  beginMatch();
  hud.setRoomCode(normalised);
  return true;
}

const peer = new PeerNetwork({
  onWelcome(id, colorIndex, _isHost, code, welcomeMode, team) {
    localId = id;
    localColor = colorIndex;
    mode = welcomeMode;
    localTeam = team;
    aircraft.setColor(PILOT_COLORS[colorIndex % PILOT_COLORS.length]);
    hud.setGameMode(mode);
    hud.setRoomCode(code);
  },
  onWorldState(players, hostTime, remainingMs) {
    matchRemainingMs = remainingMs;
    latestPlayers = players;
    const seen = new Set<string>();
    for (const state of players) {
      seen.add(state.id);
      if (state.id === localId) {
        if (localHp > state.hp && localAlive) {
          let angle = 0;
          let nearest = Infinity;
          for (const other of players) {
            if (other.id === localId || !other.alive) continue;
            _damageProject.set(other.pos.x, other.pos.y, other.pos.z).project(engine.camera);
            const distance = Math.hypot(_damageProject.x, _damageProject.y);
            if (distance < nearest) {
              nearest = distance;
              angle = Math.atan2(_damageProject.x, _damageProject.y);
            }
          }
          hud.showDamage(angle);
        }
        localHp = state.hp;
        localInvulnerable = state.invulnerable ?? false;
        hud.setInvulnerability(localAlive && localInvulnerable);
        if (localAlive && !state.alive) {
          localAlive = false;
          localInvulnerable = false;
          hud.setInvulnerability(false);
          aircraft.kill();
          vfx.reset();
          vfx.spawnExplosion(aircraft.pos, PILOT_COLORS[localColor % PILOT_COLORS.length], 10);
          vfx.spawnPlaneBreak(aircraft.pos, PILOT_COLORS[localColor % PILOT_COLORS.length]);
          sound.explosion();
          hud.showRespawn('SHOT DOWN');
        } else if (!localAlive && state.alive) {
          localAlive = true;
          outOfBoundsTime = 0;
          hud.hideBoundsWarning();
          aircraft.respawn();
          vfx.reset();
          snapCamera();
          hud.hideRespawn();
        }
        continue;
      }
      let remote = remotes.get(state.id);
      if (!remote) {
        remote = new RemoteAircraft(engine.scene, vfx, state);
        remotes.set(state.id, remote);
      }
      remote.applyState(state, hostTime);
    }
    for (const [id, remote] of remotes) {
      if (seen.has(id)) continue;
      remote.dispose();
      remotes.delete(id);
    }
  },
  onDeath(victimId, killerId, victimName, killerName) {
    if (victimId === localId) return; // handled from authoritative WORLD_STATE
    const victim = remotes.get(victimId);
    if (victim) {
      vfx.spawnExplosion(victim.pos, PILOT_COLORS[victim.colorIndex % PILOT_COLORS.length], 9);
      victim.group.visible = false;
    }
    const killer = remotes.get(killerId ?? '');
    const byLocal = killerId === localId;
    if (victim) {
      const distance = aircraft.pos.distanceTo(victim.pos);
      sound.explosion(byLocal
        ? Math.max(0.2, 1 - distance / 700)
        : Math.max(0, 1 - distance / 380));
    }
    const attacker = killerName ?? killer?.name ?? (byLocal ? name : 'Unknown');
    hud.addKill(attacker, victimName || 'Unknown', killer?.team, byLocal);
    if (byLocal) {
      hud.showKillBanner('ENEMY DOWN', `+${XP_PER_PLAYER_KILL} XP`);
      hud.awardKill(false);
    }
  },
  onMatchEnd(standings) {
    matchEnded = true;
    matchMenuOpen = false;
    input.enabled = true;
    input.reset();
    podiumEndAt = Date.now() + MATCH.PODIUM_MS;
    hud.showPodium(standings, MATCH.PODIUM_MS, mode);
    sound.explosion();
  },
  onMatchStart() {
    matchEnded = false;
    matchMenuOpen = false;
    input.enabled = true;
    input.reset();
    hud.hideOverlay();
    for (const drone of drones) drone.respawnForMatch();
  },
  onHostLeft() {
    lobby();
  },
  onError(message) {
    console.error('[Ace Brawl] Peer error:', message);
  },
  onLobbyChange() {
    refreshLobby();
  },
});

function refreshLobby(): void {
  hud.setRooms(peer.getRooms().map((room) => ({
    code: room.listing.code,
    hostName: room.listing.hostName,
    players: room.listing.players,
    mode: room.listing.mode ?? 'ffa',
  })));
}

function browseLobby(): void {
  void peer.initLobby().catch((error: unknown) => console.error('[Ace Brawl] Lobby error:', error));
  refreshLobby();
}

const urlCode = new URLSearchParams(location.search).get('room') ?? '';
hud.showTitle(createRoom, joinRoom, browseLobby, urlCode, (color) => aircraft.setColor(color));
void peer.initLobby().catch((error: unknown) => console.error('[Ace Brawl] Lobby error:', error));

// Debug handle for development tooling; harmless in production.
(window as unknown as { __aceBrawl: unknown }).__aceBrawl = {
  engine, world, aircraft, vfx, projectiles, drones, remotes, input, hud, sound, peer,
  get localId() { return localId; },
  get localHp() { return localHp; },
};

let last = performance.now();
let fireCooldown = 0;
let muzzleIndex = 0;
let netAccumulator = 0;

engine.renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  world.update(dt);

  if (!gameStarted) {
    orbitTime += dt;
    const a = orbitTime * 0.08;
    engine.camera.position.set(Math.cos(a) * 540, 240 + Math.sin(a * 0.7) * 50, Math.sin(a) * 540);
    engine.camera.lookAt(0, 130, 0);
    engine.camera.updateMatrixWorld();
    engine.render();
    return;
  }

  const snapshot = input.sample();

  if (localAlive) {
    aircraft.update(dt, snapshot, engine.camera);
    aircraft.updateCamera(engine.camera, dt, input.zoom);
    if (aircraft.respawned) {
      aircraft.respawned = false;
      vfx.reset();
    }
  }
  if (localAlive && aircraft.collided) reportCollisionDeath();
  if (localAlive) {
    for (const remote of remotes.values()) {
      if (!remote.alive) continue;
      if (aircraft.pos.distanceToSquared(remote.pos) < 9 * 9) {
        reportCollisionDeath();
        break;
      }
    }
  }
  if (localAlive) {
    for (const drone of drones) {
      if (!drone.alive) continue;
      if (aircraft.pos.distanceToSquared(drone.pos) < 7 * 7) {
        reportCollisionDeath();
        break;
      }
    }
  }
  // Approaching or leaving the arena: warn, point home, then kill after 5s out.
  // Sea contact is handled immediately by Aircraft.resolveCollisions().
  const p = aircraft.pos;
  const outside = localAlive && (
    p.y > WORLD.CEILING_Y ||
    Math.abs(p.x) > WORLD.HALF_X || Math.abs(p.z) > WORLD.HALF_Z
  );
  const nearBounds = localAlive && (
    p.y > WORLD.CEILING_Y - BOUNDS_WARNING_MARGIN ||
    Math.abs(p.x) > WORLD.HALF_X - BOUNDS_WARNING_MARGIN || Math.abs(p.z) > WORLD.HALF_Z - BOUNDS_WARNING_MARGIN
  );
  if (outside) outOfBoundsTime += dt;
  else outOfBoundsTime = 0;
  if (nearBounds || outside) {
    engine.camera.updateMatrixWorld();
    _damageProject.set(0, WORLD.SPAWN_Y, 0).project(engine.camera);
    const angle = _damageProject.z >= 1 ? Math.PI : Math.atan2(_damageProject.x, _damageProject.y);
    hud.showBoundsWarning(angle, OUT_OF_BOUNDS_LIMIT_S - outOfBoundsTime);
    if (outOfBoundsTime >= OUT_OF_BOUNDS_LIMIT_S) reportCollisionDeath('OUT OF BOUNDS');
  } else {
    hud.hideBoundsWarning();
  }
  if (localAlive) {
    aircraft.group.visible = !localInvulnerable || Math.floor(performance.now() / 110) % 2 === 0;
  }
  engine.camera.updateMatrixWorld();

  _camDelta.copy(engine.camera.position).sub(aircraft.pos);
  if (_camDelta.lengthSq() > 45 * 45) {
    vfx.reset();
  } else {
    const hardTurn = Math.abs(aircraft.bank) > 0.4;
    vfx.update(dt, engine.camera, aircraft.boosting && localAlive, hardTurn && localAlive);
  }
  vfx.updateSmoke(dt, aircraft.pos, localAlive && localHp < 35);

  for (const drone of drones) drone.update(dt);
  const renderTime = peer.hostTime - 100;
  for (const remote of remotes.values()) remote.update(renderTime, dt);

  combatTargets.length = 0;
  for (const drone of drones) combatTargets.push(drone);
  for (const remote of remotes.values()) {
    if (!remote.alive) continue;
    if (mode === 'tdm' && localTeam && remote.team === localTeam) continue;
    combatTargets.push(remote);
  }

  aircraft.getForward(_forward);
  const lead = hud.computeLead(aircraft.pos, _forward, WEAPON.MUZZLE_VELOCITY, combatTargets, engine.camera);
  hud.updateLead(lead);

  // Nameplates for the target being engaged, plus enemies hit in the last 1.5s.
  enemyLabelCount = 0;
  let leadLabelled = false;
  if (lead.target) {
    for (const drone of drones) {
      if (drone.id !== lead.target.id || !drone.alive) continue;
      addEnemyLabel(drone.pos, drone.name, true);
      leadLabelled = true;
      break;
    }
    if (!leadLabelled) {
      const remote = remotes.get(lead.target.id);
      if (remote?.alive) addEnemyLabel(remote.pos, remote.name, false);
    }
  }
  for (const recent of recentLabels) {
    if (!recent.active) continue;
    if (recent.until < now) {
      recent.active = false;
      continue;
    }
    if (lead.target?.id === recent.id) continue;
    addEnemyLabel(recent.pos, recent.name, recent.isBot);
  }
  hud.updateEnemyLabels(enemyLabels, enemyLabelCount, engine.camera);

  fireCooldown -= dt;
  if (localAlive && snapshot.fire && fireCooldown <= 0) {
    fireCooldown += 1 / WEAPON.FIRE_RATE_HZ;
    _right.set(1, 0, 0).applyQuaternion(aircraft.quat);
    _up.set(0, 1, 0).applyQuaternion(aircraft.quat);
    const spread = THREE.MathUtils.degToRad(WEAPON.SPREAD_DEG);
    _spread.copy(_right).multiplyScalar((Math.random() * 2 - 1) * spread)
      .addScaledVector(_up, (Math.random() * 2 - 1) * spread);
    _shotDir.copy(_forward).add(_spread).normalize();

    if (lead.magnet > 0 && lead.intercept) {
      _interceptDir.subVectors(lead.intercept, aircraft.pos).normalize();
      _shotDir.lerp(_interceptDir, lead.magnet * 0.35).normalize();
    }

    aircraft.getMuzzlePosition(muzzleIndex, _muzzle);
    const muzzleAnchor = aircraft.muzzles[muzzleIndex];
    muzzleIndex ^= 1;
    projectiles.fire(_muzzle, _shotDir);
    vfx.flashMuzzle(muzzleAnchor, _shotDir);
    sound.shoot();
    vfx.addShake(0.02);
  }
  if (localAlive && snapshot.fire) vfx.sustainShake(0.12);
  if (!snapshot.fire) fireCooldown = 0;

  const hits = projectiles.update(dt, combatTargets);
  for (const hit of hits) {
    hud.showHitmarker();
    sound.hit();
    vfx.spawnSparks(hit.point, 0xffd27a, 12);
    if (hit.target instanceof TargetDrone) {
      recordHitLabel(hit.target.id, hit.target.pos, hit.target.name, true);
    } else if (hit.target instanceof RemoteAircraft) {
      recordHitLabel(hit.target.id, hit.target.pos, hit.target.name, false);
    }
    if (hit.target instanceof RemoteAircraft) {
      peer.sendHitClaim(hit.target.id);
    } else if (hit.killed) {
      sound.explosion();
      vfx.spawnExplosion(hit.point, PILOT_COLORS[3], 10);
      const bot = hit.target instanceof TargetDrone ? hit.target : null;
      const botName = bot?.name ?? 'UNKNOWN BOT';
      hud.addKill(name, botName, localTeam, true, true);
      hud.showKillBanner('ENEMY DOWN', `+${XP_PER_BOT_KILL} XP`);
      hud.awardKill(true);
    }
  }

  netAccumulator += dt;
  if (netAccumulator >= 0.05 && localId) {
    netAccumulator = 0;
    peer.sendPlayerUpdate(
      snapshot,
      { x: aircraft.pos.x, y: aircraft.pos.y, z: aircraft.pos.z },
      { x: aircraft.quat.x, y: aircraft.quat.y, z: aircraft.quat.z, w: aircraft.quat.w },
      { x: aircraft.velocity.x, y: aircraft.velocity.y, z: aircraft.velocity.z },
      aircraft.speed,
      profiles.currentLevel(),
    );
  }

  mapBlipCount = 0;
  for (const remote of remotes.values()) {
    if (!remote.alive) continue;
    addMapBlip(remote.pos.x, remote.pos.z, remote.colorIndex, 'player', remote.team, isOutOfBounds(remote.pos));
  }
  for (const drone of drones) {
    if (!drone.alive) continue;
    addMapBlip(drone.pos.x, drone.pos.z, 0, 'drone', undefined, isOutOfBounds(drone.pos));
  }
  aircraft.getForward(_mapFwd);
  hud.updateMinimap(
    { x: aircraft.pos.x, z: aircraft.pos.z, heading: Math.atan2(_mapFwd.x, -_mapFwd.z) },
    mapBlips,
    mapBlipCount,
    outside,
  );
  hud.updateVitals(localHp, localAlive);

  _aimPoint.copy(aircraft.pos).addScaledVector(_forward, 400).project(engine.camera);
  hud.update(
    snapshot.cursorX,
    snapshot.cursorY,
    { x: _aimPoint.x, y: _aimPoint.y, visible: _aimPoint.z < 1 },
    aircraft.speed,
    aircraft.throttle,
    aircraft.boostFuel,
  );
  hud.tick(dt);
  hud.updateMatch(matchRemainingMs, latestPlayers, localId);
  hud.updateThreats(remotes.values(), engine.camera);
  if (matchEnded) hud.updatePodiumCountdown(podiumEndAt - Date.now());
  const soundActive = gameStarted && localAlive && !matchEnded;
  sound.update(soundActive, aircraft.speed, aircraft.throttle, aircraft.boosting && localAlive);

  _camSaved.copy(engine.camera.position);
  _camQuatSaved.copy(engine.camera.quaternion);
  vfx.sampleShake(_shake, dt);
  // Mostly rotational jitter: the whole view shakes, not just the plane.
  engine.camera.position.addScaledVector(_shake, 0.12);
  _shakeEuler.set(_shake.y * 0.008, _shake.x * 0.008, _shake.z * 0.004);
  _shakeQuat.setFromEuler(_shakeEuler);
  engine.camera.quaternion.multiply(_shakeQuat);
  engine.render();
  engine.camera.position.copy(_camSaved);
  engine.camera.quaternion.copy(_camQuatSaved);
});
