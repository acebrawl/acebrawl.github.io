import * as THREE from 'three';
import { PALETTE } from './palette';

const MAX_POINTS = 72;
const BASE_WIDTH = 0.12;
const BOOST_WIDTH = 0.5;

const SPARK_COUNT = 180;
const EXPLOSION_COUNT = 6;
const EXPLOSION_PARTS = 6;

interface Trail {
  anchor: THREE.Object3D;
  mesh: THREE.Mesh;
  positions: Float32Array;
  colors: Float32Array;
  history: Float32Array;
  count: number;
  head: number;
}

interface Explosion {
  group: THREE.Group;
  materials: THREE.MeshBasicMaterial[];
  age: number;
  duration: number;
  radius: number;
  active: boolean;
}

interface Flash {
  mesh: THREE.Mesh;
  age: number;
}

// Hot-loop scratch objects. Never allocate inside update().
const _worldPos = new THREE.Vector3();
const _viewPos = new THREE.Vector3();
const _right = new THREE.Vector3();
const _color = new THREE.Color();
const _baseColor = new THREE.Color();
const _sparkColor = new THREE.Color();
const _flashAxis = new THREE.Vector3(0, 0, 1);

/**
 * Additive wingtip ribbons plus pooled sparks, explosions, muzzle flashes
 * and camera shake feedback.
 */
