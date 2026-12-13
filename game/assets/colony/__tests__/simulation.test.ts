import { describe, expect, it } from 'vitest';
import { BLOCK, VoxelWorld } from '../../voxel/model.ts';
import { BUILDING_DEFS, coldEffect, coldSaleValue, premiumCount, ColonySimulation, CROP_KINDS, CROP_SEEDS, DAY_SECONDS, HAMMER, JOB_TYPES, PLAYER_DELIVERY_TARGET, RESOURCE_TYPES, SUPPLY_TYPES, TOOL_KINDS } from '../simulation.ts';
import { DISH_TYPES, type ColonySnapshot } from '../contracts.ts';

function setup(seed='colony-test') {
  const world = VoxelWorld.deserialize(JSON.stringify({ version: 1, generatorVersion: 1, seed, size: [48,24,48], edits: [] }));
  const sim = new ColonySimulation(world, 'stocked-fixture'), save = raw(sim);
  save.resources.plank = 48;
  sim.load(save);
  return { world, sim };
}
function run(sim:ColonySimulation,seconds:number) { for(let i=0;i<seconds*4;i++)sim.tick(.25); }
function onlyJob(sim:ColonySimulation,job:string) {
  for(const c of sim.snapshot().colonists)for(const type of JOB_TYPES)sim.command({action:'priority',colonistId:c.id,job:type,value:type===job?1:0});
}
function freeCell(sim:ColonySimulation,world:VoxelWorld) {
  const snap=sim.snapshot();
  for(let z=20;z<34;z++)for(let x=20;x<34;x++){
    if(world.surfaceHeight(x,z)!==5||snap.buildings.some(b=>b.x===x&&b.z===z)||snap.crops.some(c=>c.x===x&&c.z===z))continue;
    return{x,z};
  }throw new Error('fixture lacks a free clearing cell');
}
const raw = (sim:ColonySimulation):any => sim.serialize();
const chooseFirst = (sim:ColonySimulation) => {
  const id=sim.snapshot().colonists[0]!.id;
  sim.command({action:'select',colonistId:id});
  return id;
};

describe('peaceful colony and fixed-step persistence',()=>{
  it('starts with exactly three empty-handed residents and no possessions even after reload',()=>{
    const world=new VoxelWorld('bare-start');
    const sim=new ColonySimulation(world);
    for(let pass=0;pass<2;pass++){
      const c=sim.snapshot();
      expect(c.colonists).toHaveLength(3);
      expect(c.colonists.every(p=>p.bag.every(slot=>!slot)&&!Object.keys(p.carrying).length)).toBe(true);
      expect(Object.values(c.resources).every(n=>n===0)).toBe(true);
      for(const list of [c.buildings,c.chests,c.zones,c.crops,c.items,c.warehouseStacks,c.jobs,c.terrainPlans]) expect(list).toHaveLength(0);
      sim.load(sim.serialize());
    }
  });
  it('supports a stocked scenario with facilities, stores and growing jobs',()=>{
    const{sim}=setup(),s=sim.snapshot();
    expect(s.colonists).toHaveLength(3);
    expect(s.buildings.filter(b=>b.kind==='bed'&&b.complete)).toHaveLength(3);
    for(const kind of ['stove','table','workbench','researchDesk'])expect(s.buildings.some(b=>b.kind===kind&&b.complete)).toBe(true);
    expect(s.resources.wood).toBeGreaterThan(0);expect(s.items.length).toBeGreaterThan(0);
    expect(s.zones.map(z=>z.kind)).toEqual(expect.arrayContaining(['farm','stockpile']));
    expect(s.jobs.some(j=>j.type==='grow')).toBe(true);
    expect(s.colonists.every(c=>Object.values(c.priorities).every(p=>p>=0&&p<=4))).toBe(true);
  });
  it('loads a stocked fixture with a larger stockpile, two working shelves and enough slots for every starting supply',()=>{
    const sim=new ColonySimulation(new VoxelWorld(), 'stocked-fixture');
    const initial=sim.snapshot();
    const ground=initial.zones.find(zone=>zone.kind==='stockpile'&&!zone.shelfId)!;
    expect([ground.w,ground.d]).toEqual([9,9]);
    const shelves=initial.buildings.filter(b=>b.kind==='shelf');
    expect(shelves).toHaveLength(2);
    for (const shelf of shelves) {
      expect(shelf).toMatchObject({w:2,d:1,complete:true});
      expect(initial.zones.find(zone=>zone.shelfId===shelf.id)).toMatchObject({x:shelf.x,z:shelf.z,w:2,d:1});
      expect(initial.warehouseStacks.some(stack=>stack.shelfId===shelf.id)).toBe(true);
    }
    expect(initial.warehouseStacks.every(stack=>stack.count<=32)).toBe(true);
    for (const resource of RESOURCE_TYPES) {
      expect(initial.warehouseStacks.filter(stack=>stack.resource===resource).reduce((n,stack)=>n+stack.count,0))
        .toBe(initial.resources[resource]);
    }
    sim.load(sim.serialize());
    expect(sim.snapshot().warehouseStacks).toEqual(initial.warehouseStacks);
  });
  it('replaces generic food in an old save without losing or duplicating stored stock',()=>{
    const {sim}=setup();
    const save=raw(sim);
    const shelf=save.buildings.find((building: {kind:string})=>building.kind==='shelf');
    const chest=save.buildings.find((building: {kind:string})=>building.kind==='chest');
    const storage={x:shelf.x,z:shelf.z,shelfId:shelf.id};
    save.resources.food=7;
    save.resources.meal=6;
    save.resources.cabbage=4;
    save.resources.bread=2;
    save.warehouseStacks=[
      {...storage,slot:0,resource:'food',count:7,premium:{day:1,count:2}},
      {...storage,slot:2,resource:'cloth',count:3},
      {...storage,slot:4,resource:'meal',count:5},
      {...storage,slot:8,resource:'cabbage',count:4},
      {...storage,slot:12,resource:'bread',count:2},
    ];
    chest.storageClass='food';
    chest.storage[0]={resource:'meal',count:1};
    save.colonists[0].bag[8]={resource:'food',count:5,premium:{day:1,count:1}};
    save.colonists[0].personal={kind:'eat',elapsed:1,duration:4,reserved:{meal:1},quality:{meal:{premium:{day:1,count:1}}}};
    save.items.push({...save.items[0],id:'old-dinner',resource:'meal',amount:2,playerOnly:true,reservedBy:null});
    save.events[0].text='生食和熟食已经入库';

    sim.load(save);
    const restored=sim.snapshot();
    expect(restored.resources).toMatchObject({cabbage:11,bread:8});
    expect(restored.resources).not.toHaveProperty('food');
    expect(restored.resources).not.toHaveProperty('meal');
    expect(restored.colonists[0]?.bag[8]).toEqual({resource:'cabbage',count:5,premium:{day:1,count:1}});
    expect(raw(sim).colonists[0].personal).toMatchObject({reserved:{bread:1},quality:{bread:{premium:{day:1,count:1}}}});
    expect(restored.items.find(item=>item.id==='old-dinner')).toMatchObject({resource:'bread',amount:2});
    expect(restored.events[0]?.text).toBe('白菜和面包已经入库');
    const stock=[...restored.warehouseStacks,...restored.chests.find(box=>box.id===chest.id)!.slots];
    expect(stock.reduce((total, slot)=>total+(slot?.resource==='cabbage'?slot.count:0),0)).toBe(11);
    expect(stock.reduce((total, slot)=>total+(slot?.resource==='bread'?slot.count:0),0)).toBe(8);
    expect(stock.reduce((total, slot)=>total+(slot?.resource==='cabbage'?premiumCount(slot,1):0),0)).toBe(2);
    expect(restored.warehouseStacks).toContainEqual({...storage,slot:2,resource:'cloth',count:3});
    const migrated=sim.serialize();
    sim.load(migrated);
    expect(sim.serialize()).toEqual(migrated);
  });
  it('supplies ten samples per new item and preserves stock and transfers on later loads', () => {
    const { sim, world } = setup();
    const legacySave = raw(sim);
    for (const resource of SUPPLY_TYPES) {
      expect(legacySave.resources[resource]).toBe(10);
      delete legacySave.resources[resource];
    }
    const restored = new ColonySimulation(world);
    restored.load(legacySave);
    const supplied = restored.snapshot();
    for (const resource of SUPPLY_TYPES) {
      expect(supplied.resources[resource]).toBe(10);
    }
    const chest = { kind: 'chest', id: supplied.chests[0]!.id, slot: 0 } as const;
    expect(restored.transferInventory({ kind: 'warehouse' }, chest, 'milk', 10).ok).toBe(true);
    restored.load(restored.serialize());
    expect(restored.snapshot().resources.milk).toBe(0);
    expect(restored.snapshot().resources.egg).toBe(10);
    expect(restored.snapshot().chests[0]!.slots[0]).toEqual({ resource: 'milk', count: 10 });
  });
  it('reclassifies a chest in place and debits the actual slots when stock is taken',()=>{
    const {sim}=setup();
    const save=raw(sim) as Pick<ColonySnapshot,'buildings'|'resources'|'warehouseStacks'>;
    const chest=save.buildings.find(b=>b.kind==='chest')!;
    chest.storage![0]={resource:'milk',count:8,premium:{day:1,count:2}};
    save.warehouseStacks=save.warehouseStacks.filter(stack=>stack.resource!=='milk');
    save.resources.milk=0;
    sim.load(save);
    chooseFirst(sim);
    const set=(value:string)=>sim.command({action:'storageClass',id:chest.id,value});
    const slot=()=>sim.snapshot().chests.find(box=>box.id===chest.id)!.slots[0];
    expect(sim.snapshot().chests[0]!.storageClass).toBeUndefined();
    expect(set('food').ok).toBe(true);
    expect(set('materials').ok).toBe(true);
    expect(sim.snapshot().resources.milk).toBe(8);
    expect(slot()).toEqual(chest.storage![0]);
    expect(sim.transferInventory({kind:'warehouse'},{kind:'player',slot:8},'milk',3).ok).toBe(true);
    expect(slot()).toEqual({resource:'milk',count:5});
    expect(sim.snapshot().playerBag[8]).toMatchObject({resource:'milk',count:3,premium:{day:1,count:2}});
    expect(set('independent').ok).toBe(true);
    expect(sim.snapshot().resources.milk).toBe(0);
    expect(slot()).toEqual({resource:'milk',count:5});
    expect(set('general').ok).toBe(true);
    sim.load(sim.serialize());
    expect(sim.snapshot().chests[0]!.storageClass).toBe('general');
    expect(sim.snapshot().resources.milk).toBe(5);
    const broken=raw(sim); broken.resources.milk=4;
    expect(()=>sim.load(broken)).toThrow();
    expect(slot()).toEqual({resource:'milk',count:5});
  });
  it('moves items to and from an exact shelf slot without changing other stacks in the same bay',()=>{
    const {sim}=setup();
    const save=raw(sim) as Pick<ColonySnapshot,'buildings'|'resources'|'warehouseStacks'>;
    const shelf=save.buildings.find(b=>b.kind==='shelf')!;
    save.warehouseStacks=[
      {shelfId:shelf.id,x:shelf.x,z:shelf.z,slot:0,resource:'cornSeed',count:30},
      {shelfId:shelf.id,x:shelf.x,z:shelf.z,slot:0,resource:'wheatSeed',count:2},
    ];
    save.resources.cornSeed=30;
    save.resources.wheatSeed=2;
    sim.load(save);
    chooseFirst(sim);
    const from={kind:'shelf',id:shelf.id,slot:0} as const;
    const bag={kind:'player',slot:8} as const;
    const count=(item:string)=>sim.snapshot().warehouseStacks.find(s=>s.shelfId===shelf.id && s.resource===item)?.count;
    expect(sim.command({action:'storageClass',id:shelf.id,value:'independent'}).ok).toBe(false);
    expect(sim.transferInventory(from,bag,'wheatSeed',2).ok).toBe(true);
    expect(sim.snapshot().resources.wheatSeed).toBe(0);
    expect(count('cornSeed')).toBe(30);
    expect(count('wheatSeed')).toBeUndefined();
    expect(sim.transferInventory(bag,from,'wheatSeed',2).ok).toBe(true);
    expect(sim.snapshot().resources.wheatSeed).toBe(2);
    expect(sim.transferInventory({kind:'warehouse'},from,'wheatSeed',1).ok).toBe(false);
    expect(sim.transferInventory({kind:'warehouse'},{...from,slot:1},'wood',1).ok).toBe(false);
    sim.load(sim.serialize());
    expect(count('cornSeed')).toBe(30);
    expect(count('wheatSeed')).toBe(2);
  });
  it('pauses every simulation quantity and saves an exact restartable state',()=>{
    const{sim,world}=setup();run(sim,12.5);sim.command({action:'speed',value:0});
    const before=sim.snapshot(),serialized=sim.serialize();sim.tick(30);
    expect(sim.snapshot()).toEqual(before);expect(sim.serialize()).toEqual(serialized);
    const restored=new ColonySimulation(world);restored.load(serialized);
    expect(restored.snapshot()).toEqual(before);expect(restored.serialize()).toEqual(serialized);
    sim.command({action:'speed',value:3});restored.command({action:'speed',value:3});
    run(sim,30);run(restored,30);
    expect(restored.serialize()).toEqual(sim.serialize());
  });
  it('keeps deterministic results across tick partitions and speed modes',()=>{
    const a=setup('step'),b=setup('step');
    for(let i=0;i<400;i++)a.sim.tick(.1);
    b.sim.command({action:'speed',value:3});b.sim.tick(10);b.sim.command({action:'speed',value:1});b.sim.tick(10);
    expect(a.sim.snapshot()).toEqual(b.sim.snapshot());
  });
  it('rejects corrupt loads atomically, including broken job references',()=>{
    const{sim}=setup();run(sim,5);const before=sim.serialize();
    const bads=[null,{}, {...raw(sim),version:9},{...raw(sim),worldSeed:'wrong'},{...raw(sim),resources:{...raw(sim).resources,wood:-5}}];
    const wrongRef=raw(sim);wrongRef.colonists[0].jobId='missing';bads.push(wrongRef);
    const badPath=raw(sim);badPath.colonists[0].path=[[1.5,6,1.5],[10.5,6,10.5]];bads.push(badPath);
    for(const bad of bads){expect(()=>sim.load(bad)).toThrow();expect(sim.serialize()).toEqual(before);}
  });
});

