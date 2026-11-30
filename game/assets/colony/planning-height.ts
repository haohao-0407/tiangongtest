const palettes = {
  farm: ['#284a22', '#90bd65', '#f0f9db'],
  pasture: ['#60411e', '#d8ad69', '#fff4d8'],
  stockpile: ['#224751', '#75baca', '#e9f8fc'],
  chop: ['#684318', '#e5b269', '#fff1d9'],
  level: ['#294a38', '#b8f3aa', '#fcfff4'],
} as const;

type PlanningPalette = keyof typeof palettes;
const MAX_DELTA = 128;

function makeRamp([shadow, base, tint]: readonly string[]) {
  const rgb = (hex: string) => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
  const center = rgb(base), dark = rgb(shadow), light = rgb(tint);
  return Array.from({ length: 2 * MAX_DELTA + 1 }, (_, index) => {
    const delta = index - MAX_DELTA;
    const end = delta < 0 ? dark : light;
    // Give nearby steps the most contrast, then ease into the ends of the ramp.
    const amount = 1 - .62 ** Math.abs(delta);
    const channels = center.map((channel, i) => Math.round(channel + (end[i] - channel) * amount));
    return {
      hex: '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join(''),
      linear: channels.map(channel => {
        const value = channel / 255;
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
      }),
    };
  });
}

const ramps = {
  farm: makeRamp(palettes.farm),
  pasture: makeRamp(palettes.pasture),
  stockpile: makeRamp(palettes.stockpile),
  chop: makeRamp(palettes.chop),
  level: makeRamp(palettes.level),
};

export function planningHeightColor(palette: PlanningPalette, heightDelta: number) {
  return ramps[palette][Math.max(0, Math.min(2 * MAX_DELTA, heightDelta + MAX_DELTA))];
}
