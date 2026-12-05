import { animalPause, animalPauseSeconds, animalRoll, animalSeed, animalWalkSeconds, animalYaw, sampleAnimalActivity, type AnimalActivity } from './animal-activity.ts';
import type { HerdAnimal } from './pasture.ts';
import type { ZoneCell } from './zone-cells.ts';

export type ReleasedAnimal = Pick<HerdAnimal, 'id' | 'kind' | 'young' | 'female' | 'readyAt'> & {
  anchor: ZoneCell;
  x: number;
  y: number;
  z: number;
  activity: AnimalActivity;
};

const ROAM_RADIUS = 3;
const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export function releasedAnimalPose(animal: ReleasedAnimal, time: number, walk: boolean) {
  const { kind, x, y, z, activity } = animal;
  return sampleAnimalActivity(kind, x, y, z, activity, walk || activity.action !== 'walk' ? time : activity.start);
}

/** Advance the saved local route on colony ticks, independently of the active camera. */
export function advanceReleasedAnimal(animal: ReleasedAnimal, time: number,
  heightAt: (x: number, z: number) => number, grassy: boolean) {
  const last = animal.activity;
  const currentHeight = heightAt(animal.x, animal.z);
  if (currentHeight < 0) {
    const [ax, az] = animal.anchor;
    for (let radius = 0; radius <= ROAM_RADIUS; radius++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const dz = radius - Math.abs(dx);
        for (const offset of dz ? [dz, -dz] : [0]) {
          const x = ax + dx, z = az + offset, y = heightAt(x, z);
          if (y < 0) continue;
          Object.assign(animal, { x, y, z, activity: releasedRest(time, last.yaw) });
          return;
        }
      }
    }
  } else {
    animal.y = currentHeight;
  }
  if (last.action === 'walk' && (currentHeight < 0 || heightAt(...last.to) !== animal.y)) {
    animal.activity = releasedRest(time, last.fromYaw);
    return;
  }
  if (last.end > time) return;
  if (last.action === 'walk') [animal.x, animal.z] = last.to;
  const seed = animalSeed(animal.id);
  const roll = (salt: number) => animalRoll(seed, Math.round(time * 4), salt);
  const yaw = last.yaw;
  if (currentHeight >= 0 && roll(1) < (last.action === 'walk' ? .5 : .86)) {
    const [ax, az] = animal.anchor;
    const options = neighbors.map(([dx, dz]): ZoneCell => [animal.x + dx, animal.z + dz])
      .filter(([x, z]) => Math.abs(x - ax) + Math.abs(z - az) <= ROAM_RADIUS && heightAt(x, z) === animal.y);
    const to = options[Math.floor(roll(2) * options.length)];
    if (to) {
      animal.activity = { action: 'walk', to, start: time, end: time + animalWalkSeconds(animal.kind, roll(3)),
        fromYaw: yaw, yaw: Math.atan2(to[0] - animal.x, to[1] - animal.z) };
      return;
    }
  }
  const action = animalPause(animal.kind, roll(4), grassy);
  animal.activity = { action, start: time, end: time + animalPauseSeconds(action, roll(5)),
    fromYaw: yaw, yaw: action === 'rest' ? yaw : animalYaw(yaw + (roll(6) - .5) * 1.8) };
}

export function releasedRest(time: number, yaw: number): AnimalActivity {
  return { action: 'rest', start: time, end: time + .75, fromYaw: yaw, yaw };
}
