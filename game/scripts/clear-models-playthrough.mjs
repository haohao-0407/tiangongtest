import assert from 'node:assert/strict';
import {tsImport} from 'tsx/esm/api';
import {enterWorld, openGameMenu, reloadWorld} from './enter-world.mjs';
import {createFacadeTerrainFixture} from './facade-playthrough.mjs';
import {returnToMap} from './return-to-map.mjs';

const READ='voxel.world';

export default async function clearModels(play) {
  await enterWorld(play);
  const {VoxelWorld}=await tsImport('../assets/voxel/model.ts',import.meta.url);
  const {ColonySimulation}=await tsImport('../assets/colony/simulation.ts',import.meta.url);
  const {buildingDimensions}=await tsImport('../assets/colony/buildings.ts',import.meta.url);
  const {mapProjection}=await tsImport('../assets/voxel/zone-selection.ts',import.meta.url);
  const world=VoxelWorld.deserialize(createFacadeTerrainFixture());
  for (const tree of world.getTrees()) world.removeTree(tree.id,{recordHistory:false});
  const simulation=new ColonySimulation(world), fixture=simulation.serialize();
  const building=(kind,x,z,paidCost)=>({id:`clear-${kind}`,kind,x,y:5,z,rotation:0,
    ...buildingDimensions(kind,0),phase:'completed',complete:true,progress:1,reserved:{},paidCost,powered:false,comfort:0,roomId:null});
  const mill=building('flourMill',17,18,{wood:10,stone:8});
  const shelf=building('shelf',20,17,{plank:28});
  const floor=building('floor',16,17,{wood:1});
  const wall=building('wall',21,20,{stone:2});
  for (const key of ['jobs','zones','items','crops','terrainPlans']) fixture[key]=[];
  fixture.buildings=[mill,shelf,floor,wall];
  fixture.warehouseStacks=[{shelfId:shelf.id,x:shelf.x,z:shelf.z,slot:0,resource:'wood',count:6}];
  fixture.colonists.forEach((pawn,index)=>{
    Object.assign(pawn,{position:[15.5+index*2,5,15.5],path:[],personal:null,jobId:null,destination:null});
    for(const skill of Object.keys(pawn.priorities)) pawn.priorities[skill]=index===0 && skill==='construct' ? 1 : 0;
  });
  fixture.specialistMarket.walks.guide.position=[13.5,5,16.5];
  fixture.speed=0;
  simulation.load(fixture);
  const blueprint=simulation.command({action:'build',kind:'stool',x:18,z:16});
  assert.equal(blueprint.ok,true,blueprint.message);
  const save=simulation.serialize();
  const plan=save.buildings.find(b=>b.id===blueprint.id);
  assert.ok(plan.reserved.wood>0);
  await play.page.evaluate(data=>localStorage.setItem('homestead.colony.v2',JSON.stringify(data)),
    {version:2,voxel:world.serialize(),colony:save});
  await reloadWorld(play);
  const read=()=>play.state(READ);
  const wait=predicate=>play.waitFor(predicate,{read:READ,timeoutMs:12000});
  const advance=seconds=>play.advance(seconds,{read:READ,stepSeconds:.05});
  const target=(state,b)=>state.colony.buildings.find(object=>object.id===b.id);
  const job=(state,b)=>state.colony.jobs.find(order=>order.type==='demolish' && order.targetId===b.id);
  const screenshot=async name=>{
    await play.mouse.move([.6,.2]);
    await advance(.1);
    assert.equal((await play.screenshot(name)).rendered,true);
  };
  const aim=async (b,farCell=false)=>{
    const state=await read(), {width,height}=play.page.viewportSize();
    const project=mapProjection(state.camera.eye,state.camera.target,width/height,Math.tan(Math.PI/8)).project;
    const offsets=farCell ? [b.w-.5,b.w-.25,b.w-.75] : [.5,.25,b.w-.25];
    for (const dx of offsets) for (const y of [.55,.18,.8,1.3]) {
      const point=project(b.x+dx,b.y+y,b.z+.5);
      await play.mouse.move(point);
      const hovered=await advance(.05);
      if (hovered.hoverBuildingId===b.id && (!farCell || hovered.hoverBuildingPart?.x===b.x+b.w-1)) return point;
    }
    assert.fail(`Could not point at ${b.kind}`);
  };
  const clearTool=async()=>{
    await openGameMenu(play,'plan');
    await play.page.getByTestId('tool-clear').click();
    await wait(s=>s.tool==='clear');
  };
  await wait(s=>s.colony.speed===0 && target(s,shelf));
  await play.mouse.move([.5,.5]);
  await play.keyboard.press('KeyF');
  for(let i=0;i<4;i++){
    await play.page.mouse.wheel(0,-360);
    await advance(.05);
  }

  await play.step('clear-cancels-blueprint-and-returns-reservation',async()=>{
    const before=await read();
    await clearTool();
    await play.mouse.click(await aim(plan));
    const after=await wait(s=>!target(s,plan));
    assert.equal(job(after,plan),undefined);
    assert.equal(after.colony.resources.wood,before.colony.resources.wood+plan.reserved.wood);
    await screenshot('clear-blueprint-removed-without-demolition');
  });
  await play.step('mark-authored-equipment-multimaterial-wall-and-procedural-floor',async()=>{
    for (const b of [mill,wall,floor]) {
      await play.mouse.click(await aim(b,b===mill));
      await wait(s=>target(s,b)?.pendingDemolition && job(s,b)?.state==='queued');
    }
    await returnToMap(play);
    await screenshot('clear-equipment-wall-and-floor-pending');
    for (const b of [mill,wall,floor]) {
      await play.mouse.click(await aim(b),{button:'right'});
      await play.page.getByTestId('building-cancel-demolition').click();
      await wait(s=>target(s,b) && !target(s,b).pendingDemolition && !job(s,b));
      await returnToMap(play);
    }
    await screenshot('clear-equipment-wall-and-floor-colours-restored');
  });
  await play.step('shelf-refunds-construction-and-spills-original-stock-once',async()=>{
    const before=await read();
    const storedWood=state=>state.colony.warehouseStacks.filter(stack=>stack.shelfId===shelf.id && stack.resource==='wood')
      .reduce((sum,stack)=>sum+stack.count,0);
    const originalStock=storedWood(before);
    assert.ok(originalStock>=6);
    await clearTool();
    await play.mouse.click(await aim(shelf));
    const queued=await wait(s=>target(s,shelf)?.pendingDemolition);
    assert.deepEqual(queued.colony.resources,before.colony.resources);
    assert.equal(storedWood(queued),originalStock);
    await returnToMap(play);
    await screenshot('clear-shelf-pending-red');
    await play.keyboard.press('Digit3');
    let after=await advance(1);
    for(let i=0;i<30 && target(after,shelf);i++) after=await advance(1);
    assert.ok(!target(after,shelf));
    assert.ok(!job(after,shelf));
    assert.equal(after.colony.resources.plank,before.colony.resources.plank+22);
    assert.equal(after.colony.resources.wood,before.colony.resources.wood-originalStock);
    assert.equal(after.colony.items.filter(i=>i.resource==='wood').reduce((sum,item)=>sum+item.amount,0),originalStock);
    assert.ok(!after.colony.items.some(i=>i.resource==='building:shelf'));
    assert.ok(!after.colony.warehouseStacks.some(stack=>stack.shelfId===shelf.id));
    await play.page.getByTestId('speed-0').evaluate(button=>button.click());
    await screenshot('clear-shelf-refunded-with-original-stock-on-ground');
  });
  return {checked:[mill.kind,wall.kind,floor.kind,shelf.kind],shelfRefund:{plank:22}};
}
