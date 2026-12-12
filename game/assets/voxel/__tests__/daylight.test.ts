import { describe, expect, it } from 'vitest';
import { skyNightBlend, worldLighting } from '../daylight.ts';

describe('world lighting', () => {
  it('keeps night readable and gives sunset a warm color', () => {
    const noon = worldLighting(12), dusk = worldLighting(17.7), night = worldLighting(23);
    expect(noon.sunIntensity).toBeGreaterThan(dusk.sunIntensity);
    expect(dusk.sunIntensity).toBeGreaterThan(night.sunIntensity);
    expect(dusk.sunColor[0]).toBeGreaterThan(dusk.sunColor[2] * 1.5);
    expect(night.sunColor[2]).toBeGreaterThan(night.sunColor[0]);
    expect(night.skyIntensity).toBeGreaterThan(.7);
    expect(worldLighting(0)).toEqual(worldLighting(24));
  });

  it('blends through the middle of twilight in both directions', () => {
    expect(skyNightBlend(17)).toBe(0);
    expect(skyNightBlend(18)).toBeGreaterThan(0);
    expect(skyNightBlend(19)).toBeGreaterThan(skyNightBlend(18));
    expect(skyNightBlend(19)).toBeLessThan(1);
    expect(skyNightBlend(20)).toBe(1);
    expect(skyNightBlend(5)).toBeCloseTo(skyNightBlend(19));
    expect(skyNightBlend(6)).toBeCloseTo(skyNightBlend(18));
    expect(skyNightBlend(0)).toBe(skyNightBlend(24));
  });

  it('changes the direction in steps while its color and strength can continue to blend', () => {
    const morning = worldLighting(8), next = worldLighting(8.04);
    expect(next.sunDirection).toEqual(morning.sunDirection);
    expect(next.sunIntensity).not.toBe(morning.sunIntensity);
    expect(worldLighting(17).sunDirection).not.toEqual(morning.sunDirection);
    for (let hour = 0; hour < 24; hour += .25) {
      const { sunDirection } = worldLighting(hour);
      expect(sunDirection[1]).toBeLessThan(-.25);
      expect(Math.hypot(...sunDirection)).toBeCloseTo(1);
    }
  });
});
