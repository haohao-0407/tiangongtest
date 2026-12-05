import type { VoxelWorld } from './model.ts';
import { occupiedLandCells, type PlantLandUse } from './wild-plants.ts';
import { animalPause, animalRoll, animalSeed, animalWalkSeconds, sampleAnimalActivity, type AnimalActivity } from '../colony/animal-activity.ts';

export const WILD_ANIMAL_KINDS = ['chicken', 'cow', 'sheep', 'pig'] as const;
export type WildAnimalKind = typeof WILD_ANIMAL_KINDS[number];
type Habitat = { left: number; right: number; back: number; front: number };
export type WildAnimalRefuge = { x: number; y: number; z: number; since: number };

export interface WildAnimal {
  kind: WildAnimalKind;
  x: number; y: number; z: number;
  dx: number; dz: number;
  phase: number; scale: number;
  range?: Habitat;
  refuge?: WildAnimalRefuge;
}

export const stockAnimalId=(a:Pick<WildAnimal,'kind'|'x'|'z'>)=>a.kind+'-'+a.x+'-'+a.z;

// Include both endpoints, the space swept while walking and the turn at either end.
function habitat(animal: WildAnimal): Habitat {
  if (animal.range) return animal.range;
  const pad = animal.kind === 'chicken' ? 0 : 1;
  return {
    left: animal.x + Math.min(0, animal.dx) - pad, right: animal.x + Math.max(0, animal.dx) + pad,
    back: animal.z + Math.min(0, animal.dz) - pad, front: animal.z + Math.max(0, animal.dz) + pad,
  };
}

function hasHabitat({left, right, back, front}: Habitat, available: (x: number, z: number) => boolean) {
  for (let z = back; z <= front; z++) for (let x = left; x <= right; x++) {
    if (!available(x, z)) return false;
  }
  return true;
}

function withinHabitat({left, right, back, front}: Habitat, x: number, z: number) {
  return x >= left && x <= right && z >= back && z <= front;
}

export function wildHabitatContains(animal: WildAnimal, x: number, z: number) {
  return withinHabitat(habitat(animal), x, z);
}

export function planWildAnimals(width: number, depth: number,
  random: (x: number, z: number, salt: number) => number, ground: (x: number, z: number) => number): WildAnimal[] {
  const animals: WildAnimal[] = [];
  const reserved = new Set<number>();
  const region = 32;
  const campRadius = Math.min(12, Math.min(width, depth) / 5);
  for (let rz = 0; rz < depth; rz += region) for (let rx = 0; rx < width; rx += region) {
    const roll = (salt: number) => random(rx, rz, salt);
    const cx = rx + Math.floor(roll(1) * Math.min(region, width-rx));
    const cz = rz + Math.floor(roll(2) * Math.min(region, depth-rz));
    const kind = WILD_ANIMAL_KINDS[Math.floor(roll(3) * WILD_ANIMAL_KINDS.length)]!;
    const count = (kind === 'chicken' ? 3 : 2) + Math.floor(roll(4) * 3);
    for (let attempt = 0, placed = 0; attempt < 36 && placed < count; attempt++) {
      const salt = 10 + attempt * 6;
      const x = cx + Math.floor(roll(salt) * 15) - 7, z = cz + Math.floor(roll(salt+1) * 15) - 7;
      const y = ground(x, z);
      if (y < 0) continue;
      const direction = Math.floor(roll(salt+2) * 4);
      const length = 2 + Math.floor(roll(salt+3) * 3);
      const stride = direction < 2 ? length : -length;
      const animal = { kind, x, y, z, dx: direction % 2 ? stride : 0, dz: direction % 2 ? 0 : stride,
        phase: roll(salt+4), scale: (kind === 'chicken' ? .74 : .94) + roll(salt+5) * .08 };
      if (!hasHabitat(habitat(animal), (xx, zz) => Math.hypot(xx-width/2, zz-depth/2) >= campRadius &&
        ground(xx, zz) === y && !reserved.has(xx + zz*width))) continue;
      const {left, right, back, front} = habitat(animal);
      for (let zz = back; zz <= front; zz++) for (let xx = left; xx <= right; xx++) reserved.add(xx + zz*width);
      animals.push(animal);
      placed++;
    }
  }
  // Large livestock share the same grazing footprint. Populate a missing breed from a
  // surplus large-animal group when a seed only placed a few viable regions.
  const large = ['cow','sheep','pig'] as const;
  for(const kind of large) {
    if(animals.some(a=>a.kind===kind))continue;
    const donor=large.map(k=>animals.filter(a=>a.kind===k)).sort((a,b)=>b.length-a.length)[0];
    if(donor&&donor.length>1)donor.at(-1)!.kind=kind;
  }
  return animals;
}

