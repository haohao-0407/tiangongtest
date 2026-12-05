import {expect,it,vi} from 'vitest';
import {VoxelWorld,BLOCK} from '../../voxel/model.ts';
import {ColonySimulation,JOB_TYPES,BUILDING_DEFS} from '../simulation.ts';
import type {BuildingView} from '../contracts.ts';
import {pastureLayout,STOCK_VOLUME,stockVolume} from '../pasture.ts';
import type {WildAnimal} from '../../voxel/wild-animals.ts';
import {readFileSync} from 'node:fs';
import {stockAnimalId,wildAnimalPose} from '../../voxel/wild-animals.ts';

const legacyFixture = () => JSON.parse(readFileSync(new URL('../../../docs/pasture-harvest-04-qa-2026-11-27/pasture-final-save.json',import.meta.url),'utf8'));

it('fits mixed adult and young stock in the inner area and rejects disconnected pens',()=>{
  expect(Object.values(STOCK_VOLUME)).toEqual([4,3,2,1]);
  for(const kind of ['cow','pig','sheep','chicken'] as const)expect(stockVolume({kind,young:true})).toBe(STOCK_VOLUME[kind]/2);
  const pen=pastureLayout({x:1,z:1,w:5,d:4});
  expect(pen.interior.length).toBe(6);expect(pen.border.length).toBe(14);
  expect(pen.gates.some(g=>g.cell[0]===1&&g.cell[1]===1)).toBe(false);
  expect(pastureLayout({x:1,z:1,w:1,d:5}).connected).toBe(false);
});

it('rechecks the exact wild identity, enclosure and floor when dropping directly into a pasture',()=>{
  const file=legacyFixture(), world=VoxelWorld.deserialize(file.voxel);
  const zone=file.colony.zones.find((z:{pasture?:unknown})=>z.pasture);
  const cow:WildAnimal={kind:'cow',x:37,y:7,z:34,phase:.42,dx:0,dz:1,scale:1};
  const chick:WildAnimal={kind:'chicken',x:22,y:7,z:44,phase:.1,dx:0,dz:1,scale:.78};
  vi.spyOn(world,'getWildAnimals').mockReturnValue([cow,chick]);
  vi.spyOn(world,'wildAnimalGround').mockReturnValue(7);
  zone.pasture.animals=[];
  const sim=new ColonySimulation(world);
  sim.load(file.colony);
  const [x,z]=pastureLayout(zone).interior.find(([x,z])=>!sim.buildingAtVoxel(x,7,z))!;
  const [gx,gz]=zone.pasture.gate;
  const chickId=stockAnimalId(chick),cowId=stockAnimalId(cow);
  expect(sim.placeWildAnimal(chickId,[gx,7,gz]).ok).toBe(false);
  expect(sim.placeWildAnimal(chickId,[x,8,z]).ok).toBe(false);
  expect(sim.placeWildAnimal('chicken-missing',[x,7,z]).ok).toBe(false);
  expect(sim.command({action:'herdAnimal',kind:'cow',id:zone.id}).ok).toBe(true);
  expect(sim.placeWildAnimal(cowId,[x,7,z]).ok).toBe(false);
  const target=sim.pastureDropTargets({kind:'chicken',young:true}).find(p=>p.id===zone.id)!;
  const order=sim.snapshot().zones.find(z=>z.id===zone.id)!.pasture!.animals[0]!;
  expect(target).toMatchObject({used:4,status:'available'});
  expect(target.cells).not.toContainEqual([order.homeX,order.homeZ]);
  expect(sim.placeWildAnimal(chickId,[order.homeX,7,order.homeZ])).toMatchObject({ok:false,message:expect.stringContaining('预留')});
  const [landX,landZ]=target.cells[0]!;
  expect(sim.placeWildAnimal(chickId,[landX,7,landZ]).ok).toBe(true);
  expect(sim.placeWildAnimal(chickId,[landX,7,landZ]).ok).toBe(false);
  const reloaded=new ColonySimulation(world);reloaded.load(sim.serialize());
  const animals=reloaded.snapshot().zones.find(z=>z.id===zone.id)!.pasture!.animals;
  expect(animals).toEqual([expect.objectContaining({id:cowId,state:'ordered'}),
    expect.objectContaining({id:chickId,state:'home',young:true})]);
  expect(reloaded.pastureDropTargets({kind:'chicken',young:true}).find(p=>p.id===zone.id)).toMatchObject({used:4.5});
  expect(reloaded.snapshot().jobs.some(j=>j.type==='herd'&&j.targetId===chickId)).toBe(false);
  const herdJob=reloaded.snapshot().jobs.find(j=>j.type==='herd'&&j.targetId===cowId)!;
  expect(reloaded.command({action:'cancel',id:herdJob.id}).ok).toBe(true);
  expect(reloaded.pastureDropTargets({kind:'chicken',young:true}).find(p=>p.id===zone.id)).toMatchObject({used:.5});
  expect(reloaded.snapshot().zones.find(z=>z.id===zone.id)!.pasture!.animals.map(a=>a.id)).toEqual([chickId]);
});

