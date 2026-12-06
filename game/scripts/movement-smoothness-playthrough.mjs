import assert from 'node:assert/strict';
import { crowdFixture, distance } from './crowd-fixture.mjs';
import { enterWorld, reloadWorld, setGameSpeed } from './enter-world.mjs';
import { possessResident } from './select-resident.mjs';

const READ = 'voxel.world';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function movementSmoothness(play) {
  const { page } = play;
  const { sim, save } = await crowdFixture('open');
  const [player, worker, neighbor] = save.colony.colonists;
  player.position = [18.5, 5, 20.5];
  neighbor.position = [14.5, 5, 28.5];
  worker.position = [24.5, 5, 24.5];
  worker.path = [25, 26, 27, 28, 29, 30].map(x => [x + .5, 5, 24.5]);
  worker.destination = worker.path.at(-1);
  worker.personal = { kind: 'wander', elapsed: 0, duration: 60, reserved: {} };
  save.colony.specialistMarket.walks.guide = {
    position: [24.5, 5, 27.5],
    path: [25, 26, 27, 28, 29, 30].map(x => [x + .5, 5, 27.5]),
    retryAt: save.colony.time + 100,
  };
  sim.load(save.colony);
  save.colony = sim.serialize();

  const read = () => play.state(READ);
  const wait = predicate => play.waitFor(predicate, { read: READ, timeoutMs: 15000 });
  const advance = seconds => play.advance(seconds, { read: READ, stepSeconds: .025 });
  const screenshot = async name => {
    await page.evaluate(value => { document.documentElement.dataset.forgeaxCaptureReady = value; }, name);
    assert.equal((await play.screenshot(name)).rendered, true);
  };
  const key = async (code, run) => {
    await page.keyboard.down(code);
    try { return await run(); } finally { await page.keyboard.up(code); }
  };
  const actors = state => [
    state.characters.residents.find(p => p.id === worker.id).position,
    state.characters.merchants.find(p => p.id === 'guide').position,
  ];

  await enterWorld(play);
  await page.evaluate(fixture => localStorage.setItem('homestead.colony.v2', JSON.stringify(fixture)), save);
  await reloadWorld(play);
  await wait(s => s.colony.speed === 0 && s.characters?.merchants.length > 0);
  await play.mouse.move([.62, .36]);

  await play.step('WASD pans continuously and stops on release', async () => {
    for (const [code, right, back] of [['KeyW', 0, -1], ['KeyA', -1, 0], ['KeyS', 0, 1], ['KeyD', 1, 0]]) {
      const { camera } = await read();
      await key(code, async () => {
        const firstFrame = (await advance(.025)).camera.target;
        assert.ok(distance(firstFrame, camera.target) < camera.distance * .32 * .02,
          `${code} must start below full panning speed`);
        let previous = camera.target;
        for (let i = 0; i < 3; i++) {
          const { camera: next } = await advance(i === 0 ? .075 : .1);
          const dx = next.target[0] - previous[0], dz = next.target[2] - previous[2];
          const along = right * (dx * Math.cos(camera.yaw) - dz * Math.sin(camera.yaw)) +
            back * (dx * Math.sin(camera.yaw) + dz * Math.cos(camera.yaw));
          assert.ok(along > .3, `${code} must pan in the expected direction at each sample`);
          previous = next.target;
        }
      });
      const stopped = await advance(.1);
      assert.ok(distance((await advance(.2)).camera.target, stopped.camera.target) < 1e-6);
    }
    await screenshot('motion-01-wasd-overview');
  });

  await play.step('wheel applies one notch across several frames and reverses immediately', async () => {
    const start = (await read()).camera.distance;
    await page.mouse.wheel(0, -120);
    const samples = [start];
    for (let i = 0; i < 6; i++) samples.push((await advance(.025)).camera.distance);
    assert.ok(samples.every((value, index) => index === 0 || value <= samples[index - 1]));
    assert.ok(samples.slice(1).filter((value, index) => samples[index] - value > .005).length >= 3,
      `One notch should visibly change zoom across multiple frames: ${samples}`);
    await screenshot('motion-04-wheel-transition');
    await page.mouse.wheel(0, 120);
    assert.ok((await advance(.05)).camera.distance > samples.at(-1));
    const settled = (await advance(.45)).camera.distance;
    assert.equal((await advance(.15)).camera.distance, settled);
    await page.keyboard.press('KeyF');
    assert.equal((await advance(.15)).camera.distance, 47);
  });

  await play.step('right drag follows the pointer and stops with it', async () => {
    const { width, height } = page.viewportSize();
    const x = width * .58, y = height * .36;
    await page.mouse.move(x, y);
    const start = (await read()).camera.target;
    await page.mouse.down({ button: 'right' });
    try {
      await advance(.05);
      await page.mouse.move(x + 12, y);
      const moved = (await advance(.1)).camera.target;
      assert.ok(distance(start, moved) > .5, `Right dragging should immediately move the camera: ${start} to ${moved}`);
      assert.deepEqual((await advance(.12)).camera.target, moved);
      await screenshot('motion-05-right-button-pan');
    } finally {
      await page.mouse.up({ button: 'right' });
    }
    await page.keyboard.press('KeyF');
    await advance(.1);
  });

  await play.step('WASD and WASD with the middle button use the same pan speed', async () => {
    await key('KeyW', async () => {
      const start = (await advance(.14)).camera;
      const keyboard = (await advance(.14)).camera;
      await page.mouse.down({ button: 'middle' });
      try {
        const middle = (await advance(.14)).camera;
        const soloTravel = distance(start.target, keyboard.target);
        const combinedTravel = distance(keyboard.target, middle.target);
        assert.ok(soloTravel > .5 && Math.abs(combinedTravel - soloTravel) < soloTravel * .25,
          `Expected comparable travel with the same held key: ${soloTravel}, ${combinedTravel}`);
        assert.equal(middle.yaw, start.yaw);
        await screenshot('motion-06-wasd-with-middle-button');
      } finally {
        await page.mouse.up({ button: 'middle' });
      }
    });
    await page.keyboard.press('KeyF');
    await advance(.12);
  });

  await play.step('horizontal camera follows the possessed resident without drift', async () => {
    const controlled = await possessResident(play, player.id);
    await play.mouse.move([.58, .38]);
    await key('KeyW', async () => {
      for (let i = 0; i < 4; i++) {
        const state = await advance(.1);
        assert.ok(state.player.moving && !state.player.embedded, 'The possessed resident should keep walking across the meadow');
        assert.ok(distance(state.camera.target, [state.player.x, state.player.y, state.player.z]) < 1e-6,
          'The camera should share the possessed resident’s horizontal position');
      }
      const state = await read();
      assert.ok(distance([state.player.x, state.player.y, state.player.z], [controlled.player.x, controlled.player.y, controlled.player.z]) > 1);
      await screenshot('motion-03-possessed-resident-walking');
    });
    const stopped = await advance(.12);
    assert.equal(stopped.player.moving, false);
    assert.deepEqual((await advance(.25)).camera.target, stopped.camera.target);
    await page.keyboard.press('Space');
    assert.equal((await advance(.12)).player.grounded, false);
    assert.equal((await advance(1.3)).player.grounded, true);
    await page.keyboard.press('KeyR');
    await wait(s => s.camera.mode === 'god');
  });

  let smoothness;
  await play.step('resident and guide render between simulation ticks', async () => {
    let previous = actors(await read());
    const samples = [[], []];
    await setGameSpeed(play, 1);
    for (let i = 0; i < 22; i++) {
      const next = actors(await advance(.04));
      next.forEach((position, index) => samples[index].push(distance(position, previous[index])));
      previous = next;
    }
    smoothness = samples.map(steps => ({ movingSamples: steps.filter(step => step > .005).length, largestStep: Math.max(...steps) }));
    for (const stats of smoothness) {
      assert.ok(stats.movingSamples >= 10 && stats.largestStep < .3, JSON.stringify(stats));
    }
    await screenshot('motion-02-resident-and-guide-walking');
    await setGameSpeed(play, 0);
    const paused = await advance(.1);
    assert.deepEqual(actors(await advance(.25)), actors(paused));
  });
  return { smoothness };
}
