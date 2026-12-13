import {describe,expect,it} from 'vitest';
import {BLOCK,VoxelWorld} from '../../voxel/model.ts';
import {ColonySimulation,JOB_TYPES,type BuildingKind,type BuildingView,type BuildingRotation} from '../simulation.ts';
import {buildingDimensions,buildingParts} from '../buildings.ts';
import {cardLayers} from '../warehouse.ts';

function setup(){
  const world=VoxelWorld.deserialize(JSON.stringify({version:1,generatorVersion:1,seed:'multiblock-test',size:[48,24,48],edits:[]}));
  const edits=[];for(let z=0;z<48;z++)for(let x=0;x<48;x++)for(let y=1;y<24;y++)edits.push({x,y,z,block:y<5?BLOCK.Dirt:y===5?BLOCK.Grass:BLOCK.Air});world.edit(edits);
  const sim=new ColonySimulation(world, 'stocked-fixture'),save:any=sim.serialize();
  save.resources.plank=48;
  save.buildings=[];save.jobs=[];save.zones=[];save.crops=[];save.items=[];save.terrainPlans=[];
  save.colonists.forEach((c:any,i:number)=>{c.position=[12.5+i,6,12.5];c.personal=null;c.path=[];c.destination=null;c.jobId=null;JOB_TYPES.forEach(j=>c.priorities[j]=0);});sim.load(save);
  return{world,sim};
}
function fixture(kind:BuildingKind,x:number,z:number,rotation:BuildingRotation=0,id=`fixture-${kind}-${x}-${z}`):BuildingView{
  return{id,kind,x,y:6,z,rotation,...buildingDimensions(kind,rotation),...(kind==='door'?{doorOpen:false}:{}),complete:true,phase:'completed',progress:1,reserved:{},powered:false,comfort:0,roomId:null};
}
function install(sim:ColonySimulation,...buildings:BuildingView[]){const save:any=sim.serialize();save.buildings.push(...buildings);sim.load(save);}
function enableBuilder(sim: ColonySimulation) {
  const worker = sim.snapshot().colonists[1]!;
  sim.command({action:'priority', colonistId:worker.id, job:'construct', value:1});
  return worker.id;
}
function finishDemolition(sim: ColonySimulation, id: string) {
  enableBuilder(sim);
  for (let i = 0; i < 480 && sim.snapshot().buildings.some(b => b.id === id); i++) sim.tick(.25);
  expect(sim.snapshot().buildings.some(b => b.id === id)).toBe(false);
}

it('keeps completed chests solid and frees residents and merchants inside a chest in an old save', () => {
  const {sim} = setup();
  const before = sim.snapshot().resources.wood;
  expect(sim.command({action:'place-chest',x:12,z:12})).toMatchObject({ok:false,message:'放置位置有人，请换一格'});
  expect(sim.snapshot().resources.wood).toBe(before);
  const placed = sim.command({action:'place-chest',x:20,z:20});
  expect(placed.ok).toBe(true);
  expect(sim.blocksVoxel(20,6,20)).toBe(true);
  expect(sim.blocksVoxel(20,7,20)).toBe(false);

  const save:any = sim.serialize();
  save.colonists[0]!.position = [20.5,6,20.1];
  save.specialistMarket.walks.guide = {position:[20.5,6,21.15],path:[],retryAt:0};
  sim.load(save);

  expect(sim.snapshot().colonists[0]!.position).not.toEqual([20.5,6,20.1]);
  expect(sim.merchantPosition('guide')).not.toEqual([20.5,6,21.15]);
  expect(sim.snapshot().chests[0]!.id).toBe(placed.id);
  expect(sim.blocksVoxel(20,6,20)).toBe(true);
});

