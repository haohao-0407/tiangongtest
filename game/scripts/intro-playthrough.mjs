import assert from 'node:assert/strict';

export default async function openingPlaythrough(play) {
  const page = play.page;
  const go = page.getByTestId('intro-go');
  const opening = page.locator('#game-intro');
  const hud = page.locator('.shell');
  const stage = page.locator('#intro-stage');
  await go.waitFor();
  assert.equal(await hud.isVisible(), false);
  assert.equal(await opening.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(87, 255, 140)');
  assert.equal(await stage.locator('.intro-glyph').allTextContents().then(parts => parts.join('')), '森屿');
  assert.ok(await stage.locator('#intro-grid svg path').getAttribute('d'));
  assert.equal(await stage.locator('#intro-clouds .intro-cloud').count(), 6);
  assert.equal(await opening.locator('.intro-signature').count(), 0);
  assert.equal(await opening.locator('.intro-fall').count(), 0);
  await play.screenshot('opening-go');
  await go.hover();
  await stage.locator('.intro-title.is-active').waitFor();
  assert.equal(await opening.locator('.intro-fall').count(), 0);
  assert.equal(await stage.locator('.intro-cta').textContent(), 'LET’SPLAY');
  await stage.locator('.intro-cta').evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  await play.screenshot('opening-lets-play');
  await go.click();
  const revealing = page.locator('#game-intro[data-revealing="true"]');
  await revealing.waitFor({ state: 'attached' });
  const falling = revealing.locator('.intro-fall polygon[transform]');
  await falling.first().waitFor({ state: 'attached' });
  const projection = await falling.first().getAttribute('transform');
  const [, sx, sy] = /^matrix\(([\d.]+) 0 0 ([\d.]+) /.exec(projection) ?? [];
  assert.ok(Number(sx) > 0 && Number(sx) < 1 && sx === sy, 'falling tiles recede uniformly in depth');
  const movesOutward = await falling.first().evaluate(tile => {
    const pts = Array.from(tile.points);
    const cx = pts.reduce((sum, p) => sum + p.x, 0) / pts.length;
    const cy = pts.reduce((sum, p) => sum + p.y, 0) / pts.length;
    const m = tile.transform.baseVal.getItem(0).matrix;
    const svg = tile.ownerSVGElement;
    const { width, height } = svg.viewBox.baseVal;
    return (m.a * cx + m.e - cx) * (cx - width / 2) + (m.d * cy + m.f - cy) * (cy - height / 2) >= 0;
  });
  assert.equal(movesOutward, true, 'scale preserves the tile pivot and drift is away from GO');
  await opening.waitFor({ state: 'hidden' });
  await hud.waitFor();
  assert.equal(await opening.isVisible(), false);
  await play.screenshot('opening-entered-world');
}
