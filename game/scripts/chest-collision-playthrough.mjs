import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture } from './crowd-fixture.mjs';
import { enterWorld, reloadWorld } from './enter-world.mjs';
import { possessResident } from './select-resident.mjs';

const READ = 'voxel.world';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function chestCollision(play) {
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const { page } = play;
  const { sim, save } = await crowdFixture('open');
  const resident = save.colony.colonists[0];
  resident.position = [18.5, 5, 17.5];
  sim.load(save.colony);
  const result = sim.command({ action: 'place-chest', x: 18, z: 19 });
  assert.ok(result.ok, result.message);
  save.colony = sim.serialize();
  const box = save.colony.buildings.find(b => b.id === result.id);
  const advance = seconds => play.advance(seconds, { read: READ, stepSeconds: .025 });
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.ok((await play.screenshot(name)).rendered);
  };
  const step = async (code, seconds) => {
    await page.keyboard.down(code);
    try { return await advance(seconds); } finally { await page.keyboard.up(code); }
  };
  const loadFixture = async () => {
    await page.evaluate(fixture => localStorage.setItem('homestead.colony.v2', JSON.stringify(fixture)), save);
    await reloadWorld(play);
    await play.waitFor(s => s.colony.speed === 0 && s.colony.chests.some(chest => chest.id === box.id), { read: READ });
    await possessResident(play, resident.id);
    await play.mouse.move([.55, .43]);
  };
  const meetChest = async () => {
    const first = await step('KeyW', .65);
    const pushing = await step('KeyW', .35);
    assert.ok(first.player.z > 18.6 && first.player.z <= box.z - .28 + 1e-6, JSON.stringify(first.player));
    assert.ok(Math.abs(pushing.player.z - first.player.z) < .05, 'Walking into the chest must stop at its near face');
    assert.equal(pushing.player.embedded, false);
    return pushing;
  };

  await enterWorld(play);
  await loadFixture();
  await play.step('the chest stops the player and opens from beside the collider', async () => {
    const state = await meetChest();
    await capture('chest-01-blocks-the-player');
    const { width, height } = page.viewportSize();
    const { project } = mapProjection(state.camera.eye, state.camera.target, width / height, Math.tan(Math.PI / 8));
    const point = project(box.x + .5, box.y + .5, box.z + .5);
    await play.mouse.move(point);
    assert.equal((await advance(.12)).hoverBuildingId, box.id);
    await play.mouse.click(point, { button: 'right' });
    const panel = page.locator('#workspace[data-panel="chest"]');
    await panel.waitFor({ state: 'visible' });
    await capture('chest-02-opens-at-the-edge');
    await panel.locator('#panel-close').click();
    await play.mouse.move([.55, .43]);
    await step('KeyD', .3);
    const passed = await step('KeyW', .65);
    assert.ok(passed.player.z > box.z + 1.5 && !passed.player.embedded, JSON.stringify(passed.player));
    await capture('chest-03-walk-around');
  });

  await play.step('save reload restores the chest collider', async () => {
    await loadFixture();
    await meetChest();
    await capture('chest-04-collision-after-reload');
  });
}