describe('automatically designated storage shelves',()=>{
  it('hauls the three remaining dedicated milk spaces before five ordinary shelf spaces',()=>{
    const {sim}=setup();
    const save:any=sim.serialize();
    save.buildings=[fixture('shelf',16,15)];
    save.zones=[
      {id:'dairy',kind:'stockpile',x:20,y:6,z:18,w:1,d:1,crop:'cabbage'},
      {id:'ordinary',kind:'stockpile',x:15,y:6,z:16,w:1,d:1,crop:'cabbage'},
    ];
    save.resources.milk=125;
    save.warehouseStacks=[32,32,32,29].map((count,slot)=>({x:20,z:18,slot,resource:'milk',count}));
    save.items=[{id:'eight-milk',resource:'milk',amount:8,x:13,y:6,z:17,age:5,reservedBy:null}];
    sim.load(save);
    expect(sim.command({action:'storageClass',id:'dairy',value:'food'}).ok).toBe(true);
    const shelf=sim.snapshot().zones.find(z=>z.shelfId)!;
    sim.command({action:'storageClass',id:shelf.id,value:'materials'});
    sim.load(sim.serialize());
    expect(sim.snapshot().zones.find(z=>z.id===shelf.id)?.storageClass).toBe('materials');
    sim.command({action:'storageClass',id:shelf.id,value:'general'});
    expect(sim.command({action:'priority',colonistId:save.colonists[1].id,job:'haul',value:1}).ok).toBe(true);
    const checkpoints:number[][]=[];
    for(let i=0;i<360;i++){
      sim.tick(.25);
      const c=sim.snapshot(), total=c.resources.milk;
      const held=c.colonists.reduce((n,p)=>n+(p.carrying.milk??0),0);
      const onGround=c.items.find(t=>t.id==='eight-milk')?.amount??0;
      expect(total+held+onGround).toBe(133);
      const point=[total,held,onGround];
      if (checkpoints.at(-1)?.join()!==point.join()) checkpoints.push(point);
      if(total===133) break;
    }
    expect(checkpoints).toEqual([[125,0,8],[125,3,5],[128,0,5],[128,5,0],[133,0,0]]);
    expect(sim.snapshot().warehouseStacks.find(s=>s.shelfId)?.count).toBe(5);
    expect(sim.snapshot().warehouseStacks.filter(s=>s.x===20).reduce((n,s)=>n+s.count,0)).toBe(128);
    const full:any=sim.serialize();
    full.items=[{...save.items[0],id:'one-more',amount:1,reservedBy:null}];
    full.buildings=[];full.zones=full.zones.filter((z:any)=>z.id==='dairy');
    full.warehouseStacks=full.warehouseStacks.filter((s:any)=>!s.shelfId);
    full.resources.milk=128;
    sim.load(full);
    for(let i=0;i<32;i++)sim.tick(.25);
    expect(sim.snapshot().items.find(i=>i.id==='one-more')?.amount).toBe(1);
    expect(sim.snapshot().resources.milk).toBe(128);
  });
  it('combines different cards under the shared cap and separates them from suitcases',()=>{
    const {sim}=setup();
    const save:any=sim.serialize();
    const resident=save.colonists[0];
    resident.bag.splice(0,5,...[
      {resource:'wheat',count:65}, {resource:'corn',count:40}, {resource:'wood',count:33},
      {resource:'steel',count:33}, {resource:'silver',count:8},
    ]);
    sim.load(save);
    expect(sim.command({action:'designate',kind:'stockpile',x:18,z:18,w:5,d:1}).ok).toBe(true);
    for (const [slot,stack] of resident.bag.slice(0,5).entries()) {
      const result=sim.transferInventory({kind:'follower',id:resident.id,slot},{kind:'warehouse'},stack.resource,stack.count);
      expect(result.ok).toBe(true);
    }
    const stacks=sim.snapshot().warehouseStacks;
    expect(stacks.map(({x,slot,resource,count})=>[x,slot,resource,count])).toEqual([
      [18,0,'wheat',32],[18,1,'wheat',32],[18,2,'wheat',1],[18,2,'corn',31],[18,3,'corn',9],
      [19,0,'wood',32],[20,0,'wood',1],[21,0,'steel',32],[21,2,'steel',1],[22,0,'silver',8],
    ]);
    expect([1,8,9,16,17,24,25,32].map(cardLayers)).toEqual([1,1,2,2,3,3,4,4]);
    sim.load(sim.serialize());
    expect(sim.snapshot().warehouseStacks).toEqual(stacks);
    const overflowing:any=sim.serialize();
    overflowing.warehouseStacks.find((stack:{resource:string})=>stack.resource==='corn').count=32;
    expect(()=>sim.load(overflowing)).toThrow();
    expect(sim.snapshot().warehouseStacks).toEqual(stacks);
  });

  it('repacks the previous warehouse layout without changing inventory totals',()=>{
    const {sim}=setup();
    const save:any=sim.serialize();
    save.warehouseLayout=2;
    for (const resource of Object.keys(save.resources)) save.resources[resource]=0;
    save.resources.corn=33;
    save.resources.wheat=8;
    save.zones=[{id:'legacy-ground',kind:'stockpile',x:18,y:6,z:18,w:2,d:1,crop:'cabbage'}];
    save.warehouseStacks=[
      {x:18,z:18,slot:0,resource:'corn',count:32},{x:18,z:18,slot:1,resource:'corn',count:1},
      {x:18,z:18,slot:2,resource:'wheat',count:8},
    ];
    sim.load(save);
    expect(sim.snapshot().resources).toEqual(save.resources);
    expect(sim.snapshot().warehouseStacks.filter(stack=>stack.resource==='corn').map(stack=>stack.count)).toEqual([32,1]);
    expect(sim.snapshot().warehouseStacks.find(stack=>stack.resource==='wheat')?.slot).toBe(1);
  });

  it('receives deliveries on a newly placed rotated shelf and spills its contents when removed',()=>{
    const {sim}=setup();
    const save:any=sim.serialize();
    save.colonists[0].bag[0]={resource:'building:shelf',count:1};
    save.items.push({id:'loose-wood',resource:'wood',amount:12,x:20,y:6,z:21,age:2,reservedBy:null});
    sim.load(save);
    const resident=sim.snapshot().colonists[0]!.id;
    sim.possessColonist(resident);
    sim.selectBagSlot(0);
    const placed=sim.placeCarriedBuilding(20,18,1,[19.5,6,18.5]);
    expect(placed.ok).toBe(true);
    sim.releaseControl();
    const zone=sim.snapshot().zones.find(zone=>zone.shelfId===placed.id)!;
    expect(zone).toMatchObject({kind:'stockpile',x:20,z:18,w:1,d:2});
    expect(sim.command({action:'cancel',id:zone.id}).ok).toBe(false);
    const worker=sim.snapshot().colonists[1]!.id;
    sim.command({action:'priority',colonistId:worker,job:'haul',value:1});
    for (let i=0;i<180;i++) sim.tick(.25);
    sim.load(sim.serialize());
    expect(sim.snapshot().warehouseStacks).toEqual([{shelfId:placed.id,slot:0,x:20,z:18,resource:'wood',count:12}]);
    expect(sim.snapshot().items).toHaveLength(0);
    sim.command({action:'priority',colonistId:worker,job:'haul',value:0});
    expect(sim.command({action:'demolish',id:placed.id}).ok).toBe(true);
    finishDemolition(sim,placed.id!);
    const removed=sim.snapshot();
    expect(removed.zones).toHaveLength(0);
    expect(removed.warehouseStacks).toHaveLength(0);
    expect(removed.resources.wood).toBe(save.resources.wood);
    expect(removed.items).toEqual([expect.objectContaining({resource:'wood',amount:12})]);
  });
});

