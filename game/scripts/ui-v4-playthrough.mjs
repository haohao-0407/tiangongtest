import { enterWorld } from './enter-world.mjs';
import assert from 'node:assert/strict';

// Run in the ForgeaX owner: project play scripts/ui-v4-playthrough.mjs --require-ui --json
export default async function checkUiV4(play) {
  await enterWorld(play);
  const page = play.page;
  const rail = page.locator('.tool-rail');
  const panel = page.locator('#workspace');
  const click = id => page.getByTestId(id).click();
  const menu = async (name, target = name) => {
    await click('menu-' + name);
    assert.equal(await panel.getAttribute('data-panel'), target);
  };
  await rail.locator('button').first().waitFor();
  assert.deepEqual(await rail.locator('button').allTextContents(), ['建造', '物品', '人物', '日程', '设置']);
  await rail.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
  await play.screenshot('v4-five-entries');

  await menu('build');
  for (const key of ['plan', 'production', 'research']) {
    await click('tab-' + key);
    assert.equal(await panel.getAttribute('data-panel'), key);
  }
  await page.locator('#panel-back').click();
  await click('build-category-structure');
  await click('build-woodWall');
  await page.getByTestId('enter-building-placement').waitFor();
  await play.screenshot('v4-building-selection');
  await page.locator('#panel-close').click();

  await menu('warehouse');
  await page.locator('.wh-cell[data-item="wood"]').click();
  await panel.getByText(/木材 · 仓库/).waitFor();
  assert.equal(await panel.getByText('贸易', { exact: true }).count(), 0);
  await page.locator('#panel-close').click();

  await menu('follower');
  await click('tab-residents');
  assert.equal(await panel.getAttribute('data-panel'), 'residents');
  await click('tab-follower');
  await panel.getByRole('button', { name: '档案' }).first().click();
  await page.locator('#inspector').waitFor();
  await click('profile-work');
  assert.equal(await panel.getAttribute('data-panel'), 'work');
  await panel.locator('.priority').first().click();
  await page.getByRole('dialog').waitFor();
  await play.screenshot('v4-priority-choices');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog').isVisible(), false);
  assert.equal(await panel.getAttribute('data-panel'), 'work');
  await page.locator('#panel-close').click();

  await menu('logs');
  await panel.getByRole('heading', { name: '待办' }).waitFor();
  await click('tab-calendar');
  assert.equal(await panel.getAttribute('data-panel'), 'calendar');
  await panel.locator('.market-week').waitFor();
  await page.locator('#main-settings').click();
  await page.locator('#options-world').click();
  await page.locator('#settings').waitFor();
  await page.locator('#settings-close').click();
  await page.locator('#options-back').click();
  await page.locator('#pause-resume').click();
  assert.equal(await page.locator('#pause-menu').isVisible(), false);
}
