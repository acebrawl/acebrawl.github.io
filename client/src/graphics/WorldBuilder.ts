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
  private skyTexture: THREE.CubeTexture | null = null;
  private skyMesh: THREE.Mesh | null = null;
  /** Island footprints (x, z, radius, topY) used by the water shader for coastal shading. */
  private readonly shorePoints: THREE.Vector4[] = [];
  private time = 0;

  constructor(scene: THREE.Scene, seed = 1337) {
    this.materials.push(this.inkMat, this.inkThinMat);
    const rand = mulberry32(seed);
    this.buildSky();
    // Islands must be generated first so the water can shade their shorelines.
    this.buildIslands(rand);
    this.buildWater();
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
    // The backdrop is the supplied six-face cubemap, colour-graded to a blue
    // sky with white clouds. Volumetric clouds remain a depth-aware pass in
    // CloudRenderer, layered over this backdrop.
    const loader = new THREE.CubeTextureLoader();
    loader.setPath(`${import.meta.env.BASE_URL}sky/`);
    const texture = loader.load(['px.png', 'nx.png', 'py.png', 'ny.png', 'pz.png', 'nz.png']);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.skyTexture = texture;

    const geometry = this.track(new THREE.BoxGeometry(5000, 5000, 5000));
    const material = this.trackMat(new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      uniforms: {
        uSky: { value: texture },
        uHaze: { value: new THREE.Color(PALETTE.haze) },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position.z = gl_Position.w;
        }
      `,
      fragmentShader: `
        uniform samplerCube uSky;
        uniform vec3 uHaze;
        varying vec3 vDir;

        void main() {
          vec3 dir = normalize(vDir);
          vec3 c = textureCube(uSky, dir).rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));

          // The supplied map is a peach/purple sunset: warm pixels are the
          // clouds, cool pixels are the sky. Remap each class independently.
          float warm = smoothstep(0.0, 0.12, c.r - c.b);
          vec3 sky = mix(vec3(0.02, 0.10, 0.30), vec3(0.08, 0.35, 0.72), clamp(l * 1.5, 0.0, 1.0));
          vec3 cloud = vec3(0.98, 0.99, 1.0) * clamp(l * 1.3, 0.0, 1.0);
          vec3 col = mix(sky, cloud, warm);

          // Match the sea's distance haze at the horizon so the water/sky
          // boundary has no visible edge.
          float horizon = exp(-abs(dir.y) * 6.0);
          col = mix(col, uHaze, horizon * 0.72);

          // The sun is drawn in CloudRenderer's composite pass so it is not
          // buried under the volumetric clouds.

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    // Keep the dome centred on the camera: the cubemap is a direction lookup,
    // not a world-space object that should parallax as the aircraft moves.
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      mesh.position.copy(camera.position);
    };
    this.skyMesh = mesh;
    this.group.add(mesh);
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
        uLight: { value: new THREE.Color(0x9fe4ee) },
        uFoam: { value: new THREE.Color(0xeaf8ff) },
        uSky: { value: new THREE.Color(PALETTE.skyHorizon) },
        uSkyTop: { value: new THREE.Color(PALETTE.skyTop) },
        uWarm: { value: new THREE.Color(PALETTE.skyWarm) },
        uShallow: { value: new THREE.Color(PALETTE.waterShallow) },
        uAbyss: { value: new THREE.Color(PALETTE.waterAbyss) },
        uFogColor: { value: new THREE.Color(PALETTE.haze) },
        // Strong enough that distant water converges to the same haze colour
        // the sky dome uses at the horizon.
        uFogDensity: { value: 0.0005 },
        uIslands: { value: this.shorePoints },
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
        uniform vec3 uWarm;
        uniform vec3 uShallow;
        uniform vec3 uAbyss;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uTime;
        uniform vec4 uIslands[18];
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
          float dist = length(cameraPosition - vWorldPos);
          vec2 p = vWorldPos.xz;

          // Subtle hand-drawn ripples near the camera tilt the lighting ramp
          // without changing the sea's colours or reflections.
          float detailFade = 1.0 - smoothstep(150.0, 800.0, dist);
          float r1 = sin(dot(p, vec2(0.83, 0.55)) * 0.42 + uTime * 1.9);
          float r2 = sin(dot(p, vec2(-0.48, 0.88)) * 0.67 + uTime * 2.4);
          float r3 = sin(dot(p, vec2(0.17, -0.98)) * 1.05 + uTime * 3.1);
          N = normalize(N + vec3(
            (r1 * 0.7 + r2 * 0.45 + r3 * 0.22) * 0.045,
            0.0,
            (r1 * 0.5 - r2 * 0.7 + r3 * 0.3) * 0.045
          ) * detailFade);

          // Distance to the nearest island shoreline. The islands are static,
          // so their footprints are uploaded once instead of needing a depth
          // prepass just to paint the coastal turquoise and foam line.
          float shore = 1.0e9;
          for (int i = 0; i < 18; i++) {
            vec4 isle = uIslands[i];
            shore = min(shore, length(p - isle.xy) - isle.z);
          }
          // Break the perfect circles of the island footprints with a slow,
          // world-space noise so the coastline and its foam line read organic.
          shore += (noise2(p * 0.012 + vec2(3.7, 9.2)) - 0.5) * 18.0;
          float shallow = 1.0 - smoothstep(0.0, 45.0, shore);

          // Anime cel ramp driven by both facing and wave height, so the sea
          // has drawn swell shapes instead of one flat highlight tone.
          float lambert = dot(N, uSunDir) * 0.5 + 0.5;
          float shade = lambert * 0.55 + smoothstep(-5.0, 5.0, vCrest) * 0.45;
          // Derivative-based band width stops the cel edges turning into jagged
          // staircases when the grazing sun makes shade change quickly.
          float bandAA = max(fwidth(shade) * 1.2, 0.025);
          vec3 col = uDeep;
          col = mix(col, uMid, smoothstep(0.38 - bandAA, 0.38 + bandAA, shade));
          col = mix(col, uLight, smoothstep(0.62 - bandAA, 0.62 + bandAA, shade));
          // Crest lips get their own step, so a wave reads as a drawn shape.
          float crestLip = smoothstep(2.4, 3.2, vCrest);
          col = mix(col, uFoam, crestLip * smoothstep(0.45, 0.55, lambert) * 0.35);

          // Turquoise only right at the coast; open water stays deep navy.
          col = mix(col, uShallow, shallow * 0.80);
          float abyss = smoothstep(250.0, 1300.0, dist) * (1.0 - shallow);
          col = mix(col, uAbyss, abyss * 0.65);

          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
          vec3 R = reflect(-V, N);
          vec3 reflectedSky = mix(uSky, uSkyTop, smoothstep(-0.05, 0.60, R.y));
          reflectedSky = mix(reflectedSky, uWarm, pow(max(dot(R, uSunDir), 0.0), 4.0) * 0.35);
          float skyStreak = noise2(R.xz * 0.004 + vec2(uTime * 0.02, 0.0));
          reflectedSky += vec3(0.08) * smoothstep(0.60, 0.85, skyStreak);
          col = mix(col, reflectedSky, clamp(fresnel * 0.18, 0.0, 0.24));

          // Sparse, soft sun dashes instead of a continuous plastic sparkle.
          vec2 gp = p / 26.0;
          vec2 cell = floor(gp);
          vec2 f = fract(gp) - 0.5 - (vec2(hash21(cell), hash21(cell + 13.7)) - 0.5) * 0.4;
          float dash = exp(-pow(abs(f.x) * 7.0 + abs(f.y) * 1.6, 2.0));
          float spec = pow(max(dot(R, uSunDir), 0.0), 48.0);
          float live = step(0.95, hash21(cell + 3.1)) * (0.6 + 0.4 * sin(uTime * 2.0 + hash21(cell) * 30.0));
          col += uSunColor * dash * spec * live * 0.12;

          // A broken foam line hugging the shore, light churn in the shallows,
          // and sparse whitecaps on the Gerstner crests.
          float foamNoise = noise2(p * 0.02 + vec2(uTime * 0.08, -uTime * 0.05)) * 0.6
                          + noise2(p * 0.06) * 0.4;
          float shoreWave = sin(shore * 0.35 + uTime * 2.0) * 1.2;
          float shoreLine = exp(-pow((shore + shoreWave - 2.0) / 3.5, 2.0));
          float shoreFoam = shoreLine * smoothstep(0.35, 0.75, foamNoise)
                          * (1.0 - smoothstep(800.0, 1600.0, dist));
          float churn = shallow * smoothstep(0.62, 0.90, noise2(p * 0.01 + vec2(uTime * 0.03, 0.0))) * 0.15;
          float crestBand = smoothstep(2.0, 3.4, vCrest) * (1.0 - smoothstep(4.4, 5.8, vCrest));
          float crestFoam = crestBand * smoothstep(0.42, 0.72, foamNoise) * 0.45;
          col = mix(col, uFoam, clamp(shoreFoam * 0.55 + churn + crestFoam, 0.0, 0.85));

          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));

    const water = new THREE.Mesh(geometry, this.waterMaterial);
    water.position.y = WORLD.WATER_Y;
    this.group.add(water);
  }

  private buildIslands(rand: () => number): void {
    const rockMat = this.toon(PALETTE.rock);
    const rockDarkMat = this.toon(PALETTE.rockDark);
    const grassMat = this.toon(PALETTE.grass);
    const grassLightMat = this.toon(PALETTE.grassLight);
    const archMat = this.toon(PALETTE.arch);
    // Back-face shadow volumes prevent these receiving surfaces from
    // self-shadowing into stripes at grazing angles.
    grassMat.shadowSide = THREE.BackSide;
    grassLightMat.shadowSide = THREE.BackSide;
    archMat.shadowSide = THREE.BackSide;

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
      // The cone casts onto other islands but must not receive: its steep
      // low-poly faces would self-shadow into a stippled mess.
      cone.castShadow = true;
      cone.receiveShadow = false;

      const cap = this.addInked(island, this.track(new THREE.CylinderGeometry(radius * 0.99, radius, 5, 18, 2)), i % 2 === 0 ? grassMat : grassLightMat);
      cap.position.y = 1.5;
      // The cone below casts the island's shadow; the cap only receives.
      cap.castShadow = false;
      cap.receiveShadow = true;

      // A chunky stone arch on roughly half the islands.
      if (rand() > 0.45) {
        const arch = this.addInked(island, this.track(new THREE.TorusGeometry(radius * 0.34, radius * 0.07, 8, 18, Math.PI)), archMat, true);
        // Receives shadows from aircraft/islands but does not cast onto its own
        // curved surface, which produces stippling on the hard shadow path.
        arch.castShadow = false;
        arch.receiveShadow = true;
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
      this.shorePoints.push(new THREE.Vector4(x, z, radius * 0.99, topY));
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
    this.skyTexture?.dispose();
    this.group.removeFromParent();
  }
}