it('builds an enclosure, changes its entrance, leads an animal, milks and hauls only with a completed station',()=>{
  const world=VoxelWorld.deserialize(JSON.stringify({version:1,generatorVersion:1,seed:'pen-1',size:[48,24,48],edits:[]}));
  const edits=[];
  for(let z=0;z<48;z++)for(let x=0;x<48;x++)for(let y=1;y<24;y++)edits.push({x,y,z,block:y<5?BLOCK.Dirt:y===5?BLOCK.Grass:BLOCK.Air});
  world.edit(edits);
  const wild:WildAnimal={kind:'cow',x:12,y:6,z:10,phase:.42,dx:0,dz:1,scale:1};
  const wildlife=vi.spyOn(world,'getWildAnimals').mockReturnValue([wild]);
  vi.spyOn(world,'wildAnimalGround').mockReturnValue(6);
  const sim=new ColonySimulation(world), save:any=sim.serialize();
  save.buildings=[];save.terrainPlans=[];save.jobs=[];save.items=[];save.crops=[];save.warehouseStacks=[];
  save.zones=[{id:'store',kind:'stockpile',x:12,y:6,z:14,w:8,d:3,crop:'cabbage'}];
  save.resources.wood=100;save.resources.steel=15;save.resources.milk=0;
  save.colonists=save.colonists.slice(0,1);save.selectedColonistId=save.colonists[0].id;
  save.colonists.forEach((p:any,i:number)=>{p.position=[14.5+i,6,12.5];p.jobId=null;p.path=[];p.personal=null;p.destination=null;
    p.skills.construct=20;p.disease=0;p.health=p.hunger=p.rest=p.recreation=100;JOB_TYPES.forEach(j=>p.priorities[j]=['haul','construct','harvest'].includes(j)?1:0);});
  sim.load(save);
  const result=sim.command({action:'designate',kind:'pasture',x:15,z:8,w:5,d:4});
  expect(result.ok,result.message).toBe(true);
  const pen=()=>sim.snapshot().zones.find(z=>z.id===result.id)!.pasture!;
  expect(pen().capacity).toBe(6);expect(pen().ready).toBe(false);
  expect(sim.snapshot().buildings.filter(b=>b.kind==='fence')).toHaveLength(13);
  expect(sim.command({action:'herdAnimal',kind:'cow',id:result.id}).ok).toBe(false);
  const until=(predicate:()=>boolean,limit=1600)=>{for(let i=0;i<limit&&!predicate();i++)sim.tick(.25);expect(predicate(),JSON.stringify({b:sim.snapshot().buildings.map(b=>[b.kind,b.x,b.z,b.phase,b.blockedReason]),jobs:sim.snapshot().jobs.map(j=>[j.label,j.state]),c:sim.snapshot().colonists.map(c=>[c.task,c.position]),t:sim.simulationTime})).toBe(true);};
  until(()=>!!pen().ready);sim.load(sim.serialize());
  const old=pen().gate;
  const oldGate=sim.buildingAtVoxel(old[0],6,old[1])!;
  expect(sim.command({action:'toggleDoor',id:oldGate.id}).ok).toBe(true);
  const next=pastureLayout({x:15,z:8,w:5,d:4}).gates.find(g=>g.cell.join()!==old.join())!.cell;
  expect(sim.command({action:'pastureGate',x:next[0],z:next[1]}).ok).toBe(true);
  expect(pen().gate).toEqual(old);
  // The standing building is paid once. The pending conversion has its own refundable reservation.
  const cancelRenovation=(standingWood:number)=>{
    const serialized=sim.serialize() as {buildings:BuildingView[]};
    const converting=serialized.buildings.find(b=>b.previousBoundary)!;
    converting.reserved={...BUILDING_DEFS[converting.kind].cost};
    delete converting.paidCost;
    const copy=new ColonySimulation(world);copy.load(serialized);
    const previous=copy.snapshot();
    expect(copy.command({action:'cancel',id:result.id}).ok).toBe(true);
    copy.load(copy.serialize());
    const after=copy.snapshot();
    expect(after.buildings).toEqual([]);
    expect(after.jobs.some(j=>j.type==='construct'||j.type==='demolish')).toBe(false);
    expect(after.items).toEqual(previous.items);
    expect(after.resources.wood).toBe(previous.resources.wood+(converting.reserved.wood??0)+Math.floor(standingWood*.8));
  };
  cancelRenovation(15);
  until(()=>pen().gate.join()===next.join());
  cancelRenovation(16);
  until(()=>!!pen().ready&&pen().gate.join()===next.join());
  const gate=sim.buildingAtVoxel(next[0],6,next[1])!;
  expect(sim.snapshot().buildings.filter(b=>b.kind==='pastureGate'&&b.complete)).toEqual([expect.objectContaining({id:gate.id,doorOpen:false})]);
  expect(sim.blocksVoxel(old[0],6,old[1])).toBe(true);
  const pickup=wildAnimalPose(wild,sim.simulationTime);
  const [pickupX,pickupZ]=[Math.floor(pickup.x),Math.floor(pickup.z)];
  expect(sim.command({action:'herdAnimal',id:result.id,x:pickupX,z:pickupZ}).ok).toBe(true);
  expect(pen().animals[0]).toMatchObject({state:'ordered',x:pickupX,z:pickupZ});
  expect(sim.pastureAnimalPoses()[0]).toMatchObject({x:pickup.x,z:pickup.z,yaw:pickup.yaw});
  expect(sim.snapshot().jobs.find(j=>j.type==='herd')).toMatchObject({x:pickupX,z:pickupZ});
  expect(sim.command({action:'herdAnimal',id:result.id,kind:'cow'}).ok).toBe(false);
  wildlife.mockReturnValue([wild,{...wild,x:9}]);
  expect(sim.command({action:'herdAnimal',id:result.id,kind:'cow'}).message).toContain('容量不足');
  expect(pen().animals.length).toBe(1);
  until(()=>pen().animals[0]?.state==='leading');
  const branch=new ColonySimulation(world);branch.load(sim.serialize());
  const active=branch.snapshot().jobs.find(j=>j.type==='herd')!;
  expect(branch.command({action:'designate',kind:'pasture',x:12,z:8,w:3,d:4}).ok).toBe(true);
  branch.load(branch.serialize());
  let arrived=false;
  for(let n=0;n<2000&&!arrived;n++){
    branch.tick(.25);
    const state=branch.snapshot(),animal=state.zones.find(z=>z.id===result.id)!.pasture!.animals[0]!;
    expect(animal.id).toBe(active.targetId);
    expect(state.buildings.some(b=>b.complete&&b.kind==='fence'&&b.x===animal.x&&b.z===animal.z)).toBe(false);
    const orders=state.jobs.filter(j=>j.type==='herd');
    arrived=animal.state==='home';
    expect(orders.map(j=>j.id)).toEqual(arrived?[]:[active.id]);
  }
  const stalled=branch.snapshot();
  expect(arrived,JSON.stringify({animals:stalled.zones.find(z=>z.id===result.id)?.pasture,wood:stalled.resources.wood,
    jobs:stalled.jobs.map(j=>[j.label,j.state]),worker:stalled.colonists[0]?.task})).toBe(true);
  until(()=>pen().animals.some(a=>a.state==='leading'&&a.x===gate.x&&a.z===gate.z));
  expect(sim.blocksVoxel(gate.x,gate.y,gate.z)).toBe(false);
  const doorstep:any=sim.serialize();
  // Leave the animal as the only occupant and load a legacy gate without the state field.
  doorstep.colonists[0].position=[14.5,6,12.5];
  const legacyGate=doorstep.buildings.find((b:any)=>b.id===gate.id);
  delete legacyGate.doorOpen;delete legacyGate.doorCloseAt;
  branch.load(doorstep);
  expect(branch.blocksVoxel(gate.x,gate.y,gate.z)).toBe(false);
  expect(branch.command({action:'toggleDoor',id:gate.id})).toMatchObject({ok:false,message:expect.stringContaining('牲畜')});
  until(()=>pen().animals[0]?.state==='home');sim.load(sim.serialize());
  until(()=>sim.blocksVoxel(gate.x,gate.y,gate.z));
  expect(sim.snapshot().jobs.some(j=>j.type==='husbandry')).toBe(false);
  const machine=sim.command({action:'build',kind:'milker',x:18,z:10});
  expect(machine.ok,machine.message).toBe(true);
  expect(sim.snapshot().jobs.some(j=>j.type==='husbandry')).toBe(false);
  until(()=>sim.snapshot().resources.milk===1);
  expect(pen().capacity).toBe(5);
  expect(sim.snapshot().warehouseStacks.find(s=>s.resource==='milk')?.count).toBe(1);
  sim.load(sim.serialize());expect(pen().animals[0]?.state).toBe('home');
  const henSave:any=sim.serialize();
  const zone=henSave.zones.find((z:any)=>z.id===result.id),cow=zone.pasture.animals[0];
  const mother={...cow,id:'chicken-3-6',kind:'chicken',young:false,female:true,readyAt:0};
  const chick={...mother,id:'chicken-8-6',young:true};
  zone.pasture.animals=[mother,chick];henSave.resources.egg=0;
  const station=henSave.buildings.find((b:any)=>b.id===machine.id);station.kind='henNest';
  sim.load(henSave);
  // A hen may miss the first roll and try again three simulated minutes later.
  const before=sim.snapshot().resources.egg;
  until(()=>sim.snapshot().resources.egg>before,4800);
  expect(pen().animals.find(a=>a.young)?.readyAt).toBe(0);
  expect(pen().animals.find(a=>!a.young)!.readyAt).toBeGreaterThan(sim.simulationTime);
},60000);

