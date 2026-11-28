import { WEAPON, type EntityState } from '@ace-brawl/shared';

export interface HitClaim {
  targetId: string;
  timestamp: number;
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

/** Server-side plausibility checks for client-reported hits. */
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
  const distanceSq = dx * dx + dy * dy + dz * dz;
  if (distanceSq > WEAPON.HIT_VALIDATION_RANGE * WEAPON.HIT_VALIDATION_RANGE) {
    return { valid: false, reason: 'out-of-range' };
  }

  const age = Math.abs(now - claim.timestamp);
  if (age > 2000) return { valid: false, reason: 'stale-timestamp' };

  if (now - lastClaimAt < WEAPON.HIT_CLAIM_MIN_INTERVAL_MS) {
    return { valid: false, reason: 'fire-rate' };
  }

  return { valid: true };
}
