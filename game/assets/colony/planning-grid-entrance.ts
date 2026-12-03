import type { ScreenPoint } from '../voxel/zone-selection.ts';

export const PLANNING_GRID_SPREAD = .44;
export const PLANNING_GRID_DROP = .20;
type Point = readonly [number, number, number];
export type PlanningTilePose = readonly [number, number, number, number];
type MoveTile = (pose: PlanningTilePose | null) => void;
type Tile = { diagonal: number; delay: number; move: MoveTile };

/** A wave is laid out once in the camera at entry. Cells revealed by a later pan are already settled. */
export class PlanningGridEntrance {
  private tiles: Tile[] = [];
  private falling: Tile[] = [];
  private next = 0;

  constructor(private readonly time: number, private readonly aspect: number,
    private readonly project: (x: number, y: number, z: number) => ScreenPoint) {}

  add(x: number, y: number, z: number, move: MoveTile) {
    const [sx, sy] = this.project(x, y, z);
    // Include a small margin for tiles that intersect a viewport edge.
    if (sx < -.025 || sx > 1.025 || sy < -.025 || sy > 1.025 || !Number.isFinite(sx + sy)) return;
    const stagger = (Math.floor(x) + 2 * Math.floor(z)) % 3;
    this.tiles.push({ diagonal: sx * this.aspect + sy + stagger * .004, delay: 0, move });
  }

  start() {
    this.tiles.sort((a, b) => a.diagonal - b.diagonal);
    const first = this.tiles[0]?.diagonal ?? 0;
    // Tiny selections should still drop, without making neighboring cells wait across the entire spread.
    const span = Math.max(.3, (this.tiles.at(-1)?.diagonal ?? 0) - first);
    for (const tile of this.tiles) {
      tile.delay = PLANNING_GRID_SPREAD * (tile.diagonal - first) / span;
      tile.move([0, 0, 0, 0]);
    }
    return this.tiles.length > 0;
  }

  advance(time: number, rise: Point) {
    const elapsed = time - this.time;
    while (this.next < this.tiles.length && this.tiles[this.next]!.delay <= elapsed) {
      this.falling.push(this.tiles[this.next++]!);
    }
    let moving = 0;
    for (const tile of this.falling) {
      const progress = Math.min(1, (elapsed - tile.delay) / PLANNING_GRID_DROP);
      const lift = 1 - progress * progress * (3 - 2 * progress);
      tile.move(progress < 1 ? [rise[0] * lift, rise[1] * lift, rise[2] * lift, Math.min(1, progress * 6)] : null);
      if (progress < 1) this.falling[moving++] = tile;
    }
    this.falling.length = moving;
    return this.next < this.tiles.length || moving > 0;
  }

  read() {
    return { waiting: this.tiles.length - this.next, falling: this.falling.length, landed: this.next - this.falling.length };
  }
}

/** Keep the pose attached to a cell even if its render group or mesh is rebuilt. */
export class PlanningGridPoses {
  private readonly moves = new Map<number, { pose: PlanningTilePose }>();

  add(entrance: PlanningGridEntrance, key: number, x: number, y: number, z: number, move: MoveTile) {
    const entry = { pose: [0, 0, 0, 0] as PlanningTilePose };
    let started = false;
    entrance.add(x, y, z, pose => {
      if (!started) {
        started = true;
        this.moves.set(key, entry);
      }
      if (this.moves.get(key) !== entry) return;
      if (pose) entry.pose = pose;
      else this.moves.delete(key);
      move(pose);
    });
  }

  get(key: number) { return this.moves.get(key)?.pose; }
}