it('restores a shared edge from a legacy save, preserves private fixtures, and resumes each demolition once',()=>{
  const file=legacyFixture();
  const sim=new ColonySimulation(VoxelWorld.deserialize(file.voxel)), s=file.colony;
  const original=s.zones.find((z:any)=>z.pasture);
  const added={...original,id:'legacy-neighbour',z:16,w:8,d:4,pasture:{gate:[22,16],animals:[]}};
  s.zones.push(added);
  const template=s.buildings.find((b:any)=>b.kind==='fence');
  for(const [x,z] of pastureLayout(added).border)
    s.buildings.push({...template,id:'legacy-'+x+'-'+z,x,z,kind:x===22&&z===16?'pastureGate':'fence',rotation:0});
  const privateFence={...template,id:'player-fence',x:25,z:24};
  s.buildings.push(privateFence);
  const oldGate=s.buildings.find((b:any)=>b.x===22&&b.z===20).id;
  const interior=s.buildings.filter((b:any)=>b.x>19&&b.x<26&&(b.z===19||b.z===20));
  const before=s.resources.wood;
  const ownership=({id,kind,young,female,state,homeX,homeZ}:typeof original.pasture.animals[number])=>({id,kind,young,female,state,homeX,homeZ});
  const check=(expectedWood=before)=>{
    const c=sim.snapshot(),zones=c.zones.filter(z=>z.pasture),p=zones[0]!.pasture!;
    expect(zones).toHaveLength(1);
    expect(p.animals.map(ownership)).toEqual(original.pasture.animals.map(ownership));
    expect(p.gate).toEqual([22,16]);
    expect(c.buildings.some(b=>b.id===privateFence.id)).toBe(true);
    expect(c.buildings.filter(b=>b.kind==='milker'||b.kind==='henNest')).toHaveLength(2);
    expect(c.resources.wood).toBe(expectedWood);
    return c;
  };
  sim.load(s);
  const pending=check().jobs.filter(j=>j.type==='demolish');
  expect(pending.map(j=>j.targetId).sort()).toEqual(interior.map((b:any)=>b.id).sort());
  expect(pending.some(j=>j.targetId===oldGate)).toBe(true);
  expect(sim.command({action:'cancel',id:original.id})).toMatchObject({ok:false,message:expect.stringContaining('移到其他牧场')});
  const empty:any=sim.serialize();empty.zones.find((z:any)=>z.pasture).pasture.animals=[];
  const cancelSim=new ColonySimulation(VoxelWorld.deserialize(file.voxel));cancelSim.load(empty);
  expect(cancelSim.command({action:'cancel',id:original.id}).ok).toBe(true);
  const canceled=cancelSim.snapshot();
  const owned=new Set([...interior.map((b:any)=>b.id),...pastureLayout(empty.zones.find((z:any)=>z.pasture)).border.map(([x,z])=>
    empty.buildings.find((b:any)=>b.x===x&&b.z===z)?.id)]);
  const recoveredWood=empty.buildings.reduce((n:number,b:any)=>n+(owned.has(b.id)?b.paidCost?.wood??0:0),0);
  expect(canceled.jobs.filter(j=>j.type==='demolish')).toEqual([]);
  expect(canceled.buildings.map(b=>b.id)).toEqual(empty.buildings.filter((b:any)=>!owned.has(b.id)).map((b:any)=>b.id));
  expect(canceled.items).toEqual(empty.items);
  expect(canceled.resources.wood).toBe(before+Math.floor(recoveredWood*.8));
  sim.load(sim.serialize());expect(check().jobs.filter(j=>j.type==='demolish')).toEqual(pending);
  sim.command({action:'speed',value:1});
  for(let i=0;i<2400&&sim.snapshot().jobs.some(j=>j.type==='demolish');i++)sim.tick(.25);
  const seamRefund=interior.reduce((n:number,b:any)=>n+Math.floor((BUILDING_DEFS[b.kind as 'fence'|'pastureGate'].cost.wood??0)*.8),0);
  const done=check(before+seamRefund);
  expect(done.jobs.filter(j=>j.type==='demolish')).toHaveLength(0);
  expect(done.items.filter(i=>i.resource==='building:fence'||i.resource==='building:pastureGate').reduce((n,i)=>n+i.amount,0)
    -s.items.filter((i:any)=>i.resource==='building:fence'||i.resource==='building:pastureGate').reduce((n:number,i:any)=>n+i.amount,0)).toBe(0);
  sim.load(sim.serialize());expect(check(before+seamRefund).zones.find(z=>z.pasture)?.pasture?.capacity).toBe(45);
});

