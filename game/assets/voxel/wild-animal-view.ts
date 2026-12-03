import type { World } from '@forgeax/engine/ecs';
import { ray } from '@forgeax/engine/math';
import type { AssetHandle, MeshAsset } from '@forgeax/engine/types';
import { appendModelPose, InstancedModels } from './instanced-models.ts';
import type { ColonySimulation } from '../colony/simulation.ts';
import type { AnimalPose } from '../colony/animal-activity.ts';
import type { VoxelWorld } from './model.ts';
import { stockAnimalId, visibleWildAnimals, WILD_ANIMAL_KINDS, wildAnimalPose, type WildAnimal, type WildAnimalKind } from './wild-animals.ts';
import type { PlantLandUse } from './wild-plants.ts';

type Point = [number, number, number];
type AnimalRenderPose = AnimalPose & { id: string; kind: WildAnimalKind; young: boolean;
  state: 'wild' | 'held' | 'ordered' | 'leading' | 'home'; scale: number };
export type AnimalPick = AnimalRenderPose & { distance: number };

/** Test the rendered mesh in its instance's local space, keeping distances in world units. */
function meshHit(mesh: MeshAsset, pose: AnimalRenderPose, origin: Point, direction: Point, limit: number) {
  const { x, y, z, yaw, pitch, scale } = pose;
  const c = Math.cos(yaw), s = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const inverseRotation = ([x, y, z]: Point): Point => {
    const forward = x*s + z*c;
    return [x*c-z*s, y*cp+forward*sp, forward*cp-y*sp];
  };
  const localOrigin = inverseRotation([origin[0]-x, origin[1]-y, origin[2]-z]).map(n => n/scale);
  const localRay = [...localOrigin, ...inverseRotation(direction)];
  const positions = mesh.attributes.position;
  if (!mesh.aabb || !(positions instanceof Float32Array)) return null;
  const box = ray.rayAabbIntersects(localRay, mesh.aabb);
  if (!box.hit || box.tmin*scale >= limit) return null;
  let nearest = limit;
  const vertex = (i: number) => {
    const offset = 3 * (mesh.indices?.[i] ?? i);
    return positions.subarray(offset, offset + 3);
  };
  for (const { indexOffset, indexCount, topology } of mesh.submeshes) {
    if (topology !== 'triangle-list') continue;
    for (let i = indexOffset; i < indexOffset + indexCount; i += 3) {
      const hit = ray.rayTriangleIntersects(localRay, vertex(i), vertex(i + 1), vertex(i + 2));
      if (hit.hit && hit.t * scale < nearest) nearest = hit.t * scale;
    }
  }
  return nearest < limit ? nearest : null;
}

export class WildAnimalView {
  private batches: InstancedModels<WildAnimalKind>;
  private groups = new Map<WildAnimalKind, number[]>(WILD_ANIMAL_KINDS.map(kind => [kind, []]));
  private visible: { id: string; animal: WildAnimal }[] = [];
  private poses: AnimalRenderPose[] = [];
  private held?: { id: string; position: Point; yaw: number };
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

  carry(colony: ColonySimulation, id: string, position: Point, yaw: number) {
    if (this.held?.id === id && position.every((value, i) => value === this.held!.position[i])) return;
    this.held = { id, position, yaw };
    this.animate(colony, true);
  }

  release(colony: ColonySimulation) {
    this.held = undefined;
    this.animate(colony, true);
  }

  pick(origin: Point, direction: Point, limit: number, meshFor: (kind: WildAnimalKind) => MeshAsset) {
    let nearest: AnimalPick | undefined;
    for (const pose of this.poses) {
      const distance = meshHit(meshFor(pose.kind), pose, origin, direction, nearest?.distance ?? limit);
      if (distance !== null) nearest = { ...pose, distance };
    }
    return nearest;
  }

  animate(colony: ColonySimulation, force = false) {
    const time = colony.simulationTime;
    if (!force && time === this.lastTime) return;
    for (const rows of this.groups.values()) rows.length = 0;
    const herd = colony.pastureAnimalPoses();
    const claimed = new Set(herd.map(a => a.id));
    this.poses = herd.map(a => this.renderPose({ ...a, scale: (a.kind === 'chicken' ? .78 : 1) * (a.young ? .62 : 1) }));
    for (const { id, animal } of this.visible) {
      if (claimed.has(id)) continue;
      const young = animal.phase < .16;
      this.poses.push(this.renderPose({ id, kind: animal.kind, state: 'wild', young,
        scale: animal.scale * (young ? .62 : 1), ...wildAnimalPose(animal, time) }));
    }
    for (const a of this.poses) appendModelPose(this.groups.get(a.kind)!, a.x, a.y, a.z, a.yaw, a.scale, a.pitch);
    for (const [kind, rows] of this.groups) this.batches.update(kind, rows);
    this.lastTime = time;
  }

  private renderPose(pose:AnimalRenderPose):AnimalRenderPose {
    const held=this.held;
    if(held?.id!==pose.id||(pose.state!=='wild'&&pose.state!=='home'))return pose;
    const [x,y,z]=held.position;
    return {...pose,x,y,z,state:'held',yaw:held.yaw,pitch:-.12,action:'rest'};
  }

  read() { return this.batches.read(); }
  readPoses() { return this.poses; }
  dispose() { this.batches.dispose(); }
}
