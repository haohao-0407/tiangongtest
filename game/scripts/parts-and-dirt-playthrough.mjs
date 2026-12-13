import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { crowdFixture } from './crowd-fixture.mjs';

export default async function partsAndDirt(play) {
  const {page}=play, read='voxel.world';
  const {save}=await crowdFixture('open');
  save.colony.resources.dirt=20;
  save.colony.resources.medicine=12;
  save.colony.colonists[0].disease=55;
  await enterWorld(play);
  await page.evaluate(file=>localStorage.setItem('homestead.colony.v2',JSON.stringify(file)),save);
  await reloadWorld(play);
  await play.waitFor(s=>s.colony?.resources.dirt===20 && s.colony.speed===0,{read});
  const check = async name=>{
    await page.evaluate(label=>{document.documentElement.dataset.forgeaxCaptureReady=label;},name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  const panel=page.locator('#panel-content');
  const icon=id=>panel.locator('[data-item="'+id+'"] img');
  await openGameMenu(play,'warehouse');
  assert.equal(await panel.locator('[data-item="medicine"]').count(),0);
  for(const id of ['components','dirt'])await play.step(id,async()=>{
    const img=icon(id);
    await img.evaluate(async el=>{await el.decode();el.scrollIntoView({block:'center'});});
    assert.ok(await img.evaluate(el=>el.naturalWidth>=32 && el.offsetWidth>0));
    if(id==='components'){
      const hash=await img.evaluate(async el=>{
        const bytes=await (await fetch(el.currentSrc)).arrayBuffer();
        return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
      });
      assert.equal(hash,createHash('sha256').update(readFileSync('assets/ui/material-icons/components.png')).digest('hex'));
    } else {
      assert.ok(await img.evaluate(el=>{
        const ctx=new OffscreenCanvas(32,32).getContext('2d');
        ctx.drawImage(el,0,0);
        const pixel=(x,y)=>ctx.getImageData(x,y,1,1).data;
        return el.naturalWidth===32 && [4,16,27].every(y=>pixel(16,y)[3]>220) &&
          pixel(16,7)[0]>pixel(9,17)[0] && pixel(9,17)[0]>pixel(23,17)[0];
      }));
    }
    await check('warehouse-'+id);
  });
  await page.locator('#panel-close').click();
  for(const menu of ['build','research','work'])await play.step(menu,async()=>{
    await openGameMenu(play,menu);
    assert.doesNotMatch(await panel.innerText(),/医护床|基础医学|医生|药品|治疗/);
    await check('no-medicine-'+menu);
    await page.locator('#panel-close').click();
  });
  await reloadWorld(play);
  await play.waitFor(s=>s.colony?.resources.dirt===20 && s.colony.resources.medicine===0 &&
    s.colony.colonists.every(c=>c.disease===0) && !s.colony.jobs.some(j=>j.type==='doctor'),{read});
  await openGameMenu(play,'production');
  const component=page.getByTestId('recipe-components');
  await component.evaluate(el=>el.scrollIntoView({block:'center'}));
  await component.locator('img').evaluate(el=>el.decode());
  await check('components-recipe-reloaded');
}
