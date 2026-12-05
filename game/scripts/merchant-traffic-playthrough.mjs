import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { crowdFixture, checkBodies, distance } from './crowd-fixture.mjs';
import { reloadWorld } from './enter-world.mjs';
import { guideFixture } from './guide-shop-playthrough.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';
const row = x => [x, 5, 25.5];

async function trafficFixture(kind) {
  const { sim, world } = await crowdFixture('cross');
  const colony = sim.serialize();
  const [worker, second, third] = colony.colonists;
  second.position = [19.5, 5, 28.5];
  third.position = [18.5, 5, 28.5];
  for (const c of [second, third]) {
    c.path = []; c.destination = null;
  }
  const door = { ...colony.buildings[0], id: 'corridor-door', kind: 'door', x: 23, z: 25, w: 1, d: 1, h: 2,
    doorOpen: true, ...(kind === 'idle' ? {doorCloseAt: colony.time + 1} : {}) };
  colony.buildings.push(door);
  const id = kind === 'idle' ? 'tailor' : 'guide';
  if (id === 'tailor') {
    colony.specialistMarket.progress.tailor.arrivalDay = 1;
    colony.specialistMarket.progress.tailor.sold = 6;
    colony.specialistMarket.walks.guide.position = [28.5, 5, 28.5];
    colony.buildings.push({...door, id: 'corridor-end', kind: 'wall', x: 27, doorOpen: undefined, doorCloseAt: undefined});
    worker.path = [...worker.path.slice(0, 7), [26.5, 5, 26.5], [26.5, 5, 27.5], [26.5, 5, 28.5]];
    worker.destination = worker.path.at(-1);
  }
  colony.specialistMarket.walks[id] = {
    position: row(kind === 'idle' ? 26.7 : 26.5),
    path: kind === 'idle' ? [] : [25, 24, 23, 22, 21, 20, 19, 18].map(x => row(x + .5)),
    retryAt: colony.time + 100,
  };
  sim.load(colony);
  return { sim, id, worker: worker.id, door: door.id, file: { version: 2, voxel: world.serialize(), colony: sim.serialize() } };
}

const merchant = (s, id) => id === 'guide' ? s.guideHousing : s.specialistMarket.merchants.find(m => m.id === id).housing;
const worker = (s, id) => s.colonists.find(c => c.id === id);
const doorway = (s, id) => s.buildings.find(b => b.id === id);
const passed = (kind, position) => kind === 'idle' ? position[2] > 28.3 : position[0] > 27.3;

function verifyBodies(colony) {
  const merchants = ['guide', 'tailor'].map(id => merchant(colony, id)).filter(Boolean);
  checkBodies([...colony.colonists, ...merchants], colony.buildings.filter(b => b.kind !== 'door' || !b.doorOpen));
}

if (process.argv.includes('--check-traffic')) {
  for (const kind of ['head-on', 'idle']) {
    const {sim, id, worker: resident, door} = await trafficFixture(kind);
    sim.command({action: 'speed', value: 1});
    let state, yielded, reloaded = false, rejoined = false;
    for (let i = 0; i < 120; i++) {
      sim.tick(.25);
      state = sim.snapshot();
      verifyBodies(state);
      if (distance(merchant(state, id).position, row(18.5)) < .03) rejoined = true;
      const save = sim.serialize();
      if (!reloaded && save.specialistMarket.walks[id].yielding && save.specialistMarket.walks[id].path.length) {
        yielded = merchant(state, id).position;
        sim.load(save);
        assert.deepEqual(sim.merchantPosition(id), yielded);
        reloaded = true;
      }
    }
    assert.ok(reloaded, 'the merchant should yield and preserve its pending move on reload');
    assert.ok(passed(kind, worker(state, resident).position));
    if (kind === 'head-on') assert.ok(rejoined, 'the merchant should resume its original route');
    else assert.equal(doorway(state, door).doorOpen, false);
    console.log(kind, { yielded, resident: worker(state, resident).position, merchant: merchant(state, id).position });
  }
  const {sim, file, worker: resident, door} = await trafficFixture('head-on');
  doorway(file.colony, door).doorOpen = false;
  const player = worker(file.colony, resident);
  player.position = row(24.5);
  player.path = [];
  player.destination = null;
  sim.load(file.colony);
  sim.possessColonist(resident);
  sim.command({action:'speed', value:1});
  for (let i = 0; i < 40; i++) {
    sim.tick(.25);
    const state = sim.snapshot();
    verifyBodies(state);
    assert.deepEqual(worker(state, resident).position, player.position);
    assert.equal(doorway(state, door).doorOpen, false);
  }
}

