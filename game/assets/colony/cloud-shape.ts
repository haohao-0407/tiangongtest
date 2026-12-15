// The 2D cloud silhouette used by the HTML opening.
// Each block specifies center offsets and size relative to the main block.
export const CLOUD_CLUSTER = [
  [0, 0, 1, 1],
  [.58, .16, .52, .66],
  [-.46, -.26, .46, .6],
  [.06, -.52, .42, .46],
] as const;

// Height, width fraction, opacity, phase and loop time for both opening layers.
export const INTRO_CLOUDS = [
    [12, .13, .68, .21, 68], [24, .21, .93, .70, 38], [44, .16, .82, .20, 50],
    [57, .12, .67, .82, 63], [73, .23, .92, .39, 40], [87, .16, .76, .71, 56],
  ] as const;
