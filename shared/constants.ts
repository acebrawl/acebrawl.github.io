/**
 * Shared simulation constants. Kept free of any rendering dependency so both
 * the browser client and the authoritative server agree on the rules.
 */

export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;

/** The playable arena: 2000 x 2000 horizontally, water at Y = -200. */
export const WORLD = {
  HALF_X: 1000,
  HALF_Z: 1000,
  WATER_Y: -200,
  CEILING_Y: 700,
  SPAWN_Y: 140,
  BOUNDS_PADDING: 30,
} as const;

/** Arcade flight tuning. Speeds are metres per second. */
export const FLIGHT = {
  // Tight speed band: cruising stays steady instead of drifting to extremes.
  MIN_SPEED: 120,
  CRUISE_SPEED: 145,
  MAX_SPEED: 170,
  BOOST_BONUS: 30,

  THROTTLE_RATE: 0.55,
  BOOST_DRAIN: 0.3,
  BOOST_REGEN: 0.06,
  BOOST_REGEN_DELAY: 1.5,

  STEER_LAMBDA: 3.2,
  STEER_GAIN: 1.4,
  BANK_LAMBDA: 2.6,
  BANK_PER_TURN: 2.4,
  MAX_AUTO_BANK: 0.85,
  MANUAL_BANK_RATE: 2.0,
  MAX_MANUAL_BANK: Math.PI,

  GRAVITY: 9.8,
  STALL_SPEED: 95,
  STALL_PITCH_LAMBDA: 1.1,
  INVERTED_SINK: 14,

  COLLISION_RADIUS: 6,
} as const;

/** Camera feel. */
export const CAMERA = {
  FOV_CRUISE: 60,
  FOV_BOOST: 78,
  FOV_BRAKE: 52,
  FOV_ZOOM: 38,
  FOV_LAMBDA: 3.5,
  POSITION_LAMBDA: 16,
  ROTATION_LAMBDA: 8.0,
  /** Camera banks with the aircraft so A/D rolls feel connected to the view. */
  ROLL_INHERITANCE: 1,
  OFFSET: { x: 0, y: 3.2, z: 10.5 },
  LOOK_AHEAD: 28,
} as const;

/** Weapon tuning (used from Phase 2 onward). */
export const WEAPON = {
  FIRE_RATE_HZ: 12,
  MUZZLE_VELOCITY: 450,
  PROJECTILE_POOL_SIZE: 200,
  PROJECTILE_LIFETIME: 2.5,
  SPREAD_DEG: 0.6,
  DAMAGE: 12,
  MAGNET_CONE_DEG: 2.5,
  LEAD_RANGE: 600,
  LEAD_CONE_DEG: 25,

  /** Server-side sanity limits for hit claims. */
  HIT_VALIDATION_RANGE: 700,
  HIT_CLAIM_MIN_INTERVAL_MS: 45,
} as const;

/** Match / respawn tuning (used from Phase 3 onward). */
export const MATCH = {
  RESPAWN_MS: 3000,
  DURATION_MS: 5 * 60 * 1000,
  PODIUM_MS: 15000,
  MAX_HP: 100,
  /** Brief damage immunity after spawning so pilots can't be spawn-camped. */
  RESPAWN_INVULNERABILITY_MS: 900,
} as const;

/** Distinct vibrant plane colours assigned to pilots. */
export const PILOT_COLORS = [
  0xff4d4d, 0x4da3ff, 0xffd24d, 0x6ee7a8, 0xc77dff, 0xff8c42,
  0x4de1e1, 0xf26bb0,
] as const;
