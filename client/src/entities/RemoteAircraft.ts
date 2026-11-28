import * as THREE from 'three';
import { MATCH, PILOT_COLORS, WEAPON, type EntityState, type Team } from '@ace-brawl/shared';
import { buildPlaneMesh, type PlaneVisual } from '../graphics/PlaneMeshBuilder';
import type { VFXManager } from '../graphics/VFXManager';
import type { DamageableTarget } from './ProjectilePool';

const BUFFER_SIZE = 12;
const INTERPOLATION_DELAY_MS = 100;
const MAX_EXTRAPOLATION_S = 0.15;
const TRACER_COUNT = 6;

interface Snapshot {
  t: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  vel: THREE.Vector3;
  valid: boolean;
}

const _localFwd = new THREE.Vector3(0, 0, -1);
const _muzzleLocal = new THREE.Vector3();
const _direction = new THREE.Vector3();
const _flashColor = new THREE.Color(0xffffff);
const _axisZ = new THREE.Vector3(0, 0, 1);

/** Interpolated representation of a remote player. */
export class RemoteAircraft implements DamageableTarget {
  readonly id: string;
  readonly pos = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly group: THREE.Group;
  readonly wingtips: [THREE.Object3D, THREE.Object3D];
  radius = 4;
  alive = true;
  hp: number = MATCH.MAX_HP;
  firing = false;
  boosting = false;
  speed = 0;
  name = '';
  colorIndex = 0;
  team?: Team;

  private readonly visual: PlaneVisual;
  private readonly vfx: VFXManager;
  private readonly buffer: Snapshot[] = [];
  private readonly originalEmissive: THREE.Color[] = [];
  private readonly tracerGeometry: THREE.BufferGeometry;
  private readonly tracerMaterial: THREE.Material;
  private readonly tracers: { mesh: THREE.Mesh; age: number }[] = [];
  private bufferHead = 0;
  private fireAccumulator = 0;
  private muzzleIndex = 0;
  private flash = 0;
  private lastAlive = true;

  constructor(scene: THREE.Scene, vfx: VFXManager, initial: EntityState) {
    this.id = initial.id;
    this.vfx = vfx;
    this.colorIndex = initial.colorIndex;
    this.team = initial.team;
    this.name = initial.name;
    this.visual = buildPlaneMesh(PILOT_COLORS[initial.colorIndex % PILOT_COLORS.length]);
    this.group = this.visual.group;
    this.wingtips = this.visual.wingtips;
    scene.add(this.group);

    for (const material of this.visual.bodyMaterials) this.originalEmissive.push(material.emissive.clone());
    for (let i = 0; i < BUFFER_SIZE; i++) {
      this.buffer.push({ t: 0, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), valid: false });
    }

