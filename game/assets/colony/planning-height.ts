type RGB = [number, number, number];

// Reserve most of the contrast for the elevations common on generated maps.
// The same elevation keeps its color across tools, selections, and saved zones.
const stops: [number, RGB][] = [
  [0, [34, 25, 66]],
  [4, [70, 48, 106]],
  [10, [208, 161, 133]],
  [16, [242, 218, 161]],
  [128, [255, 251, 231]],
];

const colors = Array.from({ length: 129 }, (_, height) => {
  const upper = stops.findIndex(([level]) => level >= height && level > 0);
  const [low, dark] = stops[upper - 1];
  const [high, light] = stops[upper];
  const t = (height - low) / (high - low);
  const rgb = dark.map((channel, i) => Math.round(channel + t * (light[i] - channel)));
  const hex = '#' + rgb.map(channel => channel.toString(16).padStart(2, '0')).join('');
  const linear = rgb.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return { hex, linear };
});

export function planningHeightColor(height: number) {
  return colors[Math.max(0, Math.min(colors.length - 1, height))];
}