describe('one authoritative object across rotated three-dimensional cells',()=>{
  it.each([0,1,2,3] as const)('places both bed halves at rotation %i and cancels the whole blueprint from either half',(rotation:BuildingRotation)=>{
    const{sim}=setup(),before=sim.snapshot().resources;
    const result=sim.command({action:'build',kind:'bed',x:20,z:20,rotation});expect(result.ok).toBe(true);
    const bed=sim.snapshot().buildings.find(b=>b.id===result.id)!;
    expect([bed.w,bed.h,bed.d]).toEqual(rotation%2?[2,1,1]:[1,1,2]);
    expect(bed.rotation).toBe(rotation);
    const parts=buildingParts(bed);expect(parts.map(p=>p.role)).toEqual(['bed-head','bed-foot']);
    for(const part of parts){expect(sim.buildingAtVoxel(part.x,part.y,part.z)?.id).toBe(bed.id);expect(sim.blocksVoxel(part.x,part.y,part.z)).toBe(false);}
    const plan=sim.snapshot().terrainPlans.find(p=>p.buildingId===bed.id)!;expect(plan.cells).toHaveLength(2);
    expect(sim.command({action:'build',kind:'floor',x:parts[1]!.x,z:parts[1]!.z}).ok).toBe(false);
    expect(sim.command({action:'demolish',...parts[rotation%2]!}).ok).toBe(true);
    expect(sim.snapshot().buildings).toHaveLength(0);expect(sim.snapshot().terrainPlans).toHaveLength(0);
    expect(sim.snapshot().resources).toEqual(before);expect(sim.snapshot().jobs.some(j=>j.targetId===bed.id)).toBe(false);
    for(const part of parts)expect(sim.buildingAtVoxel(part.x,part.y,part.z)).toBeUndefined();
  });
  it('distinguishes all four bed-head orientations, not only width/depth swaps',()=>{
    const heads=([0,1,2,3] as const).map(rotation=>buildingParts(fixture('bed',20,20,rotation))[0]);
    expect(heads.map(p=>[p!.x,p!.z])).toEqual([[20,20],[21,20],[20,21],[20,20]]);
    expect(buildingParts(fixture('bed',20,20,3))[1]).toMatchObject({x:21,z:20,role:'bed-foot'});
  });
  it.each(['bed','medicalBed','door'] as const)('dismantles all cells of %s and still allows placing old inventory items',(kind:BuildingKind)=>{
    const{sim}=setup(),object=fixture(kind,20,20,1);install(sim,object);
    const before=sim.snapshot().resources,part=buildingParts(object)[1]!;
    expect(sim.blocksVoxel(part.x,part.y,part.z)).toBe(true);
    expect(sim.command({action:'demolish',x:part.x,y:part.y,z:part.z}).ok).toBe(true);
    expect(sim.command({action:'demolish',...part}).ok).toBe(false);
    expect(sim.snapshot().items).toHaveLength(0);
    expect(sim.blocksVoxel(part.x,part.y,part.z)).toBe(true);
    finishDemolition(sim,object.id);
    expect(sim.snapshot().resources).toEqual(before);
    expect(sim.snapshot().items).toHaveLength(0);
    expect(sim.snapshot().buildings).toHaveLength(0);for(const p of buildingParts(object))expect(sim.blocksVoxel(p.x,p.y,p.z)).toBe(false);
    const residentId=sim.snapshot().colonists[0]!.id;
    const oldInventory=sim.serialize() as any;
    const slot=oldInventory.colonists[0].bag.findIndex((stack:unknown)=>stack===null);
    oldInventory.colonists[0].bag[slot]={resource:`building:${kind}`,count:1};
    sim.load(oldInventory);
    sim.possessColonist(residentId);
    sim.selectBagSlot(slot);
    expect(sim.placeCarriedBuilding(20,20,1,[7,6,7]).ok).toBe(false);
    expect(sim.snapshot().playerBag[slot]?.count).toBe(1);
    expect(sim.placeCarriedBuilding(20,20,1,[19.5,6,20.5]).ok).toBe(true);
    expect(sim.snapshot().playerBag[slot]).toBeNull();
    expect(sim.snapshot().buildings[0]).toMatchObject({kind,complete:true,rotation:1});
    expect(sim.snapshot().resources).toEqual(before);
  });
  it('recovers actual construction materials once, after reloading a queued order',()=>{
    const {sim}=setup();
    const build=sim.command({action:'build',kind:'bed',x:20,z:20,rotation:1});
    expect(build.ok).toBe(true);
    const initial=sim.serialize() as any;
    const building=initial.buildings.find((b:BuildingView)=>b.id===build.id);
    // This reservation was made under an older balance and has already been debited.
    building.reserved={plank:18,cloth:1};
    sim.load(initial);
    enableBuilder(sim);
    sim.tick(40);
    expect(sim.snapshot().buildings.find(b=>b.id===build.id)).toMatchObject({complete:true,reserved:{},paidCost:{plank:18,cloth:1}});
    const before=sim.snapshot().resources;
    const queued=sim.command({action:'clear',id:build.id});
    expect(queued.ok).toBe(true);
    expect(sim.command({action:'clear',id:build.id}).ok).toBe(false);
    expect(sim.snapshot().buildings.find(b=>b.id===build.id)?.pendingDemolition).toBe(true);
    expect(sim.snapshot().resources).toEqual(before);
    expect(sim.command({action:'cancel',id:queued.id}).ok).toBe(true);
    expect(sim.snapshot().buildings.find(b=>b.id===build.id)?.pendingDemolition).toBeUndefined();
    expect(sim.command({action:'clear',id:build.id}).ok).toBe(true);
    sim.load(sim.serialize());
    expect(sim.snapshot().buildings.find(b=>b.id===build.id)?.pendingDemolition).toBe(true);
    expect(sim.snapshot().resources).toEqual(before);
    finishDemolition(sim,build.id!);
    const after={...before,plank:before.plank+14};
    expect(sim.snapshot().resources).toEqual(after);
    expect(sim.snapshot().items).toHaveLength(0);
    sim.load(sim.serialize());
    expect(sim.command({action:'clear',id:build.id}).ok).toBe(false);
    sim.tick(20);
    expect(sim.snapshot().resources).toEqual(after);
  });
  it('aggregates completed costs before rounding and consumes them once per building',()=>{
    const {sim}=setup();
    const a={...fixture('floor',20,20),paidCost:{wood:1}};
    const b={...fixture('floor',21,20),paidCost:{wood:1}};
    const legacy={...fixture('door',22,20),terrainPlanId:'terrain-100'};
    const save=sim.serialize() as any;
    save.buildings.push(a,b,legacy);
    save.terrainPlans.push({id:'terrain-100',target:6,cells:[[22,20]],initialWork:0,remainingCut:0,remainingFill:0,
      progress:1,state:'completed',buildingId:legacy.id});
    sim.load(save);
    const before=sim.snapshot().resources.wood;
    const recycle=(buildings:readonly BuildingView[]) =>
      (sim as unknown as {recycleCompletedBuildings(input:readonly BuildingView[]):object}).recycleCompletedBuildings(buildings);
    expect(recycle([a,b,b,{...legacy,complete:false}])).toEqual({wood:1});
    sim.load(sim.serialize());
    expect(recycle([a,b,legacy])).toEqual({wood:2});
    expect(recycle([a,b,legacy])).toEqual({});
    expect(sim.snapshot().resources.wood).toBe(before+3);
  });
  it('rejects out-of-map rotations and upper-door obstructions without changing state or inventory',()=>{
    const{sim,world}=setup();
    for(const command of [{action:'build',kind:'bed',x:47,z:20,rotation:1},{action:'build',kind:'bed',x:20,z:47},{action:'build',kind:'door',x:20,z:20,rotation:4}]){
      const before=sim.serialize();expect(sim.command(command).ok).toBe(false);expect(sim.serialize()).toEqual(before);
    }
    world.set(20,7,20,BLOCK.Brick);const before=sim.serialize();
    expect(sim.command({action:'build',kind:'door',x:20,z:20,target:6}).ok).toBe(false);expect(sim.serialize()).toEqual(before);
  });
  it('reserves both vertical door parts even before construction and rejects interaction with a blueprint',()=>{
    const{sim}=setup(),order=sim.command({action:'build',kind:'door',x:20,z:20});expect(order.ok).toBe(true);
    expect(sim.buildingAtVoxel(20,6,20)?.id).toBe(order.id);expect(sim.buildingAtVoxel(20,7,20)?.id).toBe(order.id);
    expect(sim.buildingAtVoxel(20,8,20)).toBeUndefined();expect(sim.command({action:'toggleDoor',x:20,y:7,z:20}).ok).toBe(false);
    expect(sim.command({action:'build',kind:'bed',x:20,z:20,target:7}).ok).toBe(false);
  });
  it('uses full starter beds and workbenches without overlapping any voxel',()=>{
    const{world}=setup(),sim=new ColonySimulation(world, 'stocked-fixture'),cells=new Set<string>();
    const initial=sim.snapshot();expect(initial.buildings.filter(b=>b.kind==='bed')).toHaveLength(3);
    for(const b of initial.buildings){expect({w:b.w,h:b.h,d:b.d}).toEqual(buildingDimensions(b.kind,b.rotation));for(const p of buildingParts(b)){const key=`${p.x},${p.y},${p.z}`;expect(cells.has(key)).toBe(false);cells.add(key);}}
  });
});

