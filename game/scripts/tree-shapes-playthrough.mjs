import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { reloadWorld } from './enter-world.mjs';

const { treeParts } = await tsImport('../assets/voxel/trees.ts', import.meta.url);
const READ = 'voxel.world';
const SEED = '森屿-042';
const MANUAL_SAVE = 'homestead.colony.v2.manual';
// This grove contains five naturally generated trees with distinct crowns in one normal camera frame.
const GROVE = [152, 120];
const TREES = {
  'tree:148:124': 'layered',
  'tree:159:109': 'broad',
  'tree:159:119': 'spire',
  'tree:159:124': 'leaning',
  'tree:158:129': 'forked',
};

function project(point, { eye, yaw, pitch }, { width, height }) {
  const [x, y, z] = point.map((value, axis) => value - eye[axis]);
  const alongYaw = x * Math.sin(yaw) + z * Math.cos(yaw);
  const depth = -alongYaw * Math.cos(pitch) - y * Math.sin(pitch);
  const halfHeight = Math.tan(Math.PI / 8) * depth;
  return [.5 + (x * Math.cos(yaw) - z * Math.sin(yaw)) * height / (2 * halfHeight * width),
    .5 - (y * Math.cos(pitch) - alongYaw * Math.sin(pitch)) / (2 * halfHeight)];
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function treeShapes(play) {
  const { page } = play;
  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 10_000 });
  const advance = (seconds = .1) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const ready = async () => {
    const state = await wait(s => s.camera?.mode === 'god' && s.trees?.length && s.treeModel?.instances === s.trees.length);
    assert.equal(state.seed, SEED, 'Run in the isolated default 森屿-042 world.');
    if (await page.locator('html').getAttribute('data-forgeax-input'))
      await page.locator('html[data-forgeax-input="open"]').waitFor({ state: 'attached' });
    return state;
  };
  const focusMap = async () => {
    await play.mouse.move([.5, .46]);
    await play.mouse.click([.5, .46], { button: 'middle' });
    await advance();
  };
  const capture = async name => {
    await play.mouse.move([.5, .12]);
    await advance();
    await page.evaluate(checkpoint => { document.documentElement.dataset.forgeaxCaptureReady = checkpoint; }, name);
    assert.equal((await play.screenshot(name)).rendered, true, `${name}: expected a rendered game frame`);
  };
  const settleCamera = async () => {
    let previous = (await read()).camera;
    for (let attempt = 0; attempt < 6; attempt++) {
      const { camera } = await advance(.1);
      const motion = Math.hypot(camera.target[0] - previous.target[0], camera.target[2] - previous.target[2]);
      if (motion < .03 && Math.abs(camera.yaw - previous.yaw) < .003 && camera.distance === previous.distance) return camera;
      previous = camera;
    }
    assert.fail(`Camera did not settle at ${JSON.stringify(previous.target)}`);
  };
  const frameGrove = async () => {
    await focusMap();
    await page.keyboard.press('KeyF');
    await wait(s => s.camera.distance === 47 && Math.abs(s.camera.yaw - Math.PI / 4) < .005 && !s.camera.overhead);
    for (let step = 0; step < 4 && (await read()).camera.distance > 37; step++) {
      const distance = (await read()).camera.distance;
      await page.mouse.wheel(0, -240);
      await wait(s => s.camera.distance < distance);
    }
    let camera = await settleCamera();
    assert.ok(camera.distance >= 25 && camera.distance <= 37, 'Use a normal playing zoom.');
    const distanceToGrove = () => Math.hypot(GROVE[0] - camera.target[0], GROVE[1] - camera.target[2]);
    for (let step = 0; step < 14 && distanceToGrove() > 1.1; step++) {
      const x = GROVE[0] - camera.target[0], z = GROVE[1] - camera.target[2];
      const sine = Math.sin(camera.yaw), cosine = Math.cos(camera.yaw);
      const right = x * cosine - z * sine, back = x * sine + z * cosine;
      const moveRight = Math.abs(right) >= Math.abs(back);
      const offset = moveRight ? right : back;
      const key = moveRight ? (offset > 0 ? 'KeyD' : 'KeyA') : (offset > 0 ? 'KeyS' : 'KeyW');
      // A fixed-duration input and a fresh reading after release correct for extra frames while the key is down.
      const ticks = Math.max(1, Math.min(10, Math.round(Math.abs(offset) / (camera.distance * .32 * .05))));
      await page.keyboard.down(key);
      try { await advance(ticks * .05); } finally { await page.keyboard.up(key); }
      camera = await settleCamera();
    }
    assert.ok(distanceToGrove() < 1.75, `Pan to the natural grove, got ${JSON.stringify(camera.target)}.`);
  };
  const verifyVisibleCrowns = async () => {
    const { camera, trees } = await read();
    const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
    const hits = [];
    for (const [id, shape] of Object.entries(TREES)) {
      const tree = trees.find(tree => tree.id === id);
      assert.equal(tree?.shape, shape, `${id} shape`);
      const crowns = treeParts(tree).filter(part => part.role === 'crown').sort((a, b) => b.max[1] - a.max[1]);
      for (const { min, max } of crowns) {
        const point = project(min.map((value, axis) => (value + max[axis]) / 2), camera, viewport);
        if (point[0] < .14 || point[0] > .87 || point[1] < .15 || point[1] > .78) continue;
        await play.mouse.move(point);
        const s = await advance(.05);
        if (s.hoverTreeId === id && s.hoverTreePart === 'crown') {
          hits.push({ id, shape, point });
          break;
        }
      }
      assert.equal(hits.at(-1)?.id, id, `Expected an unobstructed crown hit for ${id} (${shape}) in this frame`);
    }
    return hits;
  };

  const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const world = new VoxelWorld(SEED);
  const fixture = { version: 2, voxel: world.serialize(), colony: new ColonySimulation(world).serialize() };
  await page.evaluate(data => localStorage.setItem('homestead.colony.v2', JSON.stringify(data)), fixture);
  await reloadWorld(play);
  await ready();
  await focusMap();
  if ((await read()).colony.speed !== 0) await page.getByTestId('speed-0').evaluate(button => button.click());
  await wait(s => s.colony.speed === 0);
  const original = await play.step('five-natural-silhouettes-in-one-playing-view', async () => {
    await frameGrove();
    const hits = await verifyVisibleCrowns();
    const { trees, treeModel } = await read();
    assert.ok(treeModel.meshes <= 30 && treeModel.meshes < treeModel.instances);
    assert.ok(treeModel.triangles < treeModel.instances * 218, 'The diverse forest stays below the original triangle count.');
    await capture('tree-shapes-01-five-silhouettes');
    return { trees, hits, treeModel };
  });

  await play.step('camera-orbit-preserves-tree-appearance', async () => {
    await focusMap();
    const yaw = (await read()).camera.yaw;
    await play.keyboard.hold('KeyE', s => s.camera.yaw >= yaw + Math.PI / 5, { read: READ });
    await settleCamera();
    assert.deepEqual((await read()).trees, original.trees);
    await capture('tree-shapes-02-same-grove-after-orbit');
  });

  await play.step('manual-save-and-fresh-page-preserve-tree-appearance', async () => {
    await focusMap();
    await page.keyboard.press('Escape');
    await page.locator('#pause-settings').click();
    await page.locator('#options-world').click();
    await page.locator('#save').click();
    await page.locator('#save-status').filter({ hasText: '手动存档已保存到本机' }).waitFor({ state: 'visible' });
    const savedTrees = await page.evaluate(key => JSON.parse(JSON.parse(localStorage.getItem(key)).voxel).trees, MANUAL_SAVE);
    assert.deepEqual(savedTrees, original.trees);
    await reloadWorld(play);
    const loaded = await ready();
    assert.deepEqual(loaded.trees, original.trees);
    const models = ({ models }) => [...models].sort((a, b) => a.key.localeCompare(b.key));
    assert.deepEqual(models(loaded.treeModel), models(original.treeModel));
    await frameGrove();
    await verifyVisibleCrowns();
    await capture('tree-shapes-03-same-grove-after-reload');
  });

  const { instances, meshes, triangles, uniqueTriangles } = original.treeModel;
  return { seed: SEED, visibleCrowns: original.hits, instances, meshes, triangles, uniqueTriangles };
}
