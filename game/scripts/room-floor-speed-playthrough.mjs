import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture } from './crowd-fixture.mjs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';

async function furnishFixture() {
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const { sim, save } = await crowdFixture('open');
  const add = (kind, x, z, id = `${kind}-${x}-${z}`) => save.colony.buildings.push({
    id, kind, x, y:5, z, ...buildingDimensions(kind), rotation:0, complete:true, phase:'completed',
    ...(kind === 'door' ? { doorOpen:false } : {}),
    progress:1, reserved:{}, powered:false, comfort:0, roomId:null,
  });
  for (const [left,right] of [[13,19],[21,27]]) {
    for (let z=18; z<=23; z++) for (let x=left; x<=right; x++) {
      if (x!==left && x!==right && z!==18 && z!==23) continue;
      if (x===24 && z===23) continue;
      add(x===16 && z===23 ? 'door' : 'wall',x,z);
    }
  }
  add('floor',14,19,'existing-floor');
  add('bed',15,19,'existing-bed');
  save.colony.colonists[0].position = [21.5,5,24.5];
  save.colony.colonists[1].position = [20.5,5,20.5];
  save.colony.colonists[2].position = [18.5,5,24.5];
  save.colony.colonists[0].priorities.construct = 1;
  sim.load(save.colony);
  assert.equal(sim.roomFloor.cells.length,20);
  return save;
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function roomFloorSpeed(play) {
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const { page } = play;
  const save = await furnishFixture();
  const wait = predicate => play.waitFor(predicate,{ read:READ, timeoutMs:15000 });
  const advance = seconds => play.advance(seconds,{ read:READ, stepSeconds:.08 });
  const button = id => page.getByTestId(id);
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; },name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  const tile = (state,x,z) => state.roomFloor.tiles.some(([tx,ty,tz]) => tx===x && ty===5 && tz===z);
  const buildAt = (state,kind,x,z) => state.colony.buildings.find(b => b.kind===kind && b.x===x && b.z===z);
  async function aim(x,z) {
    const { camera } = await play.state(READ);
    const { width,height } = page.viewportSize();
    const point = mapProjection(camera.eye,camera.target,width/height,Math.tan(Math.PI/8)).project(x+.5,5,z+.5);
    await play.mouse.move(point);
    await wait(state => state.hoverCell?.[0]===x && state.hoverCell?.[2]===z);
    return point;
  }
  async function place(kind,category,x,z) {
    await openGameMenu(play,'build');
    await button(`build-category-${category}`).click();
    await button(`build-${kind}`).click();
    await wait(state => state.tool===`build:${kind}`);
    await play.mouse.click(await aim(x,z));
    return wait(state => buildAt(state,kind,x,z));
  }
  await enterWorld(play);
  await page.evaluate(([key, data]) => localStorage.setItem(key,JSON.stringify(data)),[SAVE,save]);
  await reloadWorld(play);
  await wait(state => state.roomFloor.tiles.length===19 && state.colony.speed===0);
  await play.mouse.move([.57,.46]);
  for (let i=0; i<4; i++) { await page.mouse.wheel(0,-240); await advance(.13); }
  await advance(.3);

  await play.step('the completed room has a visual floor while a wall is unfinished',async () => {
    const before = await play.state(READ);
    assert.ok(tile(before,15,19), 'bed has floor underneath');
    assert.equal(tile(before,14,19),false, 'the paid wooden floor remains visible');
    assert.ok(!tile(before,24,21), 'open enclosure retains its terrain');
    const planned = await place('wall','structure',24,23);
    assert.equal(buildAt(planned,'wall',24,23).complete,false);
    assert.equal(planned.roomFloor.tiles.length,19);
    assert.equal(planned.revision,before.revision,'decorations and plans do not edit voxels');
    await returnToMap(play);
    await capture('room-floors-before-construction');
  });

  await play.step('click and number keys select the speeds shown beside the calendar',async () => {
    const controls = page.locator('#clock-speed');
    await controls.waitFor({ state:'visible' });
    await button('speed-6').click();
    await wait(state => state.colony.speed===6);
    await capture('calendar-speed-shortcuts');
    for (const [key,speed] of [[1,1],[2,3],[3,6]]) {
      await play.mouse.move([.56,.53]);
      await page.keyboard.press(`Digit${key}`);
      await wait(state => state.colony.speed===speed);
      assert.equal(await button(`speed-${speed}`).getAttribute('aria-pressed'),'true');
      assert.equal(await button(`speed-${speed}`).getAttribute('aria-keyshortcuts'),String(key));
    }
    await page.locator('#date').click();
    await page.locator('#workspace[data-panel="calendar"]').waitFor({state:'visible'});
    await page.locator('#panel-close').click();
  });

  await play.step('when the final wall is built the floor appears and furniture can be placed',async () => {
    let state = await play.state(READ);
    for (let i=0; i<7 && !tile(state,24,21); i++) state = await advance(3);
    assert.ok(buildAt(state,'wall',24,23)?.complete,state.status);
    assert.equal(state.roomFloor.tiles.length,39);
    await place('chair','furniture',17,21);
    await returnToMap(play);
    await capture('wood-floors-with-furniture');
  });

  await play.step('reading the save reconstructs the room floor independently of furniture',async () => {
    await page.locator('#main-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.locator('#save-status').filter({ hasText:'手动存档已保存到本机' }).waitFor({ state:'visible' });
    await reloadWorld(play);
    const state = await wait(s => s.roomFloor.tiles.length===39 && buildAt(s,'chair',17,21));
    assert.equal(state.colony.buildings.filter(b => b.kind==='floor').length,1);
    await capture('wood-floors-after-reload');
  });
}
