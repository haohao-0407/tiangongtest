import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { clickGameControl, enterWorld, reloadWorld } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';
const ROTATED = 'pig-33-53';
const NEARBY = 'pig-39-57';
const ISOLATED = 'pig-32-50';
const cell = pose => [Math.floor(pose.x), Math.floor(pose.z)];
const identities = state => state.animalPoses.map(pose => pose.id).sort();

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function animalBuilding(play) {
  const { VoxelWorld, BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const world = new VoxelWorld('valley', { width: 96, height: 20, depth: 90 });
  const seedling = world.getWildAnimals().find(animal => animal.x === 32 && animal.z === 50);
  for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) world.set(seedling.x + dx, seedling.y - 1, seedling.z + dz, BLOCK.Sand);
  const sim = new ColonySimulation(world);
  sim.command({ action: 'speed', value: 0 });
  const { page } = play, { width, height } = page.viewportSize();
  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 12000 });
  const advance = (seconds = .15) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const pose = (state, id) => state.animalPoses.find(animal => animal.id === id);
  const openInput = async () => {
    const html = page.locator('html');
    if (await html.getAttribute('data-forgeax-input')) await page.locator('html[data-forgeax-input="open"]').waitFor();
  };
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.equal((await play.screenshot(name)).rendered, true, name);
  };
  const frame = async (x, z) => {
    await returnToMap(play);
    await play.mouse.move([.62, .47]);
    await play.mouse.click([.62, .47], { button: 'middle' });
    for (let i = 0; i < 11 && (await read()).camera.distance > 20; i++) {
      await page.mouse.wheel(0, -120);
      await advance();
    }
    for (let i = 0; i < 18; i++) {
      const { camera } = await read();
      const dx = x - camera.target[0], dz = z - camera.target[2];
      if (Math.hypot(dx, dz) < .85) return;
      const sin = Math.sin(camera.yaw), cos = Math.cos(camera.yaw);
      const right = dx * cos - dz * sin, back = dx * sin + dz * cos;
      const sideways = Math.abs(right) > Math.abs(back), movement = sideways ? right : back;
      const key = sideways ? movement > 0 ? 'KeyD' : 'KeyA' : movement > 0 ? 'KeyS' : 'KeyW';
      await page.keyboard.down(key);
      try { await advance(Math.max(.05, Math.min(.6, Math.abs(movement) / (camera.distance * .32)))); }
      finally { await page.keyboard.up(key); }
      await advance(.08);
    }
    assert.fail('Could not frame the animals at ' + [x,z].join(','));
  };
  const select = async kind => {
    const workspace = page.locator('#workspace');
    if (!await workspace.isVisible()) await page.getByTestId('menu-build').click();
    await clickGameControl(play, 'build-' + kind);
    await wait(s => s.tool === (kind === 'chest' ? 'place-chest' : 'build:' + kind));
  };
  const aim = async (x, z) => {
    const { camera } = await read();
    const point = mapProjection(camera.eye, camera.target, width / height, Math.tan(Math.PI / 8))
      .project(x + .5, world.terrainHeight(x, z), z + .5);
    await play.mouse.move(point);
    const state = await advance();
    assert.deepEqual([state.hoverCell?.[0], state.hoverCell?.[2]], [x, z], 'the cursor hits the intended footprint anchor');
    return point;
  };

  await enterWorld(play);
  await page.evaluate(([key,value]) => localStorage.setItem(key,JSON.stringify(value)),
    [SAVE, { version: 2, voxel: world.serialize(), colony: sim.serialize() }]);
  await reloadWorld(play);
  await openInput();
  const initial = await wait(s => s.seed === 'valley' && s.colony.speed === 0 && pose(s, ROTATED));
  const ids = identities(initial), counts = initial.wildAnimals;

  const rotated = await play.step('rotated-bed-relocates-the-animal-on-its-second-tile', async () => {
    const [x, z] = cell(pose(initial, ROTATED));
    await frame(x, z);
    await select('bed');
    await page.getByTestId('build-rotate').click();
    await wait(s => s.buildRotation === 1);
    await play.mouse.click(await aim(x - 1, z));
    const state = await wait(s => s.colony.buildings.some(b => b.kind === 'bed' && b.x === x - 1 && b.z === z) &&
      pose(s, ROTATED) && cell(pose(s, ROTATED)).join() !== [x, z].join());
    const bed = state.colony.buildings.find(b => b.kind === 'bed' && b.x === x - 1 && b.z === z);
    const to = cell(pose(state, ROTATED));
    assert.deepEqual([bed.w, bed.d, bed.rotation], [2, 1, 1]);
    assert.equal(Math.abs(to[0] - x) + Math.abs(to[1] - z), 1);
    assert.ok(to[1] !== z || to[0] > x);
    assert.deepEqual(identities(state), ids);
    await returnToMap(play);
    await capture('animal-building-01-rotated-bed');
    return { id: ROTATED, from: [x, z], to, rotation: bed.rotation };
  });

  await play.step('a-nearby-blueprint-preserves-the-wild-group', async () => {
    const x = 39, z = 59, before = await read();
    assert.notDeepEqual(cell(pose(before, NEARBY)), [x, z]);
    await frame(x, z);
    await select('floor');
    await play.mouse.click(await aim(x, z));
    const state = await wait(s => s.colony.buildings.some(b => b.kind === 'floor' && b.x === x && b.z === z));
    assert.deepEqual(cell(pose(state, NEARBY)), cell(pose(before, NEARBY)));
    assert.deepEqual(identities(state), ids);
    assert.deepEqual(state.wildAnimals, counts);
    await returnToMap(play);
    await capture('animal-building-02-nearby-floor');
  });

  await play.step('a-chest-with-no-safe-exit-refuses-without-using-wood', async () => {
    const [x, z] = cell(pose(await read(), ISOLATED));
    await frame(x, z);
    await select('chest');
    const before = await read();
    await play.mouse.click(await aim(x, z));
    const state = await wait(s => s.status.includes('此处有动物，请先移开'));
    assert.deepEqual(state.colony.resources, before.colony.resources);
    assert.deepEqual(state.colony.buildings, before.colony.buildings);
    assert.deepEqual(state.colony.terrainPlans, before.colony.terrainPlans);
    assert.deepEqual(identities(state), ids);
    assert.deepEqual(cell(pose(state, ISOLATED)), [x, z]);
    await capture('animal-building-03-chest-refused');
    await page.keyboard.press('Escape');
    await returnToMap(play);
  });

  await play.step('save-and-reload-preserve-animal-identities-and-positions', async () => {
    const saved = await read();
    await page.locator('#save').evaluate(button => button.click());
    await page.waitForFunction(key => {
      const colony = JSON.parse(localStorage.getItem(key + '.manual') ?? 'null')?.colony;
      return colony?.naturalAnimalRefuges?.['pig-33-53'] && colony.buildings.some(b => b.kind === 'floor' && b.x === 39 && b.z === 59);
    }, SAVE);
    await reloadWorld(play);
    await openInput();
    const state = await wait(s => s.seed === saved.seed && s.colony.buildings.length === saved.colony.buildings.length &&
      s.animalPoses?.length === ids.length);
    assert.deepEqual(identities(state), ids);
    assert.deepEqual(state.wildAnimals, counts);
    assert.deepEqual(state.animalPoses, saved.animalPoses);
    await frame(...rotated.to);
    await capture('animal-building-04-reloaded');
  });
  return { rotated, animalCount: ids.length, countByKind: counts };
}
