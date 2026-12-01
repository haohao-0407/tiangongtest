import { expect, it } from 'vitest';
import { ColonySimulation } from '../../colony/simulation.ts';
import { BLOCK, VoxelWorld } from '../model.ts';
import { planWildAnimals, visibleWildAnimals, WILD_ANIMAL_KINDS, wildAnimalPose } from '../wild-animals.ts';

const size = { width: 96, depth: 90, height: 20 };
const empty = { buildings: [], zones: [], crops: [] };

it('seeds distinct herds with clear, non-overlapping grazing areas outside camp', () => {
  const world = new VoxelWorld('valley', size), animals = world.getWildAnimals();
  expect(new Set(animals.map(a => a.kind))).toEqual(new Set(WILD_ANIMAL_KINDS));
  expect(new VoxelWorld('valley', size).getWildAnimals()).toEqual(animals);
  expect(new VoxelWorld('upland', size).getWildAnimals()).not.toEqual(animals);
  const used = new Set<string>();
  for (const a of animals) {
    const pad = a.kind === 'chicken' ? 0 : 1;
    for (let z = a.z+Math.min(0,a.dz)-pad; z <= a.z+Math.max(0,a.dz)+pad; z++) {
      for (let x = a.x+Math.min(0,a.dx)-pad; x <= a.x+Math.max(0,a.dx)+pad; x++) {
        expect(world.wildAnimalGround(x,z)).toBe(a.y);
        expect(Math.hypot(x-size.width/2, z-size.depth/2)).toBeGreaterThanOrEqual(12);
        expect(used.has(`${x},${z}`)).toBe(false);
        used.add(`${x},${z}`);
      }
    }
  }
  expect(planWildAnimals(8, 8, () => .5, () => -1)).toEqual([]);
});

it('removes obstructed habitats and restores them on undo and save reload', () => {
  const world = new VoxelWorld('valley', size);
  const [a,b,c,d] = world.getWildAnimals();
  const end = (animal: typeof a) => ({ x:animal.x+animal.dx, z:animal.z+animal.dz, w:1, d:1 });
  const land = { buildings:[end(a)], zones:[end(b)], crops:[end(c)] };
  expect(visibleWildAnimals(world,land).filter(animal => [a,b,c].includes(animal))).toEqual([]);
  const tile = end(d);
  world.set(tile.x, d.y, tile.z, BLOCK.Water);
  expect(visibleWildAnimals(world,land)).not.toContain(d);
  const restored = new VoxelWorld('old', size);
  restored.load(world.serialize());
  expect(visibleWildAnimals(restored,land)).toEqual(visibleWildAnimals(world,land));
  world.undo();
  expect(visibleWildAnimals(world,empty)).toEqual(world.getWildAnimals());
});

it('uses the saved simulation clock for movement, pauses and reloads', () => {
  const world = new VoxelWorld('valley', size);
  const sim = new ColonySimulation(world);
  const poses = (clock: number) => world.getWildAnimals().map(a => wildAnimalPose(a,clock));
  const start = poses(sim.simulationTime);
  sim.tick(1.17);
  const moving = poses(sim.simulationTime);
  expect(moving).not.toEqual(start);
  sim.command({action:'speed',value:0});
  sim.tick(3);
  expect(poses(sim.simulationTime)).toEqual(moving);
  const restored = new ColonySimulation(world);
  restored.load(sim.serialize());
  expect(poses(restored.simulationTime)).toEqual(moving);
});

it('varies wild paths and actions while staying inside the original reserved habitat', () => {
  const world = new VoxelWorld('valley', size);
  const animals = visibleWildAnimals(world, empty);
  const visited = animals.map(() => new Set<string>());
  const actions = new Set<string>();
  let staggered = false;
  let before = animals.map(a => wildAnimalPose(a, 120));
  for (let time = 120.125; time <= 240; time += .125) {
    const poses = animals.map(a => wildAnimalPose(a, time));
    for (const [i, pose] of poses.entries()) {
      const a = animals[i]!;
      const x = Math.floor(pose.x), z = Math.floor(pose.z), pad = a.kind === 'chicken' ? 0 : 1;
      if (x < a.x+Math.min(0,a.dx)-pad || x > a.x+Math.max(0,a.dx)+pad ||
          z < a.z+Math.min(0,a.dz)-pad || z > a.z+Math.max(0,a.dz)+pad || world.wildAnimalGround(x,z) !== a.y)
        throw Error(`${a.kind} left its original habitat at ${x},${z}`);
      if (Math.hypot(pose.x-before[i]!.x, pose.z-before[i]!.z) > .19)
        throw Error(`${a.kind} skipped a walking segment at ${time}`);
      visited[i]!.add(`${x},${z}`);
      actions.add(pose.action);
    }
    staggered ||= poses.some(p => p.action === 'walk') && poses.some(p => p.action !== 'walk');
    before = poses;
  }
  expect(actions).toEqual(new Set(['walk', 'look', 'forage', 'rest']));
  expect(staggered).toBe(true);
  expect(visited.every(cells => cells.size >= 3)).toBe(true);
});
