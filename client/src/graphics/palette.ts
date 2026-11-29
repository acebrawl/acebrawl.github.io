/** Central art palette for the stylized sky-pirate look. */
export const PALETTE = {
  skyTop: 0x1b74d1,
  skyHorizon: 0xb5e6ff,
  /** Painterly atmosphere: pale teal overhead, warm peach near the sun. */
  skyTeal: 0x74c8e0,
  skyWarm: 0xffd2a8,
  haze: 0xc9dcea,
  /** Cloud tones: shaded blue-grey core, crisp sunlit face and warm rim. */
  cloudShadow: 0x7e96b7,
  cloudLit: 0xf4f4ec,
  cloudWarm: 0xffd9a8,
  water: 0x2b86c4,
  waterDeep: 0x0d3f70,
  /** Coastal palette: turquoise shallows fading to abyssal navy. */
  waterShallow: 0x3fc6c2,
  waterAbyss: 0x0b2b5c,
  rock: 0xa06c4d,
  rockDark: 0x7a4f38,
  grass: 0x74c85c,
  grassLight: 0x9ee37a,
  arch: 0xc9a07a,
  cloud: 0xffffff,
  sun: 0xfff6e0,
  /** Low sun toward +Z, matching the lighting direction baked into the sky cubemap. */
  sunDir: { x: 180, y: 140, z: 1000 },
  ink: 0x1c2330,
  hemiSky: 0x87ceeb,
  hemiGround: 0xe09f5a,
  trail: 0xffd98a,
  trailBoost: 0x7fe9ff,
} as const;
