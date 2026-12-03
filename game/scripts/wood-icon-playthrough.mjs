import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { enterWorld, reloadWorld } from './enter-world.mjs';
import { guideFixture } from './guide-shop-playthrough.mjs';
import { returnToMap } from './return-to-map.mjs';
import { selectResident } from './select-resident.mjs';

const read = 'voxel.world';
const manualKey = 'homestead.colony.v2.manual';
const materials = [
  { id: 'wood', name: '木材', stock: 12 },
  { id: 'plank', name: '木板', stock: 7 },
];

async function checkIcon(image, id, size) {
  await image.waitFor({ state: 'visible' });
  const actual = await image.evaluate(async img => {
    await img.decode();
    const bytes = await (await fetch(img.currentSrc)).arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const style = getComputedStyle(img);
    return { hash, width: Number.parseFloat(style.width), rendering: style.imageRendering };
  });
  const expected = readFileSync(new URL(`../assets/ui/material-icons/${id}.png`, import.meta.url));
  assert.deepEqual(actual, { hash: createHash('sha256').update(expected).digest('hex'), width: size, rendering: 'pixelated' }, id);
}

export default async function woodIconPlaythrough(play) {
  const { page } = play;
  const { file } = await guideFixture();
  const resident = file.colony.colonists[1];
  for (const [slot, { id, stock }] of materials.entries()) {
    file.colony.resources[id] = stock;
    resident.bag[slot] = { resource: id, count: 1 };
  }

  const wait = predicate => play.waitFor(predicate, { read, timeoutMs: 20000 });
  const hasWoodAndPlank = state => {
    const person = state.colony?.colonists.find(person => person.id === resident.id);
    return materials.every(({ id, stock }, slot) => state.colony?.resources[id] === stock && person?.bag[slot]?.resource === id);
  };
  const load = async () => {
    await page.locator('#load').evaluate(button => button.click());
    await page.getByRole('button', { name: '确认读取', exact: true }).click();
    await page.locator('#save-status').filter({ hasText: '家园已载入' }).waitFor({ state: 'attached' });
    await wait(hasWoodAndPlank);
  };
  const capture = async name => assert.ok((await play.screenshot(name)).rendered, name);
  const checkWarehouse = async () => {
    await page.getByTestId('menu-warehouse').click();
    await page.locator('.wh-cat-trigger').click();
    await page.locator('[data-cat="block"]').click();
    await page.locator('.wh-cat-trigger').scrollIntoViewIfNeeded();
    for (const { id, name, stock } of materials) {
      const cell = page.locator(`.wh-cell[data-item="${id}"]`);
      await checkIcon(cell.locator('img.wh-icon'), id, 32);
      assert.equal(await cell.locator('.wh-label').innerText(), name);
      assert.equal(await cell.locator('.wh-count').innerText(), String(stock));
    }
  };

  await enterWorld(play);
  await page.evaluate(({ key, save }) => localStorage.setItem(key, JSON.stringify(save)), { key: manualKey, save: file });
  await load();
  await play.step('仓库区分木材与木板', async () => {
    await checkWarehouse();
    await capture('warehouse-wood-and-plank');
    await returnToMap(play);
  });
  await play.step('角色快捷栏区分木材与木板', async () => {
    await selectResident(play, resident.id);
    await page.getByTestId('profile-possess').click();
    await wait(state => state.camera.mode === 'character' && state.camera.followId === resident.id);
    await play.advance(.6, { read });
    for (const { id } of materials) {
      await checkIcon(page.locator(`.hotbar-slot[data-item="${id}"] img`), id, 25);
    }
    await capture('hotbar-wood-and-plank');
  });
  await play.step('手动存档后刷新并读回木材与木板', async () => {
    await page.evaluate(key => localStorage.removeItem(key), manualKey);
    await page.locator('#save').evaluate(button => button.click());
    await page.waitForFunction(({ key, items }) => {
      const resources = JSON.parse(localStorage.getItem(key))?.colony?.resources;
      return items.every(({ id, stock }) => resources?.[id] === stock);
    }, { key: manualKey, items: materials });
    await reloadWorld(play);
    await load();
    await checkWarehouse();
    await capture('reloaded-wood-and-plank');
  });
}