it('keeps legacy shared sections and unfinished boundaries still needed by a neighboring pasture',()=>{
  const file=legacyFixture(), state=file.colony;
  const original=state.zones.find((z:any)=>z.pasture);
  original.pasture.animals=[];
  const neighbor={...original,id:'shared-pasture',z:17,d:4,pasture:{gate:[22,17],animals:[]}};
  state.zones.push(neighbor);
  const template=state.buildings.find((b:any)=>b.kind==='fence');
  const buildAt=(x:number,z:number,id:string,gate=false)=>{
    if(state.buildings.some((b:any)=>b.x===x&&b.z===z))return;
    state.buildings.push({...template,x,z,id,kind:gate?'pastureGate':'fence',...(gate?{doorOpen:false}:{})});
  };
  for(const [x,z] of pastureLayout(neighbor).border)buildAt(x,z,`neighbor-${x}-${z}`,x===22&&z===17);
  // A closed ring prevents the normal legacy merge, leaving the shared edge in service.
  const merged=pastureLayout({x:19,z:17,w:8,d:9});
  for(const {outside:[x,z]} of merged.gates)buildAt(x,z,`outside-${x}-${z}`);
  const shared=state.buildings.filter((b:any)=>b.z===20&&b.x>=19&&b.x<27);
  const unfinished=shared.find((b:any)=>b.kind==='fence');
  Object.assign(unfinished,{complete:false,phase:'constructing',progress:.5,reserved:{wood:1}});
  const exclusive=state.buildings.find((b:any)=>b.x===19&&b.z===24);
  Object.assign(exclusive,{complete:false,phase:'constructing',progress:.5,reserved:{wood:1}});
  const world=VoxelWorld.deserialize(file.voxel),sim=new ColonySimulation(world);
  sim.load(state);
  const before=sim.snapshot();
  expect(before.zones.filter(z=>z.pasture)).toHaveLength(2);
  const exclusiveIds=new Set(pastureLayout(original).border.filter(([,z])=>z!==20).map(cell=>cell.join(',')));
  const cost=before.buildings.reduce((sum,b)=>sum+(exclusiveIds.has([b.x,b.z].join(','))?b.paidCost?.wood??0:0),0);
  expect(sim.command({action:'cancel',id:original.id}).ok).toBe(true);
  sim.load(sim.serialize());
  const after=sim.snapshot();
  expect(after.zones.filter(z=>z.pasture).map(z=>z.id)).toEqual([neighbor.id]);
  expect(after.buildings.map(b=>b.id)).toEqual(before.buildings.filter(b=>!exclusiveIds.has([b.x,b.z].join(','))).map(b=>b.id));
  expect(after.buildings.find(b=>b.id===unfinished.id)).toMatchObject({complete:false,reserved:{wood:1}});
  expect(after.jobs).toEqual(expect.arrayContaining([expect.objectContaining({type:'construct',targetId:unfinished.id})]));
  expect(after.resources.wood).toBe(before.resources.wood+1+Math.floor(cost*.8));
  expect(after.items).toEqual(before.items);
});

