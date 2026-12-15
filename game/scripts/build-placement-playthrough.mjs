import { settlement } from './campfire-finale-playthrough.mjs';
import { enterWorld, reloadWorld, openGameMenu, clickGameControl } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';
import assert from 'node:assert/strict';

export default async function buildPlacement(play) {
  await enterWorld(play);
  const read = 'voxel.world';
  const { page } = play;
  const workspace = page.locator('#workspace');
  const content = page.locator('#panel-content');
  const control = id => page.locator(`[data-testid="${id}"]`);
  const wait = predicate => play.waitFor(predicate, { read });
  const advance = () => play.advance(.15, { read, stepSeconds: .05 });
  const capture = async name => assert.ok((await play.screenshot(name)).rendered);
  const select = async kind => {
    await clickGameControl(play, `build-${kind}`);
    await workspace.waitFor({ state: 'hidden' });
    await wait(s => s.tool === (kind === 'chest' ? 'place-chest' : `build:${kind}`));
  };
  const returned = async () => {
    await workspace.waitFor({ state: 'visible' });
    assert.equal(await workspace.getAttribute('data-panel'), 'build');
    await wait(s => s.tool === 'inspect');
    assert.equal(await page.locator('#pause-menu').isVisible(), false);
  };
  const findGround = async () => {
    for (const y of [.46, .42, .5, .38, .54, .58, .62]) {
      for (const x of [.5, .46, .54, .42, .58, .38, .62]) {
        await play.mouse.move([x, y]);
        const state = await advance();
        const cell = state.hoverCell;
        if (!cell || state.hoverBuildingId || state.hoverTreeId) continue;
        const [cx, height, cz] = cell;
        if (height !== 6 || state.colony.colonists.some(c=>Math.floor(c.position[0])===cx && Math.floor(c.position[2])===cz)) continue;
        if (state.colony.buildings.some(b => cx >= b.x && cx < b.x + b.w && cz >= b.z && cz < b.z + b.d)) continue;
        if (state.colony.zones.some(z => cx >= z.x && cx < z.x + z.w && cz >= z.z && cz < z.z + z.d)) continue;
        return [x, y];
      }
    }
    assert.fail('Expected a free ground tile under the cursor');
  };

  await wait(s => s.colony?.colonists.length > 0);
  const initial=settlement();
  initial.colony.resources.wood=24;
  initial.colony.zones=[{id:'materials',kind:'stockpile',x:6,y:6,z:10,w:3,d:3,crop:'cabbage'}];
  initial.colony.warehouseStacks=[{x:6,z:10,slot:0,resource:'wood',count:24}];
  await page.evaluate(f=>localStorage.setItem('homestead.colony.v2',JSON.stringify(f)),initial);
  await reloadWorld(play);
  await wait(s=>s.seed==='plaza-acceptance' && s.colony.resources.wood===24);
  await openGameMenu(play, 'sandbox');
  await returnToMap(play);
  await wait(s => s.tool === 'inspect' && s.colony.speed === 0);
  await control('menu-build').click();
  await play.step('catalog-starts-with-categories-and-explains-locked-cards', async () => {
    assert.equal(await content.locator(':scope > :first-child').getAttribute('class'), 'panel-tabs');
    assert.equal(await content.locator('.selected-build,.building-controls,.foundation-controls,.building-tool-actions').count(), 0);
    await capture('building-catalog-without-confirmation');
    const locked = control('build-solar');
    await locked.scrollIntoViewIfNeeded();
    assert.ok(await locked.isDisabled());
    assert.match(await locked.innerText(), /太阳能板.*需研究/s);
    const box = await locked.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    assert.equal((await play.state(read)).tool, 'inspect');
    assert.ok(await workspace.isVisible());
    await capture('building-catalog-research-lock');
  });
  await play.step('hide-build-menu-while-previewing-and-rotate', async () => {
    await select('floor');
    const terrain = await findGround();
    await page.keyboard.press('KeyR');
    await play.mouse.move(terrain);
    await wait(s => s.buildRotation === 1 && s.placementPreview);
    await capture('build-preview-with-menu-hidden');
  });

  await play.step('ordinary-click-keeps-placement', async () => {
    const first = await findGround(), before = await play.state(read);
    await play.mouse.click(first);
    const firstPlaced = await wait(s => s.colony.buildings.length === before.colony.buildings.length + 1);
    assert.equal(firstPlaced.tool, 'build:floor');
    assert.equal(await workspace.isVisible(), false);
    const firstBuilding = (await play.state(read)).colony.buildings.at(-1);
    await play.mouse.click(first);
    const rejected = await wait(s => s.status.includes('已有建筑或蓝图'));
    assert.equal(rejected.colony.buildings.at(-1).id, firstBuilding.id);
    assert.equal(rejected.tool, 'build:floor');
    assert.equal(await workspace.isVisible(), false);
    await capture('ordinary-click-keeps-placing');
    const second = await findGround();
    await play.mouse.click(second);
    const placed = await wait(s => s.colony.buildings.length === before.colony.buildings.length + 2);
    assert.equal(placed.colony.buildings.at(-1).rotation, firstBuilding.rotation);
    assert.equal(placed.tool,'build:floor');
    assert.equal(await workspace.isVisible(),false);
    await capture('two-plain-clicks-keep-building');
    await page.keyboard.press('Escape');
    await returned();
  });

  await play.step('escape-and-right-click-restore-the-build-menu', async () => {
    await control('build-chest').scrollIntoViewIfNeeded();
    const scrollTop = await content.evaluate(el => el.scrollTop);
    assert.ok(scrollTop > 0);
    await select('chest');
    await page.keyboard.press('Escape');
    await returned();
    assert.equal(await content.evaluate(el => el.scrollTop), scrollTop);
    await capture('escape-restores-menu-scroll');
    await select('floor');
    await play.mouse.click([.5, .48], { button: 'right' });
    await returned();
    await wait(s => s.status === '已取消摆放');
    await capture('right-click-restores-build-menu');
  });

  await play.step('wooden-chest-places-immediately', async () => {
    const before = await play.state(read);
    await select('chest');
    await play.mouse.click(await findGround());
    const placed = await wait(s => s.colony.chests.length === before.colony.chests.length + 1);
    assert.ok(placed.colony.buildings.at(-1).complete);
    assert.equal(placed.tool,'place-chest');
    await play.mouse.click([.5,.48], {button:'right'});
    await returned();
    await capture('wooden-chest-placed');
  });

  await page.locator('#panel-close').click();
  await page.evaluate(f=>localStorage.setItem('homestead.colony.v2',JSON.stringify(f)),settlement());
  await reloadWorld(play);
  await wait(s=>s.seed==='plaza-acceptance' && s.colony.buildings.length===0);
  await play.step('core-returns-after-one-placement',async()=>{
    await control('menu-build').click();
    await select('campfirePlaza');
    await play.mouse.move([.5,.5]); await advance();
    await play.mouse.click([.5,.5]);
    await wait(s=>s.colony.buildings.some(b=>b.kind==='campfirePlaza'));
    await returned();
    await capture('core-returns');
  });
  await play.step('stockpile-closes-all-menus',async()=>{
    await control('tab-plan').click();
    await control('tool-zone-stockpile').click();
    const s=await wait(s=>s.tool==='zone:stockpile' && s.camera.overhead);
    const {width,height}=page.viewportSize();
    const span=2*s.camera.distance*Math.tan(Math.PI/8);
    const point=(x,z)=>[.5+(x-s.camera.target[0])*height/(span*width),.5+(z-s.camera.target[2])/span];
    await play.mouse.drag(point(6.2,8.2),point(9.8,10.8),{button:'left'});
    await wait(s=>s.colony.zones.some(z=>z.kind==='stockpile') && s.tool==='inspect' && !s.planningGridVisible);
    assert.equal(await workspace.isVisible(),false);
    await capture('stockpile-closed');
  });
  await reloadWorld(play);
  await wait(s => s.tool === 'inspect' && s.colony?.colonists.length > 0);
  await control('menu-build').click();
  await select('floor');
  await page.keyboard.press('Escape');
  await returned();
}
