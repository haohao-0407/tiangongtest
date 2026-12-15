import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { merchantConversationFixture } from './merchant-conversation-playthrough.mjs';

const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts',import.meta.url);
const { VoxelWorld } = await tsImport('../assets/voxel/model.ts',import.meta.url);
const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts',import.meta.url);
const READ = 'voxel.world';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function verifyUxFollowup(play) {
  const { page } = play;
  const panel = page.locator('#workspace');
  const control = id => page.getByTestId(id);
  const wait = predicate => play.waitFor(predicate,{read:READ,timeoutMs:12000});
  const capture = async name => {
    await page.evaluate(name=>{document.documentElement.dataset.forgeaxCaptureReady=name;},name);
    assert.equal((await play.screenshot(name)).rendered,true);
  };
  const expectPanel = async name => {
    await page.locator(`#workspace[data-panel="${name}"]`).waitFor({state:'visible'});
  };
  const expectText = (locator,re) => locator.filter({hasText:re}).waitFor({state:'visible'});
  const close = () => panel.locator('#panel-close').click();

  await enterWorld(play);
  const file = await merchantConversationFixture();
  const world = VoxelWorld.deserialize(file.voxel);
  const sim = new ColonySimulation(world);
  file.colony.warehouseStacks = file.colony.warehouseStacks.filter(s=>s.resource!=='wood' && s.resource!=='plank');
  file.colony.items = file.colony.items.filter(s=>s.resource!=='wood' && s.resource!=='plank');
  const ground = [17,world.terrainHeight(17,16),16];
  file.colony.items.push({id:'ui-check-ground-wood',resource:'wood',amount:1,x:ground[0],y:ground[1],z:ground[2],age:10,reservedBy:null});
  sim.load(file.colony);
  const torch = sim.command({action:'build',kind:'torch',x:20,z:13});
  const chair = sim.command({action:'build',kind:'chair',x:19,z:13});
  assert.ok(torch.ok,torch.message); assert.ok(chair.ok,chair.message);
  file.colony = sim.serialize();
  await page.evaluate(file=>localStorage.setItem('homestead.colony.v2',JSON.stringify(file)),file);
  await reloadWorld(play);
  await wait(s=>s.colony.speed===0 && s.colony.buildings.some(b=>b.id===torch.id));

  await play.step('material-ledger-and-real-sources',async()=>{
    await control('task-materials-details').click();
    await expectPanel('logs');
    await expectText(panel.locator('.material-details [data-material="wood"]'),/缺 2.*地上 1 份/);
    await expectText(panel.locator('.material-details [data-material="plank"]'),/缺 12.*木工/);
    const [titleBox,contentBox] = await Promise.all([
      panel.locator('#material-details-title').boundingBox(),panel.locator('#panel-content').boundingBox()
    ]);
    assert.ok(titleBox.y >= contentBox.y-1 && titleBox.y < contentBox.y+32,'补给标题应滚到内容顶部');
    await capture('01-task-material-details');
    await control('material-action-plank').click();
    await expectPanel('production');
    await expectText(control('recipe-plank'),/木工.*待完工/);
    await capture('02-supply-recipe');
    await close();
    await control('task-materials-details').click();
    await control('material-action-wood').click();
    await panel.waitFor({state:'hidden'});
    await wait(s=>Math.hypot(s.camera.target[0]-ground[0]-.5,s.camera.target[2]-ground[2]-.5)<.1);
    assert.equal((await play.state(READ)).colony.resources.wood,0);
  });

  await play.step('planning-and-building-return',async()=>{
    await openGameMenu(play,'plan');
    assert.equal(await panel.locator('.planning-legend,.terrain-controls').count(),0);
    await capture('03-planning-tool-cards');
    await control('tool-zone-stockpile').click();
    const overview = await wait(s=>s.tool==='zone:stockpile' && s.camera.overhead);
    const {width,height} = page.viewportSize();
    const span = 2*overview.camera.distance*Math.tan(Math.PI/8);
    const point = (x,z)=>[.5+(x-overview.camera.target[0])/(span*width/height),.5+(z-overview.camera.target[2])/span];
    const pixels = (x,z)=>point(x,z).map((coord,i)=>coord*(i ? height : width));
    // Give the chest cell center room on every side; mouse coordinates are rounded to pixels.
    await page.mouse.move(...pixels(14.1,11.1));
    await page.mouse.down();
    await page.mouse.move(...pixels(17.9,14.9));
    await wait(s=>s.zonePreview?.invalid.some(([x,z])=>x===15 && z===12));
    await expectText(page.locator('#status'),/格禁止规划.*整次不会提交/);
    await capture('03b-planning-blocked');
    await page.mouse.up();
    const rejected = await wait(s=>/本次未提交/.test(s.status));
    assert.deepEqual(rejected.colony.zones,overview.colony.zones);
    await expectText(control('map-tool-return'),/退出规划/);
    await control('map-tool-return').click();
    await wait(s=>s.tool==='inspect' && !s.planningGridVisible);
    assert.equal(await panel.isVisible(),false);
    await openGameMenu(play,'build');
    await expectText(control('build-torch'),/格.*可先规划.*施工前等待材料/);
    assert.equal(await panel.locator('.selected-build,.building-controls,.building-tool-actions,.foundation-controls').count(),0);
    await capture('04-building-material-and-footprint');
    await control('build-torch').click();
    await wait(s=>s.tool==='build:torch');
    await expectText(control('build-readiness'),/地基采用落点标高.*缺 木材 2/);
    await capture('05-building-map-feedback');
    await control('map-tool-return').click();
    await expectPanel('build');
    await wait(s=>s.tool==='inspect');
    assert.equal((await play.state(READ)).colony.buildings.filter(b=>b.kind==='torch').length,1);
    await close();
  });

  await play.step('market-and-housing',async()=>{
    await openGameMenu(play,'logs');
    await control('tab-calendar').click();
    await expectPanel('calendar');
    await expectText(panel.locator('[data-merchant-progress="chef"]'),/0 \/ 12 件.*实际交货/);
    assert.equal(await control('market-locate-chef').count(),0);
    await capture('06-market-arrivals-and-progress');
    await control('market-locate-tailor').click();
    await panel.waitFor({state:'hidden'});
    const arrived = await wait(s=>{
      const p=s.characters.merchants.find(m=>m.id==='tailor')?.position;
      return !!p && Math.hypot(s.camera.target[0]-p[0],s.camera.target[2]-p[2])<.1;
    });
    const {width,height}=page.viewportSize();
    const [x,y,z]=arrived.characters.merchants.find(m=>m.id==='tailor').position;
    const point=mapProjection(arrived.camera.eye,arrived.camera.target,width/height,Math.tan(Math.PI/8)).project(x,y+1.3,z);
    assert.ok(point.every(n=>n>0 && n<1));
    await play.mouse.click(point,{button:'right'});
    await expectPanel('guide');
    await expectText(panel.locator('#panel-title'),/裁缝.*安排住所/);
    assert.equal(await control('guide-choose-room').isVisible(),true);
    await capture('07-located-merchant-dialogue');
    await close();
    await openGameMenu(play,'residents');
    await expectText(panel.locator('.resident-actions'),/可分配住房 1 间/);
    assert.ok(await panel.locator('.resident-actions').evaluate(el=>el===el.parentElement.firstElementChild));
    assert.equal(await control('resident-locate-tailor').isVisible(),true);
    await capture('08-housing-status');
    await panel.locator('[data-tenant="tailor"]').click();
    await panel.getByRole('button',{name:'安排入住'}).click();
    await wait(s=>s.tool==='house:tailor');
    await expectText(control('map-tool-return'),/返回住户/);
    await control('map-tool-return').click();
    await expectPanel('residents');
    await wait(s=>s.tool==='inspect');
    await close();
  });

  await reloadWorld(play);
  await wait(s=>s.colony.speed===0 && s.colony.buildings.some(b=>b.id===torch.id));
  await control('task-materials-details').click();
  await expectPanel('logs');
  await expectText(panel.locator('.material-details [data-material="wood"]'),/缺 2.*地上 1 份/);
  await capture('09-materials-after-reload');
  await close();
}
