// Adapted from Antoine Wodniack's SCTA.astro (CC BY-NC 4.0).
// See docs/third-party-ui.md for the pinned source and changes.
import { CLOUD_CLUSTER } from '../colony/cloud-shape.ts';

type GridPoint = { x: number; y: number; vx: number; vy: number; wx: number; wy: number; dx: number; dy: number; dist: number };
const SVG = 'http://www.w3.org/2000/svg';

type Vertex = readonly [number, number];
const FALL_MS = 610;
const CIRCLE_EXPAND_MS = 370;

// Split the currently displayed grid into tiles, so nothing changes before GO.
export function revealWorld(intro: HTMLElement, button: HTMLButtonElement, win: Window, finish: () => void) {
  const stage = intro.querySelector<HTMLElement>('.intro-stage')!;
  const grid = stage.querySelector<HTMLElement>('.intro-grid')!;
  const clouds = stage.querySelector<HTMLElement>('.intro-clouds')!;
  const title = stage.querySelector<HTMLElement>('.intro-title')!;
  const { left, top, width, height } = stage.getBoundingClientRect(), go = button.getBoundingClientRect();
  if (width === 0 || height === 0) { finish(); return; }
  const x = go.left + go.width / 2 - left, y = go.top + go.height / 2 - top;
  const farthest = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const colCount = width > 767 ? 12 : 8;
  const rows = 8, topLine = Math.min(18, height * .025);
  const spreadDistance = Math.min(width / colCount, (height - topLine) / rows) * .72;
  // drawLines emits all column polylines first, before the horizontal strokes.
  const drawn = (grid.querySelector('path')?.getAttribute('d') ?? '').trim().split(/\s*M\s+/).slice(1, colCount + 2)
    .map(column => column.trim().split(/\s+L\s+/).map(pair => pair.trim().split(/\s+/).map(Number)));
  const vertices = Array.from({ length: colCount + 1 }, (_, col) => {
    const at = (row: number): Vertex => {
      const a = drawn[col]?.[row], xPos = a?.[0] ?? col * width / colCount;
      const yPos = a?.[1] ?? topLine + row * (height - topLine) / rows;
      return [col === 0 ? Math.min(0, xPos) : col === colCount ? Math.max(width, xPos) : xPos,
        row === rows ? Math.max(height, yPos) : yPos];
    };
    return [[at(0)[0], 0] as Vertex, ...Array.from({ length: rows + 1 }, (_, i) => at(i))];
  });
  const doc = intro.ownerDocument, svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'intro-fall'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const green = win.getComputedStyle(intro).backgroundColor;
  const tiles: { node: SVGPolygonElement; center: Vertex; outward: Vertex; delay: number }[] = [];
  for (let col = 0; col < colCount; col++) for (let row = 0; row <= rows; row++) {
    const a = vertices[col]![row]!, b = vertices[col + 1]![row]!;
    const c = vertices[col + 1]![row + 1]!, d = vertices[col]![row + 1]!;
    const center = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4] as const;
    const node = doc.createElementNS(SVG, 'polygon');
    node.setAttribute('points', [a, b, c, d].map(v => v.join(',')).join(' '));
    node.setAttribute('fill', green); node.setAttribute('stroke', '#000');
    node.setAttribute('stroke-width', '1'); node.setAttribute('vector-effect', 'non-scaling-stroke');
    const dx = center[0] - x, dy = center[1] - y;
    const distance = Math.hypot(dx, dy);
    const outward = distance > .001 ? [dx / distance, dy / distance] as const : [0, 0] as const;
    // The same Euclidean distance triggers at the same time, forming an expanding circle.
    tiles.push({ node, center, outward, delay: distance / farthest * CIRCLE_EXPAND_MS });
  }
  // Because nearer-to-GO tiles retreat earlier, paint them behind the ones still on the front plane.
  tiles.sort((a, b) => a.delay - b.delay);
  for (const tile of tiles) svg.append(tile.node);
  stage.append(svg);
  grid.style.visibility = 'hidden';
  intro.style.backgroundColor = 'transparent';
  intro.dataset.revealing = 'true';
  const start = win.performance.now();
  const end = Math.max(...tiles.map(t => t.delay)) + FALL_MS;
  let frame = 0;
  const tick = (now: number) => {
    const elapsed = now - start;
    if (elapsed >= end) { svg.remove(); finish(); return; }
    title.style.opacity = String(Math.max(0, 1 - elapsed / 250));
    clouds.style.opacity = String(Math.max(0, 1 - elapsed / 420));
    intro.style.borderColor = `rgba(0, 0, 0, ${Math.max(0, 1 - elapsed / 690)})`;
    for (const tile of tiles) {
      const t = Math.min(1, Math.max(0, (elapsed - tile.delay) / FALL_MS));
      if (t <= 0) continue;
      // Shrink around this tile's own center. Only the outward drift moves its center.
      const depth = 3.4 * t * t;
      const scale = 1 / (1 + depth);
      const spread = spreadDistance * (1 - (1 - t) ** 2);
      const tx = tile.center[0] * (1 - scale) + tile.outward[0] * spread;
      const ty = tile.center[1] * (1 - scale) + tile.outward[1] * spread;
      tile.node.setAttribute('transform', `matrix(${scale} 0 0 ${scale} ${tx} ${ty})`);
      tile.node.setAttribute('opacity', String(1 - t * t * (3 - 2 * t)));
    }
    frame = win.requestAnimationFrame(tick);
  };
  tick(start);
  return () => { win.cancelAnimationFrame(frame); svg.remove(); };
}

