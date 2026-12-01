import type { StockKind } from './pasture.ts';
import type { ZoneCell } from './zone-cells.ts';

type PauseAction = 'rest' | 'look' | 'forage';
type ActivityTiming = { start: number; end: number; fromYaw: number; yaw: number };
export type AnimalActivity = ActivityTiming &
  ({ action: PauseAction } | { action: 'walk'; to: ZoneCell });
export type AnimalPose = { x: number; y: number; z: number; yaw: number; pitch: number; action: AnimalActivity['action'] };

const pace: Record<StockKind, number> = { chicken: .83, sheep: 1.23, pig: 1.38, cow: 1.51 };
const forage: Record<StockKind, number> = { chicken: .46, sheep: .49, pig: .36, cow: .46 };
const dip: Record<StockKind, number> = { chicken: .23, sheep: .12, pig: .11, cow: .1 };

export function animalSeed(id: string): number {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return seed;
}

/** Independent of the colony's work, weather and harvest rolls. */
export function animalRoll(seed: number, step: number, salt: number): number {
  let n = seed ^ Math.imul(step, 0x9e3779b9) ^ Math.imul(salt, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 16), 0x21f0aaad);
  n = Math.imul(n ^ (n >>> 15), 0x735a2d97);
  return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
}

export function animalWalkSeconds(kind: StockKind, roll: number): number {
  return pace[kind] * (.86 + .26 * roll);
}

export function animalPause(kind: StockKind, roll: number, grassy: boolean): PauseAction {
  if (grassy && roll < forage[kind]) return 'forage';
  return roll < .76 ? 'look' : 'rest';
}

export function animalPauseSeconds(action: PauseAction, roll: number): number {
  if (action === 'look') return 1 + 2 * roll;
  if (action === 'forage') return 1.8 + 3.4 * roll;
  return 2.7 + 4.4 * roll;
}

export function animalYaw(yaw: number): number {
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
}

export function sampleAnimalActivity(kind: StockKind, x: number, y: number, z: number, activity: AnimalActivity, time: number): AnimalPose {
  const progress = Math.max(0, Math.min(1, (time - activity.start) / (activity.end - activity.start)));
  const turn = Math.min(1, progress * (activity.action === 'walk' ? 3 : 1.6));
  const yaw = animalYaw(activity.fromYaw + animalYaw(activity.yaw - activity.fromYaw) * turn * turn * (3 - 2 * turn));
  if (activity.action === 'walk') {
    const [tx, tz] = activity.to;
    const bob = Math.sin(progress * 2 * Math.PI) ** 2 * (kind === 'chicken' ? .032 : .023);
    return { x: x + .5 + (tx - x) * progress, y: y + bob, z: z + .5 + (tz - z) * progress, yaw, pitch: 0, action: 'walk' };
  }
  const envelope = Math.sin(Math.PI * progress) ** 2;
  const peck = kind === 'chicken' || kind === 'pig' ? Math.sin((time - activity.start) * Math.PI * 2) ** 2 : 1;
  return { x: x + .5, y, z: z + .5, yaw, pitch: activity.action === 'forage' ? dip[kind] * envelope * peck : 0, action: activity.action };
}
