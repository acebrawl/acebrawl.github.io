import * as THREE from 'three';
import { CAMERA } from '@ace-brawl/shared';
import { PALETTE } from '../graphics/palette';
import { CloudRenderer } from '../graphics/CloudRenderer';
import '../graphics/CelShadows';

/** Owns the Three.js scene, renderer, camera, lighting and atmosphere. */
export class Engine {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly container: HTMLElement;

  private readonly clouds: CloudRenderer;
  private readonly onResize = (): void => this.resize();

  constructor(container: HTMLElement) {
    this.container = container;

    this.camera = new THREE.PerspectiveCamera(
      CAMERA.FOV_CRUISE,
      window.innerWidth / window.innerHeight,
      0.5,
      6000,
    );
    this.camera.position.set(0, CAMERA.OFFSET.y, CAMERA.OFFSET.z);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    // PCF lookup with the deterministic hard threshold in CelShadows.ts.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.FogExp2(PALETTE.skyHorizon, 0.00042);

    const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.6);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(PALETTE.sun, 1.7);
    sun.position.set(PALETTE.sunDir.x, PALETTE.sunDir.y, PALETTE.sunDir.z);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.near = 100;
    sun.shadow.camera.far = 2400;
    sun.shadow.camera.left = -1000;
    sun.shadow.camera.right = 1000;
    sun.shadow.camera.top = 1000;
    sun.shadow.camera.bottom = -1000;
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 1.5;
    this.scene.add(sun);
    this.scene.add(sun.target);

    // A cool opposing light gives the toon ramp a second hard band on faces
    // turned away from the sun, without any shadow-map pass.
    const fill = new THREE.DirectionalLight(0x8fb8e0, 0.5);
    fill.position.set(-PALETTE.sunDir.x, 520, -PALETTE.sunDir.z);
    this.scene.add(fill);
    this.scene.add(fill.target);

    this.clouds = new CloudRenderer(this.renderer, this.scene, this.camera);

    window.addEventListener('resize', this.onResize);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
  }

  render(): void {
    this.clouds.render();
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.clouds.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
