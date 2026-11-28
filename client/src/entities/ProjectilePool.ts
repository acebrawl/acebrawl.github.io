import * as THREE from 'three';
import { WEAPON, WORLD } from '@ace-brawl/shared';

export interface DamageableTarget {
  id: string;
  pos: THREE.Vector3;
  velocity: THREE.Vector3;
  radius: number;
  alive: boolean;
  /** Returns true when this hit destroyed the target. */
  applyHit(damage: number, point: THREE.Vector3): boolean;
}

export interface HitEvent {
  target: DamageableTarget;
  point: THREE.Vector3;
  killed: boolean;
}

const _segment = new THREE.Vector3();
const _fromCenter = new THREE.Vector3();
const _axisZ = new THREE.Vector3(0, 0, 1);
const _directionScratch = new THREE.Vector3();
const _pointScratch: THREE.Vector3[] = [];

function sweptSphereHit(p0: THREE.Vector3, p1: THREE.Vector3, center: THREE.Vector3, radius: number): number {
  _segment.subVectors(p1, p0);
  _fromCenter.subVectors(p0, center);
  const a = _segment.lengthSq();
  if (a < 1e-9) return _fromCenter.lengthSq() <= radius * radius ? 0 : -1;
  const b = 2 * _fromCenter.dot(_segment);
  const c = _fromCenter.lengthSq() - radius * radius;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

/** Fixed-size pool of glowing tracers with continuous swept collision. */
export class ProjectilePool {
  private readonly meshes: THREE.Mesh[] = [];
  private readonly positions: THREE.Vector3[] = [];
  private readonly previous: THREE.Vector3[] = [];
  private readonly velocities: THREE.Vector3[] = [];
  private readonly life: Float32Array = new Float32Array(WEAPON.PROJECTILE_POOL_SIZE);
  private readonly active: Uint8Array = new Uint8Array(WEAPON.PROJECTILE_POOL_SIZE);
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.Material;
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    this.geometry = new THREE.BoxGeometry(0.1, 0.1, 3.4);
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffe6a0,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (let i = 0; i < WEAPON.PROJECTILE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.meshes.push(mesh);
      this.positions.push(new THREE.Vector3());
      this.previous.push(new THREE.Vector3());
      this.velocities.push(new THREE.Vector3());
    }
    for (let i = 0; i < 8; i++) _pointScratch.push(new THREE.Vector3());
  }

  fire(origin: THREE.Vector3, direction: THREE.Vector3): void {
    for (let attempts = 0; attempts < WEAPON.PROJECTILE_POOL_SIZE; attempts++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % WEAPON.PROJECTILE_POOL_SIZE;
      if (this.active[i]) continue;

      this.active[i] = 1;
      this.life[i] = WEAPON.PROJECTILE_LIFETIME;
      this.positions[i].copy(origin);
      this.previous[i].copy(origin);
      this.velocities[i].copy(direction).normalize().multiplyScalar(WEAPON.MUZZLE_VELOCITY);
      _directionScratch.copy(this.velocities[i]).normalize();
      this.meshes[i].quaternion.setFromUnitVectors(_axisZ, _directionScratch);
      this.meshes[i].position.copy(origin);
      this.meshes[i].visible = true;
      return;
    }
  }

  update(dt: number, targets: readonly DamageableTarget[]): HitEvent[] {
    const hits: HitEvent[] = [];
    let scratch = 0;

    for (let i = 0; i < WEAPON.PROJECTILE_POOL_SIZE; i++) {
      if (!this.active[i]) continue;

      this.previous[i].copy(this.positions[i]);
      this.positions[i].addScaledVector(this.velocities[i], dt);
      this.life[i] -= dt;

      const p = this.positions[i];
      if (
        this.life[i] <= 0 ||
        Math.abs(p.x) > WORLD.HALF_X + 200 ||
        Math.abs(p.z) > WORLD.HALF_Z + 200 ||
        p.y < WORLD.WATER_Y - 50 ||
        p.y > WORLD.CEILING_Y + 200
      ) {
        this.deactivate(i);
        continue;
      }

      let bestT = Infinity;
      let bestTarget: DamageableTarget | null = null;
      for (const target of targets) {
        if (!target.alive) continue;
        const t = sweptSphereHit(this.previous[i], p, target.pos, target.radius + 0.6);
        if (t >= 0 && t < bestT) {
          bestT = t;
          bestTarget = target;
        }
      }

      if (bestTarget) {
        const point = _pointScratch[scratch++ % _pointScratch.length];
        point.lerpVectors(this.previous[i], p, bestT);
        const killed = bestTarget.applyHit(WEAPON.DAMAGE, point);
        hits.push({ target: bestTarget, point, killed });
        this.deactivate(i);
        continue;
      }

      this.meshes[i].position.copy(p);
    }
    return hits;
  }

  private deactivate(index: number): void {
    this.active[index] = 0;
    this.meshes[index].visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