describe('campfire finale',()=>{
  it('levels a rotated site from an empty warehouse, gathers every resident, resumes a saved show and releases their work',()=>{
    const {world,sim}=setup(), state=sim.serialize() as ReturnType<typeof JSON.parse>;
    for (const key of Object.keys(state.resources)) state.resources[key]=0;
    for (const c of state.colonists) {
      c.priorities.construct=c.priorities.terraform=1;
      c.skills.construct=18;c.hunger=c.rest=100;c.schedule='day';
    }
    sim.load(state);
    world.set(18,6,19,BLOCK.Dirt);
    const order=sim.command({action:'build',kind:'campfirePlaza',x:14,z:14,target:6,rotation:1});
    expect(order.ok).toBe(true);
    expect(sim.snapshot().buildings[0]).toMatchObject({w:22,d:26,phase:'preparingTerrain',progress:0});
    for(let i=0;i<400 && !sim.finale;i++)sim.tick(.25);
    expect(sim.finale?.phase).toBe('gathering');
    expect(world.terrainHeight(18,19)).toBe(6);
    const beforeShow=sim.serialize() as typeof state;
    expect(beforeShow.resources).toEqual(state.resources);
    sim.tick(5.5);
    expect(sim.snapshot().colonists.map(c=>c.position)).toEqual(beforeShow.colonists.map((c:{position:number[]})=>c.position));
    for(let i=0;i<400 && sim.finale?.phase!=='show';i++)sim.tick(.25);
    expect(sim.finale).toMatchObject({phase:'show',arrived:3,guests:3});
    expect(sim.snapshot().hour).toBeGreaterThanOrEqual(21);
    sim.tick(5);
    sim.load(sim.serialize());
    expect(sim.finale).toMatchObject({phase:'show',elapsed:5});
    sim.tick(9);expect(sim.finale?.phase).toBe('departing');
    for(let i=0;i<400 && sim.finale;i++)sim.tick(.25);
    expect(sim.finale).toBeUndefined();
    const restored=sim.serialize() as typeof state;
    for(const guest of beforeShow.finale.guests){
      const c=restored.colonists.find((p:{id:string})=>p.id===guest.id);
      expect(c.position).toEqual(guest.home);expect(c.task).toBe(guest.task);
    }
    sim.load(restored);sim.tick(2);expect(sim.finale).toBeUndefined();
  });
});

