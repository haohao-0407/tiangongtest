import { smooth } from '../colony/plaza.ts';

type RGB = [number, number, number];
const mix = (from: RGB, to: RGB, weight: number): RGB => [
  from[0] + (to[0] - from[0]) * weight,
  from[1] + (to[1] - from[1]) * weight,
  from[2] + (to[2] - from[2]) * weight,
];

export function worldLighting(hour: number) {
  const sunHeight = Math.cos((hour - 12) * Math.PI / 12);
  const daylight = smooth((sunHeight + .15) / .91);
  const twilight = smooth((sunHeight + .29) / .32) * (1 - smooth((sunHeight - .10) / .57));
  const sunlight = smooth((sunHeight + .22) / .48);
  const sunColor = mix(mix([.63,.77,1],[1,.94,.83],sunlight),[1,.55,.29],twilight * .8);
  const skyColor = mix(mix([.68,.79,1],[.96,.99,1],daylight),[1,.83,.72],twilight * .30);

  // Quantize the direction alone so normal-speed days do not invalidate cached
  // shadow projections on every lighting update.
  const angle = (Math.round(hour*6)/6 - 12) * Math.PI / 12;
  const elevation = .33 + .53 * Math.max(0, Math.cos(angle));
  const azimuth = .71 + angle * 1.35;
  const solarDirection: RGB = [-Math.cos(elevation)*Math.sin(azimuth),-Math.sin(elevation),-Math.cos(elevation)*Math.cos(azimuth)];
  const direction = mix([.38,-.79,-.48],solarDirection,smooth((Math.cos(angle) + .22) / .50));
  const length = Math.hypot(...direction);
  return {
    sunDirection: [direction[0]/length,direction[1]/length,direction[2]/length] as RGB,
    sunIntensity: .53 + 2.29 * daylight + .43 * twilight,
    sunColor,
    skyIntensity: .76 + .20 * daylight,
    skyColor,
    shadowIntensity: .66 + .20 * daylight,
  };
}

export function skyNightBlend(hour: number): number {
  const sunHeight = Math.cos((hour - 12) * Math.PI / 12);
  return 1 - smooth((sunHeight + .45) / .66);
}
