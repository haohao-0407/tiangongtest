import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ColonySimulation } from '../../colony/simulation.ts';
import { pastureLayout } from '../../colony/pasture.ts';
import { BLOCK, VoxelWorld } from '../model.ts';
import { planWildAnimals, stockAnimalId, visibleWildAnimals, WILD_ANIMAL_KINDS, wildAnimalPose } from '../wild-animals.ts';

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

it('keeps identities when habitat tiles are occupied and routes around solid footprints and water', () => {
  const world = new VoxelWorld('valley', size);
  const [a,b,c,d] = world.getWildAnimals();
  const end = (animal: typeof a) => ({ x:animal.x+animal.dx, z:animal.z+animal.dz, w:1, d:1 });
  const land = { buildings:[end(a),end(b),end(c)], zones:[], crops:[] };
  const tile = end(d);
  world.set(tile.x, d.y, tile.z, BLOCK.Water);
  const animals = visibleWildAnimals(world,land);
  expect(animals.map(stockAnimalId)).toEqual(world.getWildAnimals().map(stockAnimalId));
  for (const animal of animals) for (let t = 120; t < 240; t += .25) {
    const pose = wildAnimalPose(animal,t), x = Math.floor(pose.x), z = Math.floor(pose.z);
    expect(world.wildAnimalGround(x,z)).toBe(animal.y);
    expect(land.buildings.some(b => b.x === x && b.z === z)).toBe(false);
  }
  const restored = new VoxelWorld('old', size);
  restored.load(world.serialize());
  expect(visibleWildAnimals(restored,land)).toEqual(visibleWildAnimals(world,land));
  world.undo();
  expect(visibleWildAnimals(world,empty)).toEqual(world.getWildAnimals());
});

it('moves wild animals out of the full rotated blueprint and restores their exact saved poses', () => {
  const world = new VoxelWorld('valley', size), sim = new ColonySimulation(world);
  const id = 'pig-33-53';
  const before = sim.animalPoses().find(a => a.id === id)!;
  const x = Math.floor(before.x), z = Math.floor(before.z);
  const result = sim.command({action:'build',kind:'bed',x:x-1,z,rotation:1});
  expect(result).toMatchObject({ok:true});
  expect(sim.snapshot().buildings.find(b => b.id === result.id)).toMatchObject({w:2,d:1,rotation:1});
  const after = sim.animalPoses().find(a => a.id === id)!;
  expect(Math.abs(Math.floor(after.x)-x)+Math.abs(Math.floor(after.z)-z)).toBe(1);
  expect(Math.floor(after.z) !== z || Math.floor(after.x) > x).toBe(true);
  const restored = new ColonySimulation(world);
  restored.load(sim.serialize());
  expect(restored.animalPoses()).toEqual(sim.animalPoses());
});

it('rejects a blueprint, chest and carried facility before changing resources when the animal has no safe exit', () => {
  const world = new VoxelWorld('valley', size), sim = new ColonySimulation(world, 'stocked-fixture');
  const animal = world.getWildAnimals().find(a => stockAnimalId(a) === 'pig-33-53')!;
  const { x, y, z } = animal;
  for (const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]) world.set(x+dx,y-1,z+dz,BLOCK.Sand);
  const resident = sim.possessColonist(sim.snapshot().colonists[0]!.id)!;
  sim.updateControlledPose([x+1.5,y,z+.5],0,100);
  resident.bag[0]={resource:'building:wall',count:2};
  const before = sim.serialize(), rejected = { ok:false, message:'此处有动物，请先移开' };
  expect(sim.animalPoses().find(a => a.id === stockAnimalId(animal))).toMatchObject({ x:x+.5,z:z+.5 });
  expect(sim.command({action:'build',kind:'floor',x,z})).toEqual(rejected);
  expect(sim.command({action:'place-chest',x,z})).toEqual(rejected);
  expect(sim.placeCarriedBuilding(x,z,0,resident.position)).toEqual(rejected);
  expect(sim.serialize()).toEqual(before);
});

it('keeps a pasture animal and the same released individual when their cells are built on', () => {
  const file = JSON.parse(readFileSync(new URL('../../../docs/pasture-harvest-04-qa-2026-11-27/pasture-final-save.json',import.meta.url),'utf8'));
  const world = VoxelWorld.deserialize(file.voxel), sim = new ColonySimulation(world);
  const zone = file.colony.zones.find((z:{pasture?:unknown})=>z.pasture);
  const animal = zone.pasture.animals[0];
  const [x,z] = pastureLayout(zone).interior.find(([cx,cz])=>!file.colony.buildings.some(
    (b:{x:number;z:number;w:number;d:number})=>cx>=b.x&&cx<b.x+b.w&&cz>=b.z&&cz<b.z+b.d))!;
  zone.pasture.animals=[{...animal,state:'home',x,z,homeX:x,homeZ:z,activity:undefined}];
  sim.load(file.colony);
  const station = sim.command({action:'build',kind:'henNest',x,z});
  expect(station).toMatchObject({ok:true});
  const inside = sim.animalPoses().find(a=>a.id===animal.id)!;
  expect(inside.state).toBe('home');
  expect(Math.abs(Math.floor(inside.x)-x)+Math.abs(Math.floor(inside.z)-z)).toBe(1);

  let release:[number,number,number]|undefined;
  for(let cz=zone.z-3;cz<zone.z+zone.d+3&&!release;cz++)for(let cx=zone.x-3;cx<zone.x+zone.w+3;cx++){
    const spot:[number,number,number]=[cx,sim.getGroundHeight(cx,cz),cz];
    if(sim.canReleasePastureAnimal(animal.id,spot)){release=spot;break;}
  }
  expect(release).toBeDefined();
  const [rx,ry,rz]=release!;
  expect(sim.movePastureAnimal(animal.id,[rx,ry,rz])).toMatchObject({ok:true});
  const floor = sim.command({action:'build',kind:'floor',x:rx,z:rz});
  expect(floor).toMatchObject({ok:true});
  const outside = sim.animalPoses().filter(a=>a.id===animal.id);
  expect(outside).toEqual([expect.objectContaining({state:'wild',released:true,kind:animal.kind})]);
  expect(Math.abs(Math.floor(outside[0]!.x)-rx)+Math.abs(Math.floor(outside[0]!.z)-rz)).toBe(1);
  const reloaded = new ColonySimulation(world);
  reloaded.load(sim.serialize());
  expect(reloaded.animalPoses().filter(a=>a.id===animal.id)).toEqual(outside);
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
