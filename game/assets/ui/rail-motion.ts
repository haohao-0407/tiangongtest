const INK = '#57FF8C';
const FILL_MS = 880;
const EFFECT_MS = 940;
const MARGIN = 68;

const JELLY = [
  [0, 1, 1], [65, .80, 1.11], [170, 1.24, .81], [270, .91, 1.10],
  [380, 1.06, .95], [500, .98, 1.02], [620, 1, 1],
] as const;

// Fast at both ends, with a small positive speed at the midpoint.
export function railFillProgress(t: number) {
  return t + .82 * (4 * t * t * t - 6 * t * t + 2 * t);
}

function jellyScale(elapsed: number): readonly [number, number] {
  for (let i = 1; i < JELLY.length; i++) {
    const [end, sx, sy] = JELLY[i]!;
    if (elapsed > end) continue;
    const [start, x, y] = JELLY[i - 1]!;
    const t = (1 - Math.cos(Math.PI * (elapsed - start) / (end - start))) / 2;
    return [x + (sx - x) * t, y + (sy - y) * t];
  }
  return [1, 1];
}

const between = (min: number, max: number) => min + (max - min) * Math.random();

export function installRailMotion(rail: HTMLElement, shell: HTMLElement, win: Window) {
  let stop: (() => void) | undefined;

  const onClick = (event: MouseEvent) => {
    const control = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!control || !rail.contains(control) || control.disabled) return;
    stop?.();
    if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const brown = control.querySelector<HTMLImageElement>('.rail-brown');
    const green = control.querySelector<HTMLImageElement>('.rail-green');
    const visible = control.classList.contains('active') ? green : brown;
    if (!brown?.naturalWidth || !green?.naturalWidth || !visible) return;
    const bounds = visible.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const canvas = shell.ownerDocument.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scene = shell.getBoundingClientRect();
    const scale = Math.min(win.devicePixelRatio || 1, 2);
    const size = MARGIN * 2 + Math.max(bounds.width, bounds.height);
    const center = size / 2;
    canvas.className = 'rail-motion';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.ceil(size * scale);
    canvas.height = Math.ceil(size * scale);
    canvas.style.width = canvas.style.height = size + 'px';
    canvas.style.left = (bounds.left - scene.left + bounds.width / 2 - center) + 'px';
    canvas.style.top = (bounds.top - scene.top + bounds.height / 2 - center) + 'px';
    ctx.scale(scale, scale);

    const fit = Math.min(bounds.width / brown.naturalWidth, bounds.height / brown.naturalHeight);
    const w = brown.naturalWidth * fit, h = brown.naturalHeight * fit;
    const count = 14;
    const particles = Array.from({ length: count }, (_, i) => {
      const angle = (i + Math.random()) * Math.PI * 2 / count;
      const speed = between(42, 106);
      return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed,
        radius: between(1.3, 4), duration: between(.34, .65), delay: between(.02, .10) };
    });

    shell.append(canvas);
    control.classList.add('is-animating');
    const begin = win.performance.now();
    let frame = 0;
    const finish = () => {
      win.cancelAnimationFrame(frame);
      canvas.remove();
      control.classList.remove('is-animating');
      stop = undefined;
    };
    stop = finish;

    const draw = (now: number) => {
      const ms = Math.max(0, now - begin);
      if (ms >= EFFECT_MS) { finish(); return; }
      const seconds = ms / 1000;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(center, center);
      ctx.fillStyle = INK;
      for (const p of particles) {
        const age = seconds - p.delay;
        if (age <= 0 || age >= p.duration) continue;
        const life = age / p.duration;
        const travel = age * (1 - life * .26);
        ctx.globalAlpha = (1 - life) ** 1.35;
        ctx.beginPath();
        ctx.arc(p.x * travel, p.y * travel + 38 * age * age, p.radius * (1 - .55 * life), 0, 2 * Math.PI);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.scale(...jellyScale(ms));
      ctx.drawImage(brown, -w / 2, -h / 2, w, h);
      const t = Math.min(1, ms / FILL_MS);
      const level = h * (.5 - railFillProgress(t));
      const amp = Math.min(2.5, h * .13) * Math.sin(Math.PI * t);
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const x = w * (i / 24 - .5);
        const surface = level + amp * Math.sin(i / 24 * 2.5 * Math.PI - seconds * 15);
        if (i === 0) ctx.moveTo(x, surface); else ctx.lineTo(x, surface);
      }
      ctx.lineTo(w / 2, h / 2);
      ctx.lineTo(-w / 2, h / 2);
      ctx.closePath();
      ctx.clip();
      // Replace the underlying pixels so the PNG keeps its translucent edges.
      ctx.clearRect(-w / 2, -h / 2, w, h);
      ctx.drawImage(green, -w / 2, -h / 2, w, h);
      ctx.restore();
      frame = win.requestAnimationFrame(draw);
    };
    draw(begin);
  };

  rail.addEventListener('click', onClick, true);
  return () => { stop?.(); rail.removeEventListener('click', onClick, true); };
}
