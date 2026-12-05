import { enterWorld, reloadWorld, openGameMenu } from './enter-world.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const { BLOCK, VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);

export default async function planningMenu(play) {
  await enterWorld(play);
  const read = 'voxel.world';
  const { page } = play;
  const workspace = page.locator('#workspace');
  const control = id => page.locator(`[data-testid="${id}"]`);
  const wait = predicate => play.waitFor(predicate, { read });
  const capture = async name => assert.ok((await play.screenshot(name)).rendered);
  const settled = () => wait(s => s.planningGridVisible && s.planningGridMotion.wave === null);
  const open = async () => {
    await openGameMenu(play, 'plan');
    await workspace.waitFor({ state: 'visible' });
    await wait(s => s.planningGridVisible);
  };
  const start = async (id, tool) => {
    await control(id).click();
    await workspace.waitFor({ state: 'hidden' });
    await wait(s => s.tool === tool && s.planningGridVisible);
  };
  const returned = async () => {
    await workspace.waitFor({ state: 'visible' });
    assert.equal(await workspace.getAttribute('data-panel'), 'plan');
    await wait(s => s.tool === 'inspect' && s.planningGridVisible);
  };
  const stillPlanning = async (state, tool, before) => {
    assert.equal(state.tool, tool);
    assert.equal(state.mapToolReturn, before.mapToolReturn);
    assert.equal(state.planningGridVisible, true);
    assert.equal(await workspace.isVisible(), false);
  };

  // A compact save makes the actual ground and overlays visible under the same camera.
  const world = new VoxelWorld('planning-menu', { width: 48, height: 24, depth: 48 });
  for (let y = world.terrainHeight(19, 10); y < 7; y++) world.set(19, y, 10, BLOCK.Grass);
  for (let z = 10; z <= 15; z++) for (let x = 22; x <= 28; x++) {
    const height = 7 + Math.floor((x - 22) / 2);
    for (let y = world.terrainHeight(x, z); y < height; y++) world.set(x, y, z, BLOCK.Grass);
  }
  const colony = new ColonySimulation(world);
  colony.command({ action: 'speed', value: 0 });
  const terrainCells = [];
  for (let z = 27; z <= 34; z++) for (let x = 31; x <= 39; x++) terrainCells.push([x, z]);
  assert.equal(colony.command({ action: 'level', target: 8, cells: terrainCells }).ok, true);
  const fixture = JSON.stringify({ version: 2, voxel: world.serialize(), colony: colony.serialize() });
  await page.evaluate(data => window.__wbSend('load', { data }), fixture);
  await page.locator('#quick-save').filter({ hasText: '家园已载入' }).waitFor({ state: 'visible' });
  const initial = await wait(s => s.seed === 'planning-menu' && s.colony.speed === 0);
  assert.ok(initial.colony.zones.some(z => z.kind === 'stockpile'));
  assert.equal(initial.planningGridVisible, false);
  assert.deepEqual(initial.planningGridMotion, { entries: 0, wave: null });
  await capture('normal-view-no-planning-grid');

  await play.step('planning-grid-entrance-front-and-landing', async () => {
    const shot = name => page.screenshot({
      path: fileURLToPath(new URL(`../artifacts/play/scripts/planning-menu-playthrough/${name}.png`, import.meta.url)),
    });
    const submittedFrame = () => page.evaluate(() => document.querySelector('#app')?.forgeaxFrameProgress?.submitted?.frameId ?? 0);
    const advanceRendered = async seconds => {
      const frame = await submittedFrame();
      const state = await play.advance(seconds, { read });
      await page.waitForFunction(previous => document.querySelector('#app')?.forgeaxFrameProgress?.submitted?.frameId > previous,
        frame, { polling: 20, timeout: 5000 });
      return state;
    };
    await control('menu-build').click();
    // Suspend automatic host frames while capturing sub-second checkpoints. Keep
    // performance.now native so ForgeAX can continue validating its monotonic clock.
    const resumeFrames = await page.evaluateHandle(() => {
      const request = window.requestAnimationFrame.bind(window);
      const cancel = window.cancelAnimationFrame.bind(window);
      const queued = new Map();
      let handle = -1;
      window.requestAnimationFrame = callback => {
        queued.set(handle, callback);
        return handle--;
      };
      window.cancelAnimationFrame = id => {
        if (id < 0) queued.delete(id);
        else cancel(id);
      };
      return () => {
        window.requestAnimationFrame = request;
        if (!queued.size) window.cancelAnimationFrame = cancel;
        for (const [id, callback] of queued) request(time => {
          if (queued.delete(id)) callback(time);
          if (!queued.size) window.cancelAnimationFrame = cancel;
        });
      };
    });
    try {
      const clickAt = async locator => {
        const box = await locator.boundingBox();
        assert.ok(box, 'Control is visible');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      };
      await clickAt(control('tab-plan'));
      const entry = await advanceRendered(.05);
      assert.equal(entry.planningGridMotion.entries, 1);
      assert.ok(entry.planningGridMotion.wave?.falling > 0 && entry.planningGridMotion.wave.waiting > 0);
      await shot('planning-grid-entrance');

      // Grab the second checkpoint from a fresh entrance so saving the first PNG
      // cannot consume any of the time between the two samples.
      await clickAt(page.locator('#panel-close'));
      const closed = await advanceRendered(.07);
      assert.equal(closed.planningGridVisible, false);
      if (!(await control('tab-plan').isVisible())) await clickAt(control('menu-build'));
      await clickAt(control('tab-plan'));
      const front = await advanceRendered(.26);
      const wave = front.planningGridMotion.wave;
      assert.equal(front.planningGridMotion.entries, 2);
      assert.ok(wave?.landed > 0 && wave.falling > 0 && wave.waiting > 0, `Expected a partial landing, got ${JSON.stringify(wave)}`);
      await shot('planning-grid-wavefront');

      const landed = await advanceRendered(.67);
      assert.deepEqual(landed.planningGridMotion, { entries: 2, wave: null });
    } finally {
      await resumeFrames.evaluate(resume => resume());
      await resumeFrames.dispose();
    }
  });
  await settled();
  await capture('planning-grid-landed');
  await start('tool-level', 'level');
  await control('terrain-size').fill('1');
  await control('terrain-sample').focus();
  await wait(s => s.terrain.size === 1);
  await play.mouse.move([.51, .48]);
  const aimed = await wait(s => s.hoverCell && s.terrain.preview.cells === 1);
  assert.deepEqual(aimed.planningGridMotion, { entries: 2, wave: null });
  await capture('planning-on-map-without-panel');
  await page.mouse.down();
  await play.advance(.1, { read });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await returned();
  await play.advance(.2, { read });
  assert.deepEqual((await play.state(read)).planningGridMotion, { entries: 2, wave: null });
  assert.deepEqual((await play.state(read)).colony.terrainPlans, aimed.colony.terrainPlans);
  await capture('escape-returns-without-submitting');

  await start('tool-level', 'level');
  await control('terrain-shape').selectOption('rectangle');
  await control('terrain-target').fill('8');
  await control('terrain-sample').focus();
  await wait(s => s.terrain.shape === 'rectangle' && s.terrain.target === 8);
  const { camera: angle } = await play.state(read);
  const { width: viewportWidth, height: screenHeight } = page.viewportSize();
  const view = mapProjection(angle.eye, angle.target, viewportWidth / screenHeight, Math.tan(Math.PI / 8));
  const ground = (x, z) => view.project(x + .5, world.terrainHeight(x, z) + .01, z + .5);
  await play.mouse.move(ground(20, 10));
  await wait(s => s.hoverCell?.[0] === 20 && s.hoverCell?.[2] === 10);
  await page.mouse.down();
  await play.mouse.move(ground(28, 15));
  const levelPreview = await wait(s => s.terrain.preview.cut > 0 && s.terrain.preview.fill > 0);
  assert.equal(levelPreview.terrain.preview.anchorHeight, world.terrainHeight(20, 10));
  await capture('height-level-cut-and-fill');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await returned();

  const verifyHeat = async (kind, tool, a, b, low, high, base) => {
    await start('tool-' + kind, tool);
    const { camera } = await wait(s => s.camera.overhead);
    const { width, height } = page.viewportSize();
    const scale = height / (2 * camera.distance * Math.tan(Math.PI / 8));
    const pixel = (x, z) => [width / 2 + (x - camera.target[0]) * scale, height / 2 + (z - camera.target[2]) * scale];
    await page.mouse.move(...pixel(...a));
    await page.mouse.down();
    await page.mouse.move(...pixel(...b));
    const anchor = a.map(Math.floor);
    const preview = await wait(s => s.zonePreview?.cells.some(([x, z]) => x === high[0] && z === high[1]));
    assert.equal(preview.zonePreview.anchorHeight, world.terrainHeight(...anchor));
    const overlay = page.locator('.zone-marquee');
    await overlay.waitFor({ state: 'visible' });
    const points = [low, anchor, high].map(([x, z]) => pixel(x + .5, z + .5));
    const samples = await overlay.evaluate((canvas, points) => {
      const rect = canvas.getBoundingClientRect();
      const ctx = canvas.getContext('2d');
      return points.map(([x, y]) => [...ctx.getImageData(
        (x - rect.left) * canvas.width / rect.width, (y - rect.top) * canvas.height / rect.height, 1, 1,
      ).data]);
    }, points);
    const brightness = ([r, g, b]) => .2126 * r + .7152 * g + .0722 * b;
    assert.ok(samples.every(([, , , a]) => a > 200), `${kind} heatmap covers the sampled terrain`);
    assert.ok(base.every((channel, i) => Math.abs(channel - samples[1][i]) <= 2), `${kind} click uses its original color`);
    if (kind !== 'chop') assert.ok(brightness(samples[0]) < brightness(samples[1]) - 10, `${kind} lower terrain is darker than the click`);
    assert.ok(brightness(samples[2]) > brightness(samples[1]) + 10, `${kind} higher terrain is lighter than the click`);
    await capture('height-' + kind);
  };
  const box = [[19.1, 10.1], [28.9, 15.9], [20, 13], [27, 13]];
  const baseColors = { pasture: [216, 173, 105], farm: [144, 189, 101], stockpile: [117, 186, 202], chop: [229, 178, 105] };
  for (const kind of ['pasture', 'farm']) {
    await verifyHeat('zone-' + kind, 'zone:' + kind, ...box, baseColors[kind]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await returned();
  }
  await verifyHeat('chop', 'chop', [4.1, 14.1], [4.9, 18.9], [4, 14], [4, 18], baseColors.chop);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await returned();
  await verifyHeat('zone-stockpile', 'zone:stockpile', ...box, baseColors.stockpile);
  await page.mouse.up();
  await wait(s => !s.zonePreview && s.colony.zones.some(z => z.kind === 'stockpile' && z.w === 10 && z.d === 6 && z.anchorHeight === 7));
  await capture('height-stockpile-committed');
  const stockpileMode = await wait(s => s.camera.overhead && s.camera.eye[0] === s.camera.target[0]);
  const { width, height: viewportHeight } = page.viewportSize();
  const { target, distance } = stockpileMode.camera;
  const span = 2 * distance * Math.tan(Math.PI / 8);
  const overheadPoint = (x, z) => [
    .5 + (x + .5 - target[0]) / (span * width / viewportHeight),
    .5 + (z + .5 - target[2]) / span,
  ];
  for (const [x, z] of [[18, 16], [20, 17]]) {
    await play.mouse.click(overheadPoint(x, z));
    const placed = await wait(s => s.colony.zones.some(zone => zone.kind === 'stockpile' && zone.x === x && zone.z === z));
    await stillPlanning(placed, 'zone:stockpile', stockpileMode);
    assert.equal(placed.zonePreview, null);
  }
  const placedZones = (await play.state(read)).colony.zones;
  await capture('stockpile-tool-stays-active-after-two-placements');
  await play.mouse.click([.51, .48], { button: 'right' });
  await returned();
  assert.deepEqual((await play.state(read)).colony.zones, placedZones);
  await capture('right-click-returns-to-plan-panel');

  await start('tool-level', 'level');
  await control('terrain-shape').selectOption('brush');
  await control('terrain-sample').click();
  await play.mouse.click([.51, .48]);
  await wait(s => !s.terrain.sample && s.status.startsWith('已取样'));
  await returned();
  const height = (await play.state(read)).terrain.target;
  await start('tool-level', 'level');
  await control('terrain-target').fill(String(height + 1));
  await control('terrain-sample').focus();
  await wait(s => s.terrain.target === height + 1);
  const levelingMode = await play.state(read);
  await play.mouse.drag([.51, .48], [.56, .52], { button: 'left' });
  const submitted = await wait(s => s.colony.terrainPlans.length > initial.colony.terrainPlans.length);
  assert.equal(submitted.colony.terrainPlans.at(-1).target, height + 1);
  assert.ok(submitted.colony.terrainPlans.at(-1).cells.length > 1);
  await stillPlanning(submitted, 'level', levelingMode);
  await play.mouse.drag([.46, .53], [.43, .50], { button: 'left' });
  const repeated = await wait(s => s.colony.terrainPlans.length > submitted.colony.terrainPlans.length);
  await stillPlanning(repeated, 'level', levelingMode);
  await capture('level-tool-stays-active-after-two-strokes');
  await page.keyboard.press('Escape');
  await returned();
  assert.deepEqual((await play.state(read)).colony.terrainPlans, repeated.colony.terrainPlans);
  await capture('escape-returns-after-submitting');

  await control('menu-warehouse').click();
  await wait(s => !s.planningGridVisible);
  assert.equal(await workspace.getAttribute('data-panel'), 'warehouse');
  await page.locator('#panel-close').click();
  const outside = await wait(s => !s.planningGridVisible);
  assert.deepEqual(outside.colony.terrainPlans, repeated.colony.terrainPlans);
  await capture('stored-plans-hidden-outside-planning');
  await open();
  const reopened = await play.state(read);
  assert.equal(reopened.planningGridMotion.entries, 3);
  await page.locator('#panel-close').click();
  await wait(s => !s.planningGridVisible && s.planningGridMotion.wave === null);

  await page.keyboard.press('Escape');
  await page.locator('#pause-settings').click();
  await page.locator('#options-world').click();
  await page.locator('#save').click();
  await page.locator('#save-status').filter({ hasText: '手动存档已保存到本机' }).waitFor({ state: 'visible' });
  await reloadWorld(play);
  const restored = await wait(s => s.seed === 'planning-menu' && !s.planningGridVisible);
  assert.deepEqual(restored.planningGridMotion, { entries: 0, wave: null });
  assert.deepEqual(restored.colony.terrainPlans, repeated.colony.terrainPlans);
  assert.deepEqual(restored.colony.zones, placedZones);
  await open();
  assert.equal((await play.state(read)).planningGridMotion.entries, 1);
  await start('tool-zone-stockpile', 'zone:stockpile');
  await wait(s => s.camera.overhead);
  await capture('height-plans-after-reload');
  await page.keyboard.press('Escape');
  await returned();
  await page.locator('#panel-close').click();
  await wait(s => !s.planningGridVisible);
}
