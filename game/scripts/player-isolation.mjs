import assert from 'node:assert/strict';
import { enterWorld, reloadWorld } from './enter-world.mjs';

export default async function run(play) {
  const { page } = play, read = 'voxel.world';
  const key = 'homestead.colony.v2';
  const saved = k => page.evaluate(name => localStorage.getItem(name), k);
  const world = () => play.state(read);
  await enterWorld(play);
  const local = (await world()).seed;
  assert.match(local, /^森屿-[0-9a-f]{32}$/);
  await reloadWorld(play);
  assert.equal((await world()).seed, local);
  await page.addInitScript(() => {
    window.calls = [];
    window.PlatformClient = {
      __runtime: true,
      async initialize(options) { window.calls.push(options.capabilities.join(',')); },
      user: { async getCurrent() { return { id: localStorage.getItem('test-user') }; } },
      game: { loading() { window.calls.push('loading'); }, loaded() { window.calls.push('loaded'); } },
      lifecycle: { register(adapter) { window.adapter = adapter; return () => {}; } },
    };
  });
  const login = async id => {
    await page.evaluate(value => localStorage.setItem('test-user', value), id);
    await reloadWorld(play);
    assert.deepEqual(await page.evaluate(() => window.calls), ['game.loading,game.lifecycle,user.current','loading','loaded']);
    return (await world()).seed;
  };
  const a = await login('a');
  assert.notEqual(a, local);
  await page.evaluate(() => window.adapter.pause());
  const frozen = await play.waitFor(s => s.platformPaused, { read });
  await play.advance(1, { read });
  assert.equal((await world()).colony.time, frozen.colony.time);
  await page.evaluate(() => window.adapter.resume());
  await play.advance(1, { read });
  assert.ok((await world()).colony.time > frozen.colony.time);
  const b = await login('b');
  assert.notEqual(b, a);
  assert.equal(await login('a'), a);
  await play.screenshot('restored-player');
  const before = await saved(key + '.zh.a');
  await login('');
  await play.advance(10, { read });
  assert.equal(await saved(key + '.zh.a'), before);
  assert.equal(await saved(key + 'null'), null);
  await page.evaluate(k => localStorage.setItem(k, 'broken'), key + '.zh.b');
  await login('b');
  await play.advance(10, { read });
  assert.equal(await saved(key + '.zh.b'), 'broken');
  assert.equal(JSON.parse(JSON.parse(await saved(key)).voxel).seed, local);
}
