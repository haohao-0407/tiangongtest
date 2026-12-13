import assert from 'node:assert/strict';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { crowdFixture } from './crowd-fixture.mjs';

const groups = {
  core:'campfirePlaza', structure:'wall woodWall brickWall floor door stoneDoor autoDoor fence',
  furniture:'bed bedroll doubleBed table chair stool planter painting sculpture vase campfire torch floorLamp chandelier',
  production:'extractionStation loom workbench carpenterBench stoneCutter forgery fabricator tailorBench artBench sugarPress stove flourMill campStove pickleBarrel brewBarrel cheesePress',
  agriculture:'hydroponics sprinkler greenhouseWall scarecrow compostBin milker henNest shearingStand',
  facilities:'chest shelf cooler researchDesk advancedResearchDesk solar battery',
};
export default async function catalog(play) {
  const {page}=play, read='voxel.world';
  const button=id=>page.getByTestId(id);
  const cards=()=>page.locator('#panel-content .build-card').evaluateAll(nodes=>nodes.map(el=>el.dataset.testid.slice(6)).sort());
  const capture=async name=>{
    await page.evaluate(label=>{document.documentElement.dataset.forgeaxCaptureReady=label;},name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  const {save}=await crowdFixture('open');
  save.colony.research.completed=['electricity','refrigeration'];
  await enterWorld(play);
  await page.evaluate(data=>localStorage.setItem('homestead.colony.v2',JSON.stringify(data)),save);
  await reloadWorld(play);
  await play.waitFor(s=>s.colony?.research.completed.includes('refrigeration'),{read});
  await openGameMenu(play,'build');
  assert.deepEqual(await cards(),Object.values(groups).join(' ').split(' ').sort());
  assert.deepEqual(await page.locator('[data-testid^="build-category-"]').allTextContents(),
    ['全部','核心','结构','家居','生产','农牧','设施']);
  await capture('all-buildings');
  for(const [key,expected] of Object.entries(groups))await play.step(key,async()=>{
    const tab=button('build-category-'+key);
    await tab.click();
    assert.equal(await tab.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await cards(),expected.split(' ').sort());
    assert.ok(await page.locator('#panel-content').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await capture('catalog-'+key);
  });
  await openGameMenu(play,'research');
  await button('research-build-cooler').click();
  assert.deepEqual(await cards(),groups.facilities.split(' ').sort());
  await capture('research-to-facilities');
  await button('build-chest').click();
  await play.waitFor(s=>s.tool==='place-chest',{read});
  await capture('place-chest');
  await reloadWorld(play);
  await openGameMenu(play,'build');
  await button('build-category-core').click();
  assert.deepEqual(await cards(),['campfirePlaza']);
  await capture('core-reloaded');
}