export default async function merchantTraffic(play) {
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const { page } = play;
  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, {read: READ, timeoutMs: 12000});
  const advance = seconds => play.advance(seconds, {read: READ, stepSeconds: .05});
  const speed = async n => {
    await page.getByTestId('speed-' + n).evaluate(button => button.click());
    return wait(s => s.colony.speed === n);
  };
  const capture = async name => {
    await page.evaluate(value => {document.documentElement.dataset.forgeaxCaptureReady = value;}, name);
    assert.equal((await play.screenshot(name)).rendered, true);
  };
  const load = async (file, ready) => {
    await page.evaluate(({key, file}) => localStorage.setItem(key, JSON.stringify(file)), {key: SAVE, file});
    await reloadWorld(play);
    return wait(s => s.colony?.speed === 0 && ready(s.colony));
  };
  const focus = async (x, z, zoom = 15) => {
    await play.mouse.move([.54,.44]);
    for (let i = 0; i < 12 && (await read()).camera.distance > zoom; i++) {
      await page.mouse.wheel(0, -220);
      await advance(.125);
    }
    for (let i = 0; i < 14; i++) {
      const { camera } = await read();
      const dx = x - camera.target[0], dz = z - camera.target[2];
      const right = dx * Math.cos(camera.yaw) - dz * Math.sin(camera.yaw);
      const forward = -dx * Math.sin(camera.yaw) - dz * Math.cos(camera.yaw);
      if (Math.hypot(dx, dz) < .8) return;
      const value = Math.abs(right) > Math.abs(forward) ? right : forward;
      const key = value === right ? (value > 0 ? 'KeyD' : 'KeyA') : (value > 0 ? 'KeyW' : 'KeyS');
      await page.keyboard.down(key);
      try { await advance(Math.max(.125, Math.min(1.5, Math.abs(value) / (camera.distance * .32)))); }
      finally { await page.keyboard.up(key); }
    }
  };
  const openMerchant = async id => {
    const {width, height} = page.viewportSize();
    const panel = page.locator('#workspace[data-panel="guide"]');
    // A wall can hide the merchant's torso after yielding. Approach the
    // visible top of the actor from more than one normal camera angle.
    await page.mouse.move(width * .55, height * .34);
    await page.mouse.down({button:'middle'});
    await page.mouse.move(width * .55, height * .65, {steps:10});
    await page.mouse.up({button:'middle'});
    await advance(.25);
    for (let attempt = 0; attempt < 4; attempt++) {
      const {camera, characters} = await read();
      const [x, y, z] = characters.merchants.find(m => m.id === id).position;
      const point = mapProjection(camera.eye, camera.target, width / height, Math.tan(Math.PI / 8)).project(x, y + 1.72, z);
      if (point.every(value => value > 0 && value < 1)) {
        await play.mouse.click(point, {button:'right'});
        await advance(.5);
        if (await panel.isVisible()) return;
        const inspector = page.locator('#inspector-close');
        if (await inspector.isVisible()) await inspector.click();
      }
      await page.keyboard.down('KeyE');
      try { await advance(1.3); } finally { await page.keyboard.up('KeyE'); }
    }
    assert.fail('Could not open the rendered merchant dialogue: ' + id);
  };
  const sameRenderPosition = (s, id) => {
    assert.deepEqual(s.characters.merchants.find(m => m.id === id).position, merchant(s.colony, id).position);
  };
  const baseline = process.env.MERCHANT_TRAFFIC_BASELINE === '1';
  for (const kind of baseline ? ['idle'] : ['head-on', 'idle']) {
    await play.step(kind === 'idle' ? 'idle tailor clears the corridor turn' : 'resident and guide pass at the door', async () => {
      const {file, id, worker: resident, door} = await trafficFixture(kind);
      await load(file, c => !!doorway(c, door));
      await focus(23.5, 25.5);
      const initial = await advance(.5);
      sameRenderPosition(initial, id);
      await speed(1);
      let state = initial;
      let staged, rejoined = false;
      for (let i = 0; i < 72; i++) {
        state = await advance(.25);
        verifyBodies(state.colony);
        const moving = merchant(state.colony, id).position;
        if (!baseline && kind === 'idle' && !staged && distance(moving, row(26.7)) > .12
          && Math.abs(moving[2] - 25.5) < .8 && !passed(kind, worker(state.colony, resident).position)) {
          const paused = await speed(0);
          await page.locator('#save').evaluate(button => button.click());
          await page.waitForFunction(({key, time, id}) => {
            const colony = JSON.parse(localStorage.getItem(key + '.manual') ?? 'null')?.colony;
            return colony?.time === time && colony.specialistMarket.walks[id].yielding;
          }, {key: SAVE, time: paused.colony.time, id});
          await reloadWorld(play);
          staged = await wait(s => s.colony?.speed === 0 && s.colony.time === paused.colony.time);
          assert.deepEqual(merchant(staged.colony, id).position, merchant(paused.colony, id).position);
          assert.deepEqual(worker(staged.colony, resident).position, worker(paused.colony, resident).position);
          await focus(25.5, 25.5);
          sameRenderPosition(await advance(.5), id);
          await capture('tailor-yield-saved-and-reloaded');
          await speed(1);
        }
        const crossed = passed(kind, worker(state.colony, resident).position);
        if (kind === 'head-on' && distance(moving, row(18.5)) < .45) rejoined = true;
        if (!baseline && crossed && (kind === 'idle' || rejoined)) break;
      }
      await speed(0);
      const final = await advance(.5);
      sameRenderPosition(final, id);
      const finalWorker = worker(final.colony, resident).position;
      const finalMerchant = merchant(final.colony, id).position;
      if (baseline) {
        assert.ok(!passed(kind, finalWorker));
        assert.ok(distance(finalWorker, finalMerchant) < .57);
        await focus(25.5, 25.5);
        await capture('idle-tailor-blocked-before-fix');
      } else {
        assert.ok(passed(kind, finalWorker));
        if (kind === 'head-on') assert.ok(rejoined);
        else {
          assert.ok(staged);
          assert.equal(doorway(final.colony, door).doorOpen, false);
          assert.ok(finalMerchant[2] < 25);
        }
        await capture(kind + '-passed');
        if (kind === 'idle') {
          await openMerchant(id);
          assert.match(await page.locator('#panel-title').innerText(), /裁缝/);
          await capture('tailor-dialogue-after-yield');
          await page.locator('#panel-close').click();
        }
      }
      console.log(kind, {resident: finalWorker, merchant: finalMerchant, doorOpen: doorway(final.colony, door).doorOpen});
    });
  }
  if (baseline) return;
  await play.step('ordinary resident delivers bread to the housed guide', async () => {
    const {sim, world} = await guideFixture(true);
    sim.command({action:'speed', value:1});
    for (let i = 0; i < 100; i++) sim.tick(.25);
    sim.command({action:'speed', value:0});
    const file = {version:2, voxel:world.serialize(), colony:sim.serialize()};
    const initial = await load(file, c => c.guideHousing.status === 'housed' && c.resources.bread === 14);
    const [x,,z] = initial.colony.guideHousing.position;
    assert.ok(z > 17 && x > 14 && x < 20, 'guide reached the assigned room through its door');
    await focus(x,z);
    await openMerchant('guide');
    const sale = page.getByTestId('guide-recycle-bread');
    await sale.click();
    await page.getByTestId('guide-confirm').click();
    await wait(s => s.colony.jobs.some(j => j.guideSale?.side === 'recycle' && j.guideSale.item === 'bread'));
    await page.locator('#panel-close').click();
    await speed(1);
    const resident = initial.colony.colonists[0].id;
    let assigned = false;
    for (let i = 0; i < 80; i++) {
      const state = await advance(.5);
      const job = state.colony.jobs.find(j => j.guideSale?.side === 'recycle');
      if (job?.assignedTo === resident && job.guideSale.inTransit === 1) assigned = true;
      if (!job) break;
    }
    const final = await speed(0);
    assert.ok(assigned);
    assert.ok(!final.colony.jobs.some(j => j.guideSale));
    assert.equal(final.colony.resources.bread, 13);
    assert.ok(final.colony.resources.silver > initial.colony.resources.silver);
    assert.ok(distance(worker(final.colony, resident).position, final.colony.guideHousing.position) <= 1.45);
    await capture('resident-delivered-to-housed-guide');
    console.log('delivery', {resident: worker(final.colony, resident).position,
      guide: final.colony.guideHousing.position, silver: final.colony.resources.silver});
  });
}
