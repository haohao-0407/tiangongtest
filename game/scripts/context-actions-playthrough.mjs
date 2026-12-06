import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { enterWorld, reloadWorld } from './enter-world.mjs';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { possessResident } from './select-resident.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';

export default async function contextActions(play) {
  const { page } = play;
  const { VoxelWorld, BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const tree = { id: 'context-tree', x: 11, y: 5, z: 20, trunkHeight: 3, crownRadius: 2, variant: 0, rotation: 0 };
  const terrain = JSON.parse(createFacadeTerrainFixture());
  const world = VoxelWorld.deserialize(JSON.stringify({ ...terrain, treeVersion: 1, trees: [tree] }));
  world.set(16, 4, 20, BLOCK.StoneDeposit);
  world.set(21, 4, 17, BLOCK.StoneDeposit);
  const sim = new ColonySimulation(world);
  const colony = sim.serialize();
  const complete = (kind, x, z, extra) => ({
    id: 'context-' + kind, kind, x, y: 5, z, rotation: 0, ...buildingDimensions(kind),
    complete: true, phase: 'completed', progress: 1, reserved: {}, powered: false, comfort: 0, roomId: null, ...extra,
  });
  const bed = complete('bed', 18, 18);
  const door = complete('door', 20, 19, { doorOpen: false });
  const station = complete('extractionStation', 16, 20, { miningOrder: 0 });
  const chest = complete('chest', 16, 17, {
    storage: [{ resource: 'wood', count: 8 }, { resource: 'stone', count: 1 }, ...Array(18).fill(null)],
  });
  Object.assign(colony, {
    speed: 0, time: 180, buildings: [bed, door, station, chest], crops: [], jobs: [],
    warehouseStacks: [], items: [{ id: 'context-drop', resource: 'wood', amount: 2, x: 19, y: 5, z: 19, age: 1, reservedBy: null }],
  });
  colony.colonists.forEach((person, index) => {
    Object.assign(person, { position: index ? [13.5 + index, 5, 15.5] : [16.5, 5, 18.6], bag: person.bag.map(() => null) });
  });
  Object.assign(colony.specialistMarket.walks.guide, { position: [6.5, 5, 6.5], path: [], retryAt: 1000 });
  sim.load(colony);
  const pending = sim.command({ action: 'build', kind: 'extractionStation', x: 21, z: 17 });
  assert.ok(pending.ok, pending.message);
  const fixture = { version: 2, voxel: world.serialize(), colony: sim.serialize() };
  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 12000 });
  const advance = (seconds = .1) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const screenshot = async name => {
    await page.evaluate(checkpoint => { document.documentElement.dataset.forgeaxCaptureReady = checkpoint; }, name);
    assert.equal((await play.screenshot(name)).rendered, true);
  };
  const byId = (state, id) => state.colony.buildings.find(building => building.id === id);
  const inspector = page.locator('#inspector');
  const control = id => page.getByTestId(id);
  const assertCompactInspector = async action => {
    const [menu, button, closeButton] = await Promise.all([
      inspector.boundingBox(), control(action).boundingBox(), inspector.locator('#inspector-close').boundingBox(),
    ]);
    assert.ok(menu && button && closeButton, 'Single action and close button are visible');
    assert.ok(menu.width < 150, `Single-action menu should fit its contents: ${menu.width}px`);
    assert.ok(button.x + button.width <= closeButton.x, 'Close button has its own space beside the action');
    assert.ok(closeButton.x + closeButton.width <= menu.x + menu.width, 'Close button fits inside the menu');
  };
  const itemMenu = page.locator('#item-menu');
  const itemQuantity = page.locator('#item-amount');
  const close = async menu => {
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
  };
  const projection = state => {
    const { width, height } = page.viewportSize();
    return mapProjection(state.camera.eye, state.camera.target, width / height, Math.tan(Math.PI / 8)).project;
  };
  const aim = async id => {
    const state = await read(), building = byId(state, id);
    const project = projection(state);
    const hits = new Set();
    for (const [dx, dz] of [[.5, .5], [building.w-.5, building.d-.5], [.25, .25]]) for (const dy of [.45, 1, .2]) {
      const point = project(building.x + dx, building.y + dy, building.z + dz);
      if (point.some(n => n < .01 || n > .99)) continue;
      await play.mouse.move(point);
      const hovered = await advance();
      if (hovered.hoverBuildingId === id) return point;
      hits.add(hovered.hoverBuildingId ?? hovered.hoverTreeId ?? String(hovered.hoverCell));
    }
    assert.fail(`Could not point at ${id}. Hits: ${[...hits].join('; ')}`);
  };
  const inspect = async id => {
    await play.mouse.click(await aim(id), { button: 'right' });
    await wait(s => s.selectedBuildingId === id);
    await control('building-inspector').waitFor({ state: 'visible' });
    assert.equal(await control('building-inspector').getAttribute('data-building-id'), id);
    assert.equal(await inspector.locator('.panel-heading h2').isVisible(), false);
  };
  const zoom = async () => {
    await play.mouse.move([.5, .5]);
    await page.keyboard.press('KeyF');
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -300);
      await advance(.05);
    }
  };
  await enterWorld(play);
  await page.evaluate(({ key, fixture }) => localStorage.setItem(key, JSON.stringify(fixture)), { key: SAVE, fixture });
  await reloadWorld(play);
  await wait(s => s.colony.speed === 0 && byId(s, station.id));
  await zoom();

  await play.step('bed-demolition-and-cancellation', async () => {
    await inspect(bed.id);
    assert.equal((await control('building-inspector').innerText()).trim(), '发布拆除任务');
    await assertCompactInspector('building-demolish');
    await screenshot('context-01-completed-bed');
    await control('building-demolish').click();
    await wait(s => s.colony.jobs.some(job => job.type === 'demolish' && job.targetId === bed.id));
    assert.ok((await inspector.boundingBox()).width > 200, 'Demolition progress keeps the wider layout');
    await screenshot('context-02-cancel-demolition');
    await control('building-cancel-demolition').click();
    await wait(s => !s.colony.jobs.some(job => job.type === 'demolish' && job.targetId === bed.id));
    await close(inspector);
  });

  await play.step('pending-station-and-blueprint-cancellation', async () => {
    await inspect(pending.id);
    assert.equal(await control('extraction-amount').isVisible(), false);
    assert.match(await control('extraction-station-status').innerText(), /待完工/);
    await screenshot('context-03-station-blueprint');
    await control('building-demolish').click();
    await wait(s => !byId(s, pending.id));
  });

  await play.step('completed-station-keyboard-quantity', async () => {
    await inspect(station.id);
    const amount = control('extraction-amount');
    assert.ok(await amount.isVisible());
    await amount.press('ArrowRight');
    await amount.press('ArrowRight');
    assert.equal(await amount.inputValue(), '2');
    await screenshot('context-04-station-quantity');
    await control('extraction-apply').press('Enter');
    await wait(s => byId(s, station.id)?.mining?.requested === 2);
    await close(inspector);
  });

  await play.step('manual-door', async () => {
    await inspect(door.id);
    await control('building-toggle-door').click();
    await wait(s => byId(s, door.id)?.doorOpen);
    assert.match(await control('building-door-state').innerText(), /打开/);
    await screenshot('context-05-open-door');
    await control('building-toggle-door').click();
    await wait(s => !byId(s, door.id)?.doorOpen);
    await close(inspector);
  });

  await play.step('tree-chop-and-cancellation', async () => {
    const project = projection(await read());
    let point;
    for (const height of [2, 3.5, 1.1]) {
      point = project(tree.x + .5, tree.y + height, tree.z + .5);
      await play.mouse.move(point);
      if ((await advance()).hoverTreeId === tree.id) break;
    }
    assert.equal((await read()).hoverTreeId, tree.id);
    await play.mouse.click(point, { button: 'right' });
    await wait(s => s.selectedTreeId === tree.id);
    const contents = control('tree-inspector');
    assert.equal((await contents.innerText()).trim(), '安排整棵伐木');
    await assertCompactInspector('tree-chop');
    await screenshot('context-10-tree-actions');
    const chop = s => s.colony.jobs.some(job => job.type === 'chop' && job.targetId === tree.id);
    await control('tree-chop').click();
    await wait(chop);
    await control('tree-cancel-chop').click();
    await wait(s => !chop(s));
    await close(inspector);
  });

  await play.step('inventory-actions-and-quantity', async () => {
    await control('menu-warehouse').click();
    await page.locator('#workspace [data-item="wood"]').click({ button: 'right' });
    assert.equal(await itemQuantity.isVisible(), false);
    assert.match(await itemMenu.innerText(), /请先选择居民|此处已无该物品/);
    assert.equal(await itemMenu.locator('[data-item-action="focus"]').isVisible(), false);
    assert.ok(await control('warehouse-focus-wood').isVisible());
    await screenshot('context-06-ground-item-location');
    await close(itemMenu);
    await close(page.locator('#workspace'));
    await possessResident(play, (await read()).colony.colonists[0].id);
    await play.mouse.click(await aim(chest.id), { button: 'right' });
    await page.locator('.chest-grid').waitFor({ state: 'visible' });
    await page.locator('.chest-grid [data-item="wood"]').click({ button: 'right' });
    await itemQuantity.press('ArrowRight');
    assert.equal(await itemQuantity.inputValue(), '2');
    await screenshot('context-07-storage-item-quantity');
    await itemMenu.locator('[data-item-action="take"]').press('Enter');
    await wait(s => s.colony.chests.find(box => box.id === chest.id)?.slots[0]?.count === 6);
    await page.locator('.chest-grid [data-item="stone"]').click({ button: 'right' });
    assert.equal(await itemQuantity.isVisible(), false);
    assert.ok(await itemMenu.locator('[data-item-action="take"]').isEnabled());
    await screenshot('context-08-single-item');
    await close(itemMenu);
    await close(page.locator('#workspace'));
    await play.mouse.move([.5, .5]);
    await page.keyboard.press('KeyR');
    await wait(s => s.camera.mode === 'god');
  });

  await play.step('save-and-reload-preserve-actions', async () => {
    await page.locator('#main-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.locator('#save-status').filter({ hasText: '手动存档已保存到本机' }).waitFor({ state: 'visible' });
    await reloadWorld(play);
    await wait(s => s.colony.speed === 0 && byId(s, station.id)?.mining?.requested === 2);
    const restored = await read();
    assert.equal(byId(restored, pending.id), undefined);
    assert.equal(byId(restored, door.id).doorOpen, false);
    assert.equal(restored.colony.chests.find(box => box.id === chest.id)?.slots[0]?.count, 6);
    await zoom();
    await inspect(station.id);
    assert.equal(await control('extraction-amount').inputValue(), '2');
    await screenshot('context-09-station-reloaded');
    await close(inspector);
    await inspect(bed.id);
    await assertCompactInspector('building-demolish');
    await screenshot('context-11-completed-bed-reloaded');
  });
}
