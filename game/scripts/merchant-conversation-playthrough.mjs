import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { reloadWorld } from './enter-world.mjs';
import { town } from './specialist-settlement.mjs';

const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
const { CHEST_SLOTS } = await tsImport('../assets/colony/contracts.ts', import.meta.url);
const { SPECIALISTS } = await tsImport('../assets/colony/specialist-catalog.ts', import.meta.url);
const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);

const READ = 'voxel.world';
const SAVE_KEY = 'homestead.colony.v2';
const CHEST_ID = 'conversation-fixture-chest';

export async function merchantConversationFixture() {
  const { sim, world } = await town();
  const colony = sim.serialize();
  colony.buildings = colony.buildings.filter(building => building.x >= 22 && building.z >= 20);
  colony.buildings.push({
    id: CHEST_ID, kind: 'chest', x: 15, y: 5, z: 12, rotation: 0,
    ...buildingDimensions('chest'), complete: true, phase: 'completed', progress: 1,
    reserved: {}, powered: false, comfort: 0, roomId: null, storage: Array(CHEST_SLOTS).fill(null),
  });
  const positions = [[11.5, 5, 16.5], [9.5, 5, 18.5], [9.5, 5, 12.5]];
  colony.colonists.forEach((resident, i) => {
    resident.position = positions[i];
    resident.facing = -Math.PI / 2;
  });
  colony.specialistMarket.progress.tailor = {
    sold: SPECIALISTS.tailor.unlockQuantity, arrivalDay: 1, bedId: null,
  };
  colony.specialistMarket.walks.guide = { position: [13.5, 5, 16.5], path: [], retryAt: colony.time };
  colony.specialistMarket.walks.tailor = { position: [8.5, 5, 15.5], path: [], retryAt: colony.time };
  sim.load(colony);
  const initial = sim.snapshot();
  assert.equal(initial.guideHousing.status, 'camp');
  assert.equal(initial.specialistMarket.availableRooms.length, 1);
  assert.equal(initial.specialistMarket.merchants.find(merchant => merchant.id === 'tailor').status, 'arrived');
  return { version: 2, voxel: world.serialize(), colony: sim.serialize() };
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function merchantConversationPlaythrough(play) {
  const { page } = play;
  const panel = page.locator('#workspace[data-panel="guide"]');
  const inspector = page.locator('#inspector');
  const homeFlag = page.locator('[data-home-flag="guide"]');
  const hotbar = page.locator('#hotbar');
  const statusBar = page.locator('.bottom-area');
  const state = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 10_000 });
  const advance = (seconds = .2) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.equal((await play.screenshot(name)).rendered, true);
  };
  const desktop = page.viewportSize();
  const compactViewports = [{ width: 390, height: 540 }, { width: 844, height: 390 }];
  const resize = async viewport => {
    await page.setViewportSize(viewport);
    await advance(.1);
  };
  const chooseRoom = '[data-testid="guide-choose-room"]';
  const buySeed = '[data-testid="guide-buy-cabbageSeed"]';
  const confirmTrade = '[data-testid="guide-confirm"]';
  const checkPortrait = async (body, controls) => {
    const issues = await panel.evaluate(async (workspace, { body, controls }) => {
      const img = workspace.querySelector('.guide-portrait');
      await img.decode();
      const image = img.getBoundingClientRect();
      const figure = img.parentElement.getBoundingClientRect();
      const content = workspace.querySelector('#panel-content').getBoundingClientRect();
      const text = workspace.querySelector(body).getBoundingClientRect();
      const problems = [];
      if (image.right > text.left || image.height < 100 ||
        figure.top < content.top - 1 || figure.bottom > content.bottom + 1) {
        problems.push('portrait: ' + JSON.stringify({ image, figure, content }));
      }
      for (const selector of ['#panel-close', ...controls]) {
        const button = workspace.querySelector(selector);
        const rect = button.getBoundingClientRect();
        const limit = selector === '#panel-close' ? workspace.getBoundingClientRect() : content;
        const hit = workspace.getRootNode().elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        if (rect.left < limit.left - 1 || rect.right > limit.right + 1 ||
          rect.top < limit.top - 1 || rect.bottom > limit.bottom + 1 || !button.contains(hit)) {
          problems.push(selector + ': ' + JSON.stringify({ rect, limit }));
        }
      }
      return problems;
    }, { body, controls });
    assert.deepEqual(issues, [], 'The full guide portrait and the active controls must fit and remain usable');
  };
  const project = ({ camera }, x, y, z) => {
    assert.equal(camera.overhead, false);
    const { width, height } = page.viewportSize();
    const point = mapProjection(camera.eye, camera.target, width / height, Math.tan(Math.PI / 8)).project(x, y, z);
    assert.ok(point.every(n => n > 0 && n < 1), `Position outside canvas: ${point}`);
    return point;
  };
  const rightClick = (s, x, y, z) => play.mouse.click(project(s, x, y, z), { button: 'right' });
  const merchantPoint = (s, id) => {
    const actor = s.characters.merchants.find(merchant => merchant.id === id);
    assert.ok(actor?.position, `Expected a rendered ${id} actor`);
    const [x, y, z] = actor.position;
    return [x, y + 1.3, z];
  };
  const openMerchant = async (id, mode, title) => {
    const before = await state();
    assert.equal(before.camera.mode, mode);
    await rightClick(before, ...merchantPoint(before, id));
    await panel.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await panel.locator('#panel-title').innerText(), title);
    assert.equal((await state()).camera.mode, mode);
  };
  const closeMerchant = () => panel.locator('#panel-close').click();

  const file = await merchantConversationFixture();
  await page.evaluate(({ key, file }) => localStorage.setItem(key, JSON.stringify(file)), { key: SAVE_KEY, file });
  await reloadWorld(play);
  const initial = await wait(s => s.camera.mode === 'god' && s.tool === 'inspect' && s.colony.speed === 0
    && s.colony.buildings.some(building => building.id === CHEST_ID) && s.characters.merchants.some(merchant => merchant.id === 'tailor'));
  const resident = initial.colony.colonists[0];
  const bedId = initial.colony.specialistMarket.availableRooms[0].bedId;

  await play.step('god-right-click-guide', async () => {
    assert.equal((await state()).player, null);
    await openMerchant('guide', 'god', /向导 · 安排住所/);
    assert.ok(await panel.getByTestId('guide-choose-room').isVisible());
    await checkPortrait('.merchant-rooms', [chooseRoom]);
    await capture('god-guide-dialogue');
    for (const viewport of compactViewports) {
      await resize(viewport);
      await checkPortrait('.merchant-rooms', [chooseRoom]);
      await capture(`guide-dialogue-${viewport.width}x${viewport.height}`);
    }
    await panel.getByTestId('guide-choose-room').click();
    await checkPortrait('.merchant-rooms', [`[data-testid="guide-assign-${bedId}"]`]);
    await panel.getByTestId('guide-assign-' + bedId).click();
    await wait(s => s.colony.guideHousing.bedId === bedId && s.colony.guideHousing.status === 'housed');
    await resize(desktop);
    await panel.getByTestId('guide-buy-cabbageSeed').waitFor({ state: 'visible' });
    assert.equal(await statusBar.isVisible(), false);
    assert.equal(await hotbar.isVisible(), false);
    assert.equal(await homeFlag.isVisible(), false);
    assert.ok(await page.locator('.tool-rail').isVisible());
    await capture('god-guide-session-action');
    await panel.getByTestId('guide-buy-cabbageSeed').click();
    await checkPortrait('.guide-store', [buySeed, confirmTrade]);
    await capture(`guide-trade-${desktop.width}x${desktop.height}`);
    for (const viewport of compactViewports) {
      await resize(viewport);
      await checkPortrait('.guide-store', [buySeed, confirmTrade]);
      await capture(`guide-trade-${viewport.width}x${viewport.height}`);
    }
    await panel.getByTestId('guide-confirm').click();
    await wait(s => s.colony.jobs.some(j => j.guideSale?.item === 'cabbageSeed' && j.guideSale.side === 'buy'));
    await resize(desktop);
    await closeMerchant();
    await statusBar.waitFor({ state: 'visible' });
    await homeFlag.waitFor({ state: 'visible' });
  });

  await play.step('god-right-click-arrived-specialist', async () => {
    await openMerchant('tailor', 'god', new RegExp(SPECIALISTS.tailor.name));
    assert.ok(await panel.getByTestId('guide-choose-room').isVisible());
    await capture('god-tailor-dialogue');
    await closeMerchant();
  });

  await play.step('god-right-click-ground-and-facility', async () => {
    await rightClick(await state(), 8.5, 5, 10.5);
    await wait(s => s.status === '草地' && !s.contextPoint);
    assert.equal(await panel.isVisible(), false);
    await capture('god-ground-inspected');
    await rightClick(await state(), 15.5, 5.45, 12.5);
    await wait(s => s.selectedBuildingId === CHEST_ID);
    await inspector.getByTestId('building-inspector').waitFor({ state: 'visible' });
    assert.equal(await panel.isVisible(), false);
    await capture('god-facility-inspected');
    await inspector.locator('#inspector-close').click();
  });

  await play.step('god-right-click-resident-and-possess', async () => {
    const [x, y, z] = resident.position;
    await rightClick(await state(), x, y + .8, z);
    await wait(s => s.colony.selectedColonistId === resident.id && s.contextPoint);
    await inspector.waitFor({ state: 'visible' });
    assert.equal(await panel.isVisible(), false);
    await capture('god-resident-inspected');
    await play.keyboard.press('KeyR');
    await wait(s => s.camera.mode === 'character' && s.camera.followId === resident.id);
    await inspector.waitFor({ state: 'hidden' });
    await openMerchant('guide', 'character', /向导商店/);
    await panel.getByTestId('guide-buy-cabbageSeed').waitFor({ state: 'visible' });
    assert.ok(await hotbar.isVisible());
    await capture('possessed-guide-dialogue');
    await page.keyboard.down('KeyW');
    try { await advance(1); } finally { await page.keyboard.up('KeyW'); }
    await panel.waitFor({ state: 'hidden', timeout: 5000 });
    const { player, colony } = await state();
    const [gx, gy, gz] = colony.guideHousing.position;
    assert.ok(Math.hypot(player.x - gx, player.y - gy, player.z - gz) > 3);
    await capture('possessed-dialogue-closed-out-of-range');
  });

  await play.step('god-right-click-after-reload', async () => {
    await page.waitForFunction(({ key, bedId }) => JSON.parse(localStorage.getItem(key) ?? 'null')?.colony.guideBedId === bedId,
      { key: SAVE_KEY, bedId });
    await reloadWorld(play);
    await wait(s => s.camera.mode === 'god' && s.tool === 'inspect' && s.colony.guideHousing.bedId === bedId
      && s.characters.merchants.some(merchant => merchant.id === 'guide'));
    await openMerchant('guide', 'god', /向导商店/);
    await checkPortrait('.guide-store', [buySeed]);
    await capture('god-guide-dialogue-after-reload');
  });
}
