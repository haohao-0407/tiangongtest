import type { World } from '@forgeax/engine/ecs';
import type { AssetHandle } from '@forgeax/engine/types';
import { appendModelPose, InstancedModels } from './instanced-models.ts';
import type { ColonySimulation } from '../colony/simulation.ts';
import type { AnimalPose } from '../colony/animal-activity.ts';
import type { VoxelWorld } from './model.ts';
import { stockAnimalId, visibleWildAnimals, WILD_ANIMAL_KINDS, wildAnimalPose, type WildAnimal, type WildAnimalKind } from './wild-animals.ts';
import type { PlantLandUse } from './wild-plants.ts';

export class WildAnimalView {
  private batches: InstancedModels<WildAnimalKind>;
  private groups = new Map<WildAnimalKind, number[]>(WILD_ANIMAL_KINDS.map(kind => [kind, []]));
  private visible: { id: string; animal: WildAnimal }[] = [];
  private poses: (AnimalPose & { id: string; kind: WildAnimalKind; young: boolean; state: 'wild' | 'ordered' | 'leading' | 'home' })[] = [];
  private source?: VoxelWorld;
  private revision = -1;
  private footprint = '';
  private lastTime = -1;

  constructor(world: World, models: ReadonlyMap<WildAnimalKind, AssetHandle<'mesh'>>, material: AssetHandle<'material'>) {
    this.batches = new InstancedModels(world, models, '野外动物', true, [material]);
  }

  updateHabitat(source: VoxelWorld, land: PlantLandUse, footprint: string) {
    if (source === this.source && source.revision === this.revision && footprint === this.footprint) return;
    this.visible = visibleWildAnimals(source, land).map(animal => ({ id: stockAnimalId(animal), animal }));
    this.source = source; this.revision = source.revision; this.footprint = footprint;
    this.lastTime = -1;
  }

  animate(colony: ColonySimulation, force = false) {
    const time = colony.simulationTime;
    if (!force && time === this.lastTime) return;
    for (const rows of this.groups.values()) rows.length = 0;
    const herd = colony.pastureAnimalPoses();
    const claimed = new Set(herd.map(a => a.id));
    this.poses = herd;
    for (const a of herd) {
      appendModelPose(this.groups.get(a.kind)!, a.x, a.y, a.z, a.yaw, (a.kind === 'chicken' ? .78 : 1) * (a.young ? .62 : 1), a.pitch);
    }
    for (const { id, animal } of this.visible) {
      if (claimed.has(id)) continue;
      const pose = wildAnimalPose(animal, time), young = animal.phase < .16;
      this.poses.push({ id, kind: animal.kind, state: 'wild', young, ...pose });
      appendModelPose(this.groups.get(animal.kind)!, pose.x, pose.y, pose.z, pose.yaw, animal.scale * (young ? .62 : 1), pose.pitch);
    }
    for (const [kind, rows] of this.groups) this.batches.update(kind, rows);
    this.lastTime = time;
  }

  read() { return this.batches.read(); }
  readPoses() { return this.poses; }
  dispose() { this.batches.dispose(); }
}