describe('door state owns collision, routing and shelter',()=>{
  it('keeps an unreachable order and resumes when an automatic door gains power',()=>{
    const {sim}=setup();
    const gate=Array.from({length:48},(_,z)=>fixture(z===20?'autoDoor':'wall',24,z));
    const bed=fixture('bed',27,20);install(sim,...gate,bed);
    const order=sim.command({action:'demolish',id:bed.id});
    enableBuilder(sim);sim.tick(20);
    const job=()=>sim.snapshot().jobs.find(j=>j.id===order.id);
    expect(job()).toMatchObject({state:'blocked',progress:0,assignedTo:null});
    expect(sim.blocksVoxel(24,6,20)).toBe(true);
    expect(sim.command({action:'toggleDoor',id:gate[20]!.id}).ok).toBe(false);
    install(sim,fixture('solar',20,20));
    for(let i=0;i<40&&!job()?.assignedTo;i++)sim.tick(.25);
    expect(job()).toMatchObject({state:'working',progress:0});
    for(let i=0;i<160&&job()?.progress===0;i++)sim.tick(.25);
    expect(job()!.progress).toBeGreaterThan(0);
    const worker=sim.snapshot().colonists.find(p=>p.id===job()!.assignedTo)!;
    const [x,,z]=worker.position.map(Math.floor);
    expect(x===bed.x ? [bed.z-1,bed.z+bed.d].includes(z!) : Math.abs(x!-bed.x)===1&&z!>=bed.z&&z!<bed.z+bed.d).toBe(true);
    const saved=sim.serialize(), started=job();
    sim.load(saved);expect(job()).toEqual(started);
    expect(sim.command({action:'cancel',id:order.id}).ok).toBe(true);
    sim.tick(40);expect(job()).toBeUndefined();
    expect(sim.buildingAtVoxel(bed.x,bed.y,bed.z)?.id).toBe(bed.id);
    expect(sim.snapshot().items).toHaveLength(0);
    sim.load(saved);
    sim.tick(40);
    expect(job()).toBeUndefined();
    expect(sim.snapshot().items).toHaveLength(0);
  });
  it('toggles either door half and changes both collision cells immediately',()=>{
    const{sim}=setup(),door=fixture('door',20,20,2);install(sim,door);
    expect(sim.blocksVoxel(20,6,20)).toBe(true);expect(sim.blocksVoxel(20,7,20)).toBe(true);
    expect(sim.command({action:'toggleDoor',x:20,y:7,z:20}).ok).toBe(true);
    expect(sim.blocksVoxel(20,6,20)).toBe(false);expect(sim.blocksVoxel(20,7,20)).toBe(false);
    expect(sim.command({action:'toggleDoor',x:20,y:6,z:20}).ok).toBe(true);expect(sim.blocksVoxel(20,7,20)).toBe(true);
  });
  it('refuses to close on a resident or the external player body and preserves state',()=>{
    const{sim}=setup(),door=fixture('door',20,20);door.doorOpen=true;install(sim,door);
    sim.setExternalOccupancySampler(()=>true);const before=sim.serialize();
    expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(false);expect(sim.serialize()).toEqual(before);
    sim.setExternalOccupancySampler(()=>false);
    const save:any=sim.serialize();save.colonists[0].position=[20.5,6,20.5];sim.load(save);
    expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(false);expect(sim.snapshot().buildings[0]!.doorOpen).toBe(true);
  });
  it.each(['door','stoneDoor','pastureGate'] as const)('reopens a %s on an active route and clears it in both directions',kind=>{
    const{sim}=setup(),door=fixture(kind,20,20,1);door.doorOpen=true;install(sim,door);
    for(const [start,end] of [[19.5,21.5],[21.5,19.5]] as const){
      const save:any=sim.serialize(),c=save.colonists[0];
      Object.assign(c,{position:[start,6,20.5],destination:[end,6,20.5],path:[[20.5,6,20.5],[end,6,20.5]],personal:{kind:'wander',elapsed:0,duration:10,reserved:{}}});
      sim.load(save);
      if(sim.snapshot().buildings[0]!.doorOpen)expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(true);
      expect(sim.blocksVoxel(20,6,20)).toBe(true);
      sim.tick(.25);
      expect(sim.blocksVoxel(20,6,20)).toBe(false);
      sim.tick(.5);
      expect(Math.floor(sim.snapshot().colonists[0]!.position[0])).toBe(20);
      expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(false);
      sim.load(sim.serialize());
      sim.tick(2);
      expect(sim.snapshot().colonists[0]!.position[0]).toBeCloseTo(end);
      expect(sim.blocksVoxel(20,6,20)).toBe(true);
    }
  });
  it('a real construction route opens and clears a closed bottleneck',()=>{
    const{sim}=setup();const wall=Array.from({length:48},(_,z)=>fixture(z===20?'door':'wall',24,z));install(sim,...wall);
    const worker=enableBuilder(sim);
    const order=sim.command({action:'build',kind:'floor',x:27,z:20});expect(order.ok).toBe(true);
    let crossed=false;
    for(let i=0;i<300&&!sim.snapshot().buildings.find(b=>b.id===order.id)!.complete;i++){
      sim.tick(.25);
      const p=sim.snapshot().colonists.find(c=>c.id===worker)!.position;
      if(Math.floor(p[0])===24&&Math.floor(p[2])===20){
        expect(sim.blocksVoxel(24,6,20)).toBe(false);
        crossed=true;
      }
    }
    expect(crossed).toBe(true);
    expect(sim.snapshot().buildings.find(b=>b.id===order.id)!.complete).toBe(true);
    expect(sim.blocksVoxel(24,6,20)).toBe(true);
  });
  it('waits for a real wall to be demolished before crossing for construction',()=>{
    const{sim}=setup();const wall=Array.from({length:48},(_,z)=>fixture('wall',24,z));install(sim,...wall);
    enableBuilder(sim);
    const order=sim.command({action:'build',kind:'floor',x:27,z:20});expect(order.ok).toBe(true);
    sim.tick(20);
    expect(sim.snapshot().jobs.find(j=>j.targetId===order.id)).toMatchObject({state:'blocked',assignedTo:null});
    expect(sim.command({action:'demolish',id:wall[20]!.id}).ok).toBe(true);
    for(let i=0;i<400&&!sim.snapshot().buildings.find(b=>b.id===order.id)!.complete;i++)sim.tick(.25);
    expect(sim.snapshot().buildings.some(b=>b.id===wall[20]!.id)).toBe(false);
    expect(sim.snapshot().buildings.find(b=>b.id===order.id)!.complete).toBe(true);
  });
  it('plans a pasture entrance beyond an existing closed gate',()=>{
    const{sim}=setup();
    install(sim,...Array.from({length:48},(_,z)=>fixture(z===20?'pastureGate':'fence',24,z,1)));
    const plan=sim.command({action:'designate',kind:'pasture',x:26,z:18,w:5,d:4});
    expect(plan.ok,plan.message).toBe(true);
    expect(sim.blocksVoxel(24,6,20)).toBe(true);
    expect(sim.snapshot().zones.find(z=>z.id===plan.id)?.pasture?.gate).toBeDefined();
  });
  it('senses the possessed body while paused and holds an automatic door during a power cut',()=>{
    const{sim}=setup();const door=fixture('autoDoor',20,20,1),solar=fixture('solar',24,24);
    install(sim,door,solar);
    sim.command({action:'speed',value:0});
    let playerX=18.9;
    sim.setExternalOccupancySampler((x,_y,_z,w)=>playerX+.28>x&&playerX-.28<x+w);
    sim.tick(0);expect(sim.blocksVoxel(20,6,20)).toBe(true);
    playerX=19.5;
    sim.tick(0);expect(sim.blocksVoxel(20,6,20)).toBe(false);
    playerX=20.5;
    const save:any=sim.serialize();
    expect(save.buildings.find((b:BuildingView)=>b.id===door.id).doorOpen).toBeUndefined();
    save.buildings=save.buildings.filter((b:BuildingView)=>b.id!==solar.id);sim.load(save);
    expect(sim.snapshot().buildings[0]).toMatchObject({powered:false,doorOpen:true});
    playerX=21.5;
    sim.tick(0);expect(sim.blocksVoxel(20,6,20)).toBe(true);
  });
  it('updates enclosure immediately on open, close and complete demolition',()=>{
    const{sim}=setup(),walls:BuildingView[]=[];for(let z=20;z<=24;z++)for(let x=20;x<=24;x++)if(x===20||x===24||z===20||z===24)walls.push(fixture(x===22&&z===24?'door':'wall',x,z));install(sim,...walls);
    const door=walls.find(b=>b.kind==='door')!;expect(sim.snapshot().rooms).toHaveLength(1);
    const floor = sim.roomFloor;
    expect(floor.cells).toEqual(sim.snapshot().rooms[0]!.cells);
    expect(sim.snapshot().buildings.some(b=>b.kind==='floor')).toBe(false);
    sim.command({action:'toggleDoor',id:door.id});expect(sim.snapshot().rooms).toHaveLength(0);
    expect(sim.roomFloor).toBe(floor);
    sim.load(sim.serialize());
    expect(sim.roomFloor.cells).toEqual(floor.cells);
    sim.command({action:'toggleDoor',id:door.id});expect(sim.snapshot().rooms).toHaveLength(1);
    sim.command({action:'demolish',x:door.x,y:door.y+1,z:door.z});expect(sim.snapshot().rooms).toHaveLength(1);
    finishDemolition(sim,door.id);expect(sim.snapshot().rooms).toHaveLength(0);
    expect(sim.roomFloor.cells).toHaveLength(0);
  });
  it('encloses mixed walls, opens a migrated stone door, and restores the room after rebuilding a breach',()=>{
    const {sim}=setup(), enclosure:BuildingView[]=[];
    for (let z=20;z<=24;z++) for(let x=20;x<=24;x++) {
      if (x!==20 && x!==24 && z!==20 && z!==24) continue;
      const kind=x===22 && z===20 ? 'stoneDoor' : x===20 ? 'woodWall' : x===24 ? 'greenhouseWall' : 'brickWall';
      enclosure.push(fixture(kind,x,z));
    }
    const door=enclosure.find(b=>b.kind==='stoneDoor')!, wall=enclosure.find(b=>b.kind==='woodWall')!;
    const table=fixture('table',22,22);
    install(sim,...enclosure,table);
    const room=()=>sim.snapshot().rooms[0];
    expect(room()?.cells.length).toBe(9);
    expect(sim.snapshot().buildings.find(b=>b.id===table.id)?.roomId).toBe(room()?.id);
    expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(true);
    expect(room()).toBeUndefined();
    sim.load(sim.serialize());
    expect(sim.blocksVoxel(door.x,door.y+1,door.z)).toBe(false);
    expect(sim.command({action:'toggleDoor',id:door.id}).ok).toBe(true);
    expect(room()?.cells.length).toBe(9);
    const breach=enclosure.find(b=>b.kind==='woodWall' && b.z===22)!;
    expect(sim.command({action:'demolish',id:breach.id}).ok).toBe(true);
    finishDemolition(sim,breach.id);
    expect(room()).toBeUndefined();
    const rebuilt=sim.command({action:'build',kind:wall.kind,x:breach.x,z:breach.z});
    expect(rebuilt.ok).toBe(true);
    for(let i=0;i<480 && !room();i++) sim.tick(.25);
    expect(room()?.cells.length).toBe(9);
    sim.load(sim.serialize());
    expect(room()?.cells.length).toBe(9);
    expect(sim.snapshot().buildings.find(b=>b.id===table.id)?.comfort).toBeGreaterThan(35);
  });
  it('releases a sleeping resident when their entire bed is demolished',()=>{
    const{sim}=setup(),bed=fixture('bed',20,20);install(sim,bed);
    const save:any=sim.serialize(),c=save.colonists[0];c.rest=25;c.position=[19.5,6,20.5];c.destination=[20.5,6,20.5];c.personal={kind:'sleep',elapsed:3,duration:20,reserved:{},buildingId:bed.id};sim.load(save);
    sim.command({action:'demolish',x:20,y:6,z:21});expect((sim.serialize() as any).colonists[0].personal.buildingId).toBe(bed.id);
    finishDemolition(sim,bed.id);expect((sim.serialize() as any).colonists[0]).toMatchObject({personal:null,destination:null,path:[]});
  });
  it('preserves power while a demolition is paused and recomputes it at completion',()=>{
    const{sim}=setup();install(sim,fixture('solar',20,20),fixture('battery',22,20),fixture('cooler',24,20));
    const save:any=sim.serialize();save.time=180;sim.load(save);sim.tick(.25);sim.command({action:'speed',value:0});
    const before=sim.snapshot();expect(before.power.stored).toBeGreaterThan(0);expect(before.power.coldStorage).toBe(true);
    expect(sim.command({action:'demolish',id:'fixture-solar-20-20'}).ok).toBe(true);
    sim.tick(30);
    expect(sim.snapshot().time).toBe(before.time);
    expect(sim.snapshot().power).toEqual(before.power);
    sim.command({action:'speed',value:1});
    finishDemolition(sim,'fixture-solar-20-20');
    expect(sim.snapshot().power).toMatchObject({generation:0,coldStorage:true});
    expect(sim.command({action:'demolish',id:'fixture-battery-22-20'}).ok).toBe(true);
    finishDemolition(sim,'fixture-battery-22-20');
    expect(sim.snapshot().power).toMatchObject({generation:0,demand:45,capacity:0,stored:0,supplied:0,coldStorage:false});
    expect(sim.command({action:'demolish',id:'fixture-cooler-24-20'}).ok).toBe(true);
    finishDemolition(sim,'fixture-cooler-24-20');
    expect(sim.snapshot().power).toMatchObject({demand:0,supplied:0,coldStorage:false});
  });
});