    this.tracerGeometry = new THREE.BoxGeometry(0.09, 0.09, 3);
    this.tracerMaterial = new THREE.MeshBasicMaterial({
      color: 0xffe6a0,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < TRACER_COUNT; i++) {
      const mesh = new THREE.Mesh(this.tracerGeometry, this.tracerMaterial);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ mesh, age: 0 });
    }

    vfx.addTrail(this.wingtips[0]);
    vfx.addTrail(this.wingtips[1]);
    this.applyState(initial, Date.now());
  }

  applyState(state: EntityState, serverTime: number): void {
    if (state.id !== this.id) return;
    this.name = state.name;
    this.team = state.team;
    this.hp = state.hp;
    this.speed = state.speed;
    this.firing = state.firing;
    this.boosting = state.boosting;
    this.alive = state.alive;

    if (this.alive !== this.lastAlive) {
      if (this.alive) {
        this.group.visible = true;
        this.vfx.resetTrail(this.wingtips[0]);
        this.vfx.resetTrail(this.wingtips[1]);
      } else {
        this.group.visible = false;
        this.clearTracers();
      }
      this.lastAlive = this.alive;
    }
    if (!this.alive) return;

    const slot = this.buffer[this.bufferHead];
    this.bufferHead = (this.bufferHead + 1) % BUFFER_SIZE;
    slot.t = serverTime;
    slot.valid = true;
    slot.pos.set(state.pos.x, state.pos.y, state.pos.z);
    slot.quat.set(state.quat.x, state.quat.y, state.quat.z, state.quat.w);
    slot.vel.set(state.vel.x, state.vel.y, state.vel.z);
  }

  /** renderTime is expressed on the server clock: serverTime - 100ms. */
  update(renderTime: number, dt: number): void {
    if (!this.alive) return;

    let before = -1;
    let after = -1;
    for (let i = 0; i < BUFFER_SIZE; i++) {
      const slot = this.buffer[i];
      if (!slot.valid) continue;
      if (slot.t <= renderTime && (before < 0 || slot.t > this.buffer[before].t)) before = i;
      if (slot.t > renderTime && (after < 0 || slot.t < this.buffer[after].t)) after = i;
    }

    if (before < 0 && after < 0) return;
    if (before < 0) {
      // Buffer still filling: use the earliest known snapshot.
      const first = this.buffer[after];
      this.pos.copy(first.pos);
      this.group.quaternion.copy(first.quat);
      this.velocity.copy(first.vel);
    } else {
      const a = this.buffer[before];
      this.velocity.copy(a.vel);
      if (after >= 0) {
        const b = this.buffer[after];
        const span = b.t - a.t;
        const alpha = span > 0 ? THREE.MathUtils.clamp((renderTime - a.t) / span, 0, 1) : 1;
        this.pos.lerpVectors(a.pos, b.pos, alpha);
        this.group.quaternion.copy(a.quat).slerp(b.quat, alpha);
      } else {
        // No newer packet: extrapolate briefly along last known velocity.
        const excess = Math.min((renderTime - a.t) / 1000, MAX_EXTRAPOLATION_S);
        this.pos.copy(a.pos).addScaledVector(a.vel, excess);
        this.group.quaternion.copy(a.quat);
      }
    }

    this.group.position.copy(this.pos);
    this.visual.propeller.rotation.z += (9 + this.speed * 0.11) * dt;

    if (this.flash > 0) {
      this.flash -= dt;
      if (this.flash <= 0) this.restoreEmissive();
    }

    this.updateTracers(dt);
  }

  private updateTracers(dt: number): void {
    if (this.firing) {
      this.fireAccumulator += dt;
      const interval = 1 / WEAPON.FIRE_RATE_HZ;
      while (this.fireAccumulator >= interval) {
        this.fireAccumulator -= interval;
        this.spawnTracer();
      }
    } else {
      this.fireAccumulator = 0;
    }

    for (const tracer of this.tracers) {
      if (tracer.age <= 0) continue;
      tracer.age -= dt;
      if (tracer.age <= 0) {
        tracer.mesh.visible = false;
        continue;
      }
      tracer.mesh.position.addScaledVector(_direction.set(0, 0, 1).applyQuaternion(tracer.mesh.quaternion), WEAPON.MUZZLE_VELOCITY * dt);
    }
  }

  private spawnTracer(): void {
    let slot = this.tracers.find((tracer) => tracer.age <= 0);
    if (!slot) return;
    _muzzleLocal.set(this.muzzleIndex === 0 ? 1.7 : -1.7, -0.05, -1);
    this.muzzleIndex ^= 1;
    slot.mesh.position.copy(_muzzleLocal).applyQuaternion(this.group.quaternion).add(this.pos);
    _direction.copy(_localFwd).applyQuaternion(this.group.quaternion);
    slot.mesh.quaternion.setFromUnitVectors(_axisZ, _direction);
    slot.mesh.visible = true;
    slot.age = 0.4;
  }

  private clearTracers(): void {
    for (const tracer of this.tracers) {
      tracer.age = 0;
      tracer.mesh.visible = false;
    }
  }

  /** Local hit feedback only; HP is always decided by the server. */
  applyHit(_damage: number, _point: THREE.Vector3): boolean {
    if (!this.alive) return false;
    this.flash = 0.05;
    for (const material of this.visual.bodyMaterials) {
      material.emissive.copy(_flashColor);
      material.emissiveIntensity = 1.5;
    }
    return false;
  }

  private restoreEmissive(): void {
    for (let i = 0; i < this.visual.bodyMaterials.length; i++) {
      this.visual.bodyMaterials[i].emissive.copy(this.originalEmissive[i]);
      this.visual.bodyMaterials[i].emissiveIntensity = 1;
    }
  }

  dispose(): void {
    this.clearTracers();
    this.vfx.removeTrail(this.wingtips[0]);
    this.vfx.removeTrail(this.wingtips[1]);
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    this.group.removeFromParent();
    for (const material of this.visual.bodyMaterials) material.dispose();
    this.tracerGeometry.dispose();
    this.tracerMaterial.dispose();
  }
}
