import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tsImport } from 'tsx/esm/api';
import { enterWorld } from './enter-world.mjs';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { returnToMap } from './return-to-map.mjs';
import { checkDecoded } from './startup-assets-playthrough.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';
const byId = (state, id) => state.colony.buildings.find(building => building.id === id);
const angleDifference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export async function structureFixture(scene) {
  const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { buildingDimensions } = await tsImport('../assets/colony/buildings.ts', import.meta.url);
  const terrace = scene === 'fence';
  const terrain = JSON.parse(createFacadeTerrainFixture());
  if (terrace) for (const edit of terrain.edits) {
    const [index] = edit;
    if (index % 32 < 17 && Math.floor(index / (32 * 32)) === 5) edit[1] = 1;
  }
  const world = VoxelWorld.deserialize(JSON.stringify(terrain));
  for (const tree of world.getTrees()) world.removeTree(tree.id, { recordHistory: false });
  const sim = new ColonySimulation(world), colony = sim.serialize();
  for (const key of ['jobs', 'buildings', 'items', 'zones', 'crops', 'terrainPlans', 'warehouseStacks']) colony[key] = [];
  colony.speed = 0;
  for (const [i, resident] of colony.colonists.entries()) {
    const [x, z] = i ? [25.5 + i, 20.5] : [15.5, terrace ? 15.5 : 13.5];
    Object.assign(resident, { position: [x, world.terrainHeight(Math.floor(x), Math.floor(z)), z],
      path: [], personal: null, destination: null, jobId: null, hunger: 100, rest: 100, recreation: 100 });
  }
  const add = (kind, x, z, rotation = 0) => colony.buildings.push({
    id: `${kind}-${x}-${z}`, kind, x, y: world.terrainHeight(x, z), z, rotation, ...buildingDimensions(kind, rotation),
    complete: true, progress: 1, phase: 'completed', reserved: {}, powered: false, comfort: 0, roomId: null,
    ...(kind === 'door' ? { doorOpen: true } : {}),
  });
  if (terrace) {
    for (let x = 13; x <= 21; x++) add('fence', x, 15, x < 17 ? 2 : 0);
    for (let z = 16; z <= 20; z++) add(z === 19 ? 'pastureGate' : 'fence', 21, z, 1);
  } else {
    for (let x = 12; x <= 21; x++) {
      add('wall', x, 13, x % 2 ? 2 : 0);
      add(x === 14 ? 'door' : 'brickWall', x, 19);
    }
    for (let z = 14; z < 19; z++) {
      add('woodWall', 12, z, 1);
      add('greenhouseWall', 21, z, 3);
    }
  }
  sim.load(colony);
  return { version: 2, voxel: world.serialize(), colony: sim.serialize() };
}

