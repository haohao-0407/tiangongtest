import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tsImport } from 'tsx/esm/api';
import { guideFixture } from './guide-shop-playthrough.mjs';

const { guideOrder } = await tsImport('../assets/colony/guide-shop.ts', import.meta.url);

test('营地夹具没有分配住房，向导交易仍需先入住', async () => {
  const { sim } = await guideFixture(false);
  assert.equal(sim.guideHousing.status, 'camp');
  const result = sim.command({ action: 'guide-trade', value: 'buy', kind: 'cabbageSeed', amount: 1, target: 2 });
  assert.equal(result.ok, false);
  assert.match(result.message, /安排合格的空房/);
  assert.equal(sim.snapshot().resources.silver, 30);
});

test('向导商店住房夹具可经关闭的门入住，读档后采购和回收均能结算', async () => {
  const { sim, file } = await guideFixture(true);
  sim.load(file.colony);
  const initial = sim.snapshot();
  assert.equal(initial.buildings.find(b => b.id === 'door-17-16')?.doorOpen, false);
  assert.deepEqual(initial.specialistMarket.flags.guide, [15.5, 5, 18.5]);
  assert.equal(initial.guideHousing.bedId, 'bed-15-18');
  assert.equal(initial.guideHousing.status, 'housed');

  function trade(side, item, amount) {
    const quote = guideOrder(sim.snapshot(), side, item, amount);
    const result = sim.command({ action: 'guide-trade', value: side, kind: item, amount, target: quote.total });
    assert.ok(result.ok, result.message);
    return quote.total;
  }

  function settle() {
    sim.command({ action: 'speed', value: 1 });
    for (let step = 0; step < 600; step++) {
      sim.tick(.25);
      const state = sim.snapshot();
      if (!state.jobs.some(job => job.guideSale)) return state.resources;
    }
    assert.fail(JSON.stringify(sim.snapshot().jobs));
  }

  const buying = trade('buy', 'cabbageSeed', 13);
  const bought = settle();
  assert.equal(bought.cabbageSeed, 13);
  assert.equal(bought.silver, initial.resources.silver - buying);

  const recycling = trade('recycle', 'bread', 14);
  assert.equal(recycling, 928);
  const recycled = settle();
  assert.equal(recycled.bread, 0);
  assert.equal(recycled.silver, bought.silver + recycling);
});
