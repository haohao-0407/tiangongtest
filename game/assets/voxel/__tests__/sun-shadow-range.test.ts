import { describe, expect, it } from 'vitest';
import { stableSunShadowDistance } from '../sun-shadow-range.ts';

describe('stable sun shadow distance', () => {
  it('covers newly visible ground immediately, with a bounded far range', () => {
    expect(stableSunShadowDistance(90, 100)).toBe(100);
    expect(stableSunShadowDistance(101, 100)).toBe(128);
    expect(stableSunShadowDistance(144, 100)).toBe(160);
    expect(stableSunShadowDistance(320, 160)).toBe(192);
  });

  it('keeps the same cascade split near a threshold and releases unused range after zooming in', () => {
    expect(stableSunShadowDistance(99, 128)).toBe(128);
    expect(stableSunShadowDistance(126, 160)).toBe(160);
    expect(stableSunShadowDistance(95, 192)).toBe(128);
    expect(stableSunShadowDistance(92, 128)).toBe(100);
  });
});
