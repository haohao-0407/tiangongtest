import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture } from './crowd-fixture.mjs';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';
import { possessResident } from './select-resident.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function assetIntegration(play) {
  const { BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const { world, save } = await crowdFixture('open');
  const { page } = play;
  const sites = [
    { id: 'asset-station-stone', kind: 'extractionStation', x: 17, z: 20, model: 'extractionStationStone' },
    { id: 'asset-station-iron', kind: 'extractionStation', x: 20, z: 20, model: 'extractionStationIron' },
    { id: 'asset-milker', kind: 'milker', x: 16, z: 22, model: 'milker' },
    { id: 'asset-hen-nest', kind: 'henNest', x: 21, z: 22, model: 'henNest' },
  ];
  world.set(17, 4, 20, BLOCK.StoneDeposit);
  world.set(20, 4, 20, BLOCK.SteelOre);
  world.set(19, 5, 26, BLOCK.Dirt);
  save.voxel = world.serialize();
  for (const { id, kind, x, z } of sites) {
    save.colony.buildings.push({ id, kind, x, y: 5, z, ...buildingDimensions(kind), rotation: 0,
      phase: 'completed', complete: true, progress: 1, reserved: {}, powered: false, comfort: 0, roomId: null });
  }
  const crops = [.22, .57, .93].map((growth, stage) => ({
    id: `asset-crop-${stage}`, x: 18 + stage, y: 5, z: 25, kind: 'cabbage', growth, planted: true,
  }));
  save.colony.zones.push({ id: 'asset-farm', kind: 'farm', crop: 'cabbage', x: 18, y: 5, z: 25, w: 3, d: 1 });
  save.colony.crops.push(...crops);
  const [resident, worker, neighbor] = save.colony.colonists;
  resident.position = [19.5, 5, 23.5];
  worker.position = [15.5, 5, 21.5];
  neighbor.position = [23.5, 5, 22.5];
  resident.bag.splice(0, 4, { resource: 'food', count: 2 }, { resource: 'dirt', count: 5 },
    { resource: 'meal', count: 3 }, { resource: 'wood', count: 2 });
  worker.carrying = { stone: 2 };
  const cabbage = save.colony.resources.cabbage + 9;
  const bread = save.colony.resources.bread + 11;
  save.colony.resources.food = 9;
  save.colony.resources.meal = 11;

  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 15000 });
  const advance = seconds => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  const facilitiesReady = state => sites.every(({id, model}) => state.facilityModels?.some(row => row.id === id && row.model === model));
  const cropModelsReady = state => crops.every(({id}, stage) => state.cropModels?.some(row => row.id === id && row.stage === stage));
  const actualResourceIds = state => ['food', 'meal'].every(id => !(id in state.colony.resources));
  const overview = async () => {
    await play.mouse.move([.57, .46]);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, -300);
      await advance(.12);
    }
    await advance(.3);
  };

  await enterWorld(play);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), { key: SAVE, value: save });
  await reloadWorld(play);

  await play.step('the station variants and animal facilities use the imported meshes', async () => {
    const state = await wait(s => s.colony.speed === 0 && facilitiesReady(s)
      && s.characters.residents.find(p => p.id === worker.id)?.held?.visual === 'card');
    const completed = id => state.colony.buildings.find(b => b.id === id);
    assert.equal(completed(sites[0].id).mining.resource, 'stone');
    assert.equal(completed(sites[1].id).mining.resource, 'pigIron');
    assert.equal(state.characters.residents.find(p => p.id === worker.id).held?.resource, 'stone');
    assert.equal(state.characters.residents.find(p => p.id === worker.id).held?.visual, 'card');
    await overview();
    await capture('assets-01-two-stations-and-animal-facilities');
    await openGameMenu(play, 'build');
    for (const [category, kinds] of [['production', ['extractionStation']], ['agriculture', ['milker', 'henNest']]]) {
      await page.getByTestId(`build-category-${category}`).click();
      for (const kind of kinds) {
        const thumbnail = page.getByTestId(`build-${kind}`).locator('img.building-thumbnail');
        await thumbnail.waitFor({ state: 'visible' });
        await thumbnail.evaluate(image => image.decode());
        assert.ok(await thumbnail.evaluate(image => image.naturalWidth > 0));
      }
      await capture(`assets-04-building-catalog-${category}`);
    }
    await page.locator('#panel-close').click();
  });

  await play.step('cabbage growth uses a distinct card in each stage', async () => {
    const state = await wait(cropModelsReady);
    assert.equal(new Set(state.cropModels.filter(row => row.id.startsWith('asset-crop-')).map(row => row.mesh)).size, 3);
    await capture('assets-05-original-growth-cards');
  });

  await play.step('legacy stock migrates to named goods and the warehouse shows them', async () => {
    const migrated = await wait(s => actualResourceIds(s) && s.colony.resources.cabbage === cabbage && s.colony.resources.bread === bread);
    assert.equal(migrated.colony.colonists[0].bag[0].resource, 'cabbage');
    assert.equal(migrated.colony.colonists[0].bag[2].resource, 'bread');
    await openGameMenu(play, 'warehouse');
    const panel = page.locator('#workspace');
    await panel.locator('[data-item="bread"]').waitFor({ state: 'attached' });
    assert.doesNotMatch(await panel.innerText(), /生食|熟食/);
    assert.match(await panel.innerText(), /白菜/);
    assert.match(await panel.innerText(), /面包/);
    await capture('assets-02-named-food-in-warehouse');
    await page.locator('#panel-close').click();
  });

  await play.step('hand attachments use item cards and the real dirt voxel', async () => {
    await possessResident(play, resident.id);
    await play.mouse.move([.56, .45]);
    await page.keyboard.down('KeyE');
    try { await advance(2.5); } finally { await page.keyboard.up('KeyE'); }
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -290);
      await advance(.12);
    }
    for (const [index, resource, visual] of [[0, 'cabbage', 'card'], [1, 'dirt', 'dirt-voxel'], [2, 'bread', 'card'], [3, 'wood', 'card']]) {
      await page.locator(`#hotbar [data-index="${index}"]`).click();
      const state = await wait(s => s.characters.player?.held?.resource === resource);
      assert.equal(state.characters.player.held.visual, visual);
      await capture(`assets-${resource}-in-hand`);
    }
    await play.mouse.move([.56, .45]);
    await page.keyboard.press('KeyR');
    await wait(s => s.camera.mode === 'god');
  });

  await play.step('a new save restores migrated inventory and facility assets', async () => {
    await page.locator('#main-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.locator('#save-status').filter({ hasText: '手动存档已保存到本机' }).waitFor({ state: 'visible' });
    await reloadWorld(play);
    const restored = await wait(s => facilitiesReady(s) && cropModelsReady(s) && actualResourceIds(s));
    assert.equal(restored.colony.resources.cabbage, cabbage);
    assert.equal(restored.colony.colonists[0].bag[1].resource, 'dirt');
    await overview();
    await capture('assets-03-restored-station-models');
  });
}