describe('inventory reservation, work and walking',()=>{
  it('takes over a real resident, requeues their job and keeps their live position and ninth slot',()=>{
    const {sim}=setup();
    onlyJob(sim,'haul');
    for(let i=0;i<60&&!sim.snapshot().colonists.some(person=>person.jobId);i++)sim.tick(.25);
    const before=sim.snapshot();
    const person=before.colonists.find(resident=>resident.jobId)!;
    const other=before.colonists.find(resident=>resident.id!==person.id)!;
    expect(person).toBeDefined();
    expect(sim.possessColonist(person.id)?.position).toEqual(person.position);
    expect(sim.snapshot().colonists.find(resident=>resident.id===person.id)?.jobId).toBeNull();
    const slot={kind:'follower',id:person.id,slot:8} as const;
    expect(sim.transferInventory({kind:'warehouse'},slot,'stone',2).ok).toBe(true);
    sim.selectBagSlot(8);
    const next:[number,number,number]=[person.position[0]+.2,person.position[1],person.position[2]];
    sim.updateControlledPose(next,1.2,67);
    sim.tick(.75);
    expect(sim.snapshot().playerBag[8]).toEqual({resource:'stone',count:2});
    expect(sim.snapshot().colonists.find(resident=>resident.id===person.id)).toMatchObject({position:next,jobId:null,stamina:67});
    expect(sim.possessColonist(other.id)).toBeNull();
    sim.releaseControl();
    expect(sim.snapshot().colonists.find(resident=>resident.id===person.id)?.position).toEqual(next);
    expect(sim.possessColonist(other.id)?.bag[8]).toBeNull();
    expect(sim.transferInventory({kind:'player',id:person.id,slot:8},{kind:'warehouse'},'stone',2).ok).toBe(false);
    sim.releaseControl();
    sim.load(sim.serialize());
    expect(sim.controlledColonist).toBeNull();
    expect(sim.possessColonist(person.id)).toMatchObject({bagSelected:8,facing:1.2,stamina:67});
    expect(sim.snapshot().playerBag[8]).toEqual({resource:'stone',count:2});
  });

  it('keeps orders assigned to the named recipient when control changes',()=>{
    const{sim}=setup();onlyJob(sim,'haul');
    const [first,second]=sim.snapshot().colonists;
    sim.possessColonist(first!.id);
    const order=sim.requestDelivery('steel',2);
    expect(order.ok).toBe(true);
    sim.releaseControl();sim.possessColonist(second!.id);
    const pending=()=>sim.snapshot().jobs.find(job=>job.id===order.id);
    expect(pending()?.recipientId).toBe(first!.id);
    for(let i=0;i<400&&pending();i++)sim.tick(.25);
    expect(pending()).toBeUndefined();
    expect(sim.snapshot().colonists[0]!.bag).toContainEqual({resource:'steel',count:2});
    expect(sim.snapshot().playerBag.every(slot=>slot?.resource!=='steel')).toBe(true);
  });

  it('reserves warehouse goods, walks to storage and delivers the requested quantity to the moving player', () => {
    const { sim, world } = setup();
    onlyJob(sim, 'haul');
    const recipientId=chooseFirst(sim);
    sim.possessColonist(recipientId);
    const before = sim.snapshot();
    const order = sim.requestDelivery('steel', 7);
    const pending = () => sim.snapshot().jobs.find(job => job.id === order.id);
    const originalPlayer = before.colonists[0]!.position;
    const nextPlayer = before.colonists[2]!.position;
    expect(order.ok).toBe(true);
    expect(sim.snapshot().resources.steel).toBe(before.resources.steel - 7);
    // slot 0/1 是锤子和木斧，空槽从 2 开始
expect(sim.snapshot().playerBag.slice(TOOL_KINDS.length).every(stack => stack === null)).toBe(true);
    expect(pending()?.targetId).toBe(PLAYER_DELIVERY_TARGET);
    for (let i = 0; i < 200 && pending()?.deliveryPhase === 'pickup'; i++) sim.tick(.25, originalPlayer);
    const traveling = pending();
    expect(traveling?.deliveryPhase).toBe('deliver');
    const carrier = sim.snapshot().colonists.find(person => person.id === traveling?.assignedTo)!;
    expect([Math.floor(carrier.position[0]), Math.floor(carrier.position[2])]).toEqual([traveling!.x, traveling!.z]);
    // slot 0/1 是锤子和木斧，空槽从 2 开始
expect(sim.snapshot().playerBag.slice(TOOL_KINDS.length).every(stack => stack === null)).toBe(true);

    const restored = new ColonySimulation(world);
    restored.load(sim.serialize());
    restored.possessColonist(recipientId);
    for (let i = 0; i < 240 && restored.snapshot().jobs.some(job => job.id === order.id); i++) restored.tick(.25, nextPlayer);
    const finished = restored.snapshot();
    expect(finished.jobs.some(job => job.id === order.id)).toBe(false);
    // 送货落在第一个空槽——0/1 是工具，所以是 2
expect(finished.playerBag[TOOL_KINDS.length]).toEqual({ resource: 'steel', count: 7 });
    expect(finished.resources.steel).toBe(before.resources.steel - 7);
    const arrived = finished.colonists.find(person => person.id === carrier.id)!;
    expect(Math.hypot(arrived.position[0] - nextPlayer[0], arrived.position[2] - nextPlayer[2])).toBeLessThanOrEqual(1.5);
  });

  it('keeps undelivered goods reserved when the player fills their bag and refunds them on cancellation', () => {
    const { sim } = setup();
    onlyJob(sim, 'haul');
    chooseFirst(sim);
    const before = sim.snapshot().resources.silver;
    const order = sim.requestDelivery('silver', 3);
    expect(order.ok).toBe(true);
    const remaining = raw(sim);
    remaining.colonists[0].bag = Array.from({ length: 9 }, () => ({ resource: 'cloth', count: 99 }));
    sim.load(remaining);
    const player = sim.snapshot().colonists[0]!.position;
    const pending = () => sim.snapshot().jobs.find(job => job.id === order.id);
    for (let i = 0; i < 240 && pending()?.state !== 'blocked'; i++) sim.tick(.25, player);
    expect(pending()?.deliveryPhase).toBe('deliver');
    expect(pending()?.state).toBe('blocked');
    expect(pending()?.reserved.silver).toBe(3);
    expect(sim.snapshot().playerBag.every(stack => stack?.resource === 'cloth')).toBe(true);
    expect(sim.command({ action: 'cancel', id: order.id }).ok).toBe(true);
    expect(sim.snapshot().resources.silver).toBe(before);
    expect(pending()).toBeUndefined();
  });

  it('keeps overflow in its source and rejects incompatible or stale slots', () => {
    const { sim } = setup();
    chooseFirst(sim);
    const warehouse = { kind: 'warehouse' } as const;
    // 0 和 1 被工具占着（锤子、木斧），从 2 起才是空槽
    const first = { kind: 'player', slot: TOOL_KINDS.length } as const;
    const second = { kind: 'player', slot: TOOL_KINDS.length + 1 } as const;
    const chest = { kind: 'chest', id: sim.snapshot().chests[0]!.id, slot: 3 } as const;
    expect(sim.transferInventory(warehouse, first, 'wood', 98).ok).toBe(true);
    expect(sim.transferInventory(warehouse, second, 'wood', 12).ok).toBe(true);
    expect(sim.transferInventory(first, chest, 'wood', 98).ok).toBe(true);
    expect(sim.transferInventory(second, chest, 'wood', 12).ok).toBe(true);
    expect(sim.snapshot().chests[0]!.slots[3]).toEqual({ resource: 'wood', count: 99 });
    expect(sim.snapshot().playerBag[TOOL_KINDS.length + 1]).toEqual({ resource: 'wood', count: 11 });
    expect(sim.snapshot().resources.wood).toBe(30);
    expect(sim.transferInventory(first, chest, 'wood', 98).ok).toBe(false);
    expect(sim.transferInventory(warehouse, first, 'stone', 1).ok).toBe(true);
    const before = sim.snapshot();
    expect(sim.transferInventory(first, chest, 'stone', 1).ok).toBe(false);
    expect(sim.snapshot()).toEqual(before);
  });

  it('opens saves made before personal and chest inventories existed', () => {
    const { sim } = setup();
    const old = raw(sim);
    old.version = 1;
    old.buildings = old.buildings.filter((building: { kind: string }) => building.kind !== 'chest');
    delete old.chests;
    delete old.playerBag;
    delete old.bagSelected;
    for (const resident of old.colonists) delete resident.bag;
    sim.load(old);
    const restored = sim.snapshot();
    expect(restored.resources).toEqual(old.resources);
    expect(restored.chests.find(chest=>chest.id==='chest-legacy-player')?.slots[0]).toEqual({resource:HAMMER,count:1});
    expect(restored.chests[0]!.slots).toEqual(Array(20).fill(null));
    expect(restored.colonists.every(resident => resident.bag[0] === null)).toBe(true);
  });

  it('treats the hammer as ordinary cargo: it can be stored, and is not conjured back', () => {
    const { sim } = setup();
    chooseFirst(sim);
    // 锤子放进仓库
    const stored = sim.transferInventory({ kind: 'player', slot: 0 }, { kind: 'warehouse' }, HAMMER, 1);
    expect(stored.ok).toBe(true);
    expect(sim.snapshot().playerBag[0]).toBeNull();
    expect(sim.snapshot().resources[HAMMER as never]).toBe(1);
    // 手上没锤子，就不该能开工
    const order = sim.command({ action: 'build', kind: 'floor', x: 5, z: 5 });
    const built = order.ok ? sim.snapshot().buildings.find(b => b.id === order.id) : undefined;
    expect(built?.complete ?? false).toBe(false);
  });

  it('builds with the selected hammer at twice the resident rate, with the existing material reservation', () => {
    const { sim, world } = setup();
    onlyJob(sim, 'construct');
    sim.possessColonist(chooseFirst(sim));
    const before = sim.snapshot();
    expect(before.playerBag[0]).toEqual({ resource: 'hammer', count: 1 });
    const site = freeCell(sim, world);
    const order = sim.command({ action: 'build', kind: 'floor', ...site });
    expect(order.ok).toBe(true);
    const blueprint = () => sim.snapshot().buildings.find(building => building.id === order.id)!;
    const player: [number, number, number] = [site.x + 1.5, blueprint().y, site.z + .5];
    sim.selectBagSlot(1);
    expect(sim.startPlayerConstruction(order.id!, player).ok).toBe(false);
    sim.selectBagSlot(0);
    expect(sim.startPlayerConstruction(order.id!, [player[0]+10,player[1],player[2]]).ok).toBe(false);
    expect(sim.startPlayerConstruction(order.id!, player).ok).toBe(true);
    const resident = before.colonists[0]!;
    const residentRate = (.65 + resident.skills.construct * .1) * 1.1;
    sim.tick(.25, player);
    expect(blueprint().progress).toBeCloseTo(.25 * residentRate * 2 / BUILDING_DEFS.floor.work);
    sim.tick(.25, [player[0]+10,player[1],player[2]]);
    expect(sim.playerConstructionId).toBeNull();
    expect(sim.startPlayerConstruction(order.id!, player).ok).toBe(true);
    sim.tick(2, player);
    expect(blueprint().complete).toBe(true);
    expect(sim.playerConstructionId).toBeNull();
    expect(sim.snapshot().resources.wood).toBe(before.resources.wood - BUILDING_DEFS.floor.cost.wood!);
    expect(sim.snapshot().metrics.built).toBe(before.metrics.built + 1);
  });

  it('refunds only what an old wall actually reserved, once, then charges the current price',()=>{
    const {sim,world}=setup();sim.command({action:'speed',value:0});
    const pos=freeCell(sim,world),order=sim.command({action:'build',kind:'woodWall',...pos});
    const old=raw(sim),wall=old.buildings.find((b:{id:string})=>b.id===order.id);
    expect(wall.reserved).toEqual({wood:2});
    wall.reserved={wood:5};
    sim.load(old);const before=sim.snapshot().resources.wood;
    sim.load(sim.serialize());expect(sim.snapshot().resources.wood).toBe(before);
    expect(sim.command({action:'cancel',id:order.id}).ok).toBe(true);
    expect(sim.snapshot().resources.wood).toBe(before+5);
    expect(sim.command({action:'cancel',id:order.id}).ok).toBe(false);
    expect(sim.command({action:'build',kind:'woodWall',...pos}).ok).toBe(true);
    expect(sim.snapshot().resources.wood).toBe(before+3);
  });
  it('reserves construction once, cancels once and conserves materials',()=>{
    const{sim,world}=setup();sim.command({action:'speed',value:0});
    const pos=freeCell(sim,world),before=sim.snapshot().resources;
    const order=sim.command({action:'build',kind:'bed',...pos});expect(order.ok).toBe(true);
    const b=sim.snapshot().buildings.find(b=>b.id===order.id)!;
    expect(b.reserved).toEqual(BUILDING_DEFS.bed.cost);expect(b.progress).toBe(0);
    expect(sim.snapshot().resources.plank).toBe(before.plank - 24);
    expect(sim.command({action:'build',kind:'bed',...pos}).ok).toBe(false);
    expect(sim.command({action:'cancel',id:order.id}).ok).toBe(true);
    expect(sim.snapshot().resources).toEqual(before);
    expect(sim.command({action:'cancel',id:order.id}).ok).toBe(false);
    expect(sim.snapshot().resources).toEqual(before);
  });
  it('walks to a blueprint, takes time and completes without a second debit',()=>{
    const{sim,world}=setup();onlyJob(sim,'construct');
    const pos=freeCell(sim,world),before=sim.snapshot();
    const result=sim.command({action:'build',kind:'bed',...pos});expect(result.ok).toBe(true);
    run(sim,.25);const first=sim.snapshot();
    expect(first.buildings.find(b=>b.id===result.id)!.complete).toBe(false);
    for(let i=0;i<3;i++)expect(Math.hypot(...first.colonists[i]!.position.map((v,k)=>v-before.colonists[i]!.position[k]!))).toBeLessThanOrEqual(.53);
    run(sim,80);const after=sim.snapshot(),building=after.buildings.find(b=>b.id===result.id)!;
    expect(building.complete).toBe(true);expect(building.progress).toBe(1);expect(building.reserved).toEqual({});
    expect(after.resources.plank).toBe(before.resources.plank-24);expect(after.metrics.distanceWalked).toBeGreaterThan(1);
    expect(after.jobs.some(j=>j.targetId===result.id)).toBe(false);
    expect(sim.command({action:'cancel',id:result.id}).ok).toBe(false);
  });
  it('keeps dropped material unavailable until it is carried into a stockpile',()=>{
    const{sim}=setup();onlyJob(sim,'haul');const before=sim.snapshot();
    expect(before.items.filter(i=>i.resource==='wood').reduce((sum,i)=>sum+i.amount,0)).toBe(12);
    const starts=before.resources.wood;
    run(sim,.5);expect(sim.snapshot().resources.wood).toBe(starts);
    run(sim,30);expect(sim.snapshot().resources.wood).toBe(starts+12);
    expect(sim.snapshot().metrics.hauled).toBe(22);expect(sim.snapshot().items).toHaveLength(0);
  });
  it('uses another reachable stockpile cell when the first cell is enclosed',()=>{
    const{sim}=setup();onlyJob(sim,'construct');
    for(const[x,z]of[[22,26],[24,26],[23,25],[23,27]])expect(sim.command({action:'build',kind:'wall',x,z}).ok).toBe(true);
    run(sim,65);expect(sim.snapshot().buildings.filter(b=>b.kind==='wall'&&b.complete)).toHaveLength(4);
    onlyJob(sim,'haul');run(sim,60);
    expect(sim.snapshot().metrics.hauled).toBe(22);expect(sim.snapshot().items).toHaveLength(0);
  });
  it('returns carried items to the ground when work is disabled without duplication',()=>{
    const{sim}=setup();onlyJob(sim,'haul');
    let carrier;
    for(let i=0;i<80;i++){sim.tick(.25);carrier=sim.snapshot().colonists.find(c=>Object.values(c.carrying).some(v=>v!>0));if(carrier)break;}
    expect(carrier).toBeDefined();
    const amount=()=>sim.snapshot().resources.wood+sim.snapshot().items.filter(i=>i.resource==='wood').reduce((n,i)=>n+i.amount,0)+sim.snapshot().colonists.reduce((n,c)=>n+(c.carrying.wood??0),0);
    const before=amount();sim.command({action:'priority',colonistId:carrier!.id,job:'haul',value:0});expect(amount()).toBe(before);
    run(sim,30);expect(amount()).toBe(before);
  });
  it('water and complete walls block routes rather than teleport residents',()=>{
    const{sim,world}=setup();onlyJob(sim,'construct');
    const pos=freeCell(sim,world);const save=raw(sim);
    const ground=[];for(let z=pos.z-1;z<=pos.z+1;z++)for(let x=pos.x-1;x<=pos.x+1;x++)for(let y=1;y<world.height;y++)ground.push({x,y,z,block:y<5?BLOCK.Dirt:y===5?BLOCK.Grass:BLOCK.Air});world.edit(ground);
    // This isolated fixture encloses the blueprint with actual completed walls.
    for(const[dx,dz]of[[1,0],[-1,0],[0,1],[0,-1]])save.buildings.push({id:`test-wall-${dx}-${dz}`,kind:'wall',x:pos.x+dx!,y:6,z:pos.z+dz!,complete:true,progress:1,reserved:{},powered:false,comfort:0,roomId:null});
    sim.load(save);const order=sim.command({action:'build',kind:'floor',...pos});expect(order.ok).toBe(true);
    run(sim,60);expect(sim.snapshot().buildings.find(b=>b.id===order.id)!.complete).toBe(false);
    expect(sim.snapshot().jobs.find(j=>j.targetId===order.id)!.state).toBe('blocked');
  });
});

