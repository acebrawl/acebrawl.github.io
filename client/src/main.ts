import * as THREE from 'three';
import { CAMERA, MATCH, PILOT_COLORS, WEAPON, type EntityState } from '@ace-brawl/shared';
import { Engine } from './core/Engine';
import { InputManager } from './core/InputManager';
import { SoundSynth } from './core/SoundSynth';
import { Aircraft } from './entities/Aircraft';
import { ProjectilePool, type DamageableTarget } from './entities/ProjectilePool';
import { RemoteAircraft } from './entities/RemoteAircraft';
import { TargetDrone } from './entities/TargetDrone';
import { WorldBuilder } from './graphics/WorldBuilder';
import { VFXManager } from './graphics/VFXManager';
import { PeerNetwork } from './network/PeerNetwork';
import { HUDManager } from './ui/HUDManager';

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
const hud = new HUDManager(hudRoot);
const remotes = new Map<string, RemoteAircraft>();
const combatTargets: DamageableTarget[] = [];

let name = `Pilot${Math.floor(1000 + Math.random() * 9000)}`;
let localId = '';
let localColor = 1;
let localHp: number = MATCH.MAX_HP;
let localAlive = true;
let gameStarted = false;
let orbitTime = 0;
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
  localAlive = true;
  aircraft.respawn();
  vfx.reset();
  hud.showTitle(createRoom, joinRoom, browseLobby, code);
}

function beginMatch(): void {
  gameStarted = true;
  snapCamera();
}

async function createRoom(pilotName: string): Promise<void> {
  name = pilotName;
  beginMatch();
  const code = await peer.create(name);
  hud.setRoomCode(code);
  history.replaceState(null, '', `${location.pathname}?room=${encodeURIComponent(code)}`);
}

async function joinRoom(pilotName: string, code: string): Promise<void> {
  name = pilotName;
  beginMatch();
  hud.setRoomCode(code.trim());
  await peer.joinCode(code, name);
}

const peer = new PeerNetwork({
  onWelcome(id, colorIndex, _isHost, code) {
    localId = id;
    localColor = colorIndex;
    aircraft.setColor(PILOT_COLORS[colorIndex % PILOT_COLORS.length]);
    hud.setRoomCode(code);
  },
  onWorldState(players, hostTime, remainingMs) {
    matchRemainingMs = remainingMs;
    latestPlayers = players;
    const seen = new Set<string>();
    for (const state of players) {
      seen.add(state.id);
      if (state.id === localId) {
        localHp = state.hp;
        if (localAlive && !state.alive) {
          localAlive = false;
          aircraft.kill();
          vfx.spawnExplosion(aircraft.pos, PILOT_COLORS[localColor % PILOT_COLORS.length], 10);
          vfx.reset();
          sound.explosion();
        } else if (!localAlive && state.alive) {
          localAlive = true;
          aircraft.respawn();
          vfx.reset();
          snapCamera();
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
    if (!victim) return;
    vfx.spawnExplosion(victim.pos, PILOT_COLORS[victim.colorIndex % PILOT_COLORS.length], 9);
    sound.explosion();
    victim.group.visible = false;
    const killer = remotes.get(killerId ?? '');
    hud.addKill(killerName ?? killer?.name ?? 'Unknown', victimName);
  },
  onMatchEnd(standings) {
    matchEnded = true;
    podiumEndAt = Date.now() + MATCH.PODIUM_MS;
    hud.showPodium(standings, MATCH.PODIUM_MS);
    sound.explosion();
  },
  onMatchStart() {
    matchEnded = false;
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
  })));
}

function browseLobby(): void {
  void peer.initLobby().catch((error: unknown) => console.error('[Ace Brawl] Lobby error:', error));
  refreshLobby();
}

const urlCode = new URLSearchParams(location.search).get('room') ?? '';
hud.showTitle(createRoom, joinRoom, browseLobby, urlCode);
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
    aircraft.updateCamera(engine.camera, dt);
    if (aircraft.respawned) {
      aircraft.respawned = false;
      vfx.reset();
    }
  }
  engine.camera.updateMatrixWorld();

  _camDelta.copy(engine.camera.position).sub(aircraft.pos);
  if (_camDelta.lengthSq() > 45 * 45) {
    vfx.reset();
  } else {
    vfx.update(dt, engine.camera, aircraft.boosting && localAlive);
  }

  for (const drone of drones) drone.update(dt);
  const renderTime = peer.hostTime - 100;
  for (const remote of remotes.values()) remote.update(renderTime, dt);

  combatTargets.length = 0;
  for (const drone of drones) combatTargets.push(drone);
  for (const remote of remotes.values()) if (remote.alive) combatTargets.push(remote);

  aircraft.getForward(_forward);
  const lead = hud.computeLead(aircraft.pos, _forward, WEAPON.MUZZLE_VELOCITY, combatTargets, engine.camera);
  hud.updateLead(lead);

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
    muzzleIndex ^= 1;
    projectiles.fire(_muzzle, _shotDir);
    vfx.flashMuzzle(_muzzle, _shotDir);
    sound.shoot();
  }
  if (!snapshot.fire) fireCooldown = 0;

  const hits = projectiles.update(dt, combatTargets);
  for (const hit of hits) {
    hud.showHitmarker();
    sound.hit();
    vfx.spawnSparks(hit.point, 0xffd27a, 12);
    if (hit.target instanceof RemoteAircraft) {
      peer.sendHitClaim(hit.target.id);
    } else if (hit.killed) {
      sound.explosion();
      vfx.spawnExplosion(hit.point, PILOT_COLORS[3], 10);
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
    );
  }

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
  sound.update(aircraft.speed, aircraft.throttle, aircraft.boosting && localAlive);

  _camSaved.copy(engine.camera.position);
  vfx.sampleShake(_shake, dt);
  engine.camera.position.add(_shake);
  engine.render();
  engine.camera.position.copy(_camSaved);
});
