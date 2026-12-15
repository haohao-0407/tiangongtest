import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';

export default async function openingPlaythrough(play) {
  const page = play.page;
  const go = page.getByTestId('intro-go');
  const opening = page.locator('#game-intro');
  const hud = page.locator('.shell');
  const stage = page.locator('#intro-stage');
  const cta = stage.locator('.intro-cta');
  const color = el => getComputedStyle(el).color;
  const green = 'rgb(87, 255, 140)';
  await go.waitFor();
  const loading = page.locator('#forgeax-loading');
  await loading.waitFor({ state: 'hidden' });
  assert.equal(await loading.locator('[role=progressbar]').getAttribute('aria-valuenow'), '100');
  assert.equal(await loading.locator('[role=progressbar]').textContent(), '100%');
  assert.equal(await go.locator('.intro-go-text').textContent(), 'GO');
  assert.ok(await go.isEnabled());
  assert.ok((await play.state('voxel.world')).seed);
  assert.equal(await hud.isVisible(), false);
  assert.equal(await opening.evaluate(el => getComputedStyle(el).backgroundColor), green);
  assert.equal(await go.locator('.intro-go-text').evaluate(color), green);
  assert.equal(await stage.locator('.intro-glyph').allTextContents().then(parts => parts.join('')), '森屿');
  assert.ok(await stage.locator('#intro-grid svg path').getAttribute('d'));
  assert.equal(await stage.locator('#intro-clouds .intro-cloud').count(), 6);
  assert.equal(await opening.locator('.intro-signature').count(), 0);
  const idle = await play.screenshot('opening-go');
  await go.hover();
  await stage.locator('.intro-title.is-active').waitFor();
  assert.equal(await cta.textContent(), 'LET’SPLAY');
  assert.equal(await cta.evaluate(color), green);
  await cta.evaluate(async el => {
    getComputedStyle(el).clipPath;
    await Promise.all(el.getAnimations().map(anim => anim.finished));
  });
  assert.match(await cta.evaluate(el => getComputedStyle(el).clipPath), /^circle\(50%(?: |\))/);
  await play.screenshot('opening-lets-play');
  await go.click();
  const revealing = page.locator('#game-intro[data-revealing="true"]');
  await revealing.waitFor({ state: 'attached' });
  const reveal = await revealing.evaluate(async el => {
    const mask = () => getComputedStyle(el).maskImage;
    const first = mask();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = el.getBoundingClientRect(), button = el.querySelector('button').getBoundingClientRect();
    return {
      first, next: mask(),
      x: button.left + button.width / 2 - box.left,
      y: button.top + button.height / 2 - box.top,
      tiles: el.querySelectorAll('.intro-fall').length,
    };
  });
  const circle = /radial-gradient\(circle at ([\d.]+)px ([\d.]+)px, (?:transparent|rgba?\([^)]*\)) ([\d.]+)px,/;
  const [, x, y, startRadius] = circle.exec(reveal.first) ?? [];
  const nextRadius = circle.exec(reveal.next)?.[3];
  assert.ok(Math.abs(Number(x) - reveal.x) < 1 && Math.abs(Number(y) - reveal.y) < 1, 'hole is centered on GO');
  assert.ok(Number(nextRadius) > Number(startRadius), 'the circle expands across frames');
  assert.equal(reveal.tiles, 0, 'the green grid remains one layer');
  await revealing.evaluate(async (el, pattern) => {
    const circle = new RegExp(pattern);
    while (!el.hidden && Number(circle.exec(getComputedStyle(el).maskImage)?.[3]) < 120) {
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  }, circle.source);
  await page.screenshot({ path: join(dirname(idle.path), 'opening-circle-reveal.png'), timeout: 3000 });
  await opening.waitFor({ state: 'hidden' });
  await hud.waitFor();
  assert.equal(await opening.isVisible(), false);
  await play.screenshot('opening-entered-world');
}
