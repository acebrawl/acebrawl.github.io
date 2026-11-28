import * as THREE from 'three';
import { CAMERA } from '@ace-brawl/shared';
import { PALETTE } from '../graphics/palette';

/** Owns the Three.js scene, renderer, camera, lighting and atmosphere. */
export class Engine {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly container: HTMLElement;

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
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    // PCFSoft was removed in recent Three.js; PCF gives stable, predictable shadows.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.FogExp2(PALETTE.skyHorizon, 0.00042);

    const hemi = new THREE.HemisphereLight(PALETTE.hemiSky, PALETTE.hemiGround, 0.8);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(PALETTE.sun, 2.25);
    sun.position.set(PALETTE.sunDir.x, PALETTE.sunDir.y, PALETTE.sunDir.z);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.near = 200;
    sun.shadow.camera.far = 2600;
    sun.shadow.camera.left = -1050;
    sun.shadow.camera.right = 1050;
    sun.shadow.camera.top = 1050;
    sun.shadow.camera.bottom = -1050;
    sun.shadow.bias = -0.0001;
    sun.shadow.normalBias = 0.015;
    this.scene.add(sun);
    this.scene.add(sun.target);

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
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
