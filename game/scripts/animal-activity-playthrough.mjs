import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tsImport } from 'tsx/esm/api';
import { enterWorld, reloadWorld } from './enter-world.mjs';
import { returnToMap } from './return-to-map.mjs';

const READ = 'voxel.world';
const SAVE = 'homestead.colony.v2';
const WILD_GROUP = ['pig-33-53', 'pig-39-57', 'pig-32-50'];
const inMotion = animal => animal.action === 'walk' &&
  Math.max(Math.abs(animal.x % 1 - .5), Math.abs(animal.z % 1 - .5)) > .08;
const mixed = animals => animals.some(inMotion) && animals.some(animal => animal.action !== 'walk');
const cell = animal => [Math.floor(animal.x), Math.floor(animal.z)].join(',');
const pen = state => state.colony.zones.find(zone => zone.pasture);

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function animalActivity(play) {
  const { VoxelWorld } = await tsImport('../assets/voxel/model.ts', import.meta.url);
  const { ColonySimulation } = await tsImport('../assets/colony/simulation.ts', import.meta.url);
  const { mapProjection } = await tsImport('../assets/voxel/zone-selection.ts', import.meta.url);
  const { pastureLayout } = await tsImport('../assets/colony/pasture.ts', import.meta.url);
  const { page } = play, { width, height } = page.viewportSize();
  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 15000 });
  const advance = (seconds = .15) => play.advance(seconds, { read: READ, stepSeconds: .05 });
  const project = ({ camera }, x, y, z) => mapProjection(camera.eye, camera.target, width / height, Math.tan(Math.PI / 8)).project(x, y, z);
  const speed = async value => {
    await page.getByTestId(`speed-${value}`).evaluate(button => button.click());
    await wait(s => s.colony.speed === value);
    return advance();
  };
  const readyInput = async () => {
    const html = page.locator('html');
    if (await html.getAttribute('data-forgeax-input')) await page.locator('html[data-forgeax-input="open"]').waitFor();
  };
  const load = async (fixture, predicate) => {
    await page.evaluate(([key, save]) => localStorage.setItem(key, JSON.stringify(save)), [SAVE, fixture]);
    await reloadWorld(play);
    await readyInput();
    return wait(s => s.colony?.speed === 0 && predicate(s));
  };
  const capture = async name => {
    await play.mouse.move([.68, .2]);
    await advance();
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.equal((await play.screenshot(name)).rendered, true, name);
  };
  const frame = async (x, z) => {
    await returnToMap(play);
    await play.mouse.move([.6, .44]);
    await play.mouse.click([.6, .44], { button: 'middle' });
    await play.keyboard.press('KeyF');
    await wait(s => s.camera.distance === 47 && Math.abs(s.camera.yaw - Math.PI / 4) < .005);
    for (let i = 0; i < 10 && (await read()).camera.distance > 24; i++) {
      await page.mouse.wheel(0, -120);
      await advance();
    }
    for (let i = 0; i < 18; i++) {
      const { camera } = await read();
      const dx = x - camera.target[0], dz = z - camera.target[2];
      if (Math.hypot(dx, dz) < .8) return;
      const sine = Math.sin(camera.yaw), cosine = Math.cos(camera.yaw);
      const right = dx * cosine - dz * sine, back = dx * sine + dz * cosine;
      const sideways = Math.abs(right) > Math.abs(back), distance = sideways ? right : back;
      const key = sideways ? distance > 0 ? 'KeyD' : 'KeyA' : distance > 0 ? 'KeyS' : 'KeyW';
      const seconds = Math.max(.05, Math.min(.6, Math.abs(distance) / (camera.distance * .32)));
      await page.keyboard.down(key);
      try { await advance(seconds); } finally { await page.keyboard.up(key); }
      await advance(.1);
    }
    assert.fail(`Could not center the normal map camera at ${x},${z}`);
  };
  const onScreen = (s, animals) => animals.every(a => {
    const [x, y] = project(s, a.x, a.y + .45, a.z);
    return x > .14 && x < .86 && y > .12 && y < .82;
  });
  const observe = async ({ ids, limit, check, minimum, match }) => {
    const select = state => ids.map(id => {
      const matches = state.animalPoses.filter(animal => animal.id === id);
      assert.equal(matches.length, 1, `Expected one rendered model for ${id}`);
      return matches[0];
    });
    const visited = new Map(ids.map(id => [id, new Set()]));
    let count = 0;
    const actions = new Set();
    const started = await speed(3);
    const originalCounts = started.wildAnimals;
    const stopAt = started.colony.time + limit;
    let s = started;
    for (let step = 0; step < 220 && s.colony.time < stopAt; step++) {
      const animals = select(s);
      assert.deepEqual(s.wildAnimals, originalCounts);
      check(s, animals);
      for (const animal of animals) { visited.get(animal.id).add(cell(animal)); actions.add(animal.action); }
      count = [...visited.values()].filter(cells => cells.size >= 3).length;
      if (count >= minimum && onScreen(s, animals) && match(animals)) {
        const paused = await speed(0), frozen = select(paused);
        check(paused, frozen);
        if (onScreen(paused, frozen) && match(frozen)) return { frozen, count, actions: [...actions].sort() };
        s = await speed(3);
      }
      s = await advance(.22);
    }
    assert.fail(`No on-screen mixed activity by ${s.colony.time}. ${count} animals visited at least three cells.`);
  };

  await enterWorld(play);
  await readyInput();
  const wildWorld = new VoxelWorld('valley', { width: 96, height: 20, depth: 90 });
  const wildSim = new ColonySimulation(wildWorld);
  wildSim.command({ action: 'speed', value: 0 });
  await load({ version: 2, voxel: wildWorld.serialize(), colony: wildSim.serialize() }, s => s.seed === 'valley' && s.animalPoses?.length);
  const wild = await play.step('wild-animals-walk-and-forage-in-one-frame', async () => {
    await frame(37.5, 55.25);
    const result = await observe({ ids: WILD_GROUP, limit: 115, minimum: 2,
      check: (_, animals) => assert.ok(animals.every(a => a.state === 'wild' && a.kind === 'pig')),
      match: animals => mixed(animals) && animals.some(a => a.action === 'forage'),
    });
    await capture('animals-01-wild-mixed-activities');
    return result;
  });

  const legacy = JSON.parse(await readFile(new URL('../docs/pasture-harvest-04-qa-2026-11-27/pasture-final-save.json', import.meta.url), 'utf8'));
  const initial = await load(legacy, s => s.seed === legacy.colony.worldSeed && pen(s)?.pasture.ready);
  const zone = pen(initial), ids = zone.pasture.animals.map(a => a.id);
  const interior = new Set(pastureLayout(zone).interior.map(cell => cell.join(',')));
  const gate = initial.colony.buildings.find(b => b.kind === 'pastureGate');
  const check = (s, animals) => {
    assert.equal(s.colony.buildings.find(b => b.id === gate.id).doorOpen, true);
    assert.deepEqual(pen(s).pasture.animals.map(a => a.id), ids);
    const blocked = new Set(s.colony.buildings.map(b => [b.x, b.z].join(',')));
    for (const animal of animals) {
      assert.equal(animal.state, 'home');
      assert.ok(interior.has(cell(animal)) && !blocked.has(cell(animal)), `${animal.id} at ${cell(animal)}`);
    }
  };
  const herd = await play.step('mixed-herd-roams-with-the-gate-open', async () => {
    await frame(21.5, 22.5);
    let aimed;
    for (const [dx, dy, dz] of [[.5, .65, .5], [.4, .8, .5], [.6, .9, .5], [.5, .35, .5]]) {
      const point = project(await read(), gate.x + dx, gate.y + dy, gate.z + dz);
      await play.mouse.move(point);
      if ((await advance()).hoverBuildingId === gate.id) { aimed = point; break; }
    }
    assert.ok(aimed, 'The standing pasture gate should be selectable');
    await play.mouse.click(aimed, { button: 'right' });
    await wait(s => s.selectedBuildingId === gate.id);
    await page.getByTestId('building-toggle-door').click();
    await wait(s => s.colony.buildings.find(b => b.id === gate.id).doorOpen);
    await returnToMap(play);
    const result = await observe({ ids, limit: 70, minimum: 3, check, match: mixed });
    await capture('animals-02-herd-inside-open-pasture');
    return result;
  });

  await play.step('manual-save-restores-the-same-in-progress-stride', async () => {
    const saved = await read();
    await page.locator('#save').evaluate(button => button.click());
    await page.waitForFunction(([key, time]) => {
      const colony = JSON.parse(localStorage.getItem(key + '.manual') ?? 'null')?.colony;
      return colony?.time === time && colony.speed === 0 && colony.zones.some(zone => zone.pasture?.animals.some(a => a.activity?.action === 'walk'));
    }, [SAVE, saved.colony.time]);
    await reloadWorld(play);
    await readyInput();
    const restored = await wait(s => s.colony.time === saved.colony.time && s.colony.speed === 0 && pen(s)?.id === zone.id);
    assert.deepEqual(restored.animalPoses.filter(a => ids.includes(a.id)), herd.frozen);
    check(restored, herd.frozen);
    await frame(21.5, 22.5);
    await capture('animals-03-reloaded-mid-stride');
    await speed(1);
    const resumed = await advance(1);
    const animals = resumed.animalPoses.filter(a => ids.includes(a.id));
    assert.notDeepEqual(animals.map(a => [a.x, a.z]), herd.frozen.map(a => [a.x, a.z]));
    check(resumed, animals);
    await speed(0);
    await capture('animals-04-resumed-after-reload');
  });
  return { wild: wild.actions, herd: herd.actions, wildWithThreeCells: wild.count, herdWithThreeCells: herd.count };
}
