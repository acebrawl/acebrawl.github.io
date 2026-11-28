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

/** Four hard light bands shared by all cel-shaded environment materials. */
function createToonGradient(): THREE.DataTexture {
  const values = new Uint8Array([
    90, 90, 90, 255,
    150, 150, 150, 255,
    210, 210, 210, 255,
    255, 255, 255, 255,
  ]);
  const texture = new THREE.DataTexture(values, 4, 1, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Inverted-hull ink outline used to give world meshes a drawn silhouette. */
function createInkMaterial(thickness: number, color: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uThickness: { value: thickness },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 p = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      void main() {
        gl_FragColor = vec4(uColor, 1.0);
      }
    `,
  });
}

/** Builds the static stylized sky arena and exposes coarse collision spheres. */
export class WorldBuilder {
  readonly group = new THREE.Group();
  readonly colliders: CollisionSphere[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly toonGradient = createToonGradient();
  private readonly inkMat = createInkMaterial(0.05, PALETTE.ink);
  private readonly inkThinMat = createInkMaterial(0.022, PALETTE.ink);
  private waterMaterial: THREE.ShaderMaterial | null = null;
  private time = 0;

  constructor(scene: THREE.Scene, seed = 1337) {
    this.materials.push(this.inkMat, this.inkThinMat);
    const rand = mulberry32(seed);
    this.buildSky();
    this.buildWater();
    this.buildIslands(rand);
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

  update(dt: number): void {
    this.time += dt;
    if (this.waterMaterial) this.waterMaterial.uniforms.uTime.value = this.time;
  }

  private toon(color: number, options: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
    return this.trackMat(new THREE.MeshToonMaterial({
      color, gradientMap: this.toonGradient, ...options,
    }));
  }

  private addInked(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, thin = false): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    mesh.add(new THREE.Mesh(geometry, thin ? this.inkThinMat : this.inkMat));
    return mesh;
  }

  private buildSky(): void {
    const sunDir = new THREE.Vector3(PALETTE.sunDir.x, PALETTE.sunDir.y, PALETTE.sunDir.z).normalize();
    const geometry = this.track(new THREE.SphereGeometry(3400, 48, 28));
    const material = this.trackMat(new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color(PALETTE.skyTop) },
        horizonColor: { value: new THREE.Color(PALETTE.skyHorizon) },
        sunColor: { value: new THREE.Color(PALETTE.sun) },
        sunDir: { value: sunDir },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;

        float hash13(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float noise3(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), f.x);
          float b = mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), f.x);
          float c = mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), f.x);
          float e = mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), f.x);
          return mix(mix(a, b, f.y), mix(c, e, f.y), f.z);
        }
        float fbm(vec3 p) {
          float value = 0.0;
          float amplitude = 0.5;
          for (int i = 0; i < 4; i++) {
            value += amplitude * noise3(p);
            p *= 2.07;
            amplitude *= 0.5;
          }
          return value;
        }
        float cloudDensity(vec3 p) {
          float h = (p.y + 170.0) / 850.0;
          if (h < 0.0 || h > 1.0) return 0.0;
          // Three decks: low wisps between the islands, mid banks and high cumulus.
          float lowDeck = smoothstep(0.02, 0.10, h) * (1.0 - smoothstep(0.24, 0.36, h));
          float midDeck = smoothstep(0.34, 0.42, h) * (1.0 - smoothstep(0.56, 0.68, h));
          float highDeck = smoothstep(0.62, 0.72, h) * (1.0 - smoothstep(0.92, 1.0, h));
          float height = max(max(lowDeck * 0.7, midDeck * 0.8), highDeck * 0.65);
          float n = fbm(p * 0.009);
          float mask = smoothstep(0.58, 0.76, n);
          return mask * height;
        }

        void main() {
          vec3 ray = normalize(vWorldPos - cameraPosition);
          float h = smoothstep(-0.06, 0.58, ray.y);
          vec3 col = mix(horizonColor, topColor, h);

          float horizonBand = exp(-abs(ray.y) * 9.0);
          col = mix(col, vec3(0.84, 0.94, 1.0), horizonBand * 0.18);

          float sunDot = max(dot(ray, sunDir), 0.0);
          float mie = pow(sunDot, 10.0) * 0.28 + pow(sunDot, 64.0) * 0.55;
          float disc = smoothstep(0.9985, 0.9995, sunDot) * 1.35;
          col += sunColor * (mie + disc);

          // Raymarch a world-space cloud volume so clouds parallax correctly,
          // including when the aircraft climbs above the cloud decks.
          if (abs(ray.y) > 0.005) {
            float t0 = (-170.0 - cameraPosition.y) / ray.y;
            float t1 = (680.0 - cameraPosition.y) / ray.y;
            if (t1 < t0) { float tmp = t0; t0 = t1; t1 = tmp; }
            t0 = max(t0, 20.0);
            t1 = min(t1, 2800.0);
            if (t1 > t0) {
              float stepLength = (t1 - t0) / 64.0;
              float jitter = hash13(vec3(gl_FragCoord.xy, 7.0)) * stepLength;
              float horizonFade = smoothstep(0.015, 0.13, abs(ray.y));
              vec3 accum = vec3(0.0);
              float transmittance = 1.0;
              for (int i = 0; i < 64; i++) {
                vec3 samplePos = cameraPosition + ray * (t0 + jitter + (float(i) + 0.5) * stepLength);
                float density = cloudDensity(samplePos);
                if (density > 0.001) {
                  float light = dot(normalize(vec3(-ray.x, 0.75, -ray.z)), sunDir) * 0.5 + 0.5;
                  vec3 cloudColor = mix(vec3(0.68, 0.78, 0.88), vec3(1.0, 0.99, 0.96), smoothstep(0.3, 0.85, light));
                  float alpha = clamp(density * stepLength * 0.009 * horizonFade, 0.0, 0.3);
                  accum += cloudColor * alpha * transmittance;
                  transmittance *= 1.0 - alpha;
                }
              }
              col = col * transmittance + accum;
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }));
    this.group.add(new THREE.Mesh(geometry, material));
  }

  private buildWater(): void {
    // Dense enough to resolve the Gerstner wavelengths, far enough to hide its edge.
    const geometry = this.track(new THREE.PlaneGeometry(12000, 12000, 360, 360));
    geometry.rotateX(-Math.PI / 2);
    const sunDir = new THREE.Vector3(PALETTE.sunDir.x, PALETTE.sunDir.y, PALETTE.sunDir.z).normalize();

    this.waterMaterial = this.trackMat(new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir },
        uSunColor: { value: new THREE.Color(PALETTE.sun) },
        uDeep: { value: new THREE.Color(PALETTE.waterDeep) },
        uMid: { value: new THREE.Color(PALETTE.water) },
        uLight: { value: new THREE.Color(0x8edcf5) },
        uFoam: { value: new THREE.Color(0xeaf8ff) },
        uSky: { value: new THREE.Color(PALETTE.skyHorizon) },
        uSkyTop: { value: new THREE.Color(PALETTE.skyTop) },
        uFogColor: { value: new THREE.Color(PALETTE.skyHorizon) },
        uFogDensity: { value: 0.00032 },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;
        varying float vCrest;

        vec3 gerstner(vec2 p, vec2 dir, float steepness, float wavelength, float speed) {
          float k = 6.2831853 / wavelength;
          float c = sqrt(9.81 / k);
          vec2 d = normalize(dir);
          float phase = k * (dot(d, p) - c * speed * uTime);
          float amplitude = steepness / k;
          return vec3(d.x * amplitude * cos(phase), amplitude * sin(phase), d.y * amplitude * cos(phase));
        }

        vec3 displace(vec2 p) {
          vec3 sum = vec3(0.0);
          sum += gerstner(p, vec2(1.0, 0.23), 0.05, 430.0, 1.0);
          sum += gerstner(p, vec2(-0.41, 1.0), 0.04, 270.0, 1.27);
          sum += gerstner(p, vec2(0.62, -0.83), 0.03, 160.0, 1.63);
          sum += gerstner(p, vec2(0.31, 0.95), 0.02, 95.0, 2.11);
          sum += gerstner(p, vec2(-0.77, -0.64), 0.015, 65.0, 2.63);
          return sum;
        }

        void main() {
          vec3 displaced = position + displace(position.xz);
          float e = 2.0;
          vec3 dx = (position + vec3(e, 0.0, 0.0) + displace(position.xz + vec2(e, 0.0)))
                  - (position - vec3(e, 0.0, 0.0) + displace(position.xz - vec2(e, 0.0)));
          vec3 dz = (position + vec3(0.0, 0.0, e) + displace(position.xz + vec2(0.0, e)))
                  - (position - vec3(0.0, 0.0, e) + displace(position.xz - vec2(0.0, e)));
          vNormalW = normalize(cross(dz, dx));
          vCrest = displaced.y;
          vec4 world = modelMatrix * vec4(displaced, 1.0);
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uDeep;
        uniform vec3 uMid;
        uniform vec3 uLight;
        uniform vec3 uFoam;
        uniform vec3 uSky;
        uniform vec3 uSkyTop;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec3 vNormalW;
        varying float vCrest;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 N = normalize(vNormalW);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float lambert = max(dot(N, uSunDir), 0.0);
          // Hard 3-step anime bands instead of a continuous plastic gradient.
          vec3 col = mix(uDeep, uMid, step(0.22, lambert));
          col = mix(col, uLight, step(0.62, lambert));

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
          vec3 R = reflect(-V, N);
          vec3 reflectedSky = mix(uSky, uSkyTop, smoothstep(-0.05, 0.55, R.y));
          float skyStreak = noise2(R.xz * 0.004 + vec2(uTime * 0.02, 0.0));
          reflectedSky += vec3(0.14) * smoothstep(0.58, 0.82, skyStreak);
          col = mix(col, reflectedSky, clamp(fresnel * 0.38, 0.0, 0.42));

          float glint = pow(max(dot(R, uSunDir), 0.0), 80.0);
          float glintMask = 0.35 + 0.65 * noise2(vWorldPos.xz * 0.05 + vec2(uTime * 0.25, 0.0));
          col += uSunColor * glint * glintMask * 0.7;

          float crestBand = smoothstep(2.0, 3.4, vCrest) * (1.0 - smoothstep(4.4, 5.8, vCrest));
          float foamNoise = noise2(vWorldPos.xz * 0.006 + vec2(uTime * 0.05, -uTime * 0.04));
          foamNoise = foamNoise * 0.7 + noise2(vWorldPos.xz * 0.018) * 0.3;
          float foam = crestBand * smoothstep(0.42, 0.72, foamNoise);
          col = mix(col, uFoam, foam * 0.75);

          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }));

    const water = new THREE.Mesh(geometry, this.waterMaterial);
    water.position.y = WORLD.WATER_Y;
    water.receiveShadow = false;
    this.group.add(water);
  }

  private buildIslands(rand: () => number): void {
    const rockMat = this.toon(PALETTE.rock);
    const rockDarkMat = this.toon(PALETTE.rockDark);
    const grassMat = this.toon(PALETTE.grass);
    const grassLightMat = this.toon(PALETTE.grassLight);
    const archMat = this.toon(PALETTE.arch);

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

      const cone = this.addInked(island, this.track(new THREE.ConeGeometry(radius, height, 12, 4)), i % 3 === 0 ? rockDarkMat : rockMat);
      cone.rotation.x = Math.PI;
      cone.position.y = -height / 2;

      const cap = this.addInked(island, this.track(new THREE.CylinderGeometry(radius * 0.99, radius, 5, 18, 2)), i % 2 === 0 ? grassMat : grassLightMat);
      cap.position.y = 1.5;

      // A chunky stone arch on roughly half the islands.
      if (rand() > 0.45) {
        const arch = this.addInked(island, this.track(new THREE.TorusGeometry(radius * 0.34, radius * 0.07, 8, 18, Math.PI)), archMat, true);
        arch.position.set((rand() * 2 - 1) * radius * 0.3, 4, (rand() * 2 - 1) * radius * 0.3);
        arch.rotation.y = rand() * Math.PI;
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

    const white = this.toon(0xfff4e2);
    const red = this.toon(0xff5a4d);
    const dark = this.toon(0x123b5c);
    const lamp = this.toon(0xffe9a8, { emissive: 0xffb734, emissiveIntensity: 0.75 });

    const segments = [
      { h: 20, bottom: 10, top: 8.6, material: white },
      { h: 18, bottom: 8.6, top: 7.3, material: red },
      { h: 18, bottom: 7.3, top: 6, material: white },
    ];
    let height = 0;
    for (const segment of segments) {
      const mesh = this.addInked(group, this.track(new THREE.CylinderGeometry(segment.top, segment.bottom, segment.h, 18)), segment.material, true);
      mesh.position.y = height + segment.h / 2;
      height += segment.h;
    }

    const gallery = this.addInked(group, this.track(new THREE.CylinderGeometry(9.5, 9.5, 3.5, 18)), dark, true);
    gallery.position.y = height + 1.75;

    const lantern = this.addInked(group, this.track(new THREE.CylinderGeometry(6.2, 6.2, 10, 18)), lamp, true);
    lantern.position.y = height + 8.5;

    const roof = this.addInked(group, this.track(new THREE.ConeGeometry(8.5, 10, 18)), red, true);
    roof.position.y = height + 18.5;

    const door = this.addInked(group, this.track(new THREE.BoxGeometry(3.5, 7, 1)), dark, true);
    door.position.set(0, 3.5, 9.6);

    this.group.add(group);
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.toonGradient.dispose();
    this.group.removeFromParent();
  }
}
