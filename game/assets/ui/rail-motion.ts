const INK = '#57FF8C';
const FILL_MS = 880;
const EFFECT_MS = 940;
const MARGIN = 78;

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
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const controls = [...rail.querySelectorAll<HTMLButtonElement>('button')];
  const isSelected = (control: HTMLButtonElement) => control.classList.contains('active');
  const selected = new Map(controls.map(control => [control, isSelected(control)]));
  const running = new Map<HTMLButtonElement, { finish: () => void; icon: HTMLCanvasElement }>();

  const animate = (control: HTMLButtonElement, activate: boolean) => {
    const previous = running.get(control)?.icon;
    running.get(control)?.finish();
    if (reduced.matches || shell.hidden || shell.inert) return;
    const brown = control.querySelector<HTMLImageElement>('.rail-brown');
    const green = control.querySelector<HTMLImageElement>('.rail-green');
    const visible = activate ? green : brown;
    if (!brown?.naturalWidth || !green?.naturalWidth || !visible) return;
    const bounds = visible.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const canvas = shell.ownerDocument.createElement('canvas');
    const icon = shell.ownerDocument.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const ink = icon.getContext('2d');
    if (!ctx || !ink) return;
    const scale = Math.min(win.devicePixelRatio || 1, 2);
    const size = MARGIN * 2 + Math.max(bounds.width, bounds.height);
    const center = size / 2;
    canvas.className = 'rail-motion';
    canvas.dataset.fill = activate ? 'green' : 'black';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = Math.ceil(size * scale);
    canvas.height = Math.ceil(size * scale);
    canvas.style.width = canvas.style.height = size + 'px';
    ctx.scale(scale, scale);

    const fit = Math.min(bounds.width / brown.naturalWidth, bounds.height / brown.naturalHeight);
    const w = brown.naturalWidth * fit, h = brown.naturalHeight * fit;
    icon.width = Math.ceil(w * scale); icon.height = Math.ceil(h * scale);
    ink.scale(icon.width / w, icon.height / h);
    const count = activate ? 22 : 0;
    const particles = Array.from({ length: count }, (_, i) => {
      const angle = (i + Math.random()) * Math.PI * 2 / count;
      const speed = between(65, 180);
      return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed,
        radius: between(1.5, 4.7), duration: between(.35, .73), delay: between(.025, .13),
        glint: i % 5 === 0, angle };
    });
    shell.append(canvas);
    control.classList.add('is-animating');
    const begin = win.performance.now();
    let frame = 0;
    const finish = () => {
      win.cancelAnimationFrame(frame);
      canvas.remove();
      control.classList.remove('is-animating');
      running.delete(control);
    };
    running.set(control, { finish, icon });

    const draw = (now: number) => {
      const ms = Math.max(0, now - begin);
      const rect = visible.getBoundingClientRect();
      if (ms >= EFFECT_MS || !rect.width || !rect.height || shell.hidden || shell.inert) { finish(); return; }
      const scene = shell.getBoundingClientRect();
      canvas.style.left = (rect.left - scene.left + rect.width / 2 - center) + 'px';
      canvas.style.top = (rect.top - scene.top + rect.height / 2 - center) + 'px';
      const seconds = ms / 1000;
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.translate(center, center);
      for (const p of particles) {
        const age = seconds - p.delay;
        if (age <= 0 || age >= p.duration) continue;
        const life = age / p.duration;
        const travel = age * (1 - life * .26);
        const x = p.x * travel, y = p.y * travel + 44 * age * age;
        const r = p.radius * (1 - .57 * life);
        ctx.globalAlpha = (1 - life) ** 1.2;
        ctx.fillStyle = p.glint ? '#fff5b9' : INK;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        ctx.fill();
        if (p.glint) {
          ctx.strokeStyle = '#fff8d4'; ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x - Math.cos(p.angle) * r * 2.5, y - Math.sin(p.angle) * r * 2.5);
          ctx.lineTo(x + Math.cos(p.angle) * r, y + Math.sin(p.angle) * r);
          ctx.stroke();
        }
      }

      ctx.globalAlpha = 1;
      ctx.scale(...jellyScale(ms));
      const t = Math.min(1, ms / FILL_MS);
      const level = h * (1 - railFillProgress(t));
      const amp = Math.min(2.5, h * .13) * Math.sin(Math.PI * t);
      const fill = new Path2D();
      for (let i = 0; i <= 24; i++) {
        const x = w * i / 24;
        const surface = level + amp * Math.sin(i / 24 * 2.5 * Math.PI - seconds * 15);
        if (i === 0) fill.moveTo(x, surface); else fill.lineTo(x, surface);
      }
      fill.lineTo(w, h);
      fill.lineTo(0, h);
      fill.closePath();
      ink.clearRect(0, 0, w, h);
      if (t < 1) {
        const dry = new Path2D(fill);
        dry.rect(0, 0, w, h);
        ink.save();
        ink.clip(dry, 'evenodd');
        if (!previous && activate) ink.filter = 'brightness(0)';
        ink.drawImage(previous ?? (activate ? brown : green), 0, 0, w, h);
        ink.restore();
      }
      ink.save();
      ink.clip(fill);
      if (!activate) ink.filter = 'brightness(0)';
      ink.drawImage(visible, 0, 0, w, h);
      ink.restore();
      ctx.drawImage(icon, -w / 2, -h / 2, w, h);
      ctx.restore();
      frame = win.requestAnimationFrame(draw);
    };
    draw(begin);
  };

  // Navigation owns the selected state. This also handles Escape, subpages and rapid clicks.
  const observer = new MutationObserver(() => {
    for (const control of controls) {
      const next = isSelected(control);
      if (selected.get(control) === next) continue;
      selected.set(control, next);
      animate(control, next);
    }
  });
  for (const control of controls) observer.observe(control, { attributes: true, attributeFilter: ['aria-expanded'] });
  const stop = () => { for (const effect of running.values()) effect.finish(); };
  const stopIfReduced = () => { if (reduced.matches) stop(); };
  reduced.addEventListener('change', stopIfReduced);
  return () => { observer.disconnect(); stop(); reduced.removeEventListener('change', stopIfReduced); };
}
