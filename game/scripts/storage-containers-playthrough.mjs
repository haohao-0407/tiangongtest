import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';
import { possessResident } from './select-resident.mjs';

const READ = 'voxel.world';
const SAVE_KEY = 'homestead.colony.v2';
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = vector => vector.map(value => value / Math.hypot(...vector));

async function fixture() {
  const {VoxelWorld} = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const {ColonySimulation} = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const world = VoxelWorld.deserialize(createFacadeTerrainFixture());
  const sim = new ColonySimulation(world), save = sim.serialize();
  const chest = save.buildings.find(b=>b.kind==='chest');
  const shelf = save.buildings.find(b=>b.kind==='shelf');
  save.speed = 0;
  save.time = 120;
  save.buildings = [
    {...chest,id:'food-box',x:17,y:5,z:17,storage:[{resource:'cabbage',count:98},...Array.from({length:19},()=>({resource:'egg',count:1}))]},
    {...chest,id:'reserve-box',x:16,y:5,z:20,storageClass:'general'},
    {...chest,id:'legacy-box',x:14,y:5,z:17,storage:[{resource:'wood',count:4},...Array(19).fill(null)]},
    {...shelf,id:'main-shelf',x:20,y:5,z:17},
  ];
  save.zones = [{id:'building-supplies',kind:'stockpile',x:13,y:5,z:18,w:1,d:1,crop:'cabbage',storageClass:'materials'}];
  save.crops = []; save.terrainPlans = []; save.jobs = [];
  save.warehouseStacks = [
    {x:20,z:17,shelfId:'main-shelf',slot:0,resource:'plank',count:3},
    {x:20,z:17,shelfId:'main-shelf',slot:4,resource:'cornSeed',count:2},
    {x:20,z:17,shelfId:'main-shelf',slot:4,resource:'wheatSeed',count:1},
    {x:13,z:18,slot:0,resource:'wheatSeed',count:5},
  ];
  for (const resource of Object.keys(save.resources)) save.resources[resource] = 0;
  Object.assign(save.resources,{plank:3,cornSeed:2,wheatSeed:6});
  save.items = [
    {id:'cabbage-delivery',resource:'cabbage',amount:8,x:17,y:5,z:19,age:2,reservedBy:null},
    {id:'plank-delivery',resource:'plank',amount:7,x:19,y:5,z:19,age:2,reservedBy:null},
  ];
  for (const [i,resident] of save.colonists.entries()) {
    resident.position = [[20.5,5,18.5],[16.5,5,14.5],[13.5,5,16.5]][i];
    resident.personal = null; resident.jobId = null; resident.destination = null; resident.path = [];
    resident.hunger = resident.rest = resident.recreation = 100;
    resident.schedule = 'day';
    for (const job of Object.keys(resident.priorities)) resident.priorities[job] = i===1 && job==='haul' || i===2 && job==='construct' ? 1 : 0;
  }
  return {version:2,voxel:world.serialize(),colony:save};
}