it('moves a settled animal transactionally and fits two juvenile chickens in a one-cell pen',()=>{
  const file=legacyFixture(), seed=file.colony, world=VoxelWorld.deserialize(file.voxel);
  const source=seed.zones.find((z:any)=>z.pasture);
  const chicken={id:'chicken-transfer',kind:'chicken',young:true,female:true,state:'home',
    x:21,z:23,homeX:21,homeZ:23,readyAt:999};
  source.pasture.animals=[chicken];
  const keeper={...chicken,id:'chicken-small-pen',x:23,z:30,homeX:23,homeZ:30};
  const destination={id:'small-pen',kind:'pasture',x:22,y:7,z:29,w:3,d:3,crop:source.crop,
    pasture:{gate:[23,29],animals:[keeper]}};
  seed.zones.push(destination);
  const template=seed.buildings.find((b:BuildingView)=>b.kind==='fence');
  const edits=[];
  for(let z=29;z<32;z++)for(let x=22;x<25;x++)for(let y=1;y<world.height;y++)
    edits.push({x,y,z,block:y<6?BLOCK.Dirt:y===6?BLOCK.Grass:BLOCK.Air});
  world.edit(edits);
  for(const [x,z] of pastureLayout(destination).border){
    const gate=x===23&&z===29;
    seed.buildings.push({...template,id:`small-${x}-${z}`,x,y:7,z,kind:gate?'pastureGate':'fence',...(gate?{doorOpen:false}:{})});
  }
  const sim=new ColonySimulation(world);sim.load(seed);
  expect(sim.movePastureAnimal(chicken.id,[23,7,29]).ok).toBe(false);
  expect(sim.snapshot().zones.find(z=>z.id===source.id)!.pasture!.animals).toEqual([chicken]);
  expect(sim.movePastureAnimal(chicken.id,[23,7,30]).ok).toBe(true);
  const pen=()=>sim.snapshot().zones.find(z=>z.id===destination.id)!.pasture!;
  expect(pen().animals).toEqual([keeper,{...keeper,id:chicken.id}]);
  expect(sim.pastureDropTargets({kind:'chicken',young:true}).find(z=>z.id===destination.id)).toMatchObject({fits:0,status:'full'});
  expect(sim.movePastureAnimal(chicken.id,[23,7,30]).ok).toBe(true);
  expect(sim.command({action:'cancel',id:source.id}).ok).toBe(true);
  sim.load(sim.serialize());
  expect(pen().animals).toEqual([keeper,{...keeper,id:chicken.id}]);
  expect(sim.command({action:'speed',value:6}).ok).toBe(true);
  for(let i=0;i<16;i++)sim.tick(.25);
  const poses=sim.pastureAnimalPoses();
  expect(poses.map(a=>[a.id,Math.floor(a.x),Math.floor(a.z)])).toEqual([[keeper.id,23,30],[chicken.id,23,30]]);
  expect(poses[0]!.x).not.toBe(poses[1]!.x);
});

