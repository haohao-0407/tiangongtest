import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { enterWorld, openGameMenu, reloadWorld } from './enter-world.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';
const SEED = '草场-159';
const GROUND = 7;
const SPECS = {
  large: [20, 24, 8, 6],
  full: [29, 25, 6, 3],
  small: [27, 19, 3, 3],
  building: [17, 17, 5, 5],
};
const INDEPENDENT_FENCE = 'playthrough-independent-fence';

async function fixture(releaseOnly) {
  const { VoxelWorld, BLOCK } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const width = 48, height = 24, depth = 48;
  const base = new VoxelWorld(SEED, { width, height, depth });
  const terrain = JSON.parse(base.serialize());
  terrain.trees = [];
  for (let y = 1; y < height; y++) for (let z = 17; z < 33; z++) for (let x = 15; x < 36; x++) {
    const pool = releaseOnly && x === 23 && z === 31 && y === GROUND;
    const block = pool ? BLOCK.Water : y >= GROUND ? BLOCK.Air : y === GROUND - 1 ? BLOCK.Grass : BLOCK.Dirt;
    if (base.get(x, y, z) !== block) terrain.edits.push([x + width * (z + depth * y), block]);
  }
  const world = VoxelWorld.deserialize(JSON.stringify(terrain));
  const sim = new ColonySimulation(world), save = sim.serialize();
  Object.assign(save, { speed: 0, time: 120, buildings: [], zones: [], items: [], crops: [], jobs: [], terrainPlans: [], warehouseStacks: [] });
  save.colonists.forEach((resident, i) => {
    Object.assign(resident, { position: [23.5+i, GROUND, 22.5], schedule: 'day', hunger: 100, health: 100, rest: 100, recreation: 100 });
    for (const job in resident.priorities) resident.priorities[job] = job === 'haul' ? 1 : 0;
  });
  sim.load(save);
  for (const [x, z, w, d] of Object.values(SPECS)) {
    const result = sim.command({ action: 'designate', kind: 'pasture', x, z, w, d });
    assert.ok(result.ok, result.message);
  }
  if (releaseOnly) {
    const planned = sim.command({ action: 'build', kind: 'wall', x: 26, z: 31, target: GROUND });
    assert.ok(planned.ok, planned.message);
  }
  const colony = sim.serialize();
  const [x, z, w, d] = SPECS.building;
  let mixed = 0;
  for (const building of colony.buildings) {
    if (releaseOnly && building.kind === 'wall') continue;
    if (building.x >= x && building.x < x+w && building.z >= z && building.z < z+d) {
      if (mixed++ === 0) Object.assign(building, { reserved: { wood: 1 }, phase: 'constructing', progress: .25 });
      if (mixed !== 2 && mixed !== 3) continue;
    }
    Object.assign(building, { complete: true, phase: 'completed', progress: 1, reserved: {} });
  }
  colony.buildings.push({ ...colony.buildings.find(b => b.kind === 'fence' && b.complete), id: INDEPENDENT_FENCE, x: 17, z: 24 });
  colony.jobs = [];
  return { version: 2, voxel: world.serialize(), colony };
}

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function pastureGrab(play, releaseOnly = false) {
  releaseOnly = releaseOnly === true;
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const { pastureUsed } = await tsImport('../assets/colony/pasture.ts', import.meta.url);
  const { BUILDING_DEFS } = await tsImport('../assets/colony/contracts.ts', import.meta.url);
  const { page } = play, { width, height } = page.viewportSize();
  const file = await fixture(releaseOnly);
  const read = () => play.state(READ);
  async function wait(predicate, timeoutMs = 12000) {
    for(let attempt=0;;attempt++) {
      try { return await play.waitFor(predicate, { read: READ, timeoutMs }); }
      catch(error) {
        if(attempt>=2||!(error?.reason==='state-unavailable'||/Reading game projection/.test(error?.message??''))) throw error;
        await play.advance(.25);
      }
    }
  }
  const advance = (seconds = .13) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const project = (state, x, y, z) => mapProjection(state.camera.eye, state.camera.target, width / height, Math.tan(Math.PI / 8)).project(x, y, z);
  const pen = (state, name) => state.colony.zones.find(zone => zone.x === SPECS[name][0] && zone.z === SPECS[name][1]);
  const label = (state, name) => state.animalGrab?.labels.find(entry => entry.id === pen(state, name).id);
  const pose = (state, id) => state.animalPoses.find(animal => animal.id === id);
  const pixelMove = point => page.mouse.move(point[0] * width, point[1] * height);
  const worldMove = async (x, y, z) => pixelMove(project(await read(), x, y, z));
  const readyInput = async () => {
    if (await page.locator('html').getAttribute('data-forgeax-input')) {
      await page.locator('html[data-forgeax-input="open"]').waitFor();
    }
  };
  const capture = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.equal((await play.screenshot(name)).rendered, true, name);
  };

  async function frame(x, z, zoom = 29) {
    for (let i = 0; i < 9; i++) {
      const { camera } = await read();
      if (Math.abs(camera.distance - zoom) < 3) break;
      await page.mouse.wheel(0, camera.distance > zoom ? -120 : 120);
      await advance(.12);
    }
    for (let i = 0; i < 18; i++) {
      const { camera } = await read();
      const dx = x - camera.target[0], dz = z - camera.target[2];
      if (Math.hypot(dx, dz) < 1.05) return;
      const sin = Math.sin(camera.yaw), cos = Math.cos(camera.yaw);
      const right = dx * cos - dz * sin, back = dx * sin + dz * cos;
      const sideways = Math.abs(right) > Math.abs(back), movement = sideways ? right : back;
      const key = sideways ? movement > 0 ? 'KeyD' : 'KeyA' : movement > 0 ? 'KeyS' : 'KeyW';
      await page.keyboard.down(key);
      try { await advance(Math.max(.05, Math.min(.6, Math.abs(movement) / (camera.distance * .32)))); }
      finally { await page.keyboard.up(key); }
      await advance(.06);
    }
    assert.fail(`普通地图镜头未能移动到 ${x}, ${z}`);
  }

  const bodyHeight = animal => ({ cow: .92, pig: .57, sheep: .68, chicken: .32 }[animal.kind] * (animal.young ? .62 : 1));

  const cursor = () => page.locator('canvas').first().evaluate(canvas => getComputedStyle(canvas).cursor);

  async function grab(id, expected = 'wild') {
    const animal = pose(await read(), id);
    assert.equal(animal?.state, expected);
    await pixelMove([.57, .5]);
    await frame(animal.x, animal.z, 23);
    const body = bodyHeight(animal);
    for (const [dx, dy, dz] of [[0, 0, 0], [0, -.1, 0], [0, .12, 0], [.1, 0, 0], [0, 0, .14], [0, 0, -.14]]) {
      await worldMove(animal.x+dx, animal.y+body+dy, animal.z+dz);
      await advance();
      if (releaseOnly && await cursor() !== 'grab') continue;
      await page.mouse.down();
      const state = await advance();
      if (state.animalGrab?.id === id) {
        if (releaseOnly) assert.equal(await cursor(), 'grabbing');
        assert.equal(pose(state, id).state, 'held');
        assert.ok(pose(state, id).y > animal.y + .65, 'pressing the animal lifts its visible model');
        return animal;
      }
      await page.mouse.up();
      assert.ok(!state.animalGrab, `Pressed ${id}, hit ${state.animalGrab?.id}`);
      await advance();
    }
    assert.fail(`Failed to pick ${id} from its displayed position`);
  }

  async function reject(id, name, point, status) {
    await worldMove(...point);
    const state = await advance();
    assert.equal(state.animalGrab?.id, id);
    await page.mouse.up();
    const next = await advance();
    assert.equal(next.animalGrab, null);
    assert.ok(next.status.includes(status), next.status);
    assert.equal(pose(next, id).state, 'wild');
    assert.equal(pen(next, 'large').pasture.animals.length, 0);
    await capture(name);
  }

  async function deposit(id, name, x, z) {
    await worldMove(x + .5, GROUND + .012, z + .5);
    await wait(s => label(s, name)?.landing);
    await page.mouse.up();
    const state = await advance();
    assert.equal(state.animalGrab, null);
    assert.equal(pose(state,id)?.state, 'home', state.status);
    const animal = pen(state, name).pasture.animals.find(entry => entry.id === id);
    assert.deepEqual([animal.x, animal.z, animal.homeX, animal.homeZ], [x, z, x, z]);
    assert.equal(state.animalPoses.filter(a => a.id === id).length, 1);
    assert.ok(!state.colony.jobs.some(job => job.type === 'herd' && job.targetId === id));
    await page.locator('.pasture-capacity-map').waitFor({ state: 'hidden' });
    return state;
  }

  await enterWorld(play);
  await readyInput();
  await page.evaluate(value => window.__wbSend('load', { data: JSON.stringify(value) }), file);
  const initial = await wait(s => s.seed === SEED && s.colony.speed === 0 && pen(s, 'large')?.pasture.ready);
  const [cow, orderedCow] = initial.animalPoses.filter(a => a.kind === 'cow').map(a => a.id);
  const sheep = initial.animalPoses.find(a => a.kind === 'sheep').id;
  const pig = initial.animalPoses.find(a => a.kind === 'pig' && !a.young).id;
  const chick = initial.animalPoses.find(a => a.kind === 'chicken' && a.young).id;
  async function exposePastureFloor() {
    // Use the normal orbit control to see the one-tile floor over its perimeter.
    for(let i=0;i<4&&(await read()).camera.pitch<=1.05;i++) {
      await pixelMove([.68, .34]);
      await advance();
      await page.mouse.down({ button: 'middle' });
      await advance();
      await page.mouse.move(width*.68, height*.52, { steps: 6 });
      await advance();
      await page.mouse.up({ button: 'middle' });
      await advance();
    }
    assert.ok((await read()).camera.pitch>1.05,'orbit input exposes the smallest pasture floor');
  }
  await exposePastureFloor();

  if (releaseOnly === true) {
    const chickId = chick;
    await grab(chickId);
    await frame(25, 26, 24);
    await reject(chickId, 'animal-release-01-wild-reject', [25.5, GROUND, 31.5], '牧场内部');
    await grab(chickId);
    await frame(25, 26, 24);
    const original = pen(await deposit(chickId, 'large', 23, 27), 'large').pasture.animals[0];
    const sourceOnly = s => {
      assert.deepEqual(pen(s, 'large').pasture.animals, [original]);
      assert.equal(pose(s, chickId).state, 'home');
      assert.equal(s.animalPoses.filter(a => a.id === chickId).length, 1);
    };
    const dropAt = async (point, name) => {
      await worldMove(...point);
      const held = await advance();
      assert.equal(held.animalGrab?.id, chickId);
      assert.equal(held.animalGrab.releaseLanding, null);
      await page.mouse.up();
      const state = await advance();
      assert.equal(state.animalGrab, null);
      assert.match(state.status, /牧场内部|占用/);
      sourceOnly(state);
      assert.notEqual(await cursor(), 'grabbing');
      await capture('animal-release-02-' + name);
    };
    await play.step('reject-fence-gate-water-wall-resident-and-void', async () => {
      const [gx, gz] = pen(await read(), 'large').pasture.gate;
      for (const [name, point] of [
        ['fence', [23.5, GROUND + .55, 29.5]],
        ['gate', [gx + .5, GROUND + .6, gz + .5]],
        ['water', [23.5, GROUND + 1, 31.5]],
        ['blueprint', [26.5, GROUND + .01, 31.5]],
        ['resident', [23.5, GROUND + .01, 22.5]],
      ]) {
        await grab(chickId, 'home');
        await frame(25, 26, 24);
        await dropAt(point, name);
      }
      await grab(chickId, 'home');
      await frame(1, 25, 28);
      await dropAt([-.9, GROUND, 25], 'void');
    });
    await play.step('cancel-with-escape-build-tool-and-pointer-exit', async () => {
      for (const [name, action] of [
        ['escape', () => page.keyboard.press('Escape')],
        ['tool', () => page.keyboard.press('KeyB')],
        ['pointer', () => page.mouse.move(width * .5, -8)],
      ]) {
        await grab(chickId, 'home');
        await action();
        const state = await wait(s => !s.animalGrab);
        sourceOnly(state);
        await page.mouse.up();
        await advance();
        assert.notEqual(await cursor(), 'grabbing');
        await capture('animal-release-03-' + name);
        if (name === 'tool') {
          assert.notEqual(await cursor(), 'grab');
          await page.keyboard.press('Escape');
          await wait(s => s.tool === 'inspect');
        }
      }
    });
    const [x, y, z] = [25, GROUND, 31];
    await play.step('release-the-same-animal-and-free-half-a-capacity-unit', async () => {
      const aimRelease = async () => {
        await grab(chickId, 'home');
        await frame(25, 29, 24);
        await worldMove(x + .5, y + .01, z + .5);
        return wait(s => s.animalGrab?.releaseLanding?.join(',') === [x, y, z].join(','));
      };
      const held = await aimRelease();
      assert.ok(pose(held, chickId).y > y + .65);
      assert.equal(await cursor(), 'grabbing');
      await capture('animal-release-04-follow-and-landing-marker');
      if (!(await read()).animalGrab) { await page.mouse.up(); await aimRelease(); }
      await page.mouse.up();
      const landed = await advance(.35);
      const animal = pose(landed, chickId);
      assert.match(landed.status, /放归野外/);
      assert.deepEqual([animal.id, animal.kind, animal.young, animal.female], [original.id, original.kind, original.young, original.female]);
      assert.deepEqual([animal.state, animal.released, animal.x, animal.y, animal.z], ['wild', true, x + .5, y, z + .5]);
      assert.equal(pen(landed, 'large').pasture.animals.length, 0);
      assert.equal(pastureUsed(pen(landed, 'large').pasture), 0);
      assert.equal(landed.animalPoses.filter(a => a.id === chickId).length, 1);
      await capture('animal-release-04-landing-and-empty-pasture');
    });
    await play.step('save-reload-roam-and-return-the-same-juvenile-to-a-second-pasture', async () => {
      await page.locator('#main-settings').click();
      await page.locator('#options-world').click();
      await page.locator('#save').click();
      await page.waitForFunction(([key, id]) => JSON.parse(localStorage.getItem(key + '.manual') ?? 'null')
        ?.colony.releasedAnimals?.some(animal => animal.id === id), [SAVE, chickId]);
      await reloadWorld(play);
      await readyInput();
      const loaded = await wait(s => s.seed === SEED && pose(s, chickId)?.released);
      assert.deepEqual([pose(loaded, chickId).x, pose(loaded, chickId).z], [x + .5, z + .5]);
      assert.equal(loaded.animalPoses.filter(a => a.id === chickId).length, 1);
      await exposePastureFloor();
      await pixelMove([.55, .5]);
      await frame(4, 24, 45);
      assert.equal(pose(await read(), chickId).released, true);
      await frame(25, 28, 23);
      await capture('animal-release-05-return-after-camera-and-reload');
      await page.getByTestId('speed-3').evaluate(button => button.click());
      let moving;
      for (let i = 0; i < 30; i++) {
        moving = pose(await advance(.35), chickId);
        if (Math.hypot(moving.x - x - .5, moving.z - z - .5) > .2) break;
      }
      assert.ok(Math.hypot(moving.x - x - .5, moving.z - z - .5) > .2, 'released animal moves away from its landing center');
      await page.getByTestId('speed-0').evaluate(button => button.click());
      await wait(s => s.colony.speed === 0);
      await capture('animal-release-06-active-around-landing');
      await grab(chickId);
      await frame(26, 24, 24);
      const returned = await deposit(chickId, 'small', 28, 20);
      const recaptured = pen(returned, 'small').pasture.animals[0];
      assert.deepEqual([recaptured.id, recaptured.kind, recaptured.young, recaptured.female, recaptured.readyAt],
        [original.id, original.kind, original.young, original.female, original.readyAt]);
      assert.equal(pastureUsed(pen(returned, 'small').pasture), .5);
      await capture('animal-release-07-recaptured-in-second-pasture');
    });
    return;
  }

  await play.step('resident-order-still-reserves-capacity', async () => {
    const animal = pose(initial, orderedCow);
    await pixelMove([.57, .5]);
    await frame(animal.x, animal.z, 28);
    await openGameMenu(play, 'plan');
    await page.getByTestId('herd-' + pen(initial, 'full').id).click();
    await page.locator('#workspace').waitFor({ state: 'hidden' });
    await wait(s => s.tool === 'herd:' + pen(initial, 'full').id);
    await worldMove(animal.x, animal.y + bodyHeight(animal), animal.z);
    await advance();
    await page.mouse.down(); await advance(); await page.mouse.up();
    const ordered = await wait(s => pen(s, 'full').pasture.animals.some(a => a.id === orderedCow && a.state === 'ordered'));
    assert.ok(ordered.colony.jobs.some(job => job.type === 'herd' && job.targetId === orderedCow));
    assert.equal(ordered.animalGrab, null);
    await capture('pasture-grab-01-resident-order');
    await page.keyboard.press('Escape');
    await wait(s => s.tool === 'inspect');
    const close = page.locator('#panel-close');
    if (await close.isVisible()) await close.click();
  });

  await play.step('hold-follow-centered-figures-and-full-pasture', async () => {
    const from = await grab(cow);
    await frame(25, 24, 29);
    await worldMove(24.5, GROUND, 28.5);
    const state = await wait(s => label(s, 'large')?.landing && s.animalGrab?.labels.length === 4);
    assert.ok(Math.hypot(pose(state, cow).x-from.x, pose(state, cow).z-from.z) > 5);
    for (const [name, used, capacity, fits, status] of [
      ['large', 0, 24, 6, 'available'], ['full', 4, 4, 0, 'full'],
      ['small', 0, 1, 0, 'too-small'], ['building', 0, 9, 2, 'building'],
    ]) {
      const entry = label(state, name), [x, z, w, d] = SPECS[name];
      assert.deepEqual([entry.used, entry.capacity, entry.fits, entry.status], [used, capacity, fits, status]);
      const center = project(state, x + w / 2, GROUND + .05, z + d / 2);
      entry.point.forEach((axis, i) => assert.ok(Math.abs(axis - center[i]) < .012));
      const marker = page.locator('[data-pasture-capacity="' + entry.id + '"]');
      assert.equal(await marker.locator('strong').textContent(), used + '/' + capacity);
      assert.match(await marker.textContent(), new RegExp('剩余 ' + (capacity - used)));
      assert.equal(await marker.evaluate(node => getComputedStyle(node).pointerEvents), 'none');
    }
    await capture('pasture-grab-02-lift-and-centered-capacity');
    // A compositor checkpoint can clear the owner's input lease while a button is down.
    if ((await read()).animalGrab) await page.keyboard.press('Escape');
    await page.mouse.up();
    await wait(s => !s.animalGrab);
    if (await page.locator('#pause-menu').isVisible()) {
      await page.locator('#pause-resume').click();
      await page.getByTestId('speed-0').evaluate(button => button.click());
      await wait(s => s.colony.speed === 0);
    }
    await grab(cow);
    await frame(25, 24, 29);
    await reject(cow, 'pasture-grab-03-full-release', [30.5, GROUND, 26.5], '剩余容量不足');
  });

  await play.step('fence-gate-outside-building-and-size-reject-drops', async () => {
    const gate = pen(await read(), 'large').pasture.gate;
    for (const [test, point, status] of [
      ['fence', [23.5, GROUND+.65, 29.5], '牧场内部'],
      ['gate', [gate[0]+.5, GROUND+.5, gate[1]+.5], '牧场内部'],
      ['outside', [25.5, GROUND, 31.5], '牧场内部'],
      ['building', [19.5, GROUND, 19.5], '完成牧场围栏'],
      ['too-small', [28.5, GROUND, 20.5], '剩余容量不足'],
    ]) {
      await grab(cow);
      await frame(25, 24, 29);
      await reject(cow, 'pasture-grab-04-' + test, point, status);
    }
  });

  await play.step('escape-mode-and-pointer-loss-cancel', async () => {
    await grab(cow);
    await page.keyboard.press('Escape');
    await wait(s => !s.animalGrab && pose(s, cow).state === 'wild');
    assert.ok(!await page.locator('#pause-menu').isVisible());
    await page.mouse.up();
    await capture('pasture-grab-05-escape');
    await grab(cow);
    await page.keyboard.press('KeyB');
    await wait(s => !s.animalGrab && s.tool === 'build:wall' && pose(s, cow).state === 'wild');
    await page.mouse.up();
    await capture('pasture-grab-06-mode-switch');
    await page.keyboard.press('Escape');
    await wait(s => s.tool === 'inspect');
    await grab(cow);
    await page.mouse.move(width*.5, -8);
    await wait(s => !s.animalGrab && pose(s, cow).state === 'wild');
    await page.mouse.up();
    await capture('pasture-grab-07-pointer-loss');
  });

  await play.step('four-species-enter-directly-and-juvenile-costs-half', async () => {
    await grab(chick);
    await frame(25, 24, 29);
    assert.equal(label(await read(), 'small').fits, 2);
    await deposit(chick, 'small', 28, 20);
    await capture('pasture-grab-08-young-chicken-home');
    for (const [id, kind, x, z] of [[cow, 'cow', 23, 27], [pig, 'pig', 24, 27], [sheep, 'sheep', 25, 27]]) {
      await grab(id);
      await frame(25, 24, 29);
      const state = await deposit(id, 'large', x, z);
      assert.equal(pose(state, id).kind, kind);
      await capture('pasture-grab-09-' + kind + '-home');
    }
    const state = await read();
    assert.equal(pastureUsed(pen(state, 'large').pasture), 9);
    assert.equal(pastureUsed(pen(state, 'small').pasture), .5);
  });

  await play.step('move-a-resident-animal-and-recycle-the-empty-pasture', async () => {
    const occupied=pen(await read(), 'small');
    await openGameMenu(play,'plan');
    await page.getByTestId('cancel-'+occupied.id).waitFor({state:'hidden'});
    await page.locator('#panel-close').click();
    const original=occupied.pasture.animals[0];
    await grab(chick, 'home');
    await frame(25, 24, 29);
    await worldMove(23.5, GROUND+.012, 27.5);
    const hovered = await advance();
    assert.equal(label(hovered, 'large').landing, false, 'the occupied cow cell is excluded');
    await page.mouse.up();
    const refused = await advance();
    assert.match(refused.status, /占用/);
    assert.deepEqual(pen(refused, 'small').pasture.animals, [original]);
    await grab(chick, 'home');
    await frame(25, 24, 29);
    const moved=await deposit(chick, 'large', 24, 28);
    assert.deepEqual(pen(moved, 'small').pasture.animals, []);
    assert.equal(pastureUsed(pen(moved, 'large').pasture), 9.5);
    assert.equal(pen(moved, 'large').pasture.animals.find(a=>a.id===chick).readyAt, original.readyAt);
    await capture('pasture-grab-12-moved-animal');

    for (const [name, screenshot] of [['small', '13-recycled-complete'], ['building', '14-recycled-mixed']]) {
      const before=await read(), zone=pen(before,name);
      const [x,z,w,d]=SPECS[name];
      const boundary=before.colony.buildings.filter(b=>b.x>=x&&b.x<x+w&&b.z>=z&&b.z<z+d);
      const outside=before.colony.buildings.filter(b=>!boundary.includes(b)).map(b=>b.id);
      const wood=boundary.reduce((sum,b)=>sum+(b.complete?BUILDING_DEFS[b.kind].cost.wood:0),0);
      const reserved=boundary.reduce((sum,b)=>sum+(b.reserved.wood??0),0);
      await openGameMenu(play,'plan');
      await page.getByTestId('cancel-'+zone.id).click();
      const after=await wait(s=>!pen(s,name));
      assert.deepEqual(after.colony.buildings.map(b=>b.id),outside);
      assert.ok(outside.includes(INDEPENDENT_FENCE));
      assert.equal(after.colony.resources.wood,before.colony.resources.wood+reserved+Math.floor(wood*.8));
      assert.ok(!after.colony.items.some(i=>i.resource==='building:fence'||i.resource==='building:pastureGate'));
      assert.ok(!after.colony.jobs.some(j=>boundary.some(b=>b.id===j.targetId)));
      await page.locator('#panel-close').click();
      await capture('pasture-grab-'+screenshot);
    }
  });

  await play.step('save-load-keeps-homes-and-cancels-the-held-animal', async () => {
    const saved = await read();
    const remaining = saved.animalPoses.find(animal => animal.state === 'wild').id;
    await grab(remaining);
    await page.locator('#save').evaluate(button => button.click());
    await page.waitForFunction(key => {
      const save = JSON.parse(localStorage.getItem(key + '.manual') ?? 'null');
      return save?.colony.zones.flatMap(zone => zone.pasture?.animals ?? []).filter(a => a.state === 'home').length === 4;
    }, SAVE);
    await page.evaluate(key => window.__wbSend('load', { data: localStorage.getItem(key + '.manual') }), SAVE);
    await wait(s => !s.animalGrab && pose(s, remaining).state === 'wild');
    await page.mouse.up();
    await reloadWorld(play);
    await readyInput();
    const restored = await wait(s => s.seed === SEED && s.colony.speed === 0 && pose(s, cow)?.state === 'home');
    assert.equal(restored.animalGrab, null);
    assert.equal(pose(restored, remaining).state, 'wild');
    assert.equal(pose(restored, orderedCow).state, 'ordered');
    for (const name of ['large', 'full']) assert.deepEqual(pen(restored, name).pasture.animals, pen(saved, name).pasture.animals);
    for (const name of ['small', 'building']) assert.equal(pen(restored, name), undefined);
    assert.equal(restored.colony.resources.wood,saved.colony.resources.wood);
    await frame(25, 24, 22);
    await capture('pasture-grab-10-reloaded-homes');
  });

  await play.step('resident-can-finish-the-original-order-after-reload', async () => {
    await page.getByTestId('speed-6').evaluate(button => button.click());
    await wait(s => s.colony.speed === 6);
    for (let i = 0; i < 30 && pose(await read(), orderedCow).state !== 'home'; i++) await advance(5);
    const state = await read();
    assert.equal(pose(state, orderedCow).state, 'home');
    assert.ok(!state.colony.jobs.some(job => job.type === 'herd' && job.targetId === orderedCow));
    for (const [name, spec] of Object.entries(SPECS).filter(([name])=>name==='large'||name==='full')) {
      const [x,z,w,d]=spec;
      for (const a of pen(state,name).pasture.animals) {
        const p=pose(state,a.id);
        assert.equal(p.state,'home');
        assert.ok(p.x>x+1&&p.x<x+w-1&&p.z>z+1&&p.z<z+d-1, a.id);
      }
    }
    await page.getByTestId('speed-0').evaluate(button => button.click());
    await wait(s => s.colony.speed === 0);
    await capture('pasture-grab-11-resident-finished');
  });
}