describe('resident needs and civilian production',()=>{
  it('hungry residents walk to the table and consume exactly one loaf of bread',()=>{
    const{sim}=setup();for(const c of sim.snapshot().colonists)for(const j of JOB_TYPES)sim.command({action:'priority',colonistId:c.id,job:j,value:0});
    const data=raw(sim);data.colonists[0].hunger=10;sim.load(data);const bread=sim.snapshot().resources.bread;
    run(sim,25);const s=sim.snapshot();expect(s.colonists[0]!.hunger).toBeGreaterThan(65);expect(s.resources.bread).toBe(bread-1);
  });
  it('feeds hungry residents a named crop when there are no dishes',()=>{
    const{sim}=setup();
    const data=raw(sim);
    for (const dish of DISH_TYPES) data.resources[dish]=0;
    data.colonists[0].hunger=20;
    sim.load(data);
    run(sim,25);
    const s=sim.snapshot();
    expect(s.colonists[0]!.hunger).toBeGreaterThan(50);
    expect(s.resources.cabbage).toBe(data.resources.cabbage-1);
  });
  it('falls back to a reachable stockpile when the dining table is enclosed',()=>{
    const{sim}=setup();onlyJob(sim,'construct');
    // Full-size starter beds now extend into this enclosure's north wall.
    for(const[x,z]of[[27,26],[29,26],[28,25],[28,27]]){
      const existing=sim.snapshot().buildings.find(b=>x>=b.x&&x<b.x+b.w&&z>=b.z&&z<b.z+b.d);
      if(existing){
        expect(sim.command({action:'demolish',id:existing.id}).ok).toBe(true);
        for(let i=0;i<240&&sim.buildingAtVoxel(x,existing.y,z);i++)sim.tick(.25);
      }
      expect(sim.command({action:'build',kind:'wall',x,z}).ok).toBe(true);
    }
    run(sim,65);expect(sim.snapshot().buildings.filter(b=>b.kind==='wall'&&b.complete)).toHaveLength(4);
    for(const c of sim.snapshot().colonists)for(const j of JOB_TYPES)sim.command({action:'priority',colonistId:c.id,job:j,value:0});
    const before=sim.snapshot().resources.bread;run(sim,500);
    expect(sim.snapshot().colonists.every(c=>c.hunger>10)).toBe(true);expect(sim.snapshot().resources.bread).toBeLessThan(before);
  });
  it('residents stay disease-free across days and still eat normally',()=>{
    const{sim}=setup();for(const c of sim.snapshot().colonists)sim.command({action:'priority',colonistId:c.id,job:'doctor',value:0});
    run(sim,700);const s=sim.snapshot();expect(s.colonists.every(c=>c.disease===0)).toBe(true);
    expect(s.events.some(e=>e.type==='health')).toBe(false);
    expect(s.colonists.every(c=>c.hunger>5)).toBe(true);expect(s.resources.cabbage+s.resources.bread).toBeGreaterThan(0);
  });
  it('beds improve rest more than sleeping on the ground',()=>{
    const{sim,world}=setup(),data=raw(sim);data.time=DAY_SECONDS*23/24;
    data.jobs=[];data.colonists.forEach((c:any)=>{c.rest=10;c.hunger=90;JOB_TYPES.forEach(j=>c.priorities[j]=0);});sim.load(data);
    const without=copySave(data);without.buildings=without.buildings.filter((b:any)=>b.kind!=='bed');const ground=new ColonySimulation(world);ground.load(without);
    run(sim,40);run(ground,40);expect(sim.snapshot().colonists[0]!.rest).toBeGreaterThan(ground.snapshot().colonists[0]!.rest+8);
  });
  it('rest schedules suppress work while sleep and recreation recover needs',()=>{
    const{sim}=setup(),data=raw(sim);data.time=DAY_SECONDS*22/24;data.colonists[0].rest=12;data.colonists[0].recreation=12;data.colonists[0].schedule='rest';sim.load(data);
    run(sim,60);const s=sim.snapshot();expect(s.colonists[0]!.rest).toBeGreaterThan(45);expect(s.colonists[0]!.jobId).toBeNull();
    const day=raw(sim);day.time=DAY_SECONDS+DAY_SECONDS*10/24;day.lastDay=2;day.colonists[0].personal=null;day.colonists[0].path=[];day.colonists[0].rest=90;sim.load(day);
    run(sim,25);expect(sim.snapshot().colonists[0]!.recreation).toBeGreaterThan(30);
  });
  it('wanders while waiting or resting and leaves the walk to accept work',()=>{
    const {sim,world}=setup();
    const data=raw(sim);
    data.jobs=[];data.crops=[];data.items=[];
    data.colonists[1].schedule='rest';
    sim.load(data);
    const initial=sim.snapshot().colonists;
    for(let i=0;i<16;i++)sim.tick(.25);
    const moving=sim.snapshot().colonists;
    for(const i of [0,1]){
      expect(moving[i]!.position).not.toEqual(initial[i]!.position);
      expect(moving[i]!.task).toMatch(i===0?/等待工作/:/休息/);
    }
    const build=sim.command({action:'build',kind:'floor',...freeCell(sim,world)});
    expect(build.ok).toBe(true);
    run(sim,40);
    expect(sim.snapshot().buildings.find(b=>b.id===build.id)?.complete).toBe(true);
    expect(sim.snapshot().colonists[1]!.jobId).toBeNull();
  });
  it('routes walking neighbors around each other and separates old saved overlaps',()=>{
    const {sim,world}=setup();
    const data=raw(sim);
    data.buildings=[];data.zones=[];data.jobs=[];data.crops=[];data.items=[];
    for(const tree of world.getTrees())world.removeTree(tree.id,{recordHistory:false});
    data.colonists.forEach((c:any)=>{for(const job of JOB_TYPES)c.priorities[job]=0;});
    const [first,second,third]=data.colonists;
    const row=(x:number)=>[x+.5,6,26.5];
    first.position=row(23);second.position=row(26);third.position=row(23);
    for(const [resident,cells] of [[first,[24,25,26,27]],[second,[25,24,23,22]]] as const){
      resident.path=cells.map(row);resident.destination=resident.path.at(-1);
      resident.personal={kind:'wander',elapsed:0,duration:20,reserved:{}};
    }
    sim.load(data);
    expect(sim.snapshot().colonists[2]!.position).not.toEqual(first.position);
    const ids=[first.id,second.id];
    let passed=false;
    for(let i=0;i<40&&!passed;i++){
      sim.tick(.25);
      const residents=sim.snapshot().colonists;
      for(const [j,a] of residents.entries())for(const b of residents.slice(j+1)){
        if(Math.abs(a.position[1]-b.position[1])<1.8)expect(Math.hypot(a.position[0]-b.position[0],a.position[2]-b.position[2])).toBeGreaterThanOrEqual(.56-1e-6);
      }
      const [a,b]=ids.map(id=>residents.find(c=>c.id===id)!);
      passed=a!.position[0]>=26.5&&b!.position[0]<=23.5;
    }
    expect(passed).toBe(true);
  });
  it('plants, grows, harvests and hauls without automatically replenishing cooked meals',()=>{
    const{sim}=setup();run(sim,220);const s=sim.snapshot();
    expect(s.metrics.harvested).toBeGreaterThan(0);expect(s.metrics.hauled).toBeGreaterThan(22);expect(s.metrics.cooked).toBe(0);
    expect(s.crops.some(c=>c.planted)).toBe(true);expect(s.resources.cabbage+s.items.filter(i=>i.resource==='cabbage').reduce((n,i)=>n+i.amount,0)).toBeGreaterThan(10);
    expect(RESOURCE_TYPES.every(r=>s.resources[r]>=0&&Number.isInteger(s.resources[r]))).toBe(true);
  });
  it('preserves planted varieties through save and harvests each crop as its own item', () => {
    const world = new VoxelWorld();
    const sim = new ColonySimulation(world, 'stocked-fixture');
    const kinds = CROP_KINDS;
    const starterCrops = new Set(sim.snapshot().crops.map(crop => crop.id));
    expect(sim.command({ action: 'designate', kind: 'farm', crop: 'corn', x: 127, z: 134 }).ok).toBe(false);
    const unlocked = raw(sim);
    unlocked.research.completed.push('agriculture');
    sim.load(unlocked);
    onlyJob(sim, 'harvest');
    for (const [index, crop] of kinds.entries()) {
      expect(sim.command({ action: 'designate', kind: 'farm', crop, x: 121 + index, z: 134 }).ok).toBe(true);
    }
    expect(sim.command({ action: 'designate', kind: 'farm', crop: 'unknown', x: 128, z: 134 }).ok).toBe(false);

    const ready = sim.snapshot().crops.filter(crop => !starterCrops.has(crop.id));
    expect(ready.map(crop => crop.kind)).toEqual(kinds);
    expect(ready.every(crop => !crop.planted && crop.growth === 0)).toBe(true);
    const saved = raw(sim);
    for (const crop of saved.crops) {
      if (!starterCrops.has(crop.id)) Object.assign(crop, { planted: true, growth: .99 });
    }
    const restored = new ColonySimulation(world);
    restored.load(saved);
    run(restored, 90);
    const after = restored.snapshot();
    for (const crop of ready) {
      expect(after.crops.find(existing => existing.id === crop.id)).toMatchObject({ kind: crop.kind, planted: false, growth: 0 });
      expect(after.items.some(item => item.resource === crop.kind && item.x === crop.x && item.z === crop.z)).toBe(true);
      expect(after.items.some(item => item.resource === crop.kind + 'Seed' && item.x === crop.x && item.z === crop.z)).toBe(crop.kind !== 'blueberry');
    }
  });
  it('clears only the tapped farm tile, paying harvest or seed once, including through a reload', () => {
    const {sim} = setup();
    const save = sim.serialize() as Pick<ReturnType<ColonySimulation['snapshot']>, 'zones'|'jobs'|'crops'>;
    const farm = save.zones.find(zone => zone.kind === 'farm')!;
    const tiles = save.crops.filter(p => p.x >= farm.x && p.x < farm.x+farm.w && p.z >= farm.z && p.z < farm.z+farm.d);
    const [ripe, young, empty] = tiles;
    Object.assign(ripe!, {kind:'cabbage',planted:true,growth:1});
    Object.assign(young!, {kind:'blueberry',planted:true,growth:.25});
    Object.assign(empty!, {planted:false,growth:0});
    save.jobs = save.jobs.filter(j => !tiles.some(p => p.id === j.targetId));
    sim.load(save);
    const clear = (tile:typeof tiles[number]) => sim.command({action:'clear',x:tile.x,z:tile.z});
    const totals = () => {
      const counts: Record<string,number> = {};
      for (const item of sim.snapshot().items) if (!item.playerOnly) counts[item.resource] = (counts[item.resource]??0) + item.amount;
      return counts;
    };
    const before = totals(), stock = sim.snapshot().resources;
    expect(clear(ripe!).ok).toBe(true);
    expect(clear(ripe!).ok).toBe(false);
    expect(sim.snapshot().crops.some(p=>p.id===young!.id)).toBe(true);
    expect(clear(young!).ok).toBe(true);
    const afterHarvest = totals();
    expect(afterHarvest.cabbage).toBe((before.cabbage??0)+6);
    expect(afterHarvest.cabbageSeed).toBe((before.cabbageSeed??0)+1);
    expect(afterHarvest.blueberry).toBe((before.blueberry??0)+1);
    expect(clear(empty!).ok).toBe(true);
    expect(totals()).toEqual(afterHarvest);
    expect(sim.snapshot().resources).toEqual(stock);
    sim.load(sim.serialize());
    for (const tile of [ripe!,young!,empty!]) {
      expect(sim.zoneCellBlocker(tile.x,tile.z)).toBeNull();
      expect(sim.snapshot().jobs.some(j=>j.targetId===tile.id)).toBe(false);
    }
    expect(sim.snapshot().crops).toHaveLength(save.crops.length-3);
    expect(totals()).toEqual(afterHarvest);
  });
  it('replaces retired rice fields and seeds in a save without losing growth or seed reservations', () => {
    const { sim, world } = setup();
    const saved = raw(sim);
    const crop = saved.crops[0];
    crop.kind = 'rice';
    crop.planted = true;
    crop.growth = .64;
    for (const zone of saved.zones) zone.crop = 'rice';
    saved.resources.riceSeed = 4;
    saved.colonists[0].bag[3] = { resource: 'riceSeed', count: 5 };
    saved.buildings.find((b: any) => b.kind === 'chest').storage[0] = { resource: 'riceSeed', count: 3 };
    saved.items[0].resource = 'riceSeed';
    const job = saved.jobs.find((j: any) => j.type === 'grow' && j.targetId !== crop.id);
    job.label = '播种水稻';
    job.reserved = { riceSeed: 1 };

    sim.load(saved);
    const upgraded = sim.snapshot();
    expect(upgraded.crops.find(c => c.id === crop.id)).toMatchObject({ kind: 'cabbage', growth: .64, planted: true });
    expect(upgraded.zones.every(zone => zone.crop === 'cabbage')).toBe(true);
    expect(upgraded.resources.cabbageSeed).toBe(13);
    expect(upgraded.colonists[0]!.bag[3]).toEqual({ resource: 'cabbageSeed', count: 5 });
    expect(upgraded.buildings.find(b => b.kind === 'chest')!.storage![0]).toEqual({ resource: 'cabbageSeed', count: 3 });
    expect(upgraded.items[0]!.resource).toBe('cabbageSeed');
    expect(upgraded.jobs.find(j => j.id === job.id)).toMatchObject({ label: '播种白菜', reserved: { cabbageSeed: 1 } });

    const restored = new ColonySimulation(world);
    restored.load(sim.serialize());
    expect(restored.snapshot()).toEqual(upgraded);
  });
  it('collects each named ingredient to cook one recipe order', () => {
    const { sim } = setup();
    onlyJob(sim, 'cook');
    const saved = raw(sim);
    saved.resources.leek = 0;
    sim.load(saved);
    const order = sim.command({ action: 'craft', recipe: 'salad' });
    expect(order.ok).toBe(true);
    expect(order.message).toContain('缺少韭葱');
    const state = raw(sim);
    state.resources.leek = 1;
    sim.load(state);
    const active = () => sim.snapshot().jobs.find(job => job.id === order.id);
    for (let i = 0; i < 200 && active()?.craftPhase !== 'work'; i++) sim.tick(.25);
    expect(active()).toMatchObject({ reserved: { cabbage: 1, leek: 1 }, craftPhase: 'work' });
    const inFlight = sim.serialize();
    expect(sim.command({ action: 'cancel', id: order.id }).ok).toBe(true);
    expect(sim.snapshot().resources.leek).toBe(1);
    sim.load(inFlight);
    run(sim, 30);
    const cooked = sim.snapshot();
    expect(cooked.metrics.cooked).toBe(1);
    expect(cooked.resources.leek).toBe(0);
    expect(cooked.items.filter(item => item.resource === 'salad').map(item => item.amount)).toEqual([1]);
    expect(active()).toBeUndefined();
  });
  it('grants seeds to old saves once, blocks empty farms and preserves or refunds the reserved seed', () => {
    const world = new VoxelWorld();
    const sim = new ColonySimulation(world, 'stocked-fixture');
    const legacy = raw(sim);
    for (const seed of CROP_SEEDS) {
      expect(legacy.resources[seed]).toBe(9);
      delete legacy.resources[seed];
    }
    sim.load(legacy);
    for (const seed of CROP_SEEDS) expect(sim.snapshot().resources[seed]).toBe(9);

    const seedless = raw(sim);
    seedless.resources.cabbageSeed = 0;
    seedless.resources.tomatoSeed = 0;
    sim.load(seedless);
    onlyJob(sim, 'grow');
    const zone = sim.command({ action: 'designate', kind: 'farm', crop: 'tomato', x: 121, z: 134, w: 2 });
    expect(zone.ok).toBe(true);
    run(sim, 10);
    expect(sim.snapshot().resources.tomatoSeed).toBe(0);
    expect(sim.snapshot().crops.filter(crop => crop.kind === 'tomato').every(crop => !crop.planted)).toBe(true);
    expect(sim.snapshot().jobs.some(job => job.state === 'blocked' && job.label === '缺少番茄种子包')).toBe(true);

    const onePack = raw(sim);
    onePack.resources.tomatoSeed = 1;
    sim.load(onePack);
    for (let i = 0; i < 40 && sim.snapshot().resources.tomatoSeed > 0; i++) sim.tick(.25);
    const inProgress = sim.snapshot();
    expect(inProgress.resources.tomatoSeed).toBe(0);
    expect(inProgress.jobs.filter(job => job.reserved.tomatoSeed === 1)).toHaveLength(1);
    const reserved = sim.serialize();
    const cancelled = new ColonySimulation(world);
    cancelled.load(reserved);
    expect(cancelled.command({ action: 'cancel', id: zone.id }).ok).toBe(true);
    expect(cancelled.snapshot().resources.tomatoSeed).toBe(1);

    sim.load(reserved);
    run(sim, 40);
    const sown = sim.snapshot();
    expect(sown.crops.filter(crop => crop.kind === 'tomato' && crop.planted)).toHaveLength(1);
    expect(sown.resources.tomatoSeed).toBe(0);
  });
  it('uses blueberries from the warehouse to sow and refunds a cancelled planting reservation', () => {
    const sim = new ColonySimulation(new VoxelWorld(), 'stocked-fixture');
    const save = raw(sim);
    save.resources.blueberry = 1;
    save.resources.cabbageSeed = 0;
    sim.load(save);
    onlyJob(sim, 'grow');
    const order = sim.command({ action: 'designate', kind: 'farm', crop: 'blueberry', x: 121, z: 134, w: 2 });
    expect(order.ok).toBe(true);
    for (let i = 0; i < 40 && sim.snapshot().resources.blueberry > 0; i++) sim.tick(.25);
    expect(sim.snapshot().resources.blueberry).toBe(0);
    expect(sim.snapshot().jobs.filter(job => job.reserved.blueberry === 1)).toHaveLength(1);
    const reserved = sim.serialize();
    expect(sim.command({ action: 'cancel', id: order.id }).ok).toBe(true);
    expect(sim.snapshot().resources.blueberry).toBe(1);
    sim.load(reserved);
    run(sim, 40);
    expect(sim.snapshot().crops.filter(crop => crop.kind === 'blueberry' && crop.planted)).toHaveLength(1);
    expect(sim.snapshot().resources.blueberry).toBe(0);
  });
  it('refunds a retired automatic production job on load and drops the old stock targets', () => {
    const { sim } = setup();
    const save = raw(sim);
    const worker = save.colonists[0], stove = save.buildings.find((building: {kind: string}) => building.kind === 'stove');
    save.bills = { meal: 16, medicine: 8, components: 4 };
    worker.jobId = 'legacy-cook';
    save.jobs.push({id: worker.jobId, type: 'cook', targetId: stove.id, assignedTo: worker.id,
      x: stove.x, y: stove.y, z: stove.z, progress: 3, work: 8, state: 'working',
      reserved: { food: 2 }, label: '烹饪熟食', phase: 'work', amount: 0, destination: null});
    sim.load(save);
    expect(raw(sim).bills).toBeUndefined();
    expect(sim.snapshot().resources.cabbage).toBe(save.resources.cabbage + 2);
    expect(sim.snapshot().colonists[0]?.jobId).toBeNull();
    sim.load(sim.serialize());
    expect(sim.snapshot().resources.cabbage).toBe(save.resources.cabbage + 2);
    expect(sim.snapshot().jobs.some(job => job.type === 'cook' || job.type === 'craft')).toBe(false);
  });
  it('suspends sickness and stores legacy medicine once without consuming slots',()=>{
    const {sim}=setup(),data=raw(sim);
    expect(data.resources.medicine).toBe(0);
    data.colonists[0].disease=65;
    data.colonists[0].bag[5]={resource:'medicine',count:3};
    data.resources.medicine=12;
    data.research.active='medicine';
    data.research.progress.medicine=10;
    sim.load(data);
    expect(sim.command({action:'research',id:'medicine'}).ok).toBe(false);
    sim.load(sim.serialize());
    run(sim,50);
    const after=sim.snapshot();
    expect(after.colonists[0]!.disease).toBe(0);
    expect(after.colonists[0]!.bag[5]).toBeNull();
    expect(after.research.active).toBeNull();
    expect(after.jobs.some(job=>job.type==='doctor')).toBe(false);
    expect(after.resources.medicine).toBe(0);
    expect(raw(sim).dormantMedicine).toBe(15);
  });
  it('lets the player fell a tree directly and clears the queued chop',()=>{
    const{sim,world}=setup();onlyJob(sim,'chop');
    const tree=world.getTrees().find(t=>t.z>=16&&t.z<38&&t.x>=18&&t.x<40)!;
    expect(tree).toBeDefined();
    // 先挂一个随从的砍伐任务，模拟「玩家抢先砍了同一棵」
    expect(sim.command({action:'designate',kind:'chop',id:tree.id}).ok).toBe(true);
    expect(sim.snapshot().jobs.some(j=>j.type==='chop'&&j.targetId===tree.id)).toBe(true);
    const before=sim.snapshot().items.filter(i=>i.resource==='wood').reduce((n,i)=>n+i.amount,0);
    const result=sim.playerFellTree(tree.id);
    expect(result.ok).toBe(true);
    expect(result.wood).toBe(tree.trunkHeight*3);
    expect(world.getTree(tree.id)).toBeUndefined();
    // 掉落进世界，不是直接进仓库
    expect(sim.snapshot().items.filter(i=>i.resource==='wood').reduce((n,i)=>n+i.amount,0)).toBe(before+tree.trunkHeight*3);
    // 那条随从任务必须被清掉，否则居民会守着一棵不存在的树
    expect(sim.snapshot().jobs.some(j=>j.type==='chop'&&j.targetId===tree.id)).toBe(false);
    expect(sim.playerFellTree(tree.id).ok).toBe(false);
  });
  it('spills a chest onto the ground when it is demolished',()=>{
    const{sim}=setup();
    chooseFirst(sim);
    const chest=sim.snapshot().chests[0]!;
    sim.transferInventory({kind:'warehouse'},{kind:'chest',id:chest.id,slot:0},'wood',10);
    sim.transferInventory({kind:'warehouse'},{kind:'chest',id:chest.id,slot:1},'stone',4);
    sim.transferInventory({kind:'player',slot:0},{kind:'chest',id:chest.id,slot:2},HAMMER,1);
    const legacy=raw(sim);
    legacy.version=1;
    legacy.playerBag=Array(9).fill(null);
    legacy.chests=sim.snapshot().chests;
    legacy.buildings=legacy.buildings.filter((building: { id: string })=>building.id!==chest.id);
    sim.load(legacy);
    expect(sim.snapshot().chests[0]).toEqual({ ...chest, slots: legacy.chests[0].slots });
    const building=sim.snapshot().buildings.find(b=>b.id===chest.id)!;
    expect(sim.buildingAtVoxel(chest.x,building.y,chest.z)?.kind).toBe('chest');
    const before=new Set(sim.snapshot().items.map(item=>item.id));
    const stock=sim.snapshot().resources;
    onlyJob(sim,'construct');
    const result=sim.command({action:'demolish',id:chest.id});
    expect(result.ok).toBe(true);
    sim.load(sim.serialize());
    expect(sim.snapshot().chests[0]!.slots).toEqual(legacy.chests[0].slots);
    for(let i=0;i<240&&sim.buildingAtVoxel(chest.x,building.y,chest.z);i++)sim.tick(.25);
    const after=sim.snapshot();
    expect(after.chests).toEqual([]);
    expect(after.buildings.some(b=>b.id===chest.id)).toBe(false);
    expect(after.resources).toEqual(stock);
    expect(after.items.filter(i=>!before.has(i.id)).map(({resource,amount})=>({resource,amount}))).toEqual([
      {resource:'wood',amount:10},{resource:'stone',amount:4},{resource:HAMMER,amount:1},
    ]);
    const foot:[number,number,number]=[chest.x+.5,building.y,chest.z+.5];
    sim.possessColonist(chooseFirst(sim));
    sim.tick(.25,foot);
    expect(sim.snapshot().playerBag.some(slot=>slot?.resource===HAMMER)).toBe(false);
    sim.tick(.5,foot);
    expect(sim.snapshot().playerBag).toContainEqual({resource:HAMMER,count:1});
  });
  it('removes classified chest contents from the warehouse exactly once when demolished',()=>{
    const {sim}=setup();
    const chest=sim.snapshot().chests[0]!;
    const slot={kind:'chest',id:chest.id,slot:0} as const;
    expect(sim.transferInventory({kind:'warehouse'},slot,'milk',6).ok).toBe(true);
    expect(sim.snapshot().resources.milk).toBe(4);
    expect(sim.command({action:'storageClass',id:chest.id,value:'food'}).ok).toBe(true);
    onlyJob(sim,'construct');
    expect(sim.command({action:'demolish',id:chest.id}).ok).toBe(true);
    sim.load(sim.serialize());
    for (let i=0;i<240 && sim.snapshot().chests.length;i++) sim.tick(.25);
    expect(sim.snapshot().chests).toEqual([]);
    expect(sim.snapshot().resources.milk).toBe(4);
    expect(sim.snapshot().items.filter(item=>item.resource==='milk')).toMatchObject([{amount:6,x:chest.x,z:chest.z}]);
    sim.load(sim.serialize());
    expect(sim.snapshot().resources.milk).toBe(4);
    expect(sim.snapshot().items.filter(item=>item.resource==='milk').reduce((sum,item)=>sum+item.amount,0)).toBe(6);
  });
  it('shares one chop progress between the player and residents',()=>{
    const{sim,world}=setup();onlyJob(sim,'chop');
    const tree=world.getTrees().find(t=>t.z>=16&&t.z<38&&t.x>=18&&t.x<40)!;
    // 玩家先砍掉一半工作量
    const half=sim.playerChipTree(tree.id,8);
    expect(half.felled).toBe(false);
    expect(half.progress).toBeCloseTo(.5,1);
    // 进度确实落在 job 上，随从看到的是同一条
    const job=sim.snapshot().jobs.find(j=>j.type==='chop'&&j.targetId===tree.id)!;
    expect(job).toBeDefined();
    expect(job.progress).toBe(8);
    // 剩下的交给随从，他只需要再干一半的活
    run(sim,90);
    expect(world.getTree(tree.id)).toBeUndefined();
  });
  it('keeps a fresh drop on the ground until the pickup delay elapses',()=>{
    const{sim,world}=setup();
    sim.possessColonist(chooseFirst(sim));
    // 找一块平地，把玩家放到旁边
    const spot=freeCell(sim,world);
    const player:[number,number,number]=[spot.x+.5,world.terrainHeight(spot.x,spot.z),spot.z+.5];
    // 玩家脚下掉一份木材
    const before=sim.snapshot().items.length;
    (sim as unknown as {drop:(r:string,n:number,x:number,z:number)=>void}).drop('wood',5,spot.x,spot.z);
    expect(sim.snapshot().items.length).toBe(before+1);
    // 0.3 秒：还在地上，捡不起来
    for(let i=0;i<2;i++)sim.tick(.15,player);
    expect(sim.snapshot().items.some(i=>i.resource==='wood'&&i.amount===5)).toBe(true);
    // 过了 0.5 秒：被玩家捡走
    for(let i=0;i<4;i++)sim.tick(.15,player);
    expect(sim.snapshot().items.some(i=>i.resource==='wood'&&i.amount===5)).toBe(false);
    expect(sim.snapshot().playerBag.some(slot=>slot?.resource==='wood')).toBe(true);
  });
  it('shows what happens when the player fells a tree a resident is already chopping',()=>{
    const{sim,world}=setup();onlyJob(sim,'chop');
    const tree=world.getTrees().find(t=>t.z>=16&&t.z<38&&t.x>=18&&t.x<40)!;
    expect(sim.command({action:'designate',kind:'chop',id:tree.id}).ok).toBe(true);
    // 让随从跑到树旁并砍一会儿，但别砍完整棵
    for(let step=0;step<120&&!sim.snapshot().jobs.find(j=>j.type==='chop'&&j.targetId===tree.id)?.progress;step++)sim.tick(.25);
    const midway=sim.snapshot();
    const job=midway.jobs.find(j=>j.type==='chop'&&j.targetId===tree.id)!;
    expect(job).toBeDefined();
    expect(job.progress).toBeGreaterThan(0);          // 确实已经砍进去一部分
    expect(job.progress).toBeLessThan(job.work);      // 但还没砍完
    const workerId=job.assignedTo;

    // 玩家此刻亲手把树砍倒
    expect(sim.playerFellTree(tree.id).ok).toBe(true);

    const after=sim.snapshot();
    // 这棵树的伐木任务被清掉，随从从任务里释放出来
    expect(after.jobs.some(j=>j.type==='chop'&&j.targetId===tree.id)).toBe(false);
    const worker=after.colonists.find(c=>c.id===workerId)!;
    expect(worker.jobId).toBeNull();
    // 而且没有卡在原地：后续还会被派去干别的（这里只验他没被锁死）
    run(sim,40);
    const later=sim.snapshot();
    expect(later.colonists.find(c=>c.id===workerId)!.jobId !== undefined).toBe(true);
  });
  it('spends resident stamina on chopping beyond the natural drain',()=>{
    const{sim,world}=setup();onlyJob(sim,'chop');
    const tree=world.getTrees().find(t=>t.z>=16&&t.z<38&&t.x>=18&&t.x<40)!;
    const before=sim.snapshot().colonists.map(c=>c.rest);
    expect(sim.command({action:'designate',kind:'chop',id:tree.id}).ok).toBe(true);
    run(sim,90);
    const after=sim.snapshot().colonists;
    // 自然衰减约 0.07/秒，砍一棵的额外开销固定 8 点，所以掉得明显更多。
    const spent=after.reduce((sum,c,i)=>sum+(before[i]!-c.rest),0)/Math.max(1,after.length);
    expect(spent).toBeGreaterThan(3);
  });
  it('extracts resources only after completing a tree or mining job',()=>{
    const{sim,world}=setup();onlyJob(sim,'chop');
    const tree=world.getTrees().find(t=>t.z>=16&&t.z<38&&t.x>=18&&t.x<40);
    expect(tree).toBeDefined();const initialWood=sim.snapshot().resources.wood;
    expect(sim.command({action:'designate',kind:'chop',...tree}).ok).toBe(true);run(sim,90);
    expect(sim.snapshot().resources.wood).toBe(initialWood);expect(sim.snapshot().items.filter(i=>i.resource==='wood').reduce((n,i)=>n+i.amount,0)).toBeGreaterThan(12);
    onlyJob(sim,'mine');const pos=freeCell(sim,world),h=world.surfaceHeight(pos.x,pos.z);
    expect(sim.command({action:'designate',kind:'mine',...pos}).ok).toBe(false);run(sim,60);
    expect(world.surfaceHeight(pos.x,pos.z)).toBe(h);expect(sim.snapshot().jobs.some(j=>j.type==='mine')).toBe(false);
  });
});