it('releases capacity and husbandry reservations, saves a roaming animal, and restores it when a resident order is canceled',()=>{
  const file=legacyFixture(),world=VoxelWorld.deserialize(file.voxel);
  const source=file.colony.zones.find((zone:{pasture?:unknown})=>zone.pasture);
  const cow=source.pasture.animals[0];
  cow.readyAt=0;
  const sim=new ColonySimulation(world);
  sim.load(file.colony);
  sim.command({action:'speed',value:1});
  sim.tick(1.25);
  const job=sim.snapshot().jobs.find(job=>job.type==='husbandry'&&job.targetId===cow.id);
  expect(job).toBeDefined();
  const before=sim.pastureDropTargets(cow).find(p=>p.id===source.id)!;
  const cells=Array.from({length:source.d+2},(_,i)=>source.z-1+i)
    .map(z=>[source.x-1,sim.getGroundHeight(source.x-1,z),z] as [number,number,number]);
  const landing=cells.find(cell=>sim.canReleasePastureAnimal(cow.id,cell))!;
  expect(landing).toBeDefined();
  expect(sim.movePastureAnimal(cow.id,landing)).toMatchObject({ok:true});
  expect(sim.pastureDropTargets(cow).find(p=>p.id===source.id)?.used).toBe(before.used-stockVolume(cow));
  expect(sim.snapshot().jobs.find(entry=>entry.id===job?.id)).toBeUndefined();
  const poses=()=>sim.animalPoses().filter(a=>a.id===cow.id);
  expect(poses()).toEqual([expect.objectContaining({kind:'cow',young:false,female:true,state:'wild',released:true,
    x:landing[0]+.5,y:landing[1],z:landing[2]+.5})]);
  sim.tick(.87);
  const beforeSave=poses();
  sim.load(sim.serialize());
  expect(poses()).toEqual(beforeSave);
  const order=sim.command({action:'herdAnimal',id:source.id,animalId:cow.id});
  expect(order).toMatchObject({ok:true});
  expect(poses()).toEqual([expect.objectContaining({state:'ordered'})]);
  const herdJob=sim.snapshot().jobs.find(job=>job.targetId===cow.id&&job.type==='herd')!;
  sim.load(sim.serialize());
  expect(sim.command({action:'cancel',id:herdJob.id}).ok).toBe(true);
  expect(poses()).toEqual([expect.objectContaining({state:'wild',released:true})]);
  const recapture=sim.pastureDropTargets(cow).find(target=>target.id===source.id)!.cells[0]!;
  expect(sim.placeWildAnimal(cow.id,[recapture[0],sim.getGroundHeight(...recapture),recapture[1]]).ok).toBe(true);
  expect(poses()).toEqual([expect.objectContaining({state:'home',female:true})]);
  expect(sim.snapshot().zones.find(zone=>zone.id===source.id)?.pasture?.animals.find(a=>a.id===cow.id)?.readyAt).toBe(cow.readyAt);
});