export function visibleWildAnimals(world: VoxelWorld, land: Pick<PlantLandUse, 'buildings'>,
  refuges: Readonly<Record<string, WildAnimalRefuge>> = {}): WildAnimal[] {
  // Zone overlays and crops do not physically enclose animals. Every building footprint,
  // including blueprints and open doors, blocks the routes used by free-roaming animals.
  const occupied = occupiedLandCells(world.width, { buildings: land.buildings, zones: [], crops: [] });
  return world.getWildAnimals().flatMap(animal => {
    const original = habitat(animal);
    const refuge = refuges[stockAnimalId(animal)];
    const available = (x: number, z: number) => !occupied.has(x + z * world.width) && world.wildAnimalGround(x, z) >= 1;
    const level = (x: number, z: number) => available(x, z) && world.wildAnimalGround(x, z) === (refuge?.y ?? animal.y);
    if (!refuge && hasHabitat(original, level)) return [animal];

    const origin = refuge ?? animal;
    let anchor = { x: origin.x, z: origin.z };
    if (!available(anchor.x, anchor.z)) {
      // Older saves can already have a building on the seed location.
      let nearest: typeof anchor | undefined;
      for (let radius = 1; radius < Math.max(world.width, world.depth) && !nearest; radius++) {
        let distance = Infinity;
        for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius || Math.hypot(dx, dz) >= distance) continue;
          const x = origin.x + dx, z = origin.z + dz;
          if (!available(x, z)) continue;
          nearest = { x, z };
          distance = Math.hypot(dx, dz);
        }
      }
      if (!nearest) return [];
      anchor = nearest;
    }
    const { x, z } = anchor, y = world.wildAnimalGround(x, z);
    const staying = withinHabitat(original, x, z);
    const limit = staying ? original : { left: x - 2, right: x + 2, back: z - 2, front: z + 2 };
    const clear = (cx: number, cz: number) => !occupied.has(cx + cz * world.width) && world.wildAnimalGround(cx, cz) === y;
    let range = { left: x, right: x, back: z, front: z };
    let area = 1;
    for (let back = limit.back; back <= z; back++) for (let front = z; front <= limit.front; front++)
      for (let left = limit.left; left <= x; left++) for (let right = x; right <= limit.right; right++) {
        const candidate = { left, right, back, front }, size = (right - left + 1) * (front - back + 1);
        if (size <= area || !hasHabitat(candidate, clear)) continue;
        range = candidate;
        area = size;
      }
    return [{ ...animal, y, range, refuge: refuge && { x, y, z, since: refuge.since } }];
  });
}

type WildActivity = { x: number; z: number; activity: AnimalActivity };
const routes = new WeakMap<WildAnimal, { interval: number; activities: WildActivity[] }>();

/** Each interval joins two seeded waypoints within the animal's reserved habitat. */
function wildActivities(a: WildAnimal, interval: number, period: number): WildActivity[] {
  const seed = animalSeed(stockAnimalId(a)) ^ Math.floor(a.phase * 4294967296);
  const { left, right, back, front } = habitat(a);
  const waypoint = (i: number) => ({
    x: i === 0 && a.refuge ? a.refuge.x : left + Math.floor(animalRoll(seed, i, 1) * (right - left + 1)),
    z: i === 0 && a.refuge ? a.refuge.z : back + Math.floor(animalRoll(seed, i, 2) * (front - back + 1)),
    yaw: (2 * animalRoll(seed, i, 3) - 1) * Math.PI,
  });
  const from = waypoint(interval), to = waypoint(interval + 1);
  const roll = (salt: number) => animalRoll(seed, interval, salt);
  const activities: WildActivity[] = [];
  const start = a.refuge ? a.refuge.since + interval * period : (interval - a.phase) * period;
  const steps = Math.abs(to.x - from.x) + Math.abs(to.z - from.z);
  const stride = animalWalkSeconds(a.kind, roll(4));
  const spare = period - stride * steps;
  let time = start + spare * (.12 + .7 * roll(5));
  let { x, z, yaw } = from;
  let heading = yaw + (roll(6) - .5) * 1.8;
  activities.push({ x, z, activity: { action: animalPause(a.kind, roll(7), true), start, end: time, fromYaw: yaw, yaw: heading } });
  yaw = heading;
  for (let i = 0; i < steps; i++) {
    const useX = x !== to.x && (z === to.z || roll(10 + i) < .5);
    const tx = x + (useX ? Math.sign(to.x - x) : 0);
    const tz = z + (useX ? 0 : Math.sign(to.z - z));
    heading = Math.atan2(tx - x, tz - z);
    activities.push({ x, z, activity: { action: 'walk', to: [tx, tz], start: time, end: time + stride, fromYaw: yaw, yaw: heading } });
    x = tx; z = tz; yaw = heading; time += stride;
  }
  activities.push({ x, z, activity: { action: animalPause(a.kind, roll(8), true), start: time, end: start + period, fromYaw: yaw, yaw: to.yaw } });
  return activities;
}

/** The saved colony clock restores the same position, orientation and activity. */
export function wildAnimalPose(a: WildAnimal, time: number) {
  const period = 16 + 5 * a.phase;
  const interval = a.refuge ? Math.max(0, Math.floor((time - a.refuge.since) / period)) : Math.floor(time / period + a.phase);
  let route = routes.get(a);
  if (route?.interval !== interval) {
    route = { interval, activities: wildActivities(a, interval, period) };
    routes.set(a, route);
  }
  const { x, z, activity } = route.activities.find(segment => time < segment.activity.end) ?? route.activities.at(-1)!;
  return sampleAnimalActivity(a.kind, x, a.y, z, activity, time);
}