export function installOpeningMotion(stage: HTMLElement, grid: HTMLElement, cloudLayer: HTMLElement, title: HTMLElement, button: HTMLButtonElement) {
  const doc = stage.ownerDocument, win = doc.defaultView!;
  const svg = doc.createElementNS(SVG, 'svg');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('fill', 'none'); path.setAttribute('stroke', '#000'); path.setAttribute('stroke-width', '1');
  svg.append(path); grid.append(svg);

  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const cloudStart = win.performance.now();
  // height, width fraction, opacity, phase and loop time. Larger clouds drift faster.
  const clouds = ([
    [12, .13, .68, .21, 68], [24, .21, .93, .70, 38], [44, .16, .82, .20, 50],
    [57, .12, .67, .82, 63], [73, .23, .92, .39, 40], [87, .16, .76, .71, 56],
  ] as const).map(([y, size, opacity, phase, seconds]) => {
    const cloud = doc.createElementNS(SVG, 'svg');
    cloud.setAttribute('class', 'intro-cloud'); cloud.setAttribute('viewBox', '0 0 120 64');
    cloud.style.top = y + '%'; cloud.style.opacity = String(opacity);
    for (const [edge, color] of [[4, '#cee2e9'], [0, '#f9fdff']] as const) {
      for (const [ox, oz, sx, sz] of CLOUD_CLUSTER) {
        const block = doc.createElementNS(SVG, 'rect');
        block.setAttribute('x', String(56 + (ox - sx / 2) * 62));
        block.setAttribute('y', String(36 + (oz - sz / 2) * 33 + edge));
        block.setAttribute('width', String(sx * 62)); block.setAttribute('height', String(sz * 33));
        block.setAttribute('fill', color); cloud.append(block);
      }
    }
    cloudLayer.append(cloud);
    return { cloud, size, phase, seconds, width: 0 };
  });
  const moveClouds = (width: number, now: number) => {
    const elapsed = reduced.matches ? 0 : (now - cloudStart) / 1000;
    for (const c of clouds) {
      const progress = (c.phase + elapsed / c.seconds) % 1;
      const x = progress * (width + c.width * 2) - c.width;
      c.cloud.style.transform = 'translateX(' + x + 'px)';
    }
  };
  const goText = button.querySelector<HTMLElement>('.intro-go-text')!;
  const reveal = button.querySelector<HTMLElement>('.intro-cta')!;
  const revealCircle = (active: boolean) => { reveal.style.clipPath = active ? 'circle(50% at 50% 50%)' : 'circle(0% at 50% 50%)'; };
  revealCircle(false);
  const glyphs = Array.from(title.querySelectorAll<HTMLElement>('.intro-glyph > span'));
  let animations: Animation[] = [];
  const animateGlyphs = () => {
    for (const animation of animations) animation.cancel();
    animations = [];
    if (reduced.matches) return;
    animations.push(goText.animate([
      { transform: 'scale(.68, .91)', easing: 'ease-in' },
      { transform: 'scale(.78, 1.05)', offset: .79, easing: 'ease-out' },
      { transform: 'scale(.68, .91)', offset: .86 },
      { transform: 'scale(.68, .91)' },
    ], { duration: 3350, iterations: Infinity }));
    glyphs.forEach((glyph, i) => {
      const sign = i === 0 ? -1 : 1, delay = 120 + i * 105;
      animations.push(glyph.animate([
        { transform: 'translateY(22px) scale(.91)', opacity: 0 },
        { transform: 'translateY(-5px) scale(1.025)', opacity: 1, offset: .76 },
        { transform: 'translateY(0) scale(1)', opacity: 1 },
      ], { duration: 640, delay, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' }));
      animations.push(glyph.animate([
        { transform: 'translateY(0)' }, { transform: 'translateY(' + sign * 5 + 'px)' },
        { transform: 'translateY(0)' }, { transform: 'translateY(' + -sign * 5 + 'px)' }, { transform: 'translateY(0)' },
      ], { duration: 3900, delay: delay + 640, iterations: Infinity, easing: 'ease-in-out' }));
    });
  };

  let points: GridPoint[][] = [], width = 0, height = 0, gapX = 0, gapY = 0;
  let hover = false, focus = false, mix = 0, last = 0, frame = 0;
  let radius = 1, nextPulse = win.performance.now() + 2000, strength = 1, speed = 15;

  const drawLines = () => {
    const diagonal = Math.hypot(width, height);
    const movedPoint = (p: GridPoint) => {
      const weight = p.dist / Math.max(1, Math.min(width, height) - 32);
      const offset = (d: number, gap: number) => (1 - 2 ** (-10 * d / diagonal)) * gap * 75 * weight * mix;
      return Math.round((p.x + .1 * p.wx + offset(p.dx, gapX)) * 10) / 10 + ' ' +
        Math.round((p.y + .1 * p.wy + offset(p.dy, gapY)) * 10) / 10;
    };
    const columns = points.map(column => column.map(movedPoint));
    let d = '';
    for (const col of columns) d += 'M ' + col.join(' L ') + ' ';
    for (let row = 0; row < (columns[0]?.length ?? 0); row++) d += 'M ' + columns.map(col => col[row]).join(' L ') + ' ';
    path.setAttribute('d', d);
  };

  const setSize = () => {
    ({ width, height } = stage.getBoundingClientRect());
    if (!width || !height) return;
    for (const c of clouds) {
      c.width = Math.max(74, Math.min(320, width * c.size));
      c.cloud.style.width = c.width + 'px';
      c.cloud.style.height = c.width * 64 / 120 + 'px';
    }
    moveClouds(width, win.performance.now());
    const columns = width > 767 ? 12 : 8;
    const top = Math.min(18, height * .025);
    gapX = width / columns; gapY = (height - top) / 8;
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    points = Array.from({ length: columns + 1 }, (_, col) => Array.from({ length: 9 }, (_, row) => {
      const x = col * gapX, y = top + row * gapY, dx = x - width / 2, dy = y - height / 2;
      const dist = Math.hypot(dx, dy), magnitude = dist ? width / 2 / dist * 5 : 0;
      const angle = Math.atan2(dy, dx);
      return { x, y, vx: 0, vy: 0, wx: 0, wy: 0, dx: Math.cos(angle) * magnitude, dy: Math.sin(angle) * magnitude, dist };
    }));
    const circle = button.offsetWidth;
    const whole = Math.min(width - 18, height * .83, Math.max(circle, width - glyphs.reduce((sum, glyph) => sum + glyph.offsetWidth, 40)));
    const spacing = Number.parseFloat(win.getComputedStyle(title).gap) || 0;
    title.style.setProperty('--fx-homestead-intro-size', whole + 'px');
    title.style.setProperty('--fx-homestead-intro-cta-type', Math.max(18, whole * .20) + 'px');
    title.style.setProperty('--fx-homestead-intro-shift', Math.max(0, (whole - circle) / 2 - spacing + 8) + 'px');
    drawLines();
  };

  const setCTA = () => {
    const active = hover || focus;
    title.classList.toggle('is-active', active);
    revealCircle(active);
    nextPulse = win.performance.now() + (active ? 420 : 1650);
  };
  const onEnter = () => { hover = true; setCTA(); };
  const onLeave = () => { hover = false; setCTA(); };
  const onFocus = () => { focus = button.matches(':focus-visible'); setCTA(); };
  const onBlur = () => { focus = false; setCTA(); };

  const tick = (now: number) => {
    const delta = last ? Math.min(2, (now - last) / (1000 / 60)) : 1;
    last = now;
    if (width && height && !reduced.matches) {
      moveClouds(width, now);
      const active = hover || focus;
      mix += (Number(active) - mix) * Math.min(.25, .052 * delta);
      if (now >= nextPulse) {
        radius = 0; speed = active ? 30 : width > 767 ? 15 : 10;
        strength = active ? 4.2 : width > 767 ? .8 : .35;
        nextPulse = active ? Infinity : now + 3350;
      }
      radius += speed * delta;
      for (const column of points) for (const [row, point] of column.entries()) {
        if (row === 0 || !point.dist) continue;
        const d = Math.abs(point.dist - radius), l = 30;
        if (d < l) {
          const angle = Math.atan2(point.dy, point.dx);
          const force = Math.cos(d * .01) * (1 - d / l) * l * .5 * strength * delta;
          point.vx += Math.cos(angle) * force; point.vy += Math.sin(angle) * force;
        }
        const drag = .9 ** delta;
        point.vx = (point.vx - .001 * point.wx * delta) * drag;
        point.vy = (point.vy - .001 * point.wy * delta) * drag;
        point.wx = (point.wx + point.vx * 3 * delta) * drag;
        point.wy = (point.wy + point.vy * 3 * delta) * drag;
      }
      drawLines();
    }
    frame = win.requestAnimationFrame(tick);
  };

  const resize = new ResizeObserver(setSize);
  resize.observe(stage);
  const preferenceChanged = () => { mix = 0; setSize(); animateGlyphs(); };
  reduced.addEventListener('change', preferenceChanged);
  button.addEventListener('pointerenter', onEnter);
  button.addEventListener('pointerleave', onLeave);
  button.addEventListener('focus', onFocus);
  button.addEventListener('blur', onBlur);
  setSize(); animateGlyphs();
  frame = win.requestAnimationFrame(tick);
  return () => {
    win.cancelAnimationFrame(frame); resize.disconnect(); svg.remove();
    cloudLayer.replaceChildren();
    for (const animation of animations) animation.cancel();
    reduced.removeEventListener('change', preferenceChanged);
    button.removeEventListener('pointerenter', onEnter); button.removeEventListener('pointerleave', onLeave);
    button.removeEventListener('focus', onFocus); button.removeEventListener('blur', onBlur);
  };
}