describe('strict round-trip persistence and atomic legacy migration',()=>{
  it('round-trips all rotations, linked parts, open doors and pending foundations',()=>{
    const{sim,world}=setup();for(const rotation of [0,1,2,3] as const){install(sim,fixture('bed',18+rotation*3,20,rotation),fixture('door',18+rotation*3,24,rotation));}
    sim.command({action:'toggleDoor',id:'fixture-door-21-24'});sim.command({action:'build',kind:'bed',x:20,z:28,rotation:3,target:7});
    const restored=new ColonySimulation(world);restored.load(sim.serialize());expect(restored.serialize()).toEqual(sim.serialize());expect(restored.snapshot()).toEqual(sim.snapshot());
    for(const b of restored.snapshot().buildings)for(const p of buildingParts(b))expect(restored.buildingAtVoxel(p.x,p.y,p.z)?.id).toBe(b.id);
  });
  it('rejects malformed dimensions, rotations, door state and overlapping instances atomically',()=>{
    const{sim}=setup();install(sim,fixture('bed',20,20),fixture('door',24,20));const before=sim.serialize();
    for(const corrupt of [(s:any)=>s.buildings[0].w=2,(s:any)=>s.buildings[0].rotation=4,(s:any)=>s.buildings[1].h=1,(s:any)=>delete s.buildings[1].doorOpen,(s:any)=>delete s.buildings[0].rotation,(s:any)=>s.buildings.push({...s.buildings[0],id:'duplicate'})]){
      const bad=JSON.parse(JSON.stringify(before));corrupt(bad);expect(()=>sim.load(bad)).toThrow();expect(sim.serialize()).toEqual(before);
    }
  });
  it('rejects a completed object intersecting a solid voxel in the saved world atomically',()=>{
    const{sim,world}=setup();install(sim,fixture('door',20,20));const before=sim.serialize();world.set(20,7,20,BLOCK.Brick);
    expect(()=>sim.load(before)).toThrow(/存档数据/);expect(sim.serialize()).toEqual(before);
    world.set(20,7,20,BLOCK.Air);expect(()=>sim.load(before)).not.toThrow();expect(sim.buildingAtVoxel(20,7,20)?.id).toBe('fixture-door-20-20');
  });
  it('expands legacy beds without overwriting their neighbors and migrates doors closed',()=>{
    const{sim}=setup();install(sim,fixture('bed',20,20),fixture('door',24,20));const legacy:any=sim.serialize();
    for(const b of legacy.buildings){b.w=1;b.d=1;delete b.h;delete b.rotation;delete b.doorOpen;}
    legacy.buildings.push({...fixture('wall',20,21),id:'neighbor'});sim.load(legacy);
    const state=sim.snapshot(),bed=state.buildings.find(b=>b.kind==='bed')!,door=state.buildings.find(b=>b.kind==='door')!;
    expect(bed).toMatchObject({w:1,h:1,d:2,rotation:0});expect(bed.x!==20||bed.z!==20).toBe(true);expect(sim.buildingAtVoxel(20,6,21)?.id).toBe('neighbor');expect(door.doorOpen).toBe(false);
    expect(sim.buildingAtVoxel(door.x,door.y+1,door.z)?.id).toBe(door.id);
  });
  it('does not partially load a legacy bed when no safe full-size position exists',()=>{
    const{sim,world}=setup();install(sim,fixture('bed',20,20));const legacy:any=sim.serialize();legacy.buildings[0].w=1;legacy.buildings[0].d=1;delete legacy.buildings[0].h;delete legacy.buildings[0].rotation;
    const edits=[];for(let z=0;z<48;z++)for(let x=0;x<48;x++)edits.push({x,y:6,z,block:BLOCK.Planks});world.edit(edits);
    const before=sim.serialize();expect(()=>sim.load(legacy)).toThrow(/安全的完整占地/);expect(sim.serialize()).toEqual(before);
  });
});
