import assert from 'node:assert/strict';
import { enterWorld } from './enter-world.mjs';
import { possessResident } from './select-resident.mjs';
const READ = 'voxel.world';

export default async function cloudShadow(play) {
  await enterWorld(play);
  const advance = (s) => play.advance(s, { read: READ, stepSeconds: 0.05 });
  await advance(1.0);
  await possessResident(play);
  const before = (await advance(1.2)).clouds;
  assert.ok(before.length > 0 && before.every(cloud => !cloud.castsShadow));
  assert.ok((await play.screenshot('clouds-01-no-ground-shadow')).rendered);
  const after = (await advance(6)).clouds;
  assert.equal(after.length, before.length);
  assert.ok(after.every(cloud => !cloud.castsShadow));
  assert.ok(after.some((cloud, index) => cloud.position[0] !== before[index].position[0]));
  assert.ok((await play.screenshot('clouds-02-drift')).rendered);
}