async function assetGuids(file, names) {
  const meta = JSON.parse(await readFile(new URL(`../assets/models/${file}.glb.meta.json`, import.meta.url), 'utf8'));
  return names.map(name => meta.subAssets.find(asset => asset.kind === 'mesh' && asset.name === name).guid);
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function structureFaces(play) {
  const { page } = play;
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 18000 });
  const advance = (seconds = .2) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const shot = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.ok((await play.screenshot(name)).rendered, name);
  };
  const readyModels = async guids => {
    await page.waitForFunction(checkDecoded, { guids, expected: true }, { polling: 300, timeout: 30000 });
    await advance(.5);
  };
  const loadFixture = async scene => {
    const fixture = await structureFixture(scene);
    await page.evaluate(([key, data]) => localStorage.setItem(key + '.manual', JSON.stringify(data)), [SAVE, fixture]);
    await page.locator('#load').evaluate(button => button.click());
    const confirm = page.getByRole('button', { name: '确认读取', exact: true });
    if (await confirm.isVisible()) await confirm.click();
    await wait(state => state.colony.buildings[0]?.id === fixture.colony.buildings[0].id);
  };
  const frame = async () => {
    await returnToMap(play);
    await play.keyboard.press('KeyF');
    await play.mouse.move([.61, .48]);
    for (let i = 0; i < 12 && (await play.state(READ)).camera.distance > 15.01; i++) {
      await page.mouse.wheel(0, -360);
      await advance();
    }
    assert.ok((await play.state(READ)).camera.distance < 16);
    const { width, height } = page.viewportSize();
    await page.mouse.move(width * .65, height * .53);
    await page.mouse.down({ button: 'middle' });
    try {
      await page.mouse.move(width * .65, height * .53 - 65, { steps: 8 });
      await advance();
    } finally { await page.mouse.up({ button: 'middle' }); }
    await play.mouse.move([.96, .85]);
    await advance();
  };
  const orbit = async yaw => {
    for (let i = 0; i < 6; i++) {
      const delta = angleDifference(yaw, (await play.state(READ)).camera.yaw);
      if (Math.abs(delta) < .1) break;
      const key = delta > 0 ? 'KeyE' : 'KeyQ';
      await page.keyboard.down(key);
      try { await advance(Math.abs(delta) / 1.2); }
      finally { await page.keyboard.up(key); }
      await advance(.45);
    }
    const camera = (await play.state(READ)).camera;
    assert.ok(Math.abs(angleDifference(yaw, camera.yaw)) < .12, `Unexpected yaw ${camera.yaw}`);
    return camera;
  };

  await enterWorld(play);
  await wait(state => state.colony?.colonists.length === 3);
  const wallGuids = await assetGuids('buildings', ['wall', 'woodWall', 'brickWall', 'greenhouseWall']);
  const fenceGuids = await assetGuids('homestead', ['fence', 'fenceCorner', 'pastureGate']);
  await play.step('石墙两面、长墙拼接、转角和门窗', async () => {
    await loadFixture('wall');
    const state = await wait(s => s.pcg.windows > 0 && s.pcg.pendingTiles === 0);
    const run = state.colony.buildings.filter(b => b.kind === 'wall' && b.z === 13);
    assert.equal(run.length, 10);
    for (const b of run.filter(b => b.x > 12 && b.x < 21)) assert.equal(b.connections, 5);
    assert.deepEqual([byId(state, 'wall-12-13').connections, byId(state, 'wall-21-13').connections], [3, 6]);
    assert.ok(byId(state, 'door-14-19')?.doorOpen);
    assert.ok(state.pcg.layout.groups.some(group => group.axis === 'x' && group.plane === 13));
    await readyModels(wallGuids);
    await frame();
    assert.ok((await orbit(Math.PI + .18)).eye[2] < 13);
    await shot('01-stone-wall-outside');
    assert.ok((await orbit(.18)).eye[2] > 13.5);
    await shot('02-stone-wall-inside');
    await orbit(.92);
    await shot('03-long-wall-corners-and-openings');
  });

  await play.step('栅栏两个方向、L 形转角和高度落差', async () => {
    await loadFixture('fence');
    const state = await wait(s => byId(s, 'fence-21-15')?.complete);
    assert.deepEqual([byId(state, 'fence-16-15').y, byId(state, 'fence-17-15').y], [6, 5]);
    assert.equal(byId(state, 'fence-20-15')?.complete, true);
    assert.equal(byId(state, 'fence-21-16')?.complete, true);
    assert.equal(byId(state, 'pastureGate-21-19')?.rotation, 1);
    await readyModels(fenceGuids);
    await frame();
    assert.ok((await orbit(.60)).eye[2] > 15.5);
    await shot('04-fence-corner-inside');
    assert.ok((await orbit(Math.PI + .60)).eye[2] < 15.5);
    await shot('05-fence-corner-outside-and-step');
  });

  await play.step('重新进入后保留墙面与开口', async () => {
    await loadFixture('wall');
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key) || 'null')?.colony.buildings[0]?.id === 'wall-12-13', SAVE);
    await play.reload();
    await enterWorld(play);
    await wait(s => byId(s, 'wall-12-13')?.connections === 3 && s.pcg.windows > 0 && s.pcg.pendingTiles === 0);
    await readyModels(wallGuids);
    await frame();
    await orbit(Math.PI + .18);
    await shot('06-stone-wall-reloaded');
  });
}