export default async function storageContainers(play) {
  const {page} = play;
  const read = () => play.state(READ);
  const advance = (seconds=.2) => play.advance(seconds,{read:READ,stepSeconds:.05});
  const wait = predicate => play.waitFor(predicate,{read:READ,timeoutMs:12000});
  const control = id => page.getByTestId(id);
  const box = (state,id) => state.colony.chests.find(chest=>chest.id===id);
  const shelf = (state,resource) => state.colony.warehouseStacks.filter(stack=>stack.shelfId==='main-shelf' && stack.resource===resource);
  const shelfCount = (state,resource) => shelf(state,resource).reduce((sum,stack)=>sum+stack.count,0);
  const countIn = (state,id,resource) => box(state,id).slots.reduce((sum,stack)=>sum+(stack?.resource===resource ? stack.count : 0),0);
  const close = () => page.locator('#panel-close').click();
  const resizeStorage = async (width,height) => {
    await page.setViewportSize({width,height});
    // The engine's ResizeObserver centers the window on a browser frame, after CSS media queries apply.
    const centered = await page.locator('#workspace').evaluate(async (panel,expected)=>{
      for (let attempt=0;attempt<30;attempt++) {
        const {left,right}=panel.getBoundingClientRect();
        if (window.innerWidth===expected && Math.abs(left+right-expected)<=2) return true;
        await new Promise(requestAnimationFrame);
      }
      return false;
    },width);
    assert.ok(centered,`Storage panel should recenter after resizing to ${width} × ${height}`);
  };
  const capture = async name => {
    await advance();
    await page.evaluate(name=>{document.documentElement.dataset.forgeaxCaptureReady=name;},name);
    assert.equal((await play.screenshot(name)).rendered,true,name);
  };
  const project = ({camera},point) => {
    const forward = unit(camera.target.map((value,i)=>value-camera.eye[i]));
    const right = unit(cross(forward,[0,1,0])), up = cross(right,forward);
    const relative = point.map((value,i)=>value-camera.eye[i]);
    const depth = dot(relative,forward)*Math.tan(Math.PI/8);
    const {width,height} = page.viewportSize();
    return [width/2+dot(relative,right)*height/(2*depth),height/2-dot(relative,up)*height/(2*depth)];
  };
  const zoom = async () => {
    const {width,height} = page.viewportSize();
    await page.mouse.move(width/2,height/2);
    await advance(.05);
    await page.keyboard.press('KeyF');
    for (let i=0;i<4;i++) { await page.mouse.wheel(0,-360); await advance(.05); }
  };
  const open = async (id,{inspect=false}={}) => {
    const state = await read();
    const building = state.colony.buildings.find(b=>b.id===id);
    assert.ok(building,id);
    const {width,height} = page.viewportSize();
    let input;
    for (const [dx,dy,dz] of [[.5,.55,.5],[.5,1.7,.5],[1.35,1.5,.5],[.5,1.2,.5]]) {
      const [x,y] = project(state,[building.x+dx,building.y+dy,building.z+dz]);
      if (x<5 || x>width-5 || y<5 || y>height-5) continue;
      await page.mouse.move(x,y);
      if ((await advance(.1)).hoverBuildingId===id) { input=[x,y]; break; }
    }
    assert.ok(input,`Pointer should hit ${id}, camera ${JSON.stringify(state.camera)}`);
    if (inspect) await page.keyboard.down('Shift');
    await page.mouse.click(...input,{button:'right'});
    await advance();
    if (inspect) await page.keyboard.up('Shift');
    const openFromInspector = control(`building-open-${building.kind}`);
    if (inspect) await openFromInspector.click();
    else assert.equal(await openFromInspector.isVisible(),false,`${id} should open directly`);
    const type = control(`storage-type-${id}`);
    await type.waitFor({state:'visible'});
    return type;
  };

  await enterWorld(play);
  await page.evaluate(({key,data})=>localStorage.setItem(key,JSON.stringify(data)),{key:SAVE_KEY,data:await fixture()});
  await reloadWorld(play);
  await wait(s=>s.colony.speed===0 && box(s,'legacy-box'));
  await zoom();

  const layout = () => page.locator('#workspace').evaluate(panel=>{
    const frame = panel.getBoundingClientRect();
    const grid = panel.querySelector('.chest-grid');
    const gridFrame = grid.getBoundingClientRect();
    const cells = [...grid.children].map(child=>child.getBoundingClientRect());
    const title = panel.querySelector('.storage-type-select').getBoundingClientRect();
    const content = panel.querySelector('#panel-content');
    return {window:panel.offsetWidth,height:panel.offsetHeight,cell:grid.firstElementChild.offsetWidth,
      columns:cells.filter(cell=>Math.abs(cell.top-cells[0].top)<1).length,rows:new Set(cells.map(cell=>cell.top)).size,
      left:frame.left,right:frame.right,titleFits:title.left>=frame.left&&title.right<=frame.right,
      lastRowVisible:cells.at(-1).bottom<=content.getBoundingClientRect().bottom+1,
      scrolls:content.scrollHeight>content.clientHeight,scrollsHorizontally:content.scrollWidth>content.clientWidth,
      gap:Math.max(cells[0].left-gridFrame.left,gridFrame.right-Math.max(...cells.map(cell=>cell.right)))};
  });

  const oldType = await open('legacy-box');
  assert.equal(await oldType.inputValue(),'independent');
  assert.equal(await page.locator('.chest-cell').count(),20);
  assert.equal(await page.locator('.chest-cell[data-index="0"] .wh-count').innerText(),'4');
  assert.equal((await read()).colony.resources.wood,0);
  await capture('storage-01-legacy-chest');
  await close();

  const chestType = await open('food-box');
  await chestType.selectOption('food');
  const classified = await wait(s=>box(s,'food-box').storageClass==='food');
  assert.equal(classified.colony.resources.cabbage,98);
  const search = page.getByRole('searchbox',{name:'搜索箱内物品'});
  await search.fill('白菜');
  assert.equal(await page.locator('.chest-cell[data-item]').count(),1);
  await page.getByRole('button',{name:'槽位顺序'}).click();
  assert.equal(await page.locator('.chest-cell').first().getAttribute('data-index'),'0');
  await search.clear();
  const category = page.locator('.wh-cat-trigger');
  await category.click();
  await page.locator('.wh-cat-option[data-cat="crop"]').click();
  assert.equal(await page.locator('.chest-cell[data-item]').count(),1);
  await close();

  const shelfType = await open('main-shelf');
  assert.equal(await shelfType.inputValue(),'general');
  assert.equal(await page.locator('.chest-cell').count(),24);
  assert.equal(await page.locator('.chest-cell.covered').count(),1);
  assert.equal(await page.locator('.chest-cell[data-index="4"] [data-item="wheatSeed"] .wh-count').innerText(),'1');
  assert.equal(await page.locator('.shelf-cell-name').filter({hasText:'小麦种子包'}).count(),1);
  assert.equal(await page.locator('.chest-cell[data-index="4"] [data-item="cornSeed"] .wh-count').innerText(),'2');
  const shelfDesktop = await layout();
  assert.deepEqual([shelfDesktop.columns,shelfDesktop.rows],[8,3]);
  assert.equal(shelfDesktop.window,534);
  assert.ok(Math.abs(shelfDesktop.height-310)<=25 && !shelfDesktop.scrolls && !shelfDesktop.scrollsHorizontally,JSON.stringify(shelfDesktop));
  assert.ok(Math.abs(shelfDesktop.left+shelfDesktop.right-page.viewportSize().width)<=2);
  await shelfType.selectOption('materials');
  await wait(s=>s.colony.buildings.find(b=>b.id==='main-shelf').storageClass==='materials');
  await capture('storage-02-shelf-desktop');
  const shelfSearch = page.getByRole('searchbox',{name:'搜索架上物品'});
  await shelfSearch.fill('小麦');
  await page.getByRole('button',{name:'槽位顺序'}).click();
  assert.equal(await page.locator('.chest-cell').first().getAttribute('data-index'),'4');
  assert.equal(await page.locator('.chest-grid [data-item]').count(),1);
  await shelfSearch.clear();
  await page.locator('.wh-cat-trigger').click();
  await page.locator('.wh-cat-option[data-cat="seed"]').click();
  assert.equal(await page.locator('.chest-grid [data-item]').count(),2);
  await page.locator('.wh-cat-trigger').click();
  await page.locator('.wh-cat-option[data-cat="all"]').click();
  await close();

  // Test reach and manual transfer while residents are still at their fixture positions.
  const startingResidents = (await read()).colony.colonists;
  const leaveCharacter = async () => {
    await close();
    const {width,height} = page.viewportSize();
    await page.mouse.click(width*.66,height*.46,{button:'middle'});
    await advance(.15);
    await page.keyboard.down('KeyR');
    await advance(.1);
    await page.keyboard.up('KeyR');
    await wait(s=>s.camera.mode==='god');
    await returnToMap(play);
  };
  await possessResident(play,startingResidents[0].id);
  await open('main-shelf');
  const planks = page.locator('.chest-cell[data-index="0"] [data-item="plank"]');
  await planks.click({button:'right'});
  await page.locator('#item-menu [data-item-action="take"]').click();
  await wait(s=>s.colony.resources.plank===2 && s.colony.playerBag.some(stack=>stack?.resource==='plank' && stack.count===1));
  const hotbar = page.locator('#hotbar [data-item="plank"]');
  const source = await hotbar.boundingBox(), target = await planks.boundingBox();
  assert.ok(source && target);
  await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:12});
  await page.mouse.up();
  const returned = await wait(s=>s.colony.resources.plank===3 && !s.colony.playerBag.some(stack=>stack?.resource==='plank'));
  assert.equal(shelfCount(returned,'plank'),3);
  await capture('storage-06-shelf-manual-transfer');
  await leaveCharacter();
  await possessResident(play,startingResidents[2].id);
  await open('legacy-box');
  assert.equal(await page.locator('.chest-cell[data-index="0"] .wh-count').innerText(),'4');
  await capture('storage-07-character-chest-direct');
  await leaveCharacter();

  await play.mouse.move([.5,.46]);
  await play.keyboard.press('Digit1');
  await wait(s=>s.colony.speed===1);
  const total = [106,10];
  let delivered;
  for (let step=0;step<100;step++) {
    const state = await advance(.5), {colony:c} = state;
    for (const [i,resource] of ['cabbage','plank'].entries()) {
      const carried = c.colonists.reduce((sum,worker)=>sum+(worker.carrying[resource]??0),0);
      const loose = c.items.filter(item=>item.resource===resource).reduce((sum,item)=>sum+item.amount,0);
      assert.equal(c.resources[resource]+carried+loose,total[i]);
    }
    if (c.resources.cabbage===106 && c.resources.plank===10) { delivered=state; break; }
  }
  assert.ok(delivered,'Residents should make both deliveries');
  assert.equal(countIn(delivered,'food-box','cabbage'),99);
  assert.equal(countIn(delivered,'reserve-box','cabbage'),7);
  assert.equal(countIn(delivered,'legacy-box','cabbage'),0);
  assert.equal(shelfCount(delivered,'plank'),10);
  await openGameMenu(play,'sandbox');
  await wait(s=>s.colony.speed===0);
  await returnToMap(play);

  const desktop = await open('food-box');
  assert.equal(await desktop.inputValue(),'food');
  const wide = await layout();
  assert.ok(wide.window<440 && wide.cell>=63 && wide.gap<24 && wide.titleFits,JSON.stringify(wide));
  assert.equal(wide.columns,5);
  await capture('storage-03-chest-after-delivery');
  await resizeStorage(390,520);
  const narrow = await layout();
  assert.ok(narrow.left>=8 && narrow.right<=382 && narrow.cell>=51 && narrow.gap<24 && narrow.titleFits && narrow.lastRowVisible,JSON.stringify(narrow));
  assert.equal(narrow.columns,5);
  await capture('storage-04-chest-narrow');
  await page.getByTestId('chest-demolish').scrollIntoViewIfNeeded();
  assert.ok(await page.getByTestId('chest-demolish').isVisible());
  await resizeStorage(1280,720);
  await close();

  await page.waitForFunction(key=>{
    const saved=JSON.parse(localStorage.getItem(key)??'null')?.colony;
    return saved?.speed===0 && saved.resources.cabbage===106 && saved.resources.plank===10;
  },SAVE_KEY,{timeout:12000});
  await reloadWorld(play);
  const saved = await wait(s=>s.colony.speed===0 && s.colony.resources.cabbage===106 && s.colony.resources.plank===10);
  assert.equal(box(saved,'food-box').storageClass,'food');
  assert.equal(box(saved,'legacy-box').storageClass,undefined);
  assert.equal(countIn(saved,'food-box','cabbage'),99);
  assert.equal(countIn(saved,'reserve-box','cabbage'),7);
  assert.deepEqual(shelf(saved,'plank').map(stack=>[stack.slot,stack.count]),[[0,10]]);
  await zoom();
  const restoredShelf = await open('main-shelf',{inspect:true});
  assert.equal(await restoredShelf.inputValue(),'materials');
  assert.equal(await page.locator('.chest-cell[data-index="0"] [data-item="plank"] .wh-count').innerText(),'10');
  await resizeStorage(390,440);
  const shelfNarrow = await layout();
  assert.ok(shelfNarrow.left>=8 && shelfNarrow.right<=382 && shelfNarrow.cell>=51 && shelfNarrow.titleFits,JSON.stringify(shelfNarrow));
  assert.ok(shelfNarrow.columns<8 && shelfNarrow.scrolls && !shelfNarrow.scrollsHorizontally,JSON.stringify(shelfNarrow));
  await page.locator('.chest-cell[data-index="23"]').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('.chest-cell[data-index="23"]').evaluate(cell=>{
    const content = cell.closest('#panel-content').getBoundingClientRect();
    const slot = cell.getBoundingClientRect();
    return slot.top>=content.top-1 && slot.bottom<=content.bottom+1;
  }),true);
  await capture('storage-05-shelf-narrow-after-reload');
  await resizeStorage(1280,720);
  await close();

  return {wide,narrow,shelfDesktop,shelfNarrow,preferred:99,overflow:7,shelf:10};
}
