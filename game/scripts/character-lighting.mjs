import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { possessResident } from './select-resident.mjs';
import { enterWorld, reloadWorld } from './enter-world.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';

export default async function newModels(play) {
  const { page } = play;
  await play.waitFor(s => !!s.camera, { read: READ });
  await enterWorld(play);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const world = VoxelWorld.deserialize(createFacadeTerrainFixture());
  for (const tree of world.getTrees()) world.removeTree(tree.id, { recordHistory: false });
  const sim = new ColonySimulation(world);
  const colony = sim.serialize();
  const offsets = [[0,0],[2,0],[4,0],[-2,0],[0,3],[2,3],[4,3],[-2,3]];
  colony.colonists = offsets.map(([x,z],i) => ({
    ...structuredClone(colony.colonists[0]), id: 'colonist-'+(17*i+(i<4?3:1)), name:'光照'+i,
    position: [15.5+x,5,14.5+z], facing: Math.PI*(.25+(i%4)*.5),
    jobId:null, personal:null, path:[], destination:null, bag:Array(9).fill(null),
  }));
  for(const key of ['jobs','items','zones','crops','buildings']) colony[key]=[];
  colony.selectedColonistId = null;
  colony.speed = 0;
  sim.load(colony);
  await page.evaluate(({key,save})=>localStorage.setItem(key,JSON.stringify(save)),{key:SAVE, save:{version:2,voxel:world.serialize(),colony:sim.serialize()}});
  await reloadWorld(play);
  const advance = seconds => play.advance(seconds,{read:READ,stepSeconds:.05});
  const start = await play.waitFor(s=>s.characters.residents.length===8,{read:READ});
  assert.equal(start.colony.speed,0);
  await play.mouse.move([.5,.48]);
  for(let i=0;i<6;i++) {await page.mouse.wheel(0,-300);await advance(.2)}
  await advance(.5);
  await play.screenshot('four-directions');
  await page.keyboard.down('KeyE');
  try {await advance(2.6)} finally {await page.keyboard.up('KeyE')}
  const end=await advance(.3);
  assert.equal(start.colony.hour,end.colony.hour);
  assert.ok(Math.abs(start.camera.yaw-end.camera.yaw)>2);
  await play.screenshot('opposite-view');
  await possessResident(play,colony.colonists[0].id);
  for(let i=0;i<5;i++){await page.mouse.wheel(0,-300);await advance(.2)}
  await advance(.5);
  await play.screenshot('back-close');
}
