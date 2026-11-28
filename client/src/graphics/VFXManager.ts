import * as THREE from 'three';
import { PALETTE } from './palette';

const MAX_POINTS = 72;
const BASE_WIDTH = 0.12;
const BOOST_WIDTH = 0.5;

const SPEED_LINE_COUNT = 48;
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
  fade: number;
  wasActive: boolean;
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
  group: THREE.Group;
  anchor: THREE.Object3D | null;
  outer: THREE.MeshBasicMaterial;
  inner: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
  spin: number;
}

interface Debris {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface MuzzleSmoke {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
}

// Hot-loop scratch objects. Never allocate inside update().
const _worldPos = new THREE.Vector3();
const _viewPos = new THREE.Vector3();
const _right = new THREE.Vector3();
const _color = new THREE.Color();
const _baseColor = new THREE.Color();
const _sparkColor = new THREE.Color();

/** Pointed starburst silhouette used for the cartoon muzzle flash. */
function createStarGeometry(points: number, outerRadius: number, innerRadius: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const radius = i % 2 === 0 ? outerRadius : innerRadius;
    const angle = (i / total) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * Additive wingtip ribbons plus pooled sparks, explosions, muzzle flashes
 * and camera shake feedback.
 */
export class VFXManager {
  private readonly trails: Trail[] = [];
  private readonly localAnchors: THREE.Object3D[];
  private readonly speedLineGroup = new THREE.Group();
  private readonly speedLines: THREE.LineSegments;
  private readonly speedLinePositions = new Float32Array(SPEED_LINE_COUNT * 2 * 3);
  private readonly speedLineColors = new Float32Array(SPEED_LINE_COUNT * 2 * 3);
  private readonly speedLineX = new Float32Array(SPEED_LINE_COUNT);
  private readonly speedLineY = new Float32Array(SPEED_LINE_COUNT);
  private readonly speedLineZ = new Float32Array(SPEED_LINE_COUNT);
  private readonly speedLineLength = new Float32Array(SPEED_LINE_COUNT);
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
  private readonly flashOuterGeometry: THREE.BufferGeometry;
  private readonly flashInnerGeometry: THREE.BufferGeometry;
  private readonly flashGlowGeometry: THREE.BufferGeometry;
  private flashCursor = 0;

  private readonly debris: Debris[] = [];
  private readonly debrisGeometry: THREE.BufferGeometry;
  private readonly smoke: SmokePuff[] = [];
  private readonly smokeGeometry: THREE.BufferGeometry;
  private smokeCursor = 0;
  private smokeEmitTimer = 0;
  private readonly muzzleSmoke: MuzzleSmoke[] = [];
  private readonly muzzleSmokeGeometry: THREE.BufferGeometry;
  private muzzleSmokeCursor = 0;

  private shake = 0;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, wingtips: [THREE.Object3D, THREE.Object3D]) {
    this.scene = scene;
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    this.localAnchors = [...wingtips];
    for (const anchor of wingtips) this.trails.push(this.createTrail(anchor));

    // --- Boost-only air-speed streaks, drawn in camera space. ---
    const speedGeometry = new THREE.BufferGeometry();
    speedGeometry.setAttribute('position', new THREE.BufferAttribute(this.speedLinePositions, 3));
    speedGeometry.setAttribute('color', new THREE.BufferAttribute(this.speedLineColors, 3));
    const speedMaterial = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.geometries.push(speedGeometry);
    this.materials.push(speedMaterial);
    this.speedLines = new THREE.LineSegments(speedGeometry, speedMaterial);
    this.speedLines.frustumCulled = false;
    this.speedLines.visible = false;
    this.speedLineGroup.add(this.speedLines);
    this.scene.add(this.speedLineGroup);
    for (let i = 0; i < SPEED_LINE_COUNT; i++) this.resetSpeedLine(i);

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

    // --- Cartoon muzzle flashes: layered star burst + soft additive glow. ---
    this.flashOuterGeometry = this.trackGeometry(createStarGeometry(8, 1.35, 0.5));
    this.flashInnerGeometry = this.trackGeometry(createStarGeometry(6, 0.8, 0.34));
    this.flashGlowGeometry = this.trackGeometry(new THREE.CircleGeometry(1.05, 20));
    for (let i = 0; i < 2; i++) {
      const group = new THREE.Group();
      const glowMat = new THREE.MeshBasicMaterial({
        color: 0xffb44d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xff8a2e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xfff6cf, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, side: THREE.DoubleSide,
      });
      this.materials.push(glowMat, outerMat, innerMat);
      const glow = new THREE.Mesh(this.flashGlowGeometry, glowMat);
      const outer = new THREE.Mesh(this.flashOuterGeometry, outerMat);
      const inner = new THREE.Mesh(this.flashInnerGeometry, innerMat);
      glow.position.z = -0.02;
      inner.position.z = 0.02;
      group.add(glow, outer, inner);
      group.visible = false;
      scene.add(group);
      this.flashes.push({
        group, anchor: null, glow: glowMat, outer: outerMat, inner: innerMat,
        age: 0, duration: 0.1, spin: 0,
      });
    }

    // --- Plane-break debris ---
    this.debrisGeometry = new THREE.BoxGeometry(1, 0.28, 1.2);
    this.geometries.push(this.debrisGeometry);
    for (let i = 0; i < 12; i++) {
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff, flatShading: true, transparent: true, opacity: 1, roughness: 0.7,
      });
      this.materials.push(material);
      const mesh = new THREE.Mesh(this.debrisGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.debris.push({
        mesh,
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
      });
    }

    // --- Low-health smoke ---
    this.smokeGeometry = new THREE.IcosahedronGeometry(1, 0);
    this.geometries.push(this.smokeGeometry);
    for (let i = 0; i < 18; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0x4a4f57, transparent: true, opacity: 0, depthWrite: false,
      });
      this.materials.push(material);
      const mesh = new THREE.Mesh(this.smokeGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.smoke.push({ mesh, velocity: new THREE.Vector3(), life: 0, maxLife: 1 });
    }

