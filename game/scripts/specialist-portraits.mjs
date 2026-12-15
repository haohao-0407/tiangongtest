import assert from 'node:assert/strict';
import {tsImport} from 'tsx/esm/api';
import {merchantConversationFixture} from './merchant-conversation-playthrough.mjs';
import {reloadWorld} from './enter-world.mjs';
const {mapProjection}=await tsImport('../assets/voxel/zone-selection.ts',import.meta.url);
const {SPECIALISTS}=await tsImport('../assets/colony/specialist-catalog.ts',import.meta.url);
export default async function run(play){
 const {page}=play, read='voxel.world';
 for(const [id,outfit,product] of [['chef',19,'tomato'],['tailor',20,'wool'],['blacksmith',21,'steel']]){
  const file=await merchantConversationFixture(), market=file.colony.specialistMarket;
  if(id!=='tailor'){
   market.progress[id]={...market.progress.tailor,sold:SPECIALISTS[id].unlockQuantity};
   market.walks[id]=market.walks.tailor;
   delete market.walks.tailor;
   market.progress.tailor={sold:0,arrivalDay:null,bedId:null};
  }
  await page.evaluate(f=>localStorage.setItem('homestead.colony.v2',JSON.stringify(f)),file);
  await reloadWorld(play);
  const s=await play.waitFor(s=>s.camera.mode==='god' && s.characters.merchants.some(m=>m.id===id && m.outfit===outfit),{read,timeoutMs:20000});
  const actor=s.characters.merchants.find(m=>m.id===id);
  assert.equal(actor.joints,22);assert.equal(actor.meshes,1);
  const [x,y,z]=actor.position,{width,height}=page.viewportSize();
  const point=mapProjection(s.camera.eye,s.camera.target,width/height,Math.tan(Math.PI/8)).project(x,y+1.3,z);
  await play.screenshot(id+'-model');
  await play.mouse.click(point,{button:'right'});
  const panel=page.locator('#workspace[data-panel="guide"]');
  await panel.waitFor({state:'visible',timeout:5000});
  const img=panel.locator('.guide-portrait');
  await img.evaluate(i=>i.decode());assert.equal(await img.getAttribute('alt'),SPECIALISTS[id].name);
  await panel.getByTestId('guide-choose-room').click();
  await panel.getByTestId('guide-assign-'+s.colony.specialistMarket.availableRooms[0].bedId).click();
  await panel.locator('.guide-sku').first().waitFor({timeout:5000});
  assert.deepEqual(await panel.locator('.guide-sku').evaluateAll(ns=>ns.map(n=>n.dataset.testid)),SPECIALISTS[id].shelf.map(r=>'guide-buy-'+r.item));
  assert.match(await panel.innerText(),/1\.2/);
  await panel.getByTestId('guide-buy-'+SPECIALISTS[id].shelf[0].item).click();
  await play.screenshot(id+'-shop');
  await panel.getByTestId('guide-recycle-'+product).click({timeout:5000});
  await play.screenshot(id+'-premium');
  await panel.getByTestId('guide-confirm').click();
  await play.waitFor(s=>s.colony.jobs.some(j=>j.guideSale?.merchantId===id),{read,timeoutMs:5000});
 }
}