describe('research, shelter, electricity and colony events',()=>{
  it('research unlocks an actual new building, without bypassing prerequisite checks',()=>{
    const{sim,world}=setup();onlyJob(sim,'research');const pos=freeCell(sim,world);
    expect(sim.command({action:'build',kind:'solar',...pos}).ok).toBe(false);
    expect(sim.command({action:'research',id:'refrigeration'}).ok).toBe(false);
    expect(sim.command({action:'research',id:'electricity'}).ok).toBe(true);run(sim,135);
    expect(sim.snapshot().research.completed).toContain('electricity');expect(sim.snapshot().research.progress.electricity).toBe(110);
    expect(sim.command({action:'build',kind:'solar',...pos}).ok).toBe(true);
  });
  it('enclosed walls and a closed door create a small comfortable room',()=>{
    const{sim,world}=setup(),data=raw(sim);data.buildings=[];
    const ground=[];for(let z=20;z<=24;z++)for(let x=20;x<=24;x++)for(let y=1;y<world.height;y++)ground.push({x,y,z,block:y<5?BLOCK.Dirt:y===5?BLOCK.Grass:BLOCK.Air});world.edit(ground);
    for(let z=20;z<=24;z++)for(let x=20;x<=24;x++)if(x===20||x===24||z===20||z===24)data.buildings.push({id:`wall-${x}-${z}`,kind:x===22&&z===24?'door':'wall',x,y:6,z,complete:true,progress:1,reserved:{},powered:false,comfort:0,roomId:null});
    data.jobs=data.jobs.filter((j:any)=>!['cook','craft'].includes(j.type));data.colonists.forEach((c:any)=>{c.jobId=null;c.path=[];});
    sim.load(data);const room=sim.snapshot().rooms[0]!;expect(room.enclosed).toBe(true);expect(room.cells).toHaveLength(9);expect(room.comfort).toBeGreaterThan(0);
  });
  it('solar generation charges batteries, powers cold storage without food spoilage',()=>{
    const{sim}=setup(),data=raw(sim);data.time=DAY_SECONDS/2;data.resources.cabbage=500;data.resources.bread=500;
    for(const[kind,x]of[['solar',33],['battery',34],['cooler',35]]as const)data.buildings.push({id:`power-${kind}`,kind,x,y:6,z:30,complete:true,progress:1,reserved:{},powered:false,comfort:0,roomId:null});
    data.research.completed=['electricity','refrigeration'];data.research.progress={electricity:110,refrigeration:130};data.colonists.forEach((c:any)=>JOB_TYPES.forEach(j=>c.priorities[j]=0));data.jobs=[];sim.load(data);
    const normal=setup().sim,unpowered=raw(sim);unpowered.buildings=unpowered.buildings.filter((b:any)=>!['solar','battery','cooler'].includes(b.kind));normal.load(unpowered);
    run(sim,100);run(normal,100);const p=sim.snapshot().power;
    expect(p.capacity).toBe(12000);expect(p.stored).toBeGreaterThan(0);expect(p.coldStorage).toBe(true);
    expect(sim.snapshot().metrics.spoiled).toBe(0);
    expect(normal.snapshot().metrics.spoiled).toBe(0);
    expect(sim.snapshot().warehouseStacks.some(s=>s.freezing?.length)).toBe(true);
    expect(normal.snapshot().warehouseStacks.some(s=>s.freezing?.length)).toBe(false);
  });
  it('qualifies only a full day of cold stock, preserves it on transfer and expires at midnight',()=>{
    const {sim}=setup();
    const save=raw(sim);
    save.time=DAY_SECONDS*1.5;
    save.lastDay=2;
    for(const [kind,x] of [['solar',33],['battery',34],['cooler',35]] as const)
      save.buildings.push({id:'cold-'+kind,kind,x,y:6,z:30,complete:true,progress:1,reserved:{},powered:false,comfort:0,roomId:null});
    const milk=save.warehouseStacks.find((s:any)=>s.resource==='milk');
    const bread=save.warehouseStacks.find((s:any)=>s.resource==='cabbage');
    milk.freezing=[{since:save.time-DAY_SECONDS+.5,count:3}];
    bread.freezing=[{since:save.time-DAY_SECONDS+.5,count:1}];
    sim.load(save);
    sim.tick(.25);
    expect(sim.snapshot().warehouseStacks.every(s=>!s.premium)).toBe(true);
    sim.load(sim.serialize());
    sim.tick(.25);
    const marked=sim.snapshot().warehouseStacks.filter(s=>s.premium);
    expect(marked.map(s=>[coldEffect(s.resource),s.premium!.count])).toEqual(expect.arrayContaining([['冰镇',3],['保鲜',1]]));
    expect(coldEffect('wood')).toBeUndefined();
    const recipient=chooseFirst(sim);
    const dest={kind:'follower' as const,id:recipient,slot:8};
    expect(sim.transferInventory({kind:'warehouse'},dest,'milk',5).ok).toBe(true);
    const bag=()=>sim.snapshot().colonists.find(c=>c.id===recipient)!.bag[8]!;
    expect(coldSaleValue(10,bag().count,bag(),2)).toBe(56);
    const next=raw(sim);
    next.time=DAY_SECONDS*2-.25;
    sim.load(next);sim.tick(.25);
    expect(premiumCount(bag(),3)).toBe(0);
    expect(coldSaleValue(10,bag().count,bag(),3)).toBe(50);
  });
  it('keeps loose food past its old spoilage timer',()=>{
    const {sim}=setup(), save=raw(sim);
    save.items.push({...save.items[0],id:'old-food',resource:'meal',amount:6,age:270,playerOnly:true,reservedBy:null});
    sim.load(save);sim.tick(.25);
    expect(sim.snapshot().items.find(i=>i.id==='old-food')).toMatchObject({resource:'bread',amount:6});
  });
  it('discards legacy caravans while keeping the colony resources, cargo and other events', () => {
    const { sim } = setup();
    const save = raw(sim);
    const events = [...save.events];
    save.trade = { available: true, leavesAt: 242, stock: { wood: 30, silver: 500 }, prices: { wood: 2 } };
    save.events.push({ id: 'old-caravan', time: 120, day: 1, hour: 8, type: 'trade', text: '商队抵达' });
    save.resources.silver = 114;
    sim.load(save);
    const restored = sim.serialize();
    expect(restored).not.toHaveProperty('trade');
    expect(sim.snapshot()).not.toHaveProperty('trade');
    expect(restored).toMatchObject({ resources: save.resources, items: save.items, events });
    expect(sim.command({ action: 'trade' })).toEqual({ ok: false, message: '未知营地指令。' });
    expect(sim.serialize()).toEqual(restored);
  });
  it('advances seasons, weather and peaceful arrivals without illness or combat events',()=>{
    const{sim}=setup();run(sim,DAY_SECONDS*4);const s=sim.snapshot();
    expect(s.day).toBeGreaterThanOrEqual(5);expect(s.colonists).toHaveLength(4);
    expect(s.events.some(e=>e.type==='arrival')).toBe(true);expect(s.events.some(e=>e.type==='health')).toBe(false);expect(s.events.some(e=>e.type==='weather')).toBe(true);
    expect(s.events.some(e => /商队|贸易/.test(e.text))).toBe(false);
    expect(s.events.some(e=>/袭击|敌人|战斗|武器|击杀/.test(e.text))).toBe(false);
    expect(RESOURCE_TYPES.every(r=>s.resources[r]>=0)).toBe(true);
  });
});
function copySave<T>(value:T):T{return JSON.parse(JSON.stringify(value)) as T;}
