import * as THREE from 'three';
import { PALETTE } from './palette';

/**
 * Depth-aware volumetric cloud pass.
 *
 * Clouds are composited after the scene using its depth texture, so low banks
 * can drift between the islands and the sea while the islands still occlude
 * clouds behind them. A short light march toward the sun gives the clouds
 * real self-shadowing instead of a flat view-dependent tint.
 */
export class CloudRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry = new THREE.PlaneGeometry(2, 2);

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      // Preserve the MSAA the default framebuffer used to provide.
      samples: 4,
    });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.target.depthTexture = new THREE.DepthTexture(Math.max(1, size.x), Math.max(1, size.y));
    this.target.depthTexture.type = THREE.UnsignedIntType;

    const sunDir = new THREE.Vector3(PALETTE.sunDir.x, PALETTE.sunDir.y, PALETTE.sunDir.z).normalize();
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uScene: { value: this.target.texture },
        uDepth: { value: this.target.depthTexture },
        uSunDir: { value: sunDir },
        uSunColor: { value: new THREE.Color(PALETTE.sun) },
        uShadow: { value: new THREE.Color(PALETTE.cloudShadow) },
        uLit: { value: new THREE.Color(PALETTE.cloudLit) },
        uWarm: { value: new THREE.Color(PALETTE.cloudWarm) },
        uProjInv: { value: new THREE.Matrix4() },
        uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uFar: { value: camera.far },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;

        uniform sampler2D uScene;
        uniform sampler2D uDepth;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uShadow;
        uniform vec3 uLit;
        uniform vec3 uWarm;
        uniform mat4 uProjInv;
        uniform mat4 uCamWorld;
        uniform vec3 uCamPos;
        uniform float uFar;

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
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 3; i++) {
            v += a * noise3(p);
            p *= 2.07;
            a *= 0.5;
          }
          return v / 0.875;
        }
        float deck(float y, float base, float top, float feather) {
          return smoothstep(base, base + feather, y) * (1.0 - smoothstep(top - feather, top, y));
        }
        // One continuous field with three altitude bands: low wisps we can fly
        // between, a middle cumulus deck, and thin high clouds.
        float cloudShape(vec3 p) {
          float low = deck(p.y, -30.0, 90.0, 30.0) * 0.75;
          float mid = deck(p.y, 320.0, 470.0, 45.0) * 1.0;
          float high = deck(p.y, 610.0, 760.0, 55.0) * 0.75;
          float envelope = max(max(low, mid), high);
          if (envelope <= 0.001) return 0.0;
          float warp = fbm(p * 0.0035 + 11.7) - 0.5;
          float n = fbm(p * 0.008 + vec3(warp * 4.0));
          float mask = smoothstep(0.60, 0.76, n);
          return mask * mask * envelope;
        }
        float hg(float g, float cosTheta) {
          float g2 = g * g;
          return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * cosTheta, 1.5);
        }
        // Short march toward the sun: dense samples cast dark cores, thin edges
        // stay bright. This is what a single view-dependent light term cannot do.
        float lightEnergy(vec3 p, float cosTheta) {
          float density = 0.0;
          for (int j = 0; j < 6; j++) {
            p += uSunDir * 26.0;
            density += cloudShape(p);
          }
          float beer = exp(-density * 0.070);
          float powder = 1.0 - exp(-density * 0.14);
          float phase = mix(hg(0.62, cosTheta), hg(-0.35, cosTheta), 0.35);
          return clamp(beer * mix(0.65, 1.0, powder) * (0.55 + clamp(phase, 0.0, 2.0) * 0.8), 0.0, 1.4);
        }
        vec3 rayDirection(vec2 uv) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, 1.0, 1.0);
          vec4 view = uProjInv * ndc;
          view /= view.w;
          return normalize((uCamWorld * vec4(view.xyz, 0.0)).xyz);
        }
        float sceneDistance(vec2 uv) {
          float d = texture2D(uDepth, uv).x;
          if (d >= 0.99999) return uFar;
          vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          vec4 view = uProjInv * ndc;
          view /= view.w;
          vec3 world = (uCamWorld * vec4(view.xyz, 1.0)).xyz;
          return length(world - uCamPos);
        }

        void main() {
          vec3 col = texture2D(uScene, vUv).rgb;
          vec3 ray = rayDirection(vUv);
          float maxT = min(sceneDistance(vUv), 2600.0);
          float cosTheta = dot(ray, uSunDir);
          float cloudTrans = 1.0;

          if (abs(ray.y) > 0.003) {
            float t0 = (-120.0 - uCamPos.y) / ray.y;
            float t1 = (860.0 - uCamPos.y) / ray.y;
            if (t1 < t0) { float tmp = t0; t0 = t1; t1 = tmp; }
            t0 = max(t0, 25.0);
            t1 = min(t1, maxT);
            if (t1 > t0) {
              float stepLength = (t1 - t0) / 40.0;
              float jitter = hash13(vec3(gl_FragCoord.xy, 7.0)) * stepLength;
              float horizonFade = smoothstep(0.012, 0.10, abs(ray.y));
              vec3 accum = vec3(0.0);
              float transmittance = 1.0;
              for (int i = 0; i < 40; i++) {
                float t = t0 + jitter + (float(i) + 0.5) * stepLength;
                vec3 samplePos = uCamPos + ray * t;
                float density = cloudShape(samplePos);
                if (density > 0.01) {
                  float energy = lightEnergy(samplePos, cosTheta);
                  vec3 cloud = mix(uShadow, uLit, clamp(energy, 0.0, 1.0));
                  float silver = smoothstep(0.80, 0.98, cosTheta) * clamp(energy, 0.0, 1.0);
                  cloud = mix(cloud, uWarm, silver * 0.55);
                  // Near-camera fade keeps a cloud deck from swallowing the view.
                  float nearFade = smoothstep(40.0, 130.0, t);
                  float alpha = clamp(density * stepLength * 0.007 * horizonFade * nearFade, 0.0, 0.16);
                  accum += cloud * alpha * transmittance;
                  transmittance *= 1.0 - alpha;
                  if (transmittance < 0.02) break;
                }
              }
              col = accum + col * transmittance;
              cloudTrans = transmittance;
              float shafts = pow(max(cosTheta, 0.0), 10.0) * (1.0 - transmittance);
              col += uSunColor * shafts * 0.08;
            }
          }

          // Drawn sun on the graded cubemap, dimmed by cloud cover and masked
          // to sky pixels so aircraft and islands occlude it correctly.
          float skyMask = step(0.99999, texture2D(uDepth, vUv).x);
          float sunDot = max(dot(ray, uSunDir), 0.0);
          float glow = pow(sunDot, 24.0) * 0.26 + pow(sunDot, 300.0) * 0.75;
          vec3 sunWhite = vec3(1.0, 1.0, 1.0);
          col += sunWhite * glow * mix(0.35, 1.0, cloudTrans) * skyMask;
          float disc = smoothstep(0.9975, 0.9988, sunDot);
          float ring = smoothstep(0.9940, 0.9970, sunDot) * (1.0 - disc);
          col = mix(col, vec3(0.98, 0.99, 1.0), ring * 0.28 * mix(0.4, 1.0, cloudTrans) * skyMask);
          col = mix(col, sunWhite, disc * mix(0.55, 1.0, cloudTrans) * skyMask);

          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });

    this.quad = new THREE.Mesh(this.geometry, this.material);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  private syncSize(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));
    if (this.target.width !== w || this.target.height !== h) {
      this.target.setSize(w, h);
    }
  }

  render(): void {
    this.syncSize();
    this.material.uniforms.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    this.material.uniforms.uCamWorld.value.copy(this.camera.matrixWorld);
    this.material.uniforms.uCamPos.value.copy(this.camera.position);
    this.material.uniforms.uFar.value = this.camera.far;

    this.renderer.setRenderTarget(this.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  dispose(): void {
    this.target.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
