import * as THREE from 'three';

/**
 * Filtered PCF coordinates, then a hard threshold: clean cel-shadow edges
 * without the one-texel staircase or per-pixel dithering.
 * Applied once, before any material compiles.
 */
const chunk = THREE.ShaderChunk.shadowmap_pars_fragment
  .replace(
    /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;/g,
    'float phi = 0.0;',
  )
  .replace(
    /return mix\( 1\.0, shadow, shadowIntensity \);/g,
    'return mix( 1.0, step( 0.5, shadow ), shadowIntensity );',
  );
THREE.ShaderChunk.shadowmap_pars_fragment = chunk;
