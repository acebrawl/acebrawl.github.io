import { WEAPON } from './constants.js';
import type { EntityState } from './types.js';

export interface HitClaim {
  targetId: string;
  timestamp: number;
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

/** Plausibility checks for hit claims, run by the peer acting as host. */
export function validateHitClaim(
  claim: HitClaim,
  shooter: EntityState,
  target: EntityState,
  now: number,
  lastClaimAt: number,
): ValidationResult {
  if (!shooter.alive) return { valid: false, reason: 'shooter-dead' };
  if (!target.alive || target.hp <= 0) return { valid: false, reason: 'target-dead' };

  const dx = shooter.pos.x - target.pos.x;
  const dy = shooter.pos.y - target.pos.y;
  const dz = shooter.pos.z - target.pos.z;
  if (dx * dx + dy * dy + dz * dz > WEAPON.HIT_VALIDATION_RANGE ** 2) {
    return { valid: false, reason: 'out-of-range' };
  }
  if (Math.abs(now - claim.timestamp) > 2000) return { valid: false, reason: 'stale-timestamp' };
  if (now - lastClaimAt < WEAPON.HIT_CLAIM_MIN_INTERVAL_MS) return { valid: false, reason: 'fire-rate' };
  return { valid: true };
}