export class VFXManager {
  private readonly trails: Trail[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly scene: THREE.Scene;

  private readonly sparkPositions = new Float32Array(SPARK_COUNT * 3);
  private readonly sparkColors = new Float32Array(SPARK_COUNT * 3);
  private readonly sparkVelocities = new Float32Array(SPARK_COUNT * 3);
  private readonly sparkLife = new Float32Array(SPARK_COUNT);
  private readonly sparkMaxLife = new Float32Array(SPARK_COUNT);
  private sparkCursor = 0;
  private readonly sparkGeometry: THREE.BufferGeometry;
  private readonly sparkMaterial: THREE.PointsMaterial;
  private readonly sparks: THREE.Points;

  private readonly explosions: Explosion[] = [];
  private readonly explosionGeometry: THREE.BufferGeometry;
  private explosionCursor = 0;

  private readonly flashes: Flash[] = [];
  private readonly flashGeometry: THREE.BufferGeometry;
  private flashCursor = 0;

  private shake = 0;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, wingtips: [THREE.Object3D, THREE.Object3D]) {
    this.scene = scene;
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    for (const anchor of wingtips) this.trails.push(this.createTrail(anchor));

    // --- Sparks ---
    this.sparkGeometry = new THREE.BufferGeometry();
    this.sparkGeometry.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeometry.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    this.sparkMaterial = new THREE.PointsMaterial({
      size: 2.4,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.geometries.push(this.sparkGeometry);
    this.materials.push(this.sparkMaterial);
    this.sparks = new THREE.Points(this.sparkGeometry, this.sparkMaterial);
    this.sparks.frustumCulled = false;
    scene.add(this.sparks);
    for (let i = 0; i < SPARK_COUNT; i++) this.sparkPositions[i * 3 + 1] = -100000;

    // --- Explosions ---
    this.explosionGeometry = new THREE.IcosahedronGeometry(1, 0);
    this.geometries.push(this.explosionGeometry);
    for (let i = 0; i < EXPLOSION_COUNT; i++) {
      const group = new THREE.Group();
      const materials: THREE.MeshBasicMaterial[] = [];
      for (let p = 0; p < EXPLOSION_PARTS; p++) {
        const material = new THREE.MeshBasicMaterial({ color: PALETTE.sun, transparent: true, opacity: 0, depthWrite: false });
        const mesh = new THREE.Mesh(this.explosionGeometry, material);
        const a = (p / EXPLOSION_PARTS) * Math.PI * 2;
        mesh.position.set(Math.cos(a) * 0.5, Math.sin(a * 1.7) * 0.5, Math.sin(a) * 0.5);
        group.add(mesh);
        materials.push(material);
        this.materials.push(material);
      }
      group.visible = false;
      scene.add(group);
      this.explosions.push({ group, materials, age: 0, duration: 0.6, radius: 8, active: false });
    }

    // --- Muzzle flashes ---
    this.flashGeometry = new THREE.ConeGeometry(0.4, 1.6, 5);
    this.geometries.push(this.flashGeometry);
    for (let i = 0; i < 2; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffe08a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.materials.push(material);
      const mesh = new THREE.Mesh(this.flashGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.flashes.push({ mesh, age: 0 });
    }
  }

  private createTrail(anchor: THREE.Object3D): Trail {
    const positions = new Float32Array(MAX_POINTS * 2 * 3);
    const colors = new Float32Array(MAX_POINTS * 2 * 3);
    const indices = new Uint16Array((MAX_POINTS - 1) * 6);
    for (let j = 0; j < MAX_POINTS - 1; j++) {
      const a = j * 2;
      const o = j * 6;
      indices[o] = a;
      indices[o + 1] = a + 1;
      indices[o + 2] = a + 2;
      indices[o + 3] = a + 1;
      indices[o + 4] = a + 3;
      indices[o + 5] = a + 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.setDrawRange(0, 0);
    this.geometries.push(geometry);

    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    this.materials.push(material);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    return {
      anchor,
      mesh,
      positions,
      colors,
      history: new Float32Array(MAX_POINTS * 3),
      count: 0,
      head: 0,
    };
  }

  update(dt: number, camera: THREE.PerspectiveCamera, boosting: boolean): void {
    this.updateTrails(camera, boosting);
    this.updateSparks(dt);
    this.updateExplosions(dt);
    this.updateFlashes(dt);
  }

  private updateTrails(camera: THREE.PerspectiveCamera, boosting: boolean): void {
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _baseColor.setHex(boosting ? PALETTE.trailBoost : PALETTE.trail);
    const width = boosting ? BOOST_WIDTH : BASE_WIDTH;

    for (const trail of this.trails) {
      trail.anchor.getWorldPosition(_worldPos);
      const h = trail.head * 3;
      trail.history[h] = _worldPos.x;
      trail.history[h + 1] = _worldPos.y;
      trail.history[h + 2] = _worldPos.z;
      trail.head = (trail.head + 1) % MAX_POINTS;
      if (trail.count < MAX_POINTS) trail.count++;

      const n = trail.count;
      for (let j = 0; j < n; j++) {
        const idx = ((trail.head - n + j + MAX_POINTS) % MAX_POINTS) * 3;
        const px = trail.history[idx];
        const py = trail.history[idx + 1];
        const pz = trail.history[idx + 2];
        const t = (j + 1) / n;
        // Collapse samples that have passed behind the camera; otherwise the
        // GPU clips the strip at the near plane and smears it across the view.
        _viewPos.set(px, py, pz).applyMatrix4(camera.matrixWorldInverse);
        const w = _viewPos.z < -camera.near * 1.5 ? width * Math.pow(t, 2.5) : 0;

        const v = j * 6;
        trail.positions[v] = px - _right.x * w;
        trail.positions[v + 1] = py - _right.y * w;
        trail.positions[v + 2] = pz - _right.z * w;
        trail.positions[v + 3] = px + _right.x * w;
        trail.positions[v + 4] = py + _right.y * w;
        trail.positions[v + 5] = pz + _right.z * w;

        _color.copy(_baseColor).multiplyScalar(t * t * t);
        for (let k = 0; k < 2; k++) {
          const c = v + k * 3;
          trail.colors[c] = _color.r;
          trail.colors[c + 1] = _color.g;
          trail.colors[c + 2] = _color.b;
        }
      }

      (trail.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (trail.mesh.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      trail.mesh.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
    }
  }

  private updateSparks(dt: number): void {
    for (let i = 0; i < SPARK_COUNT; i++) {
      if (this.sparkLife[i] <= 0) continue;
      const v = i * 3;
      this.sparkLife[i] -= dt;
      if (this.sparkLife[i] <= 0) {
        this.sparkPositions[v + 1] = -100000;
        this.sparkColors[v] = this.sparkColors[v + 1] = this.sparkColors[v + 2] = 0;
        continue;
      }
      this.sparkVelocities[v + 1] -= 11 * dt;
      this.sparkPositions[v] += this.sparkVelocities[v] * dt;
      this.sparkPositions[v + 1] += this.sparkVelocities[v + 1] * dt;
      this.sparkPositions[v + 2] += this.sparkVelocities[v + 2] * dt;
      const f = this.sparkLife[i] / this.sparkMaxLife[i];
      this.sparkColors[v] *= 0.94 + 0.06 * f;
      this.sparkColors[v + 1] *= 0.9 + 0.1 * f;
      this.sparkColors[v + 2] *= 0.86 + 0.14 * f;
    }
    (this.sparkGeometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.sparkGeometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateExplosions(dt: number): void {
    for (const explosion of this.explosions) {
      if (!explosion.active) continue;
      explosion.age += dt;
      const t = explosion.age / explosion.duration;
      if (t >= 1) {
        explosion.active = false;
        explosion.group.visible = false;
        continue;
      }
      const scale = explosion.radius * (0.18 + t * 0.95);
      explosion.group.scale.setScalar(scale);
      const opacity = (1 - t) * (1 - t);
      for (const material of explosion.materials) material.opacity = opacity;
      explosion.group.rotation.y += dt * 1.5;
    }
  }

  private updateFlashes(dt: number): void {
    for (const flash of this.flashes) {
      if (!flash.mesh.visible) continue;
      flash.age -= dt;
      if (flash.age <= 0) {
        flash.mesh.visible = false;
        continue;
      }
      const material = flash.mesh.material as THREE.MeshBasicMaterial;
      material.opacity = Math.max(0, flash.age / 0.07) * 0.9;
      flash.mesh.scale.setScalar(1 + (1 - flash.age / 0.07) * 1.6);
    }
  }

  spawnSparks(pos: THREE.Vector3, colorHex: number, count = 12): void {
    _sparkColor.setHex(colorHex);
    for (let k = 0; k < count; k++) {
      const i = this.sparkCursor;
      this.sparkCursor = (this.sparkCursor + 1) % SPARK_COUNT;
      const v = i * 3;
      this.sparkPositions[v] = pos.x;
      this.sparkPositions[v + 1] = pos.y;
      this.sparkPositions[v + 2] = pos.z;
      const speed = 8 + Math.random() * 26;
      this.sparkVelocities[v] = (Math.random() * 2 - 1) * speed;
      this.sparkVelocities[v + 1] = (Math.random() * 2 - 1) * speed;
      this.sparkVelocities[v + 2] = (Math.random() * 2 - 1) * speed;
      const life = 0.25 + Math.random() * 0.4;
      this.sparkLife[i] = life;
      this.sparkMaxLife[i] = life;
      this.sparkColors[v] = _sparkColor.r;
      this.sparkColors[v + 1] = _sparkColor.g;
      this.sparkColors[v + 2] = _sparkColor.b;
    }
  }

  spawnExplosion(pos: THREE.Vector3, colorHex: number, radius = 9): void {
    const explosion = this.explosions[this.explosionCursor];
    this.explosionCursor = (this.explosionCursor + 1) % EXPLOSION_COUNT;
    explosion.age = 0;
    explosion.radius = radius;
    explosion.active = true;
    explosion.group.visible = true;
    explosion.group.position.copy(pos);
    explosion.group.scale.setScalar(radius * 0.18);
    for (const material of explosion.materials) {
      material.color.setHex(colorHex);
      material.opacity = 1;
    }
    this.addShake(0.9);
  }

  flashMuzzle(pos: THREE.Vector3, direction: THREE.Vector3): void {
    const flash = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    flash.age = 0.07;
    flash.mesh.visible = true;
    flash.mesh.position.copy(pos);
    flash.mesh.quaternion.setFromUnitVectors(_flashAxis, direction);
    flash.mesh.scale.setScalar(1);
    (flash.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9;
  }

  addShake(amount: number): void {
    this.shake = Math.min(2.2, this.shake + amount);
  }

  /** Returns a decaying random offset; caller must restore camera position. */
  sampleShake(out: THREE.Vector3, dt: number): void {
    if (this.shake <= 0) {
      out.set(0, 0, 0);
      return;
    }
    out.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).multiplyScalar(this.shake);
    this.shake = Math.max(0, this.shake - dt * 3.5);
  }

  /** Registers a trail for a dynamically created remote aircraft. */
  addTrail(anchor: THREE.Object3D): void {
    if (this.trails.some((trail) => trail.anchor === anchor)) return;
    this.trails.push(this.createTrail(anchor));
  }

  /** Removes a trail immediately when a remote player disconnects. */
  removeTrail(anchor: THREE.Object3D): void {
    const index = this.trails.findIndex((trail) => trail.anchor === anchor);
    if (index < 0) return;
    const trail = this.trails[index];
    trail.mesh.geometry.dispose();
    (trail.mesh.material as THREE.Material).dispose();
    trail.mesh.removeFromParent();
    this.trails.splice(index, 1);
  }

  resetTrail(anchor: THREE.Object3D): void {
    const trail = this.trails.find((t) => t.anchor === anchor);
    if (!trail) return;
    trail.count = 0;
    trail.head = 0;
    trail.mesh.geometry.setDrawRange(0, 0);
  }

  /** Clears trails after a respawn so ribbons do not stretch across the map. */
  reset(): void {
    for (const trail of this.trails) {
      trail.count = 0;
      trail.head = 0;
      trail.mesh.geometry.setDrawRange(0, 0);
    }
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
