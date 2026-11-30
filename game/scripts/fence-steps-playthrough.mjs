import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { createFacadeTerrainFixture } from './facade-playthrough.mjs';
import { enterWorld } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2.manual';

export default async function fenceSteps(play) {
  const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const terrain = JSON.parse(createFacadeTerrainFixture());
  const [width, , depth] = terrain.size;
  for (const edit of terrain.edits) {
    const [index] = edit;
    const x = index % width, z = Math.floor(index / width) % depth;
    const y = Math.floor(index / (width * depth));
    if (y === 5 && (x < 17 || z < 17)) edit[1] = 1;
    if (y === 6 && x < 17 && z < 17) edit[1] = 1;
  }
  const world = VoxelWorld.deserialize(JSON.stringify(terrain));
  for (const tree of world.getTrees()) world.removeTree(tree.id, { recordHistory: false });
  const colony = new ColonySimulation(world).serialize();
  for (const key of ['jobs', 'buildings', 'items', 'zones', 'crops', 'terrainPlans', 'warehouseStacks']) colony[key] = [];
  colony.speed = 0;
  for (const [i, resident] of colony.colonists.entries()) {
    Object.assign(resident, { position: i ? [25.5 + i, 5, 18.5] : [18.5, 5, 17.5], path: [], personal: null, destination: null,
      jobId: null, hunger: 100, rest: 100, recreation: 100 });
    resident.priorities.construct = 1;
  }
  for (let x = 14; x <= 23; x++) for (let z = 13; z <= 22; z++) {
    if (x !== 14 && x !== 23 && z !== 13 && z !== 22) continue;
    colony.buildings.push({ id: `fence-${x}-${z}`, kind: 'fence', x, y: world.terrainHeight(x, z), z,
      w: 1, h: 1, d: 1, rotation: 0, complete: true, progress: 1, phase: 'completed',
      reserved: {}, powered: false, comfort: 0, roomId: null });
  }

  const { page } = play;
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 15000 });
  const advance = seconds => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const find = (s, x, z) => s.colony?.buildings.find(b => b.x === x && b.z === z);
  const capture = async name => assert.equal((await play.screenshot(name)).rendered, true);
  const load = async () => {
    await page.locator('#load').evaluate(button => button.click());
    const confirm = page.getByRole('button', { name: '确认读取', exact: true });
    if (await confirm.isVisible()) await confirm.click();
  };
  const zoom = async () => {
    await returnToMap(play);
    await play.mouse.move([.5, .46]);
    for (let i = 0; i < 12 && (await play.state(READ)).camera.distance > 16; i++) {
      await page.mouse.wheel(0, -240);
      await advance(.15);
    }
  };

  await play.step('跨台阶的栅栏接合', async () => {
    if (await page.getByTestId('intro-go').isVisible()) await enterWorld(play);
    await wait(s => s.colony?.colonists.length);
    await page.evaluate(([key, save]) => localStorage.setItem(key, JSON.stringify(save)),
      [SAVE, { version: 2, voxel: world.serialize(), colony }]);
    await load();
    const s = await wait(s => find(s, 23, 17)?.id === 'fence-23-17');
    assert.deepEqual([find(s, 23, 16).y, find(s, 23, 17).y], [6, 5]);
    assert.deepEqual([find(s, 16, 22).y, find(s, 17, 22).y], [6, 5]);
    await zoom();
    await capture('01-connected');
    await page.locator('#save').evaluate(button => button.click());
  });

  await play.step('拆除低侧栅栏时移除延伸柱', async () => {
    const s = await play.state(READ);
    const { width, height } = page.viewportSize();
    const project = mapProjection(s.camera.eye, s.camera.target, width / height, Math.tan(Math.PI / 8));
    let target;
    for (const y of [5.95, 5.75, 5.5, 5.25]) {
      const point = project.project(23.5, y, 17.5);
      await play.mouse.move(point);
      if ((await advance(.1)).hoverBuildingId === 'fence-23-17') {
        target = point;
        break;
      }
    }
    assert.ok(target, '未找到低侧栅栏');
    await play.mouse.click(target, { button: 'right' });
    await wait(s => s.selectedBuildingId === 'fence-23-17');
    await page.getByTestId('building-demolish').click();
    await page.getByTestId('speed-3').evaluate(button => button.click());
    let state = await advance(.1);
    for (let i = 0; i < 40 && find(state, 23, 17); i++) state = await advance(1);
    assert.equal(find(state, 23, 17), undefined);
    await page.getByTestId('speed-0').evaluate(button => button.click());
    await returnToMap(play);
    await capture('02-demolished');
  });

  await play.step('读档后恢复跨台阶接合', async () => {
    await load();
    await wait(s => find(s, 23, 17)?.complete);
    await zoom();
    await capture('03-reloaded');
  });
}
