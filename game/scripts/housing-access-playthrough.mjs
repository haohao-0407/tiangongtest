import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { member, town } from './specialist-settlement.mjs';

const { BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
const { SPECIALISTS } = await tsImport('../assets/colony/specialist-catalog.ts', import.meta.url);
const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
const READ = 'voxel.world', SAVE_KEY = 'homestead.colony.v2';
const GUIDE_BED = 'bed-14-9', TAILOR_BED = 'bed-22-9';
const TAN_HALF_FOV = Math.tan(Math.PI / 8);

export async function createHousingAccessFixture() {
  const { sim, world } = await town();
  const colony = sim.serialize();
  colony.buildings = colony.buildings.filter(b => b.z <= 13);
  const guideDoor = colony.buildings.find(b => b.id === 'door-16-13');
  Object.assign(guideDoor, { id: 'autoDoor-16-13', kind: 'autoDoor', ...buildingDimensions('autoDoor') });
  delete guideDoor.doorOpen;
  colony.buildings.push({ id: 'housing-solar', kind: 'solar', x: 14, y: 5, z: 15, rotation: 0, ...buildingDimensions('solar'),
    complete: true, phase: 'completed', progress: 1, powered: false, comfort: 0, roomId: null, reserved: {} });
  colony.colonists[0].position = [20.5, 5, 14.5];
  colony.specialistMarket.progress.tailor = { sold: SPECIALISTS.tailor.unlockQuantity, arrivalDay: 1, bedId: null };
  const ridge = Array.from({ length: world.width }, (_, x) => [5, 6].map(y => ({ x, y, z: 18, block: BLOCK.Dirt }))).flat();
  const obstruction = [5, 6].map(y => ({ x: 24, y, z: 14, block: BLOCK.Dirt }));
  world.edit([...ridge, ...obstruction]);
  assert.equal(world.count(BLOCK.Road), 0);
  sim.load(colony);
  return { version: 2, voxel: world.serialize(), colony: sim.serialize() };
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function housingAccess(play) {
  const { page } = play;
  const { width, height } = page.viewportSize();
  const state = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 15_000 });
  const row = id => page.locator(`[data-tenant="${id}"]`);
  const flag = id => page.locator(`[data-home-flag="${id}"]`);
  const available = s => s.colony.specialistMarket.availableRooms.map(room => room.bedId);
  const capture = async name => assert.equal((await play.screenshot(name)).rendered, true);

  async function arrange(id) {
    if (!await row(id).isVisible()) await openGameMenu(play, 'residents');
    await row(id).click();
    await page.getByRole('button', { name: '安排入住', exact: true }).click();
    return wait(s => s.tool === `house:${id}` && s.camera.overhead);
  }

  async function pickRoom(x, z) {
    const { camera } = await state();
    const span = 2 * camera.distance * TAN_HALF_FOV;
    await play.mouse.click([.5 + (x + .5 - camera.target[0]) / (span * width / height),
      .5 + (z + .5 - camera.target[2]) / span]);
  }

  async function removeObstruction(y) {
    const { camera } = await state();
    const { project } = mapProjection(camera.eye, camera.target, width / height, TAN_HALF_FOV);
    const samples = [[.5, .5], [.75, .75], [.5, .75], [.75, .5]];
    for (const [dx, dz] of samples) {
      const point = project(24 + dx, y + 1.002, 14 + dz);
      await play.mouse.move(point);
      const { hoverCell, hoverBuildingId } = await play.advance(.1, { read: READ });
      if (hoverBuildingId || hoverCell?.[0] !== 24 || hoverCell[1] !== y || hoverCell[2] !== 14) continue;
      await play.mouse.click(point);
      return wait(s => s.lastEdit?.action === 'remove' && s.lastEdit.x === 24 && s.lastEdit.y === y && s.lastEdit.z === 14);
    }
    assert.fail(`未能用沙盒拆除工具选中门外方块 (24, ${y}, 14)`);
  }

  async function openTailorDoor() {
    await openGameMenu(play, 'plan');
    await page.getByTestId('tool-interact').click();
    await wait(s => s.tool === 'interact');
    const close = page.locator('#panel-close');
    if (await close.isVisible()) await close.click();
    const { camera } = await state();
    const { project } = mapProjection(camera.eye, camera.target, width / height, TAN_HALF_FOV);
    for (const y of [6.2, 6.7, 5.6]) {
      const point = project(24.5, y, 13.5);
      await play.mouse.move(point);
      if ((await play.advance(.1, { read: READ })).hoverBuildingId !== 'door-24-13') continue;
      await play.mouse.click(point);
      return wait(s => s.colony.buildings.find(b => b.id === 'door-24-13').doorOpen);
    }
    assert.fail('未能通过开关门工具选中裁缝住房的木门');
  }

  await enterWorld(play);
  await wait(s => s.colony?.colonists.length === 3);
  await page.evaluate(({ key, file }) => localStorage.setItem(key, JSON.stringify(file)),
    { key: SAVE_KEY, file: await createHousingAccessFixture() });
  await reloadWorld(play);
  await wait(s => s.colony?.buildings.some(b => b.id === 'door-24-13') && member(s.colony, 'tailor')?.status === 'arrived');

  await play.step('无道路且通电自动门关闭时向导可入住', async () => {
    const preview = await arrange('guide');
    assert.ok(!preview.pcg.features.some(feature => feature.kind === 'road'));
    assert.deepEqual(available(preview), [GUIDE_BED]);
    const door = preview.colony.buildings.find(b => b.id === 'autoDoor-16-13');
    assert.equal(door.powered, true);
    assert.equal(door.doorOpen, false);
    assert.ok(preview.colony.guideHousing.position[2] > 18, '向导和住房由远处的高地隔开');
    await pickRoom(16, 11);
    await wait(s => s.tool === 'inspect' && s.colony.guideHousing.bedId === GUIDE_BED);
    await flag('guide').waitFor();
    await capture('01-guide-housed-without-road');
  });

  await play.step('门外地形堵塞时拒绝专才入住', async () => {
    const preview = await arrange('tailor');
    assert.deepEqual(available(preview), []);
    await pickRoom(24, 11);
    const denied = await wait(s => s.tool === 'house:tailor' && /^房间需要.*门内外须畅通/.test(s.status));
    assert.equal(member(denied.colony, 'tailor').housing.bedId, null);
    assert.equal(denied.colony.specialistMarket.flags.tailor, undefined);
    await capture('02-tailor-denied-at-blocked-door');
    await play.keyboard.press('Escape');
    await wait(s => s.tool === 'inspect');
  });

  await play.step('暂停中拆除挡物并打开木门后专才可首次入住', async () => {
    await openGameMenu(play, 'sandbox');
    await page.getByTestId('sandbox-remove').click();
    await wait(s => s.tool === 'sandbox:remove' && s.colony.speed === 0);
    await page.locator('#panel-close').click();
    await removeObstruction(6);
    await removeObstruction(5);
    await wait(s => available(s).includes(TAILOR_BED));
    await openTailorDoor();
    const preview = await arrange('tailor');
    const room = preview.colony.specialistMarket.availableRooms.find(r => r.bedId === TAILOR_BED);
    assert.equal(room.roomId, null);
    assert.ok(room.cells.some(([x, z]) => x === 24 && z === 11));
    await pickRoom(24, 11);
    await wait(s => s.tool === 'inspect' && member(s.colony, 'tailor').housing.bedId === TAILOR_BED);
    await flag('tailor').waitFor();
    await capture('03-tailor-housed-after-clearing-door');
  });

  return play.step('保存并重载后住户与住房标旗保留', async () => {
    const before = await state();
    const flags = before.colony.specialistMarket.flags;
    await play.keyboard.press('Escape');
    await page.locator('#pause-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.waitForFunction(key => !!JSON.parse(localStorage.getItem(`${key}.manual`) || 'null')?.colony.housingFlags?.tailor, SAVE_KEY);
    await reloadWorld(play);
    const restored = await wait(s => s.colony.guideHousing.bedId === GUIDE_BED && member(s.colony, 'tailor').housing.bedId === TAILOR_BED);
    assert.deepEqual(restored.colony.specialistMarket.flags, flags);
    assert.ok(!restored.pcg.features.some(feature => feature.kind === 'road'));
    assert.equal(restored.colony.buildings.find(b => b.id === 'door-24-13').doorOpen, true);
    await openGameMenu(play, 'residents');
    assert.match(await row('guide').innerText(), /已入住/);
    assert.match(await row('tailor').innerText(), /已入住/);
    await capture('04-housing-restored-after-reload');
    return { guide: GUIDE_BED, tailor: TAILOR_BED, flags };
  });
}
