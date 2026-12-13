import assert from 'node:assert/strict';
import {enterWorld,reloadWorld,openGameMenu} from './enter-world.mjs';
export default async function tutorial(play){
  const {page}=play, read='voxel.world';
  const btn=id=>page.getByTestId(id);
  const advance=seconds=>play.advance(seconds,{read,stepSeconds:.05});
  const step=async n=>{
    await advance(.45);
    assert.equal((await play.state(read)).tutorial?.step??0,n);
  };
  const capture=async name=>{
    await page.evaluate(label=>{document.documentElement.dataset.forgeaxCaptureReady=label;},name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  await enterWorld(play);
  await step(1);
  const opening=(await play.state(read)).colony;
  assert.equal(opening.colonists.length,3);
  assert.ok(opening.colonists.every(c=>c.bag.every(slot=>!slot)));
  assert.ok(Object.values(opening.resources).every(n=>n===0));
  for(const key of ['buildings','zones','crops','items','warehouseStacks','chests']) assert.equal(opening[key].length,0,key);
  await capture('01-welcome');
  await btn('tutorial-next').click();
  await step(2);
  await play.mouse.move([.55,.45]);
  await page.keyboard.down('KeyD');
  await advance(.25);
  await page.keyboard.up('KeyD');
  await page.mouse.wheel(0,-240);
  await step(3);
  await btn('speed-3').click();
  await advance(.2);
  await btn('speed-1').click();
  await step(4);
  await advance(2.6);
  await capture('02-wood');
  await openGameMenu(play,'plan');
  await advance(.5);
  assert.ok(await btn('tool-chop').evaluate(el=>el.classList.contains('lesson-focus')));
  await capture('03-plan');
  await page.keyboard.press('Escape');
  await advance(.5);
  await btn('tutorial-skip').click();
  await step(5);
  for(let i=0;i<15;i++){
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('homestead.colony.v2')??'null')?.tutorial?.step);
    if(saved===5) break;
    await advance(.5);
  }
  await reloadWorld(play);
  await step(5);
  await btn('tutorial-exit').click();
  await step(0);
  await page.locator('#main-settings').click();
  await btn('tutorial-restart').click();
  await step(1);
  await btn('tutorial-next').click();
  await step(2);
  for(let i=2;i<12;i++){
    await btn('tutorial-skip').click();
    await step(i+1);
  }
  await capture('04-farewell');
  await btn('tutorial-next').click();
  await step(0);
  await advance(.6);
  await page.evaluate(()=>{
    const key='homestead.colony.v2', data=JSON.parse(localStorage.getItem(key));
    delete data.tutorial;
    localStorage.setItem(key,JSON.stringify(data));
  });
  await reloadWorld(play);
  await step(0);
  assert.ok(await page.locator('#objectives').isVisible());
}
