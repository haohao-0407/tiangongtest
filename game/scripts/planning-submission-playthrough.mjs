import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';

const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
const { ColonySimulation, CROP_DEFS, CROP_KINDS } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
const { pastureLayout } = await tsImport('../assets/colony/pasture.ts', import.meta.url);
const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
const read = 'voxel.world';
const settled = count => ({ count, waves: [] });
const tileCount = ({ waiting, falling, landed }) => waiting + falling + landed;

export default async function planningSubmission(play) {
  const { page } = play;
  const control = id => page.getByTestId(id);
  const panel = page.locator('#workspace');
  const wait = predicate => play.waitFor(predicate, { read, timeoutMs: 12000 });
  const state = () => play.state(read);
  const shotDir = new URL('../artifacts/play/scripts/planning-submission-playthrough/', import.meta.url);
  mkdirSync(shotDir, { recursive: true });
  const shot = name => page.screenshot({ path: fileURLToPath(new URL(name + '.png', shotDir)) });
  const advance = async seconds => {
    const frame = await page.evaluate(() => document.querySelector('#app')?.forgeaxFrameProgress?.submitted?.frameId ?? 0);
    const result = await play.advance(seconds, { read });
    await page.waitForFunction(previous => document.querySelector('#app')?.forgeaxFrameProgress?.submitted?.frameId > previous,
      frame, { polling: 20, timeout: 5000 });
    return result;
  };
  const freezeFrames = async action => {
    // Let the engine step and submit deterministic frames while taking the screenshots.
    const restore = await page.evaluateHandle(() => {
      const request = window.requestAnimationFrame.bind(window);
      const cancel = window.cancelAnimationFrame.bind(window);
      const queued = new Map();
      let handle = -1;
      window.requestAnimationFrame = callback => { queued.set(handle, callback); return handle--; };
      window.cancelAnimationFrame = id => { if (id < 0) queued.delete(id); else cancel(id); };
      return () => {
        window.requestAnimationFrame = request;
        if (!queued.size) window.cancelAnimationFrame = cancel;
        for (const [id, callback] of queued) request(time => {
          if (queued.delete(id)) callback(time);
          if (!queued.size) window.cancelAnimationFrame = cancel;
        });
      };
    });
    try { return await action(); }
    finally { await restore.evaluate(resume => resume()); await restore.dispose(); }
  };
  const clickPanel = async locator => {
    const box = await locator.boundingBox();
    assert.ok(box, 'Planning control is visible');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const open = async () => {
    if (!(await panel.isVisible())) await openGameMenu(play, 'plan');
    await panel.waitFor({ state: 'visible' });
    await wait(s => s.planningGridVisible && !s.planningGridMotion.wave);
  };
  const select = async (tool, id, activate) => {
    await open();
    if (activate) await activate();
    else await control(id ?? 'tool-' + tool.replace(':', '-')).click();
    await panel.waitFor({ state: 'hidden' });
    const overhead = tool.startsWith('zone:') || tool === 'chop';
    const { camera } = await wait(s => s.tool === tool && s.planningGridVisible
      && s.camera.overhead === overhead && (s.camera.eye[0] === s.camera.target[0]) === overhead);
    const { width, height } = page.viewportSize();
    const tanHalfFov = Math.tan(Math.PI / 8);
    const span = 2 * camera.distance * tanHalfFov;
    const perspective = mapProjection(camera.eye, camera.target, width / height, tanHalfFov);
    return (x, z) => camera.overhead ? [
      .5 + (x - camera.target[0]) / (span * width / height),
      .5 + (z - camera.target[2]) / span,
    ] : perspective.project(x, 5.01, z);
  };
  const toPlan = async () => {
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'visible' });
    await wait(s => s.tool === 'inspect');
  };
  const drag = async (point, a, b) => {
    await play.mouse.move(point(...a));
    await page.mouse.down();
    await play.mouse.move(point(...b));
  };
  const startTerrainStroke = async (point, x, z) => {
    await play.mouse.move(point(x + .5, z + .5));
    await wait(s => s.hoverCell?.[0] === x && s.hoverCell?.[2] === z);
    await page.mouse.down();
    await advance(.05);
  };
  const checkWave = (s, count, kind, tiles) => {
    assert.equal(s.planningGridSubmission.count, count);
    const wave = s.planningGridSubmission.waves.at(-1);
    assert.ok(wave && wave.falling > 0, JSON.stringify(s.planningGridSubmission));
    assert.equal(wave.kind, kind);
    assert.equal(tileCount(wave), tiles);
    assert.equal(s.planningGridMotion.wave, null);
    return wave;
  };

  await enterWorld(play);
  const fixture = JSON.parse(createFacadeTerrainFixture());
  fixture.seed = 'planning-submission';
  fixture.treeVersion = 1;
  fixture.trees = [{ id: 'release-test-tree', x: 7, y: 5, z: 19, trunkHeight: 4, crownRadius: 2, rotation: 0, variant: 1 }];
  const terrain = VoxelWorld.deserialize(JSON.stringify(fixture));
  const sim = new ColonySimulation(terrain);
  sim.command({ action: 'speed', value: 0 });
  assert.equal(sim.command({ action: 'level', target: 6, cells: [[25, 11]] }).ok, true);
  await page.evaluate(data => window.__wbSend('load', { data }),
    JSON.stringify({ version: 2, voxel: terrain.serialize(), colony: sim.serialize() }));
  const initial = await wait(s => s.seed === fixture.seed && !s.planningGridVisible);
  assert.deepEqual(initial.planningGridSubmission, settled(0));

  await play.step('作物窗口、锁定作物、取消和窄屏', async () => {
    await open();
    const farm = control('tool-zone-farm');
    const dialog = control('farm-crop-dialog');
    const crop = id => control(`farm-crop-${id}`);
    const focus = id => control(id).evaluate(el => el.getRootNode().activeElement === el);
    const openPicker = async () => {
      await farm.click();
      await dialog.waitFor({ state: 'visible' });
      assert.ok(await panel.isVisible());
      assert.ok(await focus('farm-crop-cabbage'));
    };
    const checkCancel = async action => {
      await action();
      await dialog.waitFor({ state: 'hidden' });
      assert.ok(await panel.isVisible());
      assert.ok(await focus('tool-zone-farm'));
      const result = await state();
      assert.equal(result.tool, 'inspect');
      assert.equal(result.crop, 'cabbage');
      assert.deepEqual(result.colony.zones, initial.colony.zones);
    };
    const panelText = await panel.locator('.panel-content').innerText();
    assert.doesNotMatch(panelText, /整地蓝图|农田作物|仓储用途|地面仓储 \d+ 片|待执行 \d+|受阻 \d+/);
    assert.equal(await panel.locator('.panel-content > :first-child').getAttribute('class'), 'planning-tools');
    assert.equal(await panel.locator('.planning-legend,.terrain-controls').count(), 0);
    assert.equal(await panel.locator('.planning-tools button').count(), 7);
    assert.equal(await panel.locator('.panel-content > .thought.bad').count(), 0);
    assert.ok(initial.colony.terrainPlans.length && initial.colony.zones.some(z => z.kind === 'stockpile'));
    await shot('farm-plan-streamlined');
    await openPicker();
    assert.equal(await dialog.locator('.crop-picker-grid button').count(), CROP_KINDS.length);
    for (const id of CROP_KINDS) assert.equal(await crop(id).isDisabled(), !!CROP_DEFS[id].requires, id);
    assert.match(await crop('corn').getAttribute('title'), /研究/);
    assert.match(await crop('blueberry').getAttribute('title'), /播种消耗 1 颗蓝莓/);
    assert.match(await crop('tomato').getAttribute('title'), /播种消耗 1 包种子/);
    assert.equal(await dialog.locator('.crop-picker-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 3);
    await shot('farm-crop-dialog-desktop');
    const locked = await crop('corn').boundingBox();
    await page.mouse.click(locked.x + locked.width / 2, locked.y + locked.height / 2);
    await play.mouse.drag([.21, .35], [.32, .58], { button: 'left' });
    await play.mouse.click([.3, .42], { button: 'right' });
    await page.keyboard.down('d');
    await advance(.2);
    await page.keyboard.up('d');
    assert.ok(await dialog.isVisible());
    const blocked = await state();
    assert.equal(blocked.zonePreview, null);
    assert.equal(blocked.crop, 'cabbage');
    assert.equal(blocked.tool, 'inspect');
    assert.deepEqual(blocked.colony.zones, initial.colony.zones);
    assert.deepEqual(blocked.planningGridSubmission, settled(0));
    await shot('farm-crop-locked');
    await checkCancel(() => control('farm-crop-close').click());
    await openPicker();
    await checkCancel(() => control('farm-crop-cancel').click());
    await openPicker();
    await checkCancel(() => page.keyboard.press('Escape'));
    await shot('farm-crop-cancelled-to-planning');

    const desktop = page.viewportSize(), narrow = { width: 390, height: 520 };
    await page.setViewportSize(narrow);
    await openPicker();
    const card = dialog.locator('.crop-picker');
    const bounds = await card.boundingBox();
    assert.ok(bounds.x >= 12 && bounds.y >= 12 && bounds.x + bounds.width <= narrow.width - 12
      && bounds.y + bounds.height <= narrow.height - 12, JSON.stringify(bounds));
    assert.equal(await card.evaluate(el => el.scrollWidth > el.clientWidth), false);
    assert.equal(await dialog.locator('.crop-picker-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 3);
    await page.keyboard.press('Shift+Tab');
    assert.ok(await focus('farm-crop-close'));
    await page.keyboard.press('Shift+Tab');
    assert.ok(await focus('farm-crop-cancel'));
    await page.keyboard.press('Tab');
    assert.ok(await focus('farm-crop-close'));
    await shot('farm-crop-dialog-narrow');
    await checkCancel(() => page.keyboard.press('Escape'));
    await page.setViewportSize(desktop);
  });

  await play.step('farm release, wavefront and rest pose', async () => {
    const point = await select('zone:farm', undefined, async () => {
      await control('tool-zone-farm').press('Enter');
      await control('farm-crop-dialog').waitFor({ state: 'visible' });
      await page.keyboard.press('Tab');
      assert.ok(await control('farm-crop-tomato').evaluate(el => el.getRootNode().activeElement === el));
      await page.keyboard.press('Enter');
    });
    assert.equal((await state()).crop, 'tomato');
    await drag(point, [14.8, 29.8], [6.2, 24.2]);
    const preview = await wait(s => s.zonePreview?.cells.length === 54);
    assert.deepEqual(preview.zonePreview.invalid, []);
    assert.deepEqual(preview.colony.zones, initial.colony.zones);
    assert.deepEqual(preview.planningGridSubmission, settled(0));
    await freezeFrames(async () => {
      await page.mouse.up();
      const opening = await advance(.07);
      assert.equal(opening.tool, 'zone:farm');
      assert.equal(await panel.isVisible(), false);
      assert.equal(opening.planningGridMotion.entries, 1);
      const farm = opening.colony.zones.find(z => z.kind === 'farm' && z.x === 6 && z.z === 24);
      assert.equal(farm?.cells.length, 54);
      assert.equal(farm.crop, 'tomato');
      assert.ok(checkWave(opening, 1, 'farm', 54).waiting > 0);
      await shot('01-farm-release');
      let front = checkWave(await advance(.12), 1, 'farm', 54);
      while (!front.landed) front = checkWave(await advance(.025), 1, 'farm', 54);
      assert.ok(front.landed < 54, JSON.stringify(front));
      await shot('02-farm-wavefront');
      const landed = await advance(.48);
      assert.deepEqual(landed.planningGridSubmission, settled(1));
      assert.deepEqual(landed.colony.zones, opening.colony.zones);
      await shot('03-farm-landed');
    });
  });

  await play.step('stockpile click, blocked overlap and cancellations', async () => {
    await toPlan();
    const point = await select('zone:stockpile');
    await freezeFrames(async () => {
      await play.mouse.click(point(14.5, 23.5));
      const click = await advance(.07);
      checkWave(click, 2, 'stockpile', 1);
      const zone = click.colony.zones.find(z => z.kind === 'stockpile' && z.x === 14 && z.z === 23);
      assert.deepEqual(zone?.cells, [[14, 23]]);
      await shot('04-stockpile-single-click');
      await advance(.25);
    });
    const placed = (await state()).colony.zones;
    await play.mouse.click(point(14.5, 23.5));
    await wait(s => s.status.includes('未提交'));
    assert.deepEqual((await state()).planningGridSubmission, settled(2));
    assert.deepEqual((await state()).colony.zones, placed);
    await shot('05-invalid-stockpile-overlap');

    await drag(point, [4.2, 24.2], [5.8, 27.8]);
    await wait(s => s.zonePreview?.cells.length === 8);
    await toPlan();
    await page.mouse.up();
    assert.deepEqual((await state()).colony.zones, placed);
    assert.deepEqual((await state()).planningGridSubmission, settled(2));
    await shot('06-cancelled-drag');

    const chop = await select('chop', 'tool-chop');
    await play.mouse.click(chop(7.5, 19.5));
    await wait(s => s.colony.jobs.some(job => job.type === 'chop' && job.targetId === 'release-test-tree'));
    assert.deepEqual((await state()).planningGridSubmission, settled(2));
    await shot('07-chop-orders-without-grid');
  });

  await play.step('new pasture and changed perimeter on merge', async () => {
    await toPlan();
    const point = await select('zone:pasture');
    await drag(point, [23.2, 21.2], [27.8, 25.8]);
    await wait(s => s.zonePreview?.cells.length === 25);
    const original = await freezeFrames(async () => {
      await page.mouse.up();
      const created = await advance(.07);
      checkWave(created, 3, 'pasture', 25);
      const pen = created.colony.zones.find(z => z.kind === 'pasture');
      assert.ok(pen?.pasture);
      await shot('08-pasture-release');
      await advance(.65);
      return pen;
    });
    await play.mouse.click(point(24.5, 22.5));
    await wait(s => s.status.includes('已在现有牧场内'));
    assert.deepEqual((await state()).planningGridSubmission, settled(3));
    await shot('09-existing-pasture-no-repeat');

    await drag(point, [26.2, 21.2], [29.8, 25.8]);
    await wait(s => s.zonePreview?.cells.length === 20);
    await freezeFrames(async () => {
      await page.mouse.up();
      const merged = await advance(.07);
      const pen = merged.colony.zones.find(zone => zone.id === original.id);
      assert.equal(pen.id, original.id);
      assert.equal(pen.cells.length, 35);
      const oldBorder = new Set(pastureLayout(original).border.map(cell => cell.join()));
      const changedBoundary = pastureLayout(pen).interior.filter(cell => oldBorder.has(cell.join()));
      assert.deepEqual(changedBoundary, [[27, 22], [27, 23], [27, 24]]);
      checkWave(merged, 4, 'pasture', 10 + changedBoundary.length);
      await shot('10-pasture-merge-release');
      await advance(.65);
    });
  });

  await play.step('new terrain only, and finish after leaving the tool', async () => {
    await toPlan();
    const point = await select('level');
    await control('terrain-shape').selectOption('rectangle');
    await wait(s => s.terrain.shape === 'rectangle');
    await startTerrainStroke(point, 25, 11);
    await play.mouse.move(point(28.5, 14.5));
    await wait(s => s.terrain.preview.cells === 16);
    await freezeFrames(async () => {
      await page.mouse.up();
      const result = await advance(.07);
      assert.equal(result.colony.terrainPlans.at(-1).cells.length, 16);
      checkWave(result, 5, 'level', 15);
      await shot('11-terrain-new-cells');
      await page.keyboard.press('Escape');
      const exited = await advance(.035);
      assert.equal(exited.tool, 'inspect');
      assert.equal(exited.planningGridVisible, true);
      assert.equal(exited.planningGridSubmission.count, 5);
      assert.ok(exited.planningGridSubmission.waves.length);
      await clickPanel(page.locator('#panel-close'));
      const closing = await advance(.035);
      assert.equal(await panel.isVisible(), false);
      assert.equal(closing.planningGridVisible, true);
      assert.ok(closing.planningGridSubmission.waves.length);
      await shot('12-terrain-finishes-with-panel-closed');
      const landed = await advance(.65);
      assert.equal(landed.planningGridVisible, false);
      assert.deepEqual(landed.planningGridSubmission, settled(5));
      assert.deepEqual(landed.colony.terrainPlans, result.colony.terrainPlans);
    });
    const level = await select('level');
    await startTerrainStroke(level, 25, 11);
    await play.mouse.move(level(28.5, 14.5));
    await wait(s => s.terrain.preview.cells === 16);
    await page.mouse.up();
    await wait(s => s.colony.terrainPlans.length === 3);
    assert.deepEqual((await state()).planningGridSubmission, settled(5));
    await shot('13-duplicate-terrain-no-repeat');
    await toPlan();
    const empty = await select('level');
    await control('terrain-target').fill('5');
    await control('terrain-sample').focus();
    await wait(s => s.terrain.target === 5);
    await startTerrainStroke(empty, 22, 27);
    await page.mouse.up();
    const noWork = await wait(s => s.colony.terrainPlans.length === 4);
    assert.equal(noWork.colony.terrainPlans.at(-1).state, 'completed');
    assert.deepEqual(noWork.planningGridSubmission, settled(5));
    await shot('14-empty-earthwork-no-wave');
  });

  await play.step('save, reload, and reopen the original entrance', async () => {
    await toPlan();
    await page.locator('#panel-close').click();
    const before = await wait(s => !s.planningGridVisible);
    await page.keyboard.press('Escape');
    await page.locator('#pause-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.locator('#save-status').filter({ hasText: '手动存档已保存到本机' }).waitFor();
    await reloadWorld(play);
    const restored = await wait(s => s.seed === fixture.seed && !s.planningGridVisible);
    assert.deepEqual(restored.colony.zones, before.colony.zones);
    assert.equal(restored.colony.zones.find(z => z.kind === 'farm' && z.x === 6 && z.z === 24)?.crop, 'tomato');
    assert.deepEqual(restored.colony.terrainPlans, before.colony.terrainPlans);
    assert.deepEqual(restored.planningGridSubmission, settled(0));
    assert.deepEqual(restored.planningGridMotion, { entries: 0, wave: null });
    await shot('15-reload-no-submission-replay');
    await control('menu-build').click();
    await freezeFrames(async () => {
      await clickPanel(control('tab-plan'));
      const entry = await advance(.07);
      assert.equal(entry.planningGridMotion.entries, 1);
      assert.ok(entry.planningGridMotion.wave?.falling > 0 && entry.planningGridMotion.wave.waiting > 0);
      assert.deepEqual(entry.planningGridSubmission, settled(0));
      await shot('16-original-entrance-on-reopen');
      await advance(.65);
    });
    await page.locator('#panel-close').click();
    await wait(s => !s.planningGridVisible);
    assert.ok((await play.screenshot('planning-submission-after-reload')).rendered);
  });

  await play.step('番茄单格提交与地图清除整地', async () => {
    const point = await select('zone:farm', undefined, async () => {
      await control('tool-zone-farm').click();
      await control('farm-crop-tomato').click();
    });
    await freezeFrames(async () => {
      await play.mouse.click(point(15.5, 28.5));
      const placed = await advance(.07);
      checkWave(placed, 1, 'farm', 1);
      const plot = placed.colony.zones.find(zone => zone.kind === 'farm' && zone.x === 15 && zone.z === 28);
      assert.deepEqual([plot?.crop, plot?.cells], ['tomato', [[15, 28]]]);
      await shot('farm-tomato-single-cell');
      await advance(.25);
    });
    await toPlan();
    const clear = await select('clear', 'tool-clear');
    const pointToClear = clear(25.5, 11.5);
    await play.mouse.move(pointToClear);
    const before = await wait(s => s.hoverCell?.[0] === 25 && s.hoverCell?.[2] === 11);
    const plan = before.colony.terrainPlans.find(p => p.state !== 'completed' && p.cells.some(([x, z]) => x === 25 && z === 11));
    assert.ok(plan);
    await play.mouse.click(pointToClear);
    const cancelled = await wait(s => !s.colony.terrainPlans.some(p => p.id === plan.id));
    assert.equal(cancelled.hoverCell?.[1], before.hoverCell[1]);
    await shot('terrain-cancel-via-map-clear');
    await toPlan();
    await page.locator('#panel-close').click();
    await wait(s => !s.planningGridVisible);
    await page.locator('canvas.rail-motion').first().waitFor({ state: 'detached' });
  });
}
