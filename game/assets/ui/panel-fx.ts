import { PANEL_FX_STYLE } from './panel-fx-style.ts';

const EASE = 'cubic-bezier(.18,.72,.26,1)';
type Running = { id: string; target: HTMLElement; clear: () => void };

export function createPanelFx(shadow: ShadowRoot, shell: HTMLElement, canMove: () => boolean) {
  const doc = shell.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = PANEL_FX_STYLE;
  shadow.append(style);
  const running = new Set<Running>();
  const visible = (el: HTMLElement) => shell.contains(el) && !el.closest('[hidden],[inert]');
  const clearFx = (id: string, target: HTMLElement) => {
    for (const entry of running) if (entry.target === target && entry.id === id) entry.clear();
  };
  const play = (id: string, target: HTMLElement, element: HTMLElement, frames: Keyframe[], duration: number, delay = 0) => {
    const animation = element.animate(frames, { duration, delay, easing: EASE, fill: delay ? 'backwards' : 'none' });
    animation.id = id;
    const task = { id, target, clear: () => {
      if (!running.delete(task)) return;
      if (element !== target) element.remove();
      animation.cancel();
    } };
    running.add(task);
    void animation.finished.then(task.clear, task.clear);
  };
  const light = (id: string, target: HTMLElement, frames: Keyframe[], duration: number, css?: Partial<CSSStyleDeclaration>) => {
    if (!canMove() || !visible(target)) return;
    clearFx(id, target);
    const spark = doc.createElement('span');
    spark.className = 'grove-fx';
    spark.dataset.groveFx = id;
    spark.setAttribute('aria-hidden', 'true');
    Object.assign(spark.style, css);
    target.append(spark);
    play(id, target, spark, frames, duration);
  };

  // FX-01: follow the direction of the tab change. Wrapped tabs grow in place.
  const tab = (tabs: HTMLElement, previous: string | undefined) => {
    const buttons = [...tabs.querySelectorAll<HTMLButtonElement>('button[data-panel-tab]')];
    const current = buttons.find(el => el.getAttribute('aria-current') === 'page');
    if (!current || !visible(current)) return 0;
    const old = buttons.find(el => el.dataset.panelTab === previous);
    const direction = old ? Math.sign(current.offsetLeft - old.offsetLeft) : 0;
    const shift = old !== current && old?.offsetTop === current.offsetTop ? old.offsetLeft - current.offsetLeft : 0;
    const width = Math.max(1, current.offsetWidth - 12);
    light('FX-01', tabs, [
      { translate: `${shift}px 0`, scale: `${shift && old ? Math.max(1, old.offsetWidth - 12) / width : .25} 1`, opacity: .72 },
      { translate: '0 0', scale: '1 1', opacity: 1, offset: .65 }, { translate: '0 0', scale: '1 1', opacity: 0 },
    ], 380, { left: `${current.offsetLeft + 6}px`, top: `${current.offsetTop + current.offsetHeight - 5}px`, width: `${width}px`, transformOrigin: 'left center' });
    return direction;
  };

  // FX-04 / FX-05: separate hooks for build and warehouse selection.
  const build = (summary: HTMLElement) => light('FX-04', summary, [
    { clipPath: 'inset(0 100% 0 0)', opacity: .48 }, { clipPath: 'inset(0)', opacity: .9, offset: .38 }, { clipPath: 'inset(0)', opacity: 0 },
  ], 540);
  const warehouse = (cell: HTMLElement) => light('FX-05', cell, [
    { clipPath: 'inset(70% 0 0)', opacity: .45 }, { clipPath: 'inset(0)', opacity: .92, offset: .43 }, { clipPath: 'inset(0)', opacity: 0 },
  ], 470);

  // FX-06: portrait, name and activity reveal in that order.
  const resident = (inspector: HTMLElement) => {
    if (!canMove() || !visible(inspector)) return;
    for (const entry of running) if (inspector.contains(entry.target)) entry.clear();
    const plate = inspector.querySelector<HTMLElement>('.profile-nameplate');
    if (!plate) return;
    const layers = [plate.firstElementChild, plate.lastElementChild, inspector.querySelector('.resident-activity')];
    light('FX-06', plate, [{ scale: '.88 .6', opacity: 0 }, { scale: '1 1', opacity: 1, offset: .5 }, { scale: '1 1', opacity: 0 }], 610);
    layers.forEach((el, i) => {
      if (!(el instanceof HTMLElement)) return;
      play('FX-06', el, el, [{ opacity: .48, clipPath: 'inset(0 0 36%)' }, { opacity: 1, clipPath: 'inset(0)' }], 260, i * 65);
    });
  };

  // FX-07: only when entering the calendar, never on simulation ticks.
  const calendar = (today: HTMLElement) => light('FX-07', today, [
    { opacity: 0, clipPath: 'inset(100% 0 0)' }, { opacity: .83, clipPath: 'inset(0)', offset: .52 }, { opacity: 0, clipPath: 'inset(0)' },
  ], 700);

  // FX-08: choices arrive a beat apart; the Cancel button stays still.
  const choices = (dialog: HTMLElement) => {
    if (!canMove() || !visible(dialog)) return;
    [...dialog.querySelectorAll<HTMLElement>('#ui-confirm-choices button')].slice(0, 6).forEach((el, i) => play('FX-08', el, el, [
      { opacity: .58, clipPath: 'inset(0 27% 0 0 round 7px)' }, { opacity: 1, clipPath: 'inset(0)' },
    ], 215, 45 + i * 34));
  };

  // FX-09: show the tick on enabling an option, not when turning it off.
  const setting = (row: HTMLElement, enabled: boolean) => {
    if (!enabled) { clearFx('FX-09', row); return; }
    light('FX-09', row, [
      { opacity: 0, clipPath: 'inset(0 70% 0 0)' }, { opacity: .95, clipPath: 'inset(0)', offset: .43 }, { opacity: 0, clipPath: 'inset(0)' },
    ], 470);
  };

  const prune = () => { for (const entry of running) if (!visible(entry.target)) entry.clear(); };
  const stop = () => { for (const entry of running) entry.clear(); };
  return { tab, build, warehouse, resident, calendar, choices, setting, prune, stop, dispose() { stop(); style.remove(); } };
}
