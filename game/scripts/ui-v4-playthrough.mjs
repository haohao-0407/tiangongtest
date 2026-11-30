import { enterWorld, reloadWorld } from './enter-world.mjs';
import assert from 'node:assert/strict';

// Run in the ForgeaX owner: project play scripts/ui-v4-playthrough.mjs --require-ui --json
export default async function checkUiV4(play) {
  await enterWorld(play);
  const page = play.page;
  // The speed controls are hidden in this HUD skin. Set up the paused fixture via
  // the existing playthrough hook; every UI action under test below uses real input.
  await page.evaluate(() => window.__wbSend('colony', { command: { action: 'speed', value: 0 } }));
  await page.locator('#weather').filter({ hasText: /已暂停/ }).waitFor({ state: 'attached' });
  const rail = page.locator('.tool-rail');
  const panel = page.locator('#workspace');
  const reduce = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const hasMotion = (locator, id) => locator.evaluate((el, name) => el.getAnimations().some(a => a.id === name), id);
  const clipEdge = () => page.locator('#panel-content').evaluate(el => {
    const first = el.getAnimations().find(a => a.id === 'ui-page-turn')?.effect.getKeyframes()[0].clipPath;
    return first ? first.slice(6, -1).split(/\s+/).indexOf('16%') : null;
  });
  const grove = id => page.locator(`[data-grove-fx="FX-${id}"]`);
  const checkGrove = async (id, parent = page) => {
    const effect = parent.locator(`[data-grove-fx="FX-${id}"]`);
    if (!reduce) await effect.waitFor({ state: 'attached', timeout: 1500 });
    assert.equal(await effect.count(), reduce ? 0 : 1, `FX-${id} presence`);
    if (!reduce) assert.deepEqual(await effect.evaluate(el => [el.getAttribute('aria-hidden'), getComputedStyle(el).pointerEvents]), ['true', 'none']);
  };
  const captureFx = async (name, animationId, time) => {
    const shell = page.locator('.shell');
    const seek = (args) => shell.evaluate((el, { id, time }) => {
      for (const animation of el.getAnimations({ subtree: true })) {
        if (animation.id !== id) continue;
        if (time === null) animation.play();
        else { animation.pause(); animation.currentTime = time; }
      }
    }, args);
    if (!reduce) await seek({ id: animationId, time });
    try { await play.screenshot(name); }
    finally { if (!reduce) await seek({ id: animationId, time: null }); }
  };
  const click = id => page.getByTestId(id).click();
  const menu = async (name, target = name) => {
    await click('menu-' + name);
    assert.equal(await panel.getAttribute('data-panel'), target);
  };
  await rail.locator('button').first().waitFor();
  assert.deepEqual(await rail.locator('button').allTextContents(), ['建造', '物品', '人物', '日程', '设置']);
  await rail.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
  assert.deepEqual(await rail.locator('.rail-brown').evaluateAll(icons => icons.map(icon => getComputedStyle(icon).filter)), Array(5).fill('brightness(0)'));
  await play.screenshot('v4-five-entries');

  await menu('build');
  await checkGrove('01');
  assert.equal(await page.locator('.rail-motion[data-fill="green"]').count(), reduce ? 0 : 1);
  if (!reduce) assert.equal(await page.locator('.rail-motion').evaluate(el => {
    const root = el.getRootNode();
    return Number(getComputedStyle(el).zIndex) < Number(getComputedStyle(root.getElementById('pause-menu')).zIndex);
  }), true);
  assert.equal(await hasMotion(panel, 'ui-sheet-unfurl'), !reduce);
  assert.equal(await page.locator('[data-ui-fx="panel"] .ui-fx-sheen').count(), reduce ? 0 : 1);
  await page.getByTestId('menu-build').locator('.rail-green').waitFor();
  for (const key of ['plan', 'production', 'research']) {
    await click('tab-' + key);
    assert.equal(await panel.getAttribute('data-panel'), key);
    assert.equal(await clipEdge(), reduce ? null : 1, 'FX-02 forward');
  }
  await checkGrove('01');
  await captureFx('fx-01-tab-trail', 'FX-01', 125);
  await page.locator('#panel-back').click();
  assert.equal(await clipEdge(), reduce ? null : 3, 'FX-02 backward');
  await captureFx('fx-02-directional-page', 'ui-page-turn', 35);
  await click('tab-plan');
  await click('menu-build');
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await page.getByTestId('menu-build').getAttribute('aria-expanded'), 'false');
  assert.equal(await page.locator('.rail-motion[data-fill="black"]').count(), reduce ? 0 : 1);
  assert.equal(await page.locator('[data-ui-fx="panel"]').count(), 0);
  assert.equal(await page.locator('.grove-fx').count(), 0);
  await page.getByTestId('menu-build').dblclick({ delay: 80 });
  assert.equal(await panel.isHidden(), true);
  await menu('build');
  await click('build-category-structure');
  const wall = page.getByTestId('build-woodWall');
  if (!reduce && await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await wall.hover();
    assert.equal(await wall.evaluate(el => getComputedStyle(el).backgroundImage.includes('radial-gradient')), true);
    assert.equal(await wall.evaluate(el => getComputedStyle(el, '::after').animationName), 'grove-card-edge');
    await play.screenshot('fx-03-card-edge');
  }
  await click('build-woodWall');
  await checkGrove('04', panel.locator('.selected-build'));
  await page.getByTestId('enter-building-placement').waitFor();
  await captureFx('fx-04-building-selection', 'FX-04', 160);
  await page.locator('#panel-close').click();

  await menu('warehouse');
  await page.locator('.wh-cat-trigger').click();
  await page.locator('.wh-cat-menu:not([hidden])').waitFor();
  assert.equal(await page.locator('.wh-cat-menu').evaluate(el => el.getAnimations().some(a => 'animationName' in a && a.animationName.includes('grove-menu-in'))), !reduce);
  await page.locator('.wh-cat-trigger').click();
  const wood = panel.locator('.wh-cell[data-item="wood"]');
  const itemMenu = page.locator('#item-menu');
  await wood.click({ button: 'right' });
  await itemMenu.getByText('木材', { exact: true }).waitFor();
  await checkGrove('05', wood);
  assert.equal(await panel.getByText('贸易', { exact: true }).count(), 0);
  await captureFx('fx-05-warehouse-selection', 'FX-05', 90);
  await grove('05').waitFor({ state: 'detached' });
  await wood.click();
  await itemMenu.waitFor({ state: 'hidden' });
  assert.equal(await grove('05').count(), 0, 'left click dismisses the menu without replaying the light');
  await page.locator('#panel-close').click();

  await menu('follower');
  await click('tab-residents');
  assert.equal(await panel.getAttribute('data-panel'), 'residents');
  await click('tab-follower');
  await panel.getByRole('button', { name: '档案' }).first().click();
  await page.locator('#inspector').waitFor();
  await checkGrove('06', page.locator('#inspector .profile-nameplate'));
  assert.equal(await hasMotion(page.locator('#inspector .profile-nameplate strong'), 'FX-06'), !reduce);
  await captureFx('fx-06-resident-intro', 'FX-06', 155);
  await click('profile-work');
  assert.equal(await panel.getAttribute('data-panel'), 'work');
  await panel.locator('.priority').first().click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor();
  assert.equal(await hasMotion(dialog, 'ui-dialog-sprout'), !reduce);
  const optionDelays = await dialog.locator('#ui-confirm-choices button').evaluateAll(options => options.flatMap(el => el.getAnimations().filter(a => a.id === 'FX-08').map(a => a.effect.getTiming().delay)));
  assert.deepEqual(optionDelays, reduce ? [] : [45, 79, 113, 147, 181]);
  assert.equal(await hasMotion(page.locator('#ui-confirm-cancel'), 'FX-08'), false);
  await captureFx('fx-08-priority-choices', 'FX-08', 170);
  const beforeCancel = await panel.locator('.panel-content').evaluate(el => [el.scrollTop, el.scrollWidth, el.clientWidth]);
  await page.locator('#ui-confirm-cancel').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('.ui-leaf-puff,[data-ui-fx="accent-ripple"]').count(), 0);
  assert.equal(await page.locator('.grove-fx').count(), 0);
  assert.deepEqual(await panel.locator('.panel-content').evaluate(el => [el.scrollTop, el.scrollWidth, el.clientWidth]), beforeCancel);
  assert.equal(await panel.getAttribute('data-panel'), 'work');
  await page.locator('#panel-close').click();

  await menu('logs');
  await panel.getByRole('heading', { name: '待办' }).waitFor();
  await click('tab-calendar');
  assert.equal(await panel.getAttribute('data-panel'), 'calendar');
  await panel.locator('.market-week').waitFor();
  await checkGrove('07', panel.locator('[aria-current="date"]'));
  await captureFx('fx-07-calendar-today', 'FX-07', 220);
  await page.locator('#main-settings').click();
  assert.equal(await hasMotion(page.locator('#game-options .pause-card'), 'ui-dialog-sprout'), !reduce);
  const invert = page.locator('#opt-invert-x');
  await invert.check();
  await checkGrove('09', page.locator('#game-options .opt-row').first());
  await captureFx('fx-09-setting-tick', 'FX-09', 140);
  await invert.uncheck();
  assert.equal(await grove('09').count(), 0);
  await page.locator('#options-world').click();
  await page.locator('#settings').waitFor();
  await page.locator('#settings-close').click();
  await page.locator('#options-back').click();
  await page.locator('#pause-resume').click();
  await page.locator('#pause-menu').waitFor({ state: 'hidden' });

  await reloadWorld(play);
  await menu('build');
  await checkGrove('01');
  await page.getByTestId('build-category-structure').click();
  await click('build-woodWall');
  const placement = page.getByTestId('enter-building-placement');
  await placement.focus();
  await page.keyboard.press('Enter');
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('[data-ui-fx="panel"],[data-ui-fx="accent-ripple"]').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('#workspace[data-panel="build"]:not([hidden])').waitFor();
  assert.equal(await panel.evaluate(async el => {
    await Promise.allSettled(el.getAnimations().map(a => a.finished));
    const hud = el.getRootNode();
    const box = el.getBoundingClientRect();
    return box.top >= hud.getElementById('date').getBoundingClientRect().bottom + 4 &&
      box.bottom <= hud.querySelector('.bottom-dock').getBoundingClientRect().top - 4;
  }), true);
  await play.screenshot('v4-motion-after-reload');
}
