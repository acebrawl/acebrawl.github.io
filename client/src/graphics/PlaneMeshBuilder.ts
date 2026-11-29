import * as THREE from 'three';
import { PALETTE } from './palette';

export interface PlaneVisual {
  group: THREE.Group;
  propeller: THREE.Group;
  wingtips: [THREE.Object3D, THREE.Object3D];
  /** Wing-cannon attachment points for muzzle flashes. */
  muzzles: [THREE.Object3D, THREE.Object3D];
  /** Materials that can be flashed white on a confirmed hit. */
  bodyMaterials: THREE.MeshToonMaterial[];
}

interface FuselageStation {
  z: number;
  rx: number;
  ryTop: number;
  ryBot: number;
  yCenter: number;
}

/**
 * Adds a painterly 2-band cel-shaded look + crisp Fresnel rim-light so planes
 * match the bold illustrated Mediterranean aesthetic.
 */
function applyStylizedShader(material: THREE.Material, rimColor = 0x9fd8ef, strength = 0.14): void {
  const rim = new THREE.Color(rimColor);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rim };
    shader.uniforms.uRimStrength = { value: strength };
    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform float uRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        vec3 viewDirF = normalize(vViewPosition);
        float facing = clamp(dot(normalize(normal), viewDirF), 0.0, 1.0);
        // Only the true silhouette catches the rim: a tight, sharpened band.
        float fresnelF = pow(smoothstep(0.78, 0.97, 1.0 - facing), 2.0);
        gl_FragColor.rgb += uRimColor * fresnelF * uRimStrength;
        #include <dithering_fragment>
        `,
      );
  };
  material.customProgramCacheKey = () => `plane-cel-${rimColor}-${strength}`;
}

/** Four hard toon steps; unlike PBR this keeps the livery colour saturated. */
function createToonGradient(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array([110, 110, 110, 255, 165, 165, 165, 255, 215, 215, 215, 255, 255, 255, 255, 255]),
    4, 1, THREE.RGBAFormat,
  );
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Inverted-hull ink outline material for crisp cartoon silhouettes. */
function createOutlineMaterial(thickness = 0.028): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    // Nudge the outline depth back so it can't z-fight with the hull.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    uniforms: {
      uColor: { value: new THREE.Color(PALETTE.ink) },
      uThickness: { value: thickness },
    },
    vertexShader: `
      uniform float uThickness;
      void main() {
        vec3 pos = position + normal * uThickness;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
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

/** Smooth lofted fuselage tapering cleanly to a vertical tail edge (no exhaust pipe). */
function buildFuselageGeometry(): THREE.BufferGeometry {
  const stations: FuselageStation[] = [
    { z: -2.55, rx: 0.20, ryTop: 0.20, ryBot: 0.20, yCenter: 0.0 },
    { z: -2.25, rx: 0.36, ryTop: 0.35, ryBot: 0.34, yCenter: 0.0 },
    { z: -1.65, rx: 0.45, ryTop: 0.44, ryBot: 0.41, yCenter: 0.02 },
    { z: -0.95, rx: 0.49, ryTop: 0.47, ryBot: 0.44, yCenter: 0.03 },
    { z: -0.25, rx: 0.47, ryTop: 0.48, ryBot: 0.42, yCenter: 0.03 },
    { z: 0.55, rx: 0.39, ryTop: 0.44, ryBot: 0.35, yCenter: 0.04 },
    { z: 1.35, rx: 0.27, ryTop: 0.39, ryBot: 0.26, yCenter: 0.06 },
    { z: 2.05, rx: 0.16, ryTop: 0.34, ryBot: 0.17, yCenter: 0.08 },
    { z: 2.55, rx: 0.075, ryTop: 0.29, ryBot: 0.10, yCenter: 0.10 },
    { z: 2.95, rx: 0.018, ryTop: 0.22, ryBot: 0.04, yCenter: 0.11 },
  ];

  const radialSegments = 24;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    for (let r = 0; r <= radialSegments; r++) {
      const theta = (r / radialSegments) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const ry = sinT >= 0 ? st.ryTop : st.ryBot;
      const x = cosT * st.rx;
      const y = st.yCenter + sinT * ry;
      positions.push(x, y, st.z);

      // Subtle baked vertex AO: slightly darker belly and tail-root crease.
      const bellyAo = 0.84 + 0.16 * THREE.MathUtils.clamp((sinT + 1) * 0.5, 0, 1);
      const tailAo = s >= 6 ? 0.92 : 1.0;
      const ao = bellyAo * tailAo;
      colors.push(ao, ao, ao);
    }
  }

  const ringStride = radialSegments + 1;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let r = 0; r < radialSegments; r++) {
      const a = s * ringStride + r;
      const b = a + 1;
      const c = (s + 1) * ringStride + r;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  // Cap front & rear cleanly.
  const noseCenterIdx = positions.length / 3;
  positions.push(0, stations[0].yCenter, stations[0].z - 0.06);
  colors.push(0.95, 0.95, 0.95);
  for (let r = 0; r < radialSegments; r++) {
    indices.push(noseCenterIdx, r + 1, r);
  }

  const tailLast = stations[stations.length - 1];
  const tailCenterIdx = positions.length / 3;
  positions.push(0, tailLast.yCenter, tailLast.z + 0.04);
  colors.push(0.9, 0.9, 0.9);
  const lastRingStart = (stations.length - 1) * ringStride;
  for (let r = 0; r < radialSegments; r++) {
    indices.push(tailCenterIdx, lastRingStart + r, lastRingStart + r + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth airfoil-section wing with sweep, taper, dihedral, and root vertex AO. */
function buildWingGeometry(
  side: 1 | -1,
  rootX: number,
  span: number,
  rootChord: number,
  tipChord: number,
  sweepZ: number,
  dihedralY: number,
  thickness: number,
): THREE.BufferGeometry {
  const spanStations = [0, 0.35, 0.78, 0.96, 1.0];
  const profilePoints = 16; // around airfoil cross-section
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < spanStations.length; i++) {
    const t = spanStations[i];
    const x = side * THREE.MathUtils.lerp(rootX, span, t);
    const chord = THREE.MathUtils.lerp(rootChord, tipChord, t);
    const leZ = -rootChord * 0.45 + sweepZ * t;
    const yBase = dihedralY * t;
    // Tip rounds down in thickness for a clean sculpted edge.
    const thickScale = t >= 0.99 ? 0.18 : 1.0 - t * 0.55;
    const halfThick = thickness * thickScale;
    const rootAo = 0.78 + 0.22 * THREE.MathUtils.clamp(t / 0.35, 0, 1);

    for (let p = 0; p <= profilePoints; p++) {
      const u = (p / profilePoints) * Math.PI * 2;
      // Parameterize airfoil from leading edge (cos = 1) to trailing edge (cos = -1).
      const chordFrac = (1 - Math.cos(u)) * 0.5; // 0 at LE, 1 at TE
      const camber = Math.sin(u) * halfThick * Math.pow(1 - chordFrac * 0.65, 0.75);
      const z = leZ + chordFrac * chord;
      const y = yBase + camber;
      positions.push(x, y, z);

      const underAo = Math.sin(u) < 0 ? 0.92 : 1.0;
      const ao = rootAo * underAo;
      colors.push(ao, ao, ao);
    }
  }

  const stride = profilePoints + 1;
  for (let i = 0; i < spanStations.length - 1; i++) {
    for (let p = 0; p < profilePoints; p++) {
      const a = i * stride + p;
      const b = a + 1;
      const c = (i + 1) * stride + p;
      const d = c + 1;
      if (side === 1) {
        indices.push(a, b, c);
        indices.push(b, d, c);
      } else {
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }
  }

  // Cap wingtip.
  const lastStart = (spanStations.length - 1) * stride;
  const tipCenterIdx = positions.length / 3;
  const tipLeZ = -rootChord * 0.45 + sweepZ;
  positions.push(side * (span + 0.04), dihedralY, tipLeZ + tipChord * 0.45);
  colors.push(1, 1, 1);
  for (let p = 0; p < profilePoints; p++) {
    if (side === 1) {
      indices.push(tipCenterIdx, lastStart + p, lastStart + p + 1);
    } else {
      indices.push(tipCenterIdx, lastStart + p + 1, lastStart + p);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Sleek swept vertical tail fin with airfoil cross-section. */
function buildFinGeometry(): THREE.BufferGeometry {
  const heightStations = [0, 0.35, 0.75, 0.95, 1.0];
  const profilePoints = 14;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < heightStations.length; i++) {
    const t = heightStations[i];
    const y = 0.20 + t * 1.25;
    const chord = THREE.MathUtils.lerp(1.42, 0.52, t);
    const leZ = THREE.MathUtils.lerp(1.48, 2.38, t);
    const halfThick = THREE.MathUtils.lerp(0.068, 0.018, t);
    const rootAo = 0.80 + 0.20 * THREE.MathUtils.clamp(t / 0.35, 0, 1);

    for (let p = 0; p <= profilePoints; p++) {
      const u = (p / profilePoints) * Math.PI * 2;
      const chordFrac = (1 - Math.cos(u)) * 0.5;
      const x = Math.sin(u) * halfThick * Math.pow(1 - chordFrac * 0.7, 0.75);
      const z = leZ + chordFrac * chord;
      positions.push(x, y, z);
      colors.push(rootAo, rootAo, rootAo);
    }
  }

  const stride = profilePoints + 1;
  for (let i = 0; i < heightStations.length - 1; i++) {
    for (let p = 0; p < profilePoints; p++) {
      const a = i * stride + p;
      const b = a + 1;
      const c = (i + 1) * stride + p;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const lastStart = (heightStations.length - 1) * stride;
  const tipCenterIdx = positions.length / 3;
  positions.push(0, 1.48, 2.64);
  colors.push(1, 1, 1);
  for (let p = 0; p < profilePoints; p++) {
    indices.push(tipCenterIdx, lastStart + p + 1, lastStart + p);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth ogive nose spinner using LatheGeometry. */
function buildSpinnerGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = 0.20 * Math.pow(1 - t, 0.65);
    const y = t * 0.44;
    pts.push(new THREE.Vector2(r, y));
  }
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a polished stylized fighter plane matching the sleek reference silhouette. Local forward is -Z. */
export function buildPlaneMesh(color: number): PlaneVisual {
  const group = new THREE.Group();
  const bodyMaterials: THREE.MeshToonMaterial[] = [];
  const gradientMap = createToonGradient();

  const bodyMat = new THREE.MeshToonMaterial({
    color,
    vertexColors: true,
    gradientMap,
    emissive: new THREE.Color(color).multiplyScalar(0.05),
    // Back faces cast the shadow volume, which avoids acne on the low-poly hull.
    shadowSide: THREE.BackSide,
  });
  applyStylizedShader(bodyMat, 0x9fd8ef, 0.06);

  const accentMat = new THREE.MeshToonMaterial({
    color: new THREE.Color(color).multiplyScalar(0.74),
    vertexColors: true,
    gradientMap,
    emissive: new THREE.Color(color).multiplyScalar(0.04),
    shadowSide: THREE.BackSide,
  });
  applyStylizedShader(accentMat, 0x9fd8ef, 0.05);

  bodyMaterials.push(bodyMat, accentMat);

  const outlineMat = createOutlineMaterial(0.026);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, withOutline = true): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    // Airframes cast cel shadows but do not receive them: the low-poly hull
    // self-shadow flickers badly with the hard binary shadow map.
    group.add(mesh);
    if (withOutline) {
      const outline = new THREE.Mesh(geometry, outlineMat);
      mesh.add(outline);
    }
    return mesh;
  };

  // Sculpted fuselage (no rear exhaust pipe).
  add(buildFuselageGeometry(), bodyMat);

  // Main wings with slight dihedral, swept leading edge, and classic roundels.
  const mainWingY = -0.04;
  const mainWingZ = -0.25;
  const roundelBlue = new THREE.MeshBasicMaterial({ color: 0x2059a8 });
  const roundelWhite = new THREE.MeshBasicMaterial({ color: 0xfff8eb });
  const roundelRed = new THREE.MeshBasicMaterial({ color: 0xff4d4d });
  const rOuterGeo = new THREE.CircleGeometry(0.32, 18);
  const rMidGeo = new THREE.CircleGeometry(0.21, 18);
  const rInnerGeo = new THREE.CircleGeometry(0.10, 18);

  for (const side of [1, -1] as const) {
    const wing = add(buildWingGeometry(side, 0.36, 3.55, 1.62, 0.82, 0.48, 0.26, 0.085), bodyMat);
    wing.position.set(0, mainWingY, mainWingZ);

    // Top wing roundel.
    const rGroup = new THREE.Group();
    rGroup.position.set(side * 2.38, mainWingY + 0.175 + 0.06, mainWingZ + 0.18);
    rGroup.rotation.x = -Math.PI / 2;
    rGroup.rotation.y = side * -0.073;
    const ro = new THREE.Mesh(rOuterGeo, roundelBlue);
    const rm = new THREE.Mesh(rMidGeo, roundelWhite);
    rm.position.z = 0.002;
    const ri = new THREE.Mesh(rInnerGeo, roundelRed);
    ri.position.z = 0.004;
    rGroup.add(ro, rm, ri);
    group.add(rGroup);
  }

  // Horizontal stabilizers near the tail.
  const tailY = 0.13;
  const tailZ = 2.02;
  for (const side of [1, -1] as const) {
    const stab = add(buildWingGeometry(side, 0.12, 1.48, 0.82, 0.42, 0.28, 0.05, 0.048), accentMat);
    stab.position.set(0, tailY, tailZ);
  }

  // Vertical tail fin.
  add(buildFinGeometry(), accentMat);

  // Glossy stylized canopy.
  const canopyGeo = new THREE.SphereGeometry(0.44, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  canopyGeo.scale(0.76, 0.72, 1.85);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x1a496e,
    metalness: 0.12,
    roughness: 0.18,
    envMapIntensity: 0.9,
    emissive: 0x092238,
  });
  applyStylizedShader(canopyMat, 0xe4f7ff, 0.45);
  add(canopyGeo, canopyMat).position.set(0, 0.34, -0.78);

  // Spinning nose propeller + translucent blur disc + smooth ogive spinner.
  const propeller = new THREE.Group();
  propeller.position.z = -2.56;
  group.add(propeller);

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x26282e,
    metalness: 0.4,
    roughness: 0.32,
  });
  const bladeGeo = new THREE.BoxGeometry(0.11, 1.55, 0.035);
  for (let i = 0; i < 2; i++) {
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.rotation.z = i * (Math.PI / 2);
    blade.rotation.y = 0.18;
    blade.castShadow = true;
    propeller.add(blade);
  }
  const blurDisc = new THREE.Mesh(
    new THREE.RingGeometry(0.22, 0.82, 24),
    new THREE.MeshBasicMaterial({
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  propeller.add(blurDisc);
  const spinner = new THREE.Mesh(buildSpinnerGeometry(), bodyMat);
  spinner.castShadow = true;
  propeller.add(spinner);

  // Trail anchors sit just behind the swept wingtips.
  const wingtips: [THREE.Object3D, THREE.Object3D] = [new THREE.Object3D(), new THREE.Object3D()];
  wingtips[0].position.set(3.52, mainWingY + 0.26, mainWingZ + 0.45);
  wingtips[1].position.set(-3.52, mainWingY + 0.26, mainWingZ + 0.45);
  group.add(wingtips[0], wingtips[1]);

  // Wing cannon muzzles, matching getMuzzlePosition() in the flight model.
  const muzzles: [THREE.Object3D, THREE.Object3D] = [new THREE.Object3D(), new THREE.Object3D()];
  muzzles[0].position.set(1.7, -0.05, -0.5);
  muzzles[1].position.set(-1.7, -0.05, -0.5);
  group.add(muzzles[0], muzzles[1]);

  return { group, propeller, wingtips, muzzles, bodyMaterials };
}
