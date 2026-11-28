import * as THREE from 'three';

export interface PlaneVisual {
  group: THREE.Group;
  propeller: THREE.Group;
  wingtips: [THREE.Object3D, THREE.Object3D];
/** Materials that can be flashed white on a confirmed hit. */
  bodyMaterials: THREE.MeshStandardMaterial[];
}

function wingGeometry(sign: 1 | -1, rootChord: number, tipChord: number, span: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.35 * sign, -rootChord * 0.36);
  shape.lineTo(span * sign, -tipChord * 0.28);
  shape.lineTo(span * sign, tipChord * 0.72);
  shape.lineTo(0.35 * sign, rootChord * 0.64);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, curveSegments: 1 });
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0.06, 0);
  return geometry;
}

function finGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(1.55, 0);
  shape.lineTo(2.95, 0);
  shape.lineTo(2.55, 1.45);
  shape.closePath();

  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false, curveSegments: 1 });
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(0.06, 0.35, 0);
  return geometry;
}

/** Builds a distinct low-poly fighter. Local forward is -Z. */
export function buildPlaneMesh(color: number): PlaneVisual {
  const group = new THREE.Group();
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({ color, flatShading: true, metalness: 0.18, roughness: 0.58 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color).multiplyScalar(0.62),
    flatShading: true,
    metalness: 0.2,
    roughness: 0.6,
  });
  bodyMaterials.push(bodyMat, accentMat);

  const add = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // Fuselage. Cylinder top (+Y) maps to nose (-Z) after rotateX(PI/2).
  const fuselage = add(new THREE.CylinderGeometry(0.32, 0.5, 3.5, 8), bodyMat);
  fuselage.rotation.x = Math.PI / 2;

  const nose = add(new THREE.ConeGeometry(0.32, 0.95, 8), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -2.22;

  const tail = add(new THREE.CylinderGeometry(0.5, 0.22, 0.9, 8), accentMat);
  tail.rotation.x = Math.PI / 2;
  tail.position.z = 2.15;

  // Main wings and horizontal stabilizers.
  add(wingGeometry(1, 1.7, 1.0, 3.4), bodyMat);
  add(wingGeometry(-1, 1.7, 1.0, 3.4), bodyMat);
  add(wingGeometry(1, 0.8, 0.45, 1.45), accentMat).position.z = 1.75;
  add(wingGeometry(-1, 0.8, 0.45, 1.45), accentMat).position.z = 1.75;

  // Tail fin.
  add(finGeometry(), accentMat);

  // Canopy.
  const canopyGeo = new THREE.SphereGeometry(0.52, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  canopyGeo.scale(1, 0.72, 1.85);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x183b57,
    metalness: 0.45,
    roughness: 0.12,
    emissive: 0x081c2b,
    flatShading: true,
  });
  add(canopyGeo, canopyMat).position.set(0, 0.42, -0.85);

  // Exhaust glow.
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: 0xffb35c,
    emissive: 0xff7a2f,
    emissiveIntensity: 1.4,
    flatShading: true,
  });
  add(new THREE.CylinderGeometry(0.24, 0.3, 0.25, 8), exhaustMat).position.z = 2.72;

  // Spinning propeller at the nose.
  const propeller = new THREE.Group();
  propeller.position.z = -2.72;
  group.add(propeller);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x33291f, flatShading: true, roughness: 0.7 });
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.7, 0.06), bladeMat);
    blade.rotation.z = i * (Math.PI / 2);
    blade.castShadow = true;
    propeller.add(blade);
  }
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 8), bodyMat);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.z = -0.18;
  propeller.add(spinner);

  // Trail anchors sit just behind the wingtips.
  const wingtips: [THREE.Object3D, THREE.Object3D] = [new THREE.Object3D(), new THREE.Object3D()];
  wingtips[0].position.set(3.35, 0.04, 0.55);
  wingtips[1].position.set(-3.35, 0.04, 0.55);
  group.add(wingtips[0], wingtips[1]);

  return { group, propeller, wingtips, bodyMaterials };
}
