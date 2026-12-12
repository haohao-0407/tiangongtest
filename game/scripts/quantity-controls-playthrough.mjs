import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture } from './crowd-fixture.mjs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';

const READ = 'voxel.world';

export async function orderFixture() {
  const { BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const { world, sim, save } = await crowdFixture('open');
  world.set(16,4,20,BLOCK.StoneDeposit);
  world.set(21,4,17,BLOCK.SteelOre);
  for (const [id,kind,x,z] of [
    ['stone','extractionStation',16,20], ['iron','extractionStation',21,17],
    ['wood','carpenterBench',15,16], ['brick','stoneCutter',19,20], ['stove','stove',22,22],
  ]) save.colony.buildings.push({
    id,kind,x,y:5,z,...buildingDimensions(kind),rotation:0,complete:true,phase:'completed',
    progress:1,reserved:{},powered:false,comfort:0,roomId:null,
    ...(kind==='extractionStation'?{miningOrder:0}:{}),
  });
  save.colony.time=150;
  save.colony.colonists[0].priorities.mine=1;
  save.colony.colonists[0].position=[20.5,5,17.5];
  sim.load(save.colony);
  return {version:2,voxel:world.serialize(),colony:sim.serialize()};
}

export default async function quantityControls(play) {
  const {mapProjection} = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const {page}=play;
  const wait=predicate=>play.waitFor(predicate,{read:READ,timeoutMs:15000});
  const byId=id=>page.getByTestId(id);
  // Locator clicks can scroll their targets to the top before the input.
  // Click at the actual screen position so we measure only the game's scrolling.
  async function clickVisible(id) {
    const control=byId(id);
    await control.waitFor({state:'visible'});
    const {x,y,width,height}=await control.boundingBox();
    await page.mouse.click(x+width/2,y+height/2);
  }
  const building=(state,id)=>state.colony.buildings.find(b=>b.id===id);
  const orders=state=>state.colony.jobs.filter(j=>j.recipe==='plank');
  const screenshot=async name=>{
    await page.evaluate(value=>{document.documentElement.dataset.forgeaxCaptureReady=value;},name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  async function endpoints(input,min,max) {
    assert.deepEqual(await input.evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.paddingLeft,style.paddingRight,style.height];
    }),['0px','0px','16px']);
    const {width}=await input.boundingBox();
    assert.ok(width>70);
    for(const [x,value] of [[width-1,max],[1,min]]){
      const box=await input.boundingBox();
      await page.mouse.click(box.x+x,box.y+box.height/2);
      assert.equal(await input.inputValue(),String(value));
    }
  }
  await enterWorld(play);
  await page.evaluate(data=>window.__wbSend('load',{data}),JSON.stringify(await orderFixture()));
  await wait(s=>building(s,'iron') && s.colony.speed===0);
  await play.step('independent per-recipe sliders and cost preview',async()=>{
    await openGameMenu(play,'production');
    const root=page.locator('#panel-content');
    await root.evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
    assert.equal(await root.evaluate(el=>el.scrollTop),0);
    assert.doesNotMatch(await root.innerText(),/每次安排|下单后，|制作任务/);
    const input=byId('craft-amount-plank');
    await endpoints(input,1,20);
    for(let i=0;i<4;i++)await input.press('ArrowRight');
    assert.equal(await byId('craft-amount-stoneBrick').inputValue(),'1');
    assert.match(await byId('recipe-plank').innerText(),/木板 × 10[\s\S]*木材 × 5/);
    await screenshot('recipe-quantities');
    const layout=()=>root.evaluate(el=>[el.scrollTop,el.scrollHeight,el.querySelectorAll('.recipe-row').length]);
    const before=await layout();
    for(let i=1;i<=4;i++){
      await clickVisible('craft-order-plank');
      await wait(s=>orders(s).length===i);
      assert.deepEqual(await layout(),before,'scroll after plank order '+i);
    }
    const queued=orders(await play.state(READ));
    assert.ok(queued.every(j=>j.craftAmount===5));
    const select=byId('craft-jobs-plank');
    await select.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    assert.equal(await select.inputValue(),queued[2].id);
    await clickVisible('craft-cancel-'+queued[2].id);
    await wait(s=>orders(s).length===3&&!orders(s).some(j=>j.id===queued[2].id));
    assert.deepEqual(await layout(),before);
    await screenshot('inline-orders');
    await byId('recipe-bread').evaluate(el=>el.scrollIntoView({block:'center'}));
    const scrolled=await layout();
    await clickVisible('craft-order-bread');
    await wait(s=>s.colony.jobs.some(j=>j.recipe==='bread'));
    assert.ok(scrolled[0]>0);
    assert.deepEqual(await layout(),scrolled);
    await screenshot('scrolled-recipe');
    await page.locator('#panel-close').click();
  });

  await play.mouse.move([.5,.5]);
  for(let i=0;i<3;i++){
    await page.mouse.wheel(0,-240);
    await play.advance(.15,{read:READ,stepSeconds:.05});
  }
  await play.advance(.3,{read:READ,stepSeconds:.05});
  for(const [id,cap,quantity] of [['stone',60,2],['iron',18,5]])await play.step(id+' station quantity',async()=>{
    const state=await play.state(READ),b=building(state,id);
    const {width,height}=page.viewportSize();
    const project=mapProjection(state.camera.eye,state.camera.target,width/height,Math.tan(Math.PI/8)).project;
    const point=project(b.x+.5,b.y+.45,b.z+.5);
    await play.mouse.move(point);
    await wait(s=>s.hoverBuildingId===id);
    await play.mouse.click(point,{button:'right'});
    await wait(s=>s.selectedBuildingId===id);
    const input=byId('extraction-amount');
    await input.waitFor({state:'visible'});
    await page.locator('#inspector').evaluate(el=>Promise.all(el.getAnimations().map(animation=>animation.finished.catch(()=>{}))));
    await endpoints(input,0,cap);
    for(let i=0;i<quantity;i++)await input.press('ArrowRight');
    await clickVisible('extraction-apply');
    await wait(s=>building(s,id).mining.requested===quantity);
    await screenshot(id+'-slider');
    await page.locator('#inspector-close').click();
  });
  await page.locator('#main-settings').click();
  await page.locator('#options-world').click();
  await page.locator('#save').click();
  await page.locator('#save-status').filter({hasText:'手动存档已保存到本机'}).waitFor({state:'visible'});
  await reloadWorld(play);
  await wait(s=>building(s,'iron')?.mining.requested===5 && orders(s).length===3);
  await openGameMenu(play,'production');
  await byId('craft-jobs-plank').waitFor({state:'visible'});
  await screenshot('orders-reloaded');
}