    // --- Short-lived muzzle smoke left in the world behind each shot. ---
    this.muzzleSmokeGeometry = new THREE.IcosahedronGeometry(1, 0);
    this.geometries.push(this.muzzleSmokeGeometry);
    for (let i = 0; i < 14; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xe6edf2, transparent: true, opacity: 0, depthWrite: false,
      });
      this.materials.push(material);
      const mesh = new THREE.Mesh(this.muzzleSmokeGeometry, material);
      mesh.visible = false;
      scene.add(mesh);
      this.muzzleSmoke.push({ mesh, velocity: new THREE.Vector3(), life: 0, maxLife: 1 });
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
      fade: 0,
      wasActive: false,
    };
  }

  update(dt: number, camera: THREE.PerspectiveCamera, boosting: boolean, hardTurn = false): void {
    this.updateTrails(dt, camera, boosting, hardTurn);
    this.updateSpeedLines(dt, camera, boosting);
    this.updateSparks(dt);
    this.updateExplosions(dt);
    this.updateFlashes(dt, camera);
    this.updateMuzzleSmoke(dt);
    this.updateDebris(dt);
  }

  /** Emits and advances smoke puffs; call each frame while health is low. */
  updateSmoke(dt: number, pos: THREE.Vector3, active: boolean): void {
    if (active) {
      this.smokeEmitTimer -= dt;
      if (this.smokeEmitTimer <= 0) {
        this.smokeEmitTimer = 0.07;
        const puff = this.smoke[this.smokeCursor];
        this.smokeCursor = (this.smokeCursor + 1) % this.smoke.length;
        puff.mesh.visible = true;
        puff.mesh.position.copy(pos);
        puff.mesh.position.x += (Math.random() * 2 - 1) * 0.6;
        puff.mesh.position.y += (Math.random() * 2 - 1) * 0.4;
        puff.velocity.set((Math.random() * 2 - 1) * 2, 3 + Math.random() * 2, (Math.random() * 2 - 1) * 2);
        puff.maxLife = 0.9 + Math.random() * 0.5;
        puff.life = puff.maxLife;
        puff.mesh.scale.setScalar(0.6);
      }
    } else {
      this.smokeEmitTimer = 0;
    }
    for (const puff of this.smoke) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.mesh.visible = false;
        continue;
      }
      puff.mesh.position.addScaledVector(puff.velocity, dt);
      const t = puff.life / puff.maxLife;
      puff.mesh.scale.setScalar(0.6 + (1 - t) * 2.2);
      (puff.mesh.material as THREE.MeshBasicMaterial).opacity = t * 0.55;
    }
  }

  private updateDebris(dt: number): void {
    for (const piece of this.debris) {
      if (piece.life <= 0) continue;
      piece.life -= dt;
      if (piece.life <= 0) {
        piece.mesh.visible = false;
        continue;
      }
      piece.mesh.position.addScaledVector(piece.velocity, dt);
      piece.velocity.y -= 22 * dt;
      piece.mesh.rotation.x += piece.spin.x * dt;
      piece.mesh.rotation.y += piece.spin.y * dt;
      piece.mesh.rotation.z += piece.spin.z * dt;
      const t = piece.life / piece.maxLife;
      (piece.mesh.material as THREE.MeshStandardMaterial).opacity = Math.min(1, t * 2);
    }
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private resetSpeedLine(index: number): void {
    this.speedLineX[index] = (Math.random() * 2 - 1) * 15;
    this.speedLineY[index] = (Math.random() * 2 - 1) * 9;
    this.speedLineZ[index] = -8 - Math.random() * 38;
    this.speedLineLength[index] = 2 + Math.random() * 4;
    const v = index * 6;
    _color.setHex(Math.random() > 0.5 ? 0xdff6ff : 0x7fe9ff);
    this.speedLineColors[v] = _color.r;
    this.speedLineColors[v + 1] = _color.g;
    this.speedLineColors[v + 2] = _color.b;
    this.speedLineColors[v + 3] = _color.r * 0.15;
    this.speedLineColors[v + 4] = _color.g * 0.15;
    this.speedLineColors[v + 5] = _color.b * 0.15;
  }

  private updateSpeedLines(dt: number, camera: THREE.PerspectiveCamera, boosting: boolean): void {
    this.speedLines.visible = boosting;
    if (!boosting) return;
    this.speedLineGroup.position.copy(camera.position);
    this.speedLineGroup.quaternion.copy(camera.quaternion);
    for (let i = 0; i < SPEED_LINE_COUNT; i++) {
      this.speedLineZ[i] += dt * 95;
      if (this.speedLineZ[i] > -4) this.resetSpeedLine(i);
      const v = i * 6;
      const x = this.speedLineX[i];
      const y = this.speedLineY[i];
      const z = this.speedLineZ[i];
      this.speedLinePositions[v] = x;
      this.speedLinePositions[v + 1] = y;
      this.speedLinePositions[v + 2] = z;
      this.speedLinePositions[v + 3] = x;
      this.speedLinePositions[v + 4] = y;
      this.speedLinePositions[v + 5] = z - this.speedLineLength[i];
    }
    (this.speedLines.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.speedLines.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateTrails(dt: number, camera: THREE.PerspectiveCamera, boosting: boolean, hardTurn: boolean): void {
    _right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _baseColor.setHex(boosting ? PALETTE.trailBoost : PALETTE.trail);
    const width = boosting ? BOOST_WIDTH : BASE_WIDTH;
    const smoothing = 1 - Math.exp(-6 * dt);

    for (const trail of this.trails) {
      const local = this.localAnchors.includes(trail.anchor);
      const active = !local || hardTurn;
      trail.fade += ((active ? 1 : 0) - trail.fade) * smoothing;
      if (local && active && !trail.wasActive) {
        // Start fresh at the wingtip instead of replaying a stale ribbon.
        trail.count = 0;
        trail.head = 0;
        trail.mesh.geometry.setDrawRange(0, 0);
      }
      trail.wasActive = active;
      trail.mesh.visible = trail.fade > 0.01;
      (trail.mesh.material as THREE.MeshBasicMaterial).opacity = 0.5 * trail.fade;
      if (!trail.mesh.visible) continue;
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

  private updateFlashes(dt: number, camera: THREE.PerspectiveCamera): void {
    for (const flash of this.flashes) {
      if (!flash.group.visible) continue;
      flash.age -= dt;
      if (flash.age <= 0) {
        flash.group.visible = false;
        continue;
      }
      const t = 1 - flash.age / flash.duration; // 0 -> 1 over the flash life
      if (flash.anchor) {
        flash.anchor.updateWorldMatrix(true, false);
        flash.group.position.setFromMatrixPosition(flash.anchor.matrixWorld);
      }
      flash.group.quaternion.copy(camera.quaternion);
      flash.group.rotateZ(flash.spin * t);
      flash.group.scale.setScalar((0.6 + t * 1.15) * 0.35);
      flash.glow.opacity = 0.42 * (1 - t);
      flash.outer.opacity = 0.9 * (1 - t) * (1 - t);
      flash.inner.opacity = Math.max(0, 1 - t * 1.4);
    }
  }

  private updateMuzzleSmoke(dt: number): void {
    for (const puff of this.muzzleSmoke) {
      if (puff.life <= 0) continue;
      puff.life -= dt;
      if (puff.life <= 0) {
        puff.mesh.visible = false;
        continue;
      }
      puff.mesh.position.addScaledVector(puff.velocity, dt);
      const t = puff.life / puff.maxLife;
      puff.mesh.scale.setScalar(0.18 + (1 - t) * 0.5);
      (puff.mesh.material as THREE.MeshBasicMaterial).opacity = t * 0.28;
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

  /** Breaks the aircraft into tumbling fragments on a fatal impact. */
  spawnPlaneBreak(pos: THREE.Vector3, colorHex: number): void {
    const color = new THREE.Color(colorHex);
    for (const piece of this.debris) {
      piece.mesh.visible = true;
      piece.mesh.position.copy(pos);
      piece.mesh.quaternion.setFromEuler(new THREE.Euler(
        Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI,
      ));
      piece.mesh.scale.set(0.7 + Math.random() * 0.9, 1, 0.8 + Math.random() * 0.8);
      piece.velocity.set(
        (Math.random() * 2 - 1) * 26,
        8 + Math.random() * 20,
        (Math.random() * 2 - 1) * 26,
      );
      piece.spin.set(
        (Math.random() * 2 - 1) * 9,
        (Math.random() * 2 - 1) * 9,
        (Math.random() * 2 - 1) * 9,
      );
      piece.maxLife = 1.1 + Math.random() * 0.9;
      piece.life = piece.maxLife;
      const material = piece.mesh.material as THREE.MeshStandardMaterial;
      material.color.copy(color).multiplyScalar(0.6 + Math.random() * 0.5);
      material.opacity = 1;
    }
    this.addShake(1.1);
  }

  flashMuzzle(anchor: THREE.Object3D, direction: THREE.Vector3): void {
    const flash = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    flash.anchor = anchor;
    flash.age = flash.duration;
    flash.spin = (Math.random() * 2 - 1) * 0.7;
    flash.group.visible = true;
    anchor.updateWorldMatrix(true, false);
    flash.group.position.setFromMatrixPosition(anchor.matrixWorld);
    flash.group.scale.setScalar(0.21);
    flash.glow.opacity = 0.42;
    flash.outer.opacity = 0.9;
    flash.inner.opacity = 1;

    // A wisp of smoke is emitted at the muzzle and stays where the shot happened.
    const puff = this.muzzleSmoke[this.muzzleSmokeCursor];
    this.muzzleSmokeCursor = (this.muzzleSmokeCursor + 1) % this.muzzleSmoke.length;
    puff.mesh.visible = true;
    puff.mesh.position.copy(flash.group.position);
    puff.velocity.copy(direction).multiplyScalar(-4);
    puff.velocity.x += (Math.random() * 2 - 1) * 2;
    puff.velocity.y += 2 + Math.random() * 2;
    puff.velocity.z += (Math.random() * 2 - 1) * 2;
    puff.maxLife = 0.45 + Math.random() * 0.25;
    puff.life = puff.maxLife;
    puff.mesh.scale.setScalar(0.18);
    (puff.mesh.material as THREE.MeshBasicMaterial).opacity = 0.28;
  }

  addShake(amount: number): void {
    this.shake = Math.min(2.2, this.shake + amount);
  }

  /** Keeps a minimum tremor while an action (like firing) is held. */
  sustainShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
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
    for (const piece of this.debris) {
      piece.life = 0;
      piece.mesh.visible = false;
    }
    for (const puff of this.smoke) {
      puff.life = 0;
      puff.mesh.visible = false;
    }
    for (const flash of this.flashes) {
      flash.age = 0;
      flash.group.visible = false;
      flash.anchor = null;
    }
    for (const puff of this.muzzleSmoke) {
      puff.life = 0;
      puff.mesh.visible = false;
    }
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }
}
