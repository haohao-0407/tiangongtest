import { SUN_OUTGOING_DIRECTION } from './asset-refs.ts';

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const sunLength = Math.hypot(...SUN_OUTGOING_DIRECTION);
const zenith = [.075,.27,.82];
const horizonColor = [.48,.72,1.05];
const ground = [.035,.045,.04];
const sunColor = [1,.72,.42];

export function daySkyColor(x: number, y: number, z: number) {
  const up = clamp(y), horizon = Math.exp(-up * 5.5);
  const edge = clamp((y + .12) / .14);
  const skyWeight = edge * edge * (3 - 2 * edge);
  const alignment = clamp(-(x * SUN_OUTGOING_DIRECTION[0] + y * SUN_OUTGOING_DIRECTION[1] + z * SUN_OUTGOING_DIRECTION[2]) / sunLength);
  // Keep the broad halo, leaving the direct sun to the directional light.
  const glow = alignment ** 64 * 1.8 + alignment ** 8 * .18;
  return zenith.map((channel,i) => ground[i]! * (1 - skyWeight) +
    (channel * (.45 + .9 * up) + horizonColor[i]! * horizon * .75 + glow * sunColor[i]!) * skyWeight);
}

export function nightSkyColor(latitude: number) {
  const horizon = Math.exp(-Math.abs(latitude) * 8 / Math.PI);
  return [.009 + .035*horizon,.012 + .037*horizon,.036 + .06*horizon];
}
