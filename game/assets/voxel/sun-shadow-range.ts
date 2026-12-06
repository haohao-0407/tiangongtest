export const NEAR_SUN_SHADOW_DISTANCE = 100;
const MAX_SHADOW_DISTANCE = 192;
const SHADOW_RANGES = [NEAR_SUN_SHADOW_DISTANCE, 128, 160, MAX_SHADOW_DISTANCE] as const;
const SHRINK_MARGIN = 8;

/** Expand as soon as visible ground needs it. Shrink only after crossing the lower band. */
export function stableSunShadowDistance(required: number, current: number): number {
  const next = SHADOW_RANGES.find(range => range >= required) ?? MAX_SHADOW_DISTANCE;
  if (next >= current) return next;
  const withMargin = SHADOW_RANGES.find(range => range >= required + SHRINK_MARGIN) ?? MAX_SHADOW_DISTANCE;
  return Math.min(current, withMargin);
}
