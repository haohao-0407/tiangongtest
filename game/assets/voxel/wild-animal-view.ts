import type { World } from '@forgeax/engine/ecs';
import { ray } from '@forgeax/engine/math';
import type { AssetHandle, MeshAsset } from '@forgeax/engine/types';
import { appendModelPose, InstancedModels } from './instanced-models.ts';
import type { ColonySimulation } from '../colony/simulation.ts';
import { WILD_ANIMAL_KINDS, type WildAnimalKind } from './wild-animals.ts';
import { playVaried } from '../audio/sound.ts';

type Point = [number, number, number];
type SimulatedPose = ReturnType<ColonySimulation['animalPoses']>[number];
type AnimalRenderPose = Omit<SimulatedPose, 'state'> & { state: SimulatedPose['state'] | 'held'; scale: number; released: boolean };
export type AnimalPick = AnimalRenderPose & { distance: number };
const LIFT_SECONDS = .15;
const LAND_SECONDS = .24;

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
  private poses: AnimalRenderPose[] = [];
  private held?: { start: number; elapsed: number; pose: AnimalPick; position: Point };
  private landing?: { id: string; start: number };
  private colony?: ColonySimulation;
  private lastTime = -1;
  private motionTime = 0;
  /** 下一次动物叫的时间点（秒）。全局一个计时器，不给每只动物单独计时 */
  private idleNext = 7;

  constructor(world: World, models: ReadonlyMap<WildAnimalKind, AssetHandle<'mesh'>>, material: AssetHandle<'material'>) {
    this.batches = new InstancedModels(world, models, '野外动物', true, [material]);
  }

  beginCarry(pose: AnimalPick, elapsed: number) {
    this.landing = undefined;
    this.held = { start: elapsed, elapsed, pose, position: [pose.x, pose.y, pose.z] };
  }

  carry(colony: ColonySimulation, target: Point, elapsed: number) {
    const held = this.held;
    if (!held) return;
    const dt = elapsed - held.elapsed;
    if (dt <= 0 && this.poses.some(pose => pose.state === 'held')) return;
    held.elapsed = elapsed;
    const follow = 1 - Math.exp(-38 * dt);
    held.position[0] += (target[0] - held.position[0]) * follow;
    held.position[1] += (target[1] - held.position[1]) * follow;
    held.position[2] += (target[2] - held.position[2]) * follow;
    this.animate(colony, true, elapsed);
  }

  release(colony: ColonySimulation, elapsed: number, placed: boolean) {
    this.landing = placed && this.held ? { id: this.held.pose.id, start: elapsed } : undefined;
    this.held = undefined;
    this.animate(colony, true, elapsed);
  }

  pick(origin: Point, direction: Point, limit: number, meshFor: (kind: WildAnimalKind) => MeshAsset) {
    let nearest: AnimalPick | undefined;
    for (const pose of this.poses) {
      const distance = meshHit(meshFor(pose.kind), pose, origin, direction, nearest?.distance ?? limit);
      if (distance !== null) nearest = { ...pose, distance };
    }
    return nearest;
  }

  updateLanding(colony: ColonySimulation, elapsed: number) {
    if (this.landing) this.animate(colony, false, elapsed);
  }

  animate(colony: ColonySimulation, force = false, elapsed = this.motionTime) {
    this.motionTime = elapsed;
    const time = colony.simulationTime;
    if (this.colony !== colony) {
      this.landing = undefined;
      this.colony = colony;
      force = true;
    }
    if (!force && time === this.lastTime && !this.landing) return;
    const landProgress = this.landing ? Math.min(1, (elapsed - this.landing.start) / LAND_SECONDS) : 1;
    if (landProgress === 1) this.landing = undefined;
    for (const rows of this.groups.values()) rows.length = 0;
    this.poses = colony.animalPoses().map(a => this.renderPose({ ...a, released: 'released' in a && a.released,
      scale: ('scale' in a ? a.scale : a.kind === 'chicken' ? .78 : 1) * (a.young ? .62 : 1) }, landProgress));
    for (const a of this.poses) appendModelPose(this.groups.get(a.kind)!, a.x, a.y, a.z, a.yaw, a.scale, a.pitch);
    for (const [kind, rows] of this.groups) this.batches.update(kind, rows);
    this.lastTime = time;

    // 动物偶尔叫一声。挑一只随机的，音量压低，不抢玩家动作音
    if (elapsed >= this.idleNext && this.poses.length) {
      this.idleNext = elapsed + 7 + Math.random() * 9;
      const kind = this.poses[Math.floor(Math.random() * this.poses.length)].kind;
      const id = kind === 'cow' ? 'sfx_cow_idle'
        : kind === 'sheep' ? 'sfx_sheep_idle'
        : kind === 'chicken' ? 'sfx_chicken_idle' : null;  // 猪暂无音频，跳过
      if (id) playVaried(id, { volume: 0.22 });
    }
  }

  private renderPose(pose: AnimalRenderPose, landProgress: number): AnimalRenderPose {
    const held = this.held;
    if (held?.pose.id === pose.id && (pose.state === 'wild' || pose.state === 'home')) {
      const [x, y, z] = held.position;
      const lift = Math.min(1, (held.elapsed - held.start) / LIFT_SECONDS);
      const ease = 1 - (1 - lift) ** 3;
      return { ...pose, x, y: y + 1.05 * ease, z, state: 'held', yaw: held.pose.yaw,
        pitch: -.14 * ease, action: 'rest' };
    }
    if (this.landing?.id !== pose.id) return pose;
    const fall = .58 * Math.max(0, 1 - (landProgress / .62) ** 2);
    const bounce = .095 * Math.sin(Math.PI * Math.max(0, (landProgress - .62) / .38));
    return { ...pose, y: pose.y + fall + bounce, pitch: pose.pitch - .14 * (1 - landProgress) };
  }

  read() { return this.batches.read(); }
  readPoses() { return this.poses; }
  dispose() { this.batches.dispose(); }
}
