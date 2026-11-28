import * as THREE from 'three';
import { MATCH, PILOT_COLORS } from '@ace-brawl/shared';
import { buildPlaneMesh, type PlaneVisual } from '../graphics/PlaneMeshBuilder';
import type { DamageableTarget } from './ProjectilePool';

const _localFwd = new THREE.Vector3(0, 0, -1);
const _dir = new THREE.Vector3();
const _look = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _mat = new THREE.Matrix4();
const _roll = new THREE.Quaternion();
const _rollAxis = new THREE.Vector3(0, 0, -1);
const _flashColor = new THREE.Color(0xffffff);

// Random-but-unique callsigns so every bot reads as its own pilot.
const BOT_NAMES = [
  'ROCKET', 'BOLT', 'COMET', 'NOVA', 'FALCON', 'TIGER',
  'STORM', 'HAWK', 'SPARROW', 'VIPER', 'ORBIT', 'BLAZE',
];

/** AI target flying a figure-eight near a floating island. */
export class TargetDrone implements DamageableTarget {
  readonly id: string;
  readonly name: string;
  readonly isBot = true;
  readonly pos = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly group: THREE.Group;
  radius = 3.4;
  alive = true;
  hp = MATCH.MAX_HP;

  private readonly visual: PlaneVisual;
  private readonly center = new THREE.Vector3();
  private readonly loopRadius: number;
  private readonly loopSpeed: number;
  private readonly originalEmissive: THREE.Color[] = [];
  private readonly previous = new THREE.Vector3();
  private t: number;
  private flash = 0;
  private respawnTimer = 0;

  constructor(scene: THREE.Scene, index: number) {
    this.id = `drone-${index}`;
    const nameOffset = Math.floor(Math.random() * BOT_NAMES.length);
    this.name = BOT_NAMES[(nameOffset + index) % BOT_NAMES.length];
    this.visual = buildPlaneMesh(PILOT_COLORS[(index + 2) % PILOT_COLORS.length]);
    this.group = this.visual.group;
    scene.add(this.group);

    const angle = (index / 8) * Math.PI * 2;
    const distance = 300 + (index % 2) * 260;
    this.center.set(Math.cos(angle) * distance, 110 + (index % 3) * 45, Math.sin(angle) * distance);
    this.loopRadius = 85 + (index % 3) * 28;
    this.loopSpeed = 0.42 + (index % 4) * 0.06;
    this.t = index * 0.83;

    for (const material of this.visual.bodyMaterials) {
      this.originalEmissive.push(material.emissive.clone());
    }
    this.place();
  }

  private pathAt(t: number, out: THREE.Vector3): void {
    out.set(
      this.center.x + this.loopRadius * Math.sin(t),
      this.center.y + Math.sin(t * 2) * 20,
      this.center.z + this.loopRadius * Math.sin(t) * Math.cos(t) * 1.7,
    );
  }

  private place(): void {
    this.pathAt(this.t, this.pos);
    this.pathAt(this.t + 0.016, _look);
    this.velocity.subVectors(_look, this.pos).normalize();
    this.previous.copy(this.pos);
    this.group.position.copy(this.pos);
    _mat.lookAt(this.pos, _look, _up);
    this.group.quaternion.setFromRotationMatrix(_mat);
  }

  update(dt: number): void {
    if (!this.alive) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) this.respawn();
      return;
    }

    this.previous.copy(this.pos);
    this.t += this.loopSpeed * dt;
    this.pathAt(this.t, this.pos);
    this.velocity.subVectors(this.pos, this.previous).divideScalar(Math.max(dt, 1e-5));
    this.group.position.copy(this.pos);

    _dir.copy(this.velocity).normalize();
    _mat.lookAt(this.pos, _look.copy(this.pos).add(_dir), _up);
    this.group.quaternion.setFromRotationMatrix(_mat);
    _roll.setFromAxisAngle(_rollAxis, Math.sin(this.t * 2) * 0.35);
    this.group.quaternion.multiply(_roll);

    this.visual.propeller.rotation.z += (10 + this.velocity.length() * 0.02) * dt;

    if (this.flash > 0) {
      this.flash -= dt;
      if (this.flash <= 0) this.restoreEmissive();
    }
  }

  applyHit(_damage: number, _point: THREE.Vector3): boolean {
    if (!this.alive) return false;
    this.hp -= _damage;
    this.flash = 0.05;
    for (const material of this.visual.bodyMaterials) {
      material.emissive.copy(_flashColor);
      material.emissiveIntensity = 1.5;
    }
    if (this.hp <= 0) {
      this.alive = false;
      this.group.visible = false;
      this.respawnTimer = 3;
      this.restoreEmissive();
      return true;
    }
    return false;
  }

  private restoreEmissive(): void {
    for (let i = 0; i < this.visual.bodyMaterials.length; i++) {
      this.visual.bodyMaterials[i].emissive.copy(this.originalEmissive[i]);
      this.visual.bodyMaterials[i].emissiveIntensity = 1;
    }
  }

  respawnForMatch(): void {
    this.respawn();
  }

  private respawn(): void {
    this.hp = MATCH.MAX_HP;
    this.alive = true;
    this.group.visible = true;
    this.place();
  }

  dispose(): void {
    this.group.removeFromParent();
  }
}
