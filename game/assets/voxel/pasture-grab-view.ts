import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import type { World } from '@forgeax/engine/ecs';
import { createBoxGeometry } from '@forgeax/engine/geometry';
import { Materials } from '@forgeax/engine/render';
import { RenderQueue, type AssetHandle } from '@forgeax/engine/types';
import type { ColonySimulation } from '../colony/simulation.ts';
import type { PastureDropStatus } from '../colony/pasture.ts';
import type { ZoneCell } from '../colony/zone-cells.ts';
import { appendModelPose, InstancedModels } from './instanced-models.ts';
import type { VoxelWorld } from './model.ts';
import type { ScreenPoint } from './zone-selection.ts';

type DropTarget = ReturnType<ColonySimulation['pastureDropTargets']>[number];
export type PastureCapacityLabel = {
  id: string; point: ScreenPoint; used: number; capacity: number; fits: number;
  status: PastureDropStatus; landing: boolean;
};

/** Highlight actual internal cells with scene depth, and project the figures separately for the HUD. */
export class PastureGrabView {
  private mesh: AssetHandle<'mesh'>;
  private materials: AssetHandle<'material'>[];
  private candidates: InstancedModels<'space'>;
  private landing: InstancedModels<'tile'>;
  private candidateKey = '';
  private landingKey = '';

  constructor(world: World, private assets: AssetRegistry) {
    this.mesh = assets.create(createBoxGeometry(.91, .018, .91).unwrap()).unwrap();
    const colors: [number, number, number, number][] = [[.37, 1, .44, .47], [1, .88, .29, .86]];
    this.materials = colors.map(color => assets.create(Materials.unlit(color, {
      queue: RenderQueue.Transparent,
      renderState: { depthWriteEnabled: false, blend: {
        color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      } },
    })).unwrap());
    this.candidates = new InstancedModels(world, new Map([['space', this.mesh]]), '可放入的牧场空地', false, [this.materials[0]!]);
    this.landing = new InstancedModels(world, new Map([['tile', this.mesh]]), '动物落点', false, [this.materials[1]!]);
  }

  update(terrain: VoxelWorld, targets: readonly DropTarget[], drop: ZoneCell | null,
    project: (x: number, y: number, z: number) => ScreenPoint, targetsChanged: boolean, release: boolean) {
    if (targetsChanged) {
      const cells = targets.filter(target => target.status === 'available').flatMap(target => target.cells);
      const key = terrain.revision + ':' + cells.join(';');
      if (key !== this.candidateKey) {
        const rows: number[] = [];
        for (const [x, z] of cells) appendModelPose(rows, x + .5, terrain.terrainHeight(x, z) + .033, z + .5, 0, 1);
        this.candidates.update('space', rows);
        this.candidateKey = key;
      }
    }
    const selected = drop && targets.find(target => target.status === 'available' &&
      target.cells.some(([x, z]) => x === drop[0] && z === drop[1]));
    const landingKey = drop && (selected || release) ? terrain.revision + ':' + drop.join(',') : '';
    if (landingKey !== this.landingKey) {
      const rows: number[] = [];
      if (drop && (selected || release)) {
        const [x, z] = drop;
        appendModelPose(rows, x + .5, terrain.terrainHeight(x, z) + .066, z + .5, 0, 1);
      }
      this.landing.update('tile', rows);
      this.landingKey = landingKey;
    }
    return targets.flatMap(({ id, center, used, capacity, fits, status }): PastureCapacityLabel[] => {
      const point = project(...center);
      if (!point.every(axis => axis >= 0 && axis <= 1)) return [];
      return [{ id, point, used, capacity, fits, status, landing: selected ? selected.id === id : false }];
    });
  }

  clear() {
    this.candidates.update('space', []);
    this.landing.update('tile', []);
    this.candidateKey = '';
    this.landingKey = '';
  }

  dispose() {
    this.clear();
    this.assets.release(this.mesh).unwrap();
    for (const material of this.materials) this.assets.release(material).unwrap();
  }
}
