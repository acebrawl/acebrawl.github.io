import * as THREE from 'three';
import type { CollisionSphere } from '@ace-brawl/shared';
import { WORLD } from '@ace-brawl/shared';
import { PALETTE } from './palette';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds the static stylized sky arena and exposes coarse collision spheres. */
export class WorldBuilder {
  readonly group = new THREE.Group();
  readonly colliders: CollisionSphere[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(scene: THREE.Scene, seed = 1337) {
    const rand = mulberry32(seed);
    this.buildSky();
    this.buildWater();
    this.buildIslands(rand);
    this.buildCloudRings(rand);
    scene.add(this.group);
  }

  private track<T extends THREE.BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private trackMat<T extends THREE.Material>(material: T): T {
    this.materials.push(material);
    return material;
  }

  private buildSky(): void {
    const geometry = this.track(new THREE.SphereGeometry(3200, 32, 18));
    const material = this.trackMat(new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(PALETTE.skyTop) },
        horizonColor: { value: new THREE.Color(PALETTE.skyHorizon) },
      },
      vertexShader: `
        varying float vHeight;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vHeight = normalize(worldPos.xyz).y;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying float vHeight;
        void main() {
          float t = smoothstep(-0.08, 0.62, vHeight);
          gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
        }
      `,
    }));
    this.group.add(new THREE.Mesh(geometry, material));
  }

  private buildWater(): void {
    // Far beyond the camera's 6000-unit far plane so its square edge is never visible.
    const geometry = this.track(new THREE.PlaneGeometry(20000, 20000, 56, 56));
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      pos.setZ(i, Math.sin(x * 0.006) * 3.2 + Math.cos(y * 0.008) * 2.6);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.rotateX(-Math.PI / 2);

    const material = this.trackMat(new THREE.MeshStandardMaterial({
      color: PALETTE.water,
      flatShading: true,
      metalness: 0.28,
      roughness: 0.34,
    }));
    const water = new THREE.Mesh(geometry, material);
    water.position.y = WORLD.WATER_Y;
    water.receiveShadow = true;
    this.group.add(water);
  }

  private buildIslands(rand: () => number): void {
    const rockMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.rock, flatShading: true, roughness: 0.92 }));
    const rockDarkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.rockDark, flatShading: true, roughness: 0.95 }));
    const grassMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.grass, flatShading: true, roughness: 0.85 }));
    const grassLightMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.grassLight, flatShading: true, roughness: 0.85 }));
    const archMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.arch, flatShading: true, roughness: 0.88 }));
    const cloudMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.cloud, flatShading: true, roughness: 1, transparent: true, opacity: 0.94 }));

    const cloudGeo = this.track(new THREE.IcosahedronGeometry(1, 1));
    let lighthouseSpot: { x: number; y: number; z: number } | null = null;
    let closestToCentre = Infinity;

    for (let i = 0; i < 18; i++) {
      const x = (rand() * 2 - 1) * (WORLD.HALF_X - 140);
      const z = (rand() * 2 - 1) * (WORLD.HALF_Z - 140);
      const topY = -60 + rand() * 300;
      const radius = 38 + rand() * 74;
      const height = radius * (1.2 + rand() * 0.7);

      const island = new THREE.Group();
      island.position.set(x, topY, z);

      const cone = new THREE.Mesh(this.track(new THREE.ConeGeometry(radius, height, 7)), i % 3 === 0 ? rockDarkMat : rockMat);
      cone.rotation.x = Math.PI;
      cone.position.y = -height / 2;
      cone.castShadow = true;
      cone.receiveShadow = true;
      island.add(cone);

      const cap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(radius * 0.99, radius, 5, 8)), i % 2 === 0 ? grassMat : grassLightMat);
      cap.position.y = 1.5;
      cap.castShadow = true;
      cap.receiveShadow = true;
      island.add(cap);

      // A chunky stone arch on roughly half the islands.
      if (rand() > 0.45) {
        const arch = new THREE.Mesh(this.track(new THREE.TorusGeometry(radius * 0.34, radius * 0.07, 5, 9, Math.PI)), archMat);
        arch.position.set((rand() * 2 - 1) * radius * 0.3, 4, (rand() * 2 - 1) * radius * 0.3);
        arch.rotation.y = rand() * Math.PI;
        arch.castShadow = true;
        island.add(arch);
      }

      // Fluffy cloud clusters hugging the island rim.
      const clusters = 2 + Math.floor(rand() * 3);
      for (let c = 0; c < clusters; c++) {
        const cx = (rand() * 2 - 1) * radius * 1.15;
        const cz = (rand() * 2 - 1) * radius * 1.15;
        const cy = 6 + rand() * 22;
        const puffCount = 3 + Math.floor(rand() * 3);
        for (let p = 0; p < puffCount; p++) {
          const puff = new THREE.Mesh(cloudGeo, cloudMat);
          const s = radius * (0.18 + rand() * 0.2);
          puff.scale.set(s, s * (0.55 + rand() * 0.35), s);
          puff.position.set(cx + (rand() * 2 - 1) * radius * 0.35, cy + (rand() * 2 - 1) * 5, cz + (rand() * 2 - 1) * radius * 0.35);
          island.add(puff);
        }
      }

      this.group.add(island);

      // The island nearest the arena centre gets a landmark lighthouse.
      const distanceToCentre = x * x + z * z;
      if (distanceToCentre < closestToCentre) {
        closestToCentre = distanceToCentre;
        lighthouseSpot = { x, y: topY, z };
      }

      // One exact cone descriptor instead of overlapping spheres that caused
      // phantom hits well outside the visible rock.
      this.colliders.push({ x, y: topY, z, radius: radius * 0.99, height });
    }

    if (lighthouseSpot) this.buildLighthouse(lighthouseSpot);
  }

  /** Decorative striped lighthouse on the central island — no extra collider. */
  private buildLighthouse(spot: { x: number; y: number; z: number }): void {
    const group = new THREE.Group();
    group.position.set(spot.x, spot.y + 2, spot.z);

    const white = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff4e2, flatShading: true, roughness: 0.8 }));
    const red = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xff5a4d, flatShading: true, roughness: 0.78 }));
    const dark = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x123b5c, flatShading: true, roughness: 0.8 }));
    const lamp = this.trackMat(new THREE.MeshStandardMaterial({
      color: 0xffe9a8, emissive: 0xffb734, emissiveIntensity: 0.75, flatShading: true, roughness: 0.5,
    }));

    const segments = [
      { h: 20, bottom: 10, top: 8.6, material: white },
      { h: 18, bottom: 8.6, top: 7.3, material: red },
      { h: 18, bottom: 7.3, top: 6, material: white },
    ];
    let height = 0;
    for (const segment of segments) {
      const mesh = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(segment.top, segment.bottom, segment.h, 10)),
        segment.material,
      );
      mesh.position.y = height + segment.h / 2;
      mesh.castShadow = true;
      group.add(mesh);
      height += segment.h;
    }

    const gallery = new THREE.Mesh(this.track(new THREE.CylinderGeometry(9.5, 9.5, 3.5, 10)), dark);
    gallery.position.y = height + 1.75;
    gallery.castShadow = true;
    group.add(gallery);

    const lantern = new THREE.Mesh(this.track(new THREE.CylinderGeometry(6.2, 6.2, 10, 10)), lamp);
    lantern.position.y = height + 8.5;
    group.add(lantern);

    const roof = new THREE.Mesh(this.track(new THREE.ConeGeometry(8.5, 10, 10)), red);
    roof.position.y = height + 18.5;
    roof.castShadow = true;
    group.add(roof);

    const door = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.5, 7, 1)), dark);
    door.position.set(0, 3.5, 9.6);
    group.add(door);

    this.group.add(group);
  }

  private buildCloudRings(rand: () => number): void {
    const cloudMat = this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.cloud, flatShading: true, roughness: 1, transparent: true, opacity: 0.78 }));
    const cloudGeo = this.track(new THREE.IcosahedronGeometry(1, 1));

    for (let ring = 0; ring < 4; ring++) {
      const ringY = 180 + ring * 105 + rand() * 40;
      const ringRadius = 340 + ring * 150;
      const count = 14 + ring * 3;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + rand() * 0.12;
        const puff = new THREE.Mesh(cloudGeo, cloudMat);
        const s = 30 + rand() * 45;
        puff.scale.set(s * 1.5, s * 0.6, s);
        puff.position.set(Math.cos(angle) * ringRadius, ringY + (rand() * 2 - 1) * 18, Math.sin(angle) * ringRadius);
        this.group.add(puff);
      }
    }
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.group.removeFromParent();
  }
}
