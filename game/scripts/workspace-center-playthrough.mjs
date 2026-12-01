import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { reloadWorld } from './enter-world.mjs';
import { merchantConversationFixture } from './merchant-conversation-playthrough.mjs';

const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);

const READ = 'voxel.world';
const width = 1280;
const tolerance = 1;
const near = (actual, expected, label) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
};
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

// In the private ForgeAX browser: project play scripts/workspace-center-playthrough.mjs --require-ui --json
export default async function workspaceCenter(play) {
  const { page } = play;
  const panel = page.locator('#workspace');
  const content = panel.locator('#panel-content');
  const click = id => page.getByTestId(id).click();
  const screenshot = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.ok((await play.screenshot(name)).rendered, name);
  };
  const results = {};

  const measure = async name => {
    await panel.waitFor();
    const layout = await panel.evaluate(async el => {
      await Promise.allSettled(el.getAnimations().map(animation => animation.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const frame = el.parentElement;
      const box = node => node.getBoundingClientRect().toJSON();
      const dock = frame.querySelector('.bottom-dock');
      const firstVisibleDockItem = [...dock.children].find(node => node.getClientRects().length &&
        getComputedStyle(node).visibility === 'visible');
      return {
        name: el.dataset.panel, frame: box(frame), panel: box(el),
        title: box(el.querySelector('.panel-heading')), close: box(el.querySelector('#panel-close')),
        content: box(el.querySelector('#panel-content')),
        top: box(frame.querySelector('#date')).bottom + 10,
        bottom: (firstVisibleDockItem ? box(firstVisibleDockItem).top : box(dock).bottom) - 10,
      };
    });
    assert.equal(layout.name, name);
    const { frame, panel: box, title, close, content: body, top, bottom } = layout;
    const left = frame.left + 12, right = frame.right - 12;
    for (const [part, rect] of Object.entries({ panel: box, title, close, content: body })) {
      assert.ok(rect.width > 0 && rect.height > 0, `${name} ${part} is visible`);
      assert.ok(rect.left >= left - tolerance && rect.right <= right + tolerance &&
        rect.top >= top - tolerance && rect.bottom <= bottom + tolerance,
      `${name} ${part} escaped the safe area at ${frame.height}px: ${JSON.stringify(rect)}`);
    }
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, box, top, bottom, left, right };
  };
  const positioned = (actual, center, label) => {
    const { box, left, right, top, bottom } = actual;
    near(actual.x, clamp(center.x, left + box.width / 2, right - box.width / 2), `${label} center X`);
    near(actual.y, clamp(center.y, top + box.height / 2, bottom - box.height / 2), `${label} center Y`);
  };
  const drag = async (dx, dy) => {
    const title = await panel.locator('.panel-heading').boundingBox();
    assert.ok(title);
    const x = title.x + title.width / 2, y = title.y + title.height / 2;
    const viewport = page.viewportSize();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(clamp(x + dx, 1, viewport.width - 2),
      clamp(y + dy, 1, viewport.height - 2), { steps: 12 });
    await page.mouse.up();
  };
  const openGuide = async () => {
    await page.locator('#panel-close').click();
    const state = await play.state(READ);
    const guide = state.characters.merchants.find(merchant => merchant.id === 'guide');
    assert.ok(guide?.position);
    const [x, y, z] = guide.position;
    const viewport = page.viewportSize();
    const projection = mapProjection(state.camera.eye, state.camera.target, viewport.width / viewport.height, Math.tan(Math.PI / 8));
    await play.mouse.click(projection.project(x, y + 1.3, z), { button: 'right' });
    await panel.getByTestId('guide-choose-room').waitFor();
    assert.equal(await page.locator('#hotbar').isVisible(), false);
    assert.equal(await page.locator('.bottom-area').isVisible(), false);
    assert.equal(await page.locator('.tool-rail').isVisible(), true);
    return measure('guide');
  };

  const file = await merchantConversationFixture();
  for (const height of [720, 600]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(save => localStorage.setItem('homestead.colony.v2', JSON.stringify(save)), file);
    await reloadWorld(play);
    await play.waitFor(state => state.colony.speed === 0 && state.camera.mode === 'god' &&
      state.characters.merchants.some(merchant => merchant.id === 'guide'), { read: READ });
    await play.step(`workspace-center-${width}x${height}`, async () => {
      await click('menu-build');
      const build = await measure('build');
      const defaultCenter = { x: width / 2, y: (build.top + build.bottom) / 2 };
      positioned(build, defaultCenter, 'default build');
      await screenshot(`workspace-${height}-build-default`);
      await click('tab-plan');
      const plan = await measure('plan');
      assert.notEqual(plan.box.width, build.box.width);
      positioned(plan, defaultCenter, 'default plan');
      await play.waitFor(state => state.planningGridVisible, { read: READ });
      await screenshot(`workspace-${height}-plan-default`);
      const defaultGuide = await openGuide();
      assert.ok(defaultGuide.bottom > build.bottom, 'guide can use the space above the visible rail');
      positioned(defaultGuide, defaultCenter, 'default guide');
      await screenshot(`workspace-${height}-guide-default`);
      await click('menu-build');
      await click('tab-plan');
      positioned(await measure('plan'), defaultCenter, 'plan after default guide');

      await drag(90, 0);
      const dragged = await measure('plan');
      const shared = { x: defaultCenter.x + 90, y: defaultCenter.y };
      positioned(dragged, shared, 'dragged plan');
      await click('tab-build');
      positioned(await measure('build'), shared, 'build after plan drag');
      await click('menu-warehouse');
      positioned(await measure('warehouse'), shared, 'warehouse after plan drag');
      await screenshot(`workspace-${height}-warehouse-shared`);
      await click('menu-logs');
      positioned(await measure('logs'), shared, 'logs after plan drag');
      await click('tab-calendar');
      positioned(await measure('calendar'), shared, 'calendar after plan drag');
      const draggedGuide = await openGuide();
      positioned(draggedGuide, shared, 'guide after plan drag');
      await screenshot(`workspace-${height}-guide-shared`);

      await click('menu-follower');
      positioned(await measure('follower'), shared, 'follower after plan drag');
      await click('tab-residents');
      positioned(await measure('residents'), shared, 'residents after plan drag');
      await drag(width, -height);
      const rightEdge = await measure('residents');
      near(rightEdge.box.right, rightEdge.right, 'small panel right edge');
      near(rightEdge.box.top, rightEdge.top, 'small panel top edge');
      await click('tab-work');
      const work = await measure('work');
      positioned(work, rightEdge, 'wide work panel clamps at the edge');
      assert.ok(work.x < rightEdge.x - 100, 'work center moves inward to fit its width');
      await screenshot(`workspace-${height}-work-clamped`);
      await click('tab-residents');
      const restored = await measure('residents');
      near(restored.x, rightEdge.x, 'restored small-panel X');
      near(restored.y, rightEdge.y, 'restored small-panel Y');
      await screenshot(`workspace-${height}-residents-restored`);

      await drag(-width, height);
      const leftEdge = await measure('residents');
      near(leftEdge.box.left, leftEdge.left, 'small panel left edge');
      near(leftEdge.box.bottom, leftEdge.bottom, 'small panel bottom edge');
      await page.locator('#panel-close').click();
      await panel.waitFor({ state: 'hidden' });
      await click('menu-build');
      positioned(await measure('build'), leftEdge, 'build after close and reopen');
      await click('tab-plan');
      positioned(await measure('plan'), leftEdge, 'plan after close and reopen');
      await click('tool-level');
      await panel.waitFor({ state: 'hidden' });
      await page.locator('#terrain-toolbar').waitFor();
      await play.waitFor(state => state.tool === 'level' && state.planningGridVisible, { read: READ });
      await page.keyboard.press('Escape');
      await play.waitFor(state => state.tool === 'inspect' && state.planningGridVisible, { read: READ });
      positioned(await measure('plan'), leftEdge, 'plan on return from the map');
      await screenshot(`workspace-${height}-plan-reopened`);

      if (height === 720) {
        await page.setViewportSize({ width, height: 600 });
        const shortPlan = await measure('plan');
        positioned(shortPlan, leftEdge, 'plan while the viewport is shorter');
        assert.ok(await content.evaluate(el => el.scrollHeight > el.clientHeight), 'plan remains scrollable');
        await screenshot('workspace-plan-resized-to-600');
        await page.setViewportSize({ width, height });
        positioned(await measure('plan'), leftEdge, 'plan after restoring the viewport');
        await click('menu-follower');
        await click('tab-residents');
        const afterResize = await measure('residents');
        near(afterResize.x, leftEdge.x, 'resized small-panel X');
        near(afterResize.y, leftEdge.y, 'resized small-panel Y');
      }
      results[height] = Object.fromEntries(Object.entries({ build, plan, defaultGuide, dragged, draggedGuide, work, rightEdge, leftEdge })
        .map(([key, { x, y }]) => [key, [x, y]]));
    });
  }
  return results;
}