it('keeps independently walking and grazing livestock inside the pasture through an open gate and a mid-step reload',()=>{
  const file=legacyFixture(), world=VoxelWorld.deserialize(file.voxel);
  const sim=new ColonySimulation(world);sim.load(file.colony);
  const {zones,buildings}=sim.snapshot(), zone=zones.find(z=>z.pasture)!;
  const gate=buildings.find(b=>b.kind==='pastureGate')!;
  const interior=new Set(pastureLayout(zone).interior.map(cell=>cell.join(',')));
  const fixtures=new Set(buildings.filter(b=>b.complete).map(b=>[b.x,b.z].join(',')));
  const initial=sim.pastureAnimalPoses();
  expect(initial.map(a=>[a.x,a.z])).toEqual(zone.pasture!.animals.map(a=>[a.x+.5,a.z+.5]));
  expect(sim.command({action:'toggleDoor',id:gate.id}).ok).toBe(true);
  expect(sim.command({action:'speed',value:1}).ok).toBe(true);
  const cells=new Map(initial.map(a=>[a.id,new Set<string>()]));
  let staggered=false, grazing=false;
  let reload:ColonySimulation|undefined;
  for(let i=0;i<280;i++){
    sim.tick(.125);
    const poses=sim.pastureAnimalPoses();
    expect(poses.map(a=>a.id)).toEqual(initial.map(a=>a.id));
    for(const a of poses){
      const cell=[Math.floor(a.x),Math.floor(a.z)].join(',');
      expect(interior.has(cell)).toBe(true);
      expect(fixtures.has(cell)).toBe(false);
      cells.get(a.id)!.add(cell);
    }
    expect(sim.blocksVoxel(gate.x,gate.y,gate.z)).toBe(false);
    staggered ||= poses.some(a=>a.action==='walk') && poses.some(a=>a.action!=='walk');
    grazing ||= poses.some(a=>a.action==='forage' && a.pitch>.04);
    if(reload){
      reload.tick(.125);
      expect(reload.pastureAnimalPoses()).toEqual(poses);
    }else if(poses.some(a=>a.action==='walk' && (a.x%1!==.5 || a.z%1!==.5))){
      expect(sim.command({action:'speed',value:0}).ok).toBe(true);
      sim.tick(3);expect(sim.pastureAnimalPoses()).toEqual(poses);
      reload=new ColonySimulation(VoxelWorld.deserialize(file.voxel));reload.load(sim.serialize());
      expect(reload.pastureAnimalPoses()).toEqual(poses);
      for(const instance of [sim,reload])expect(instance.command({action:'speed',value:1}).ok).toBe(true);
    }
  }
  expect(staggered).toBe(true);
  expect(grazing).toBe(true);
  expect(reload).toBeDefined();
  expect([...cells.values()].filter(c=>c.size>=3).length).toBeGreaterThanOrEqual(3);
});
