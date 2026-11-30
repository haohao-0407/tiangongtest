import { PANEL_MOTION_STYLE } from './panel-motion-style.ts';
import { createUiEffects } from './ui-effects.ts';
import { createPanelFx } from './panel-fx.ts';

const SETTLE = 'cubic-bezier(.18,.75,.28,1)';
const SURFACES = '#workspace,#inspector,#settings,#help,#pause-menu,#game-options,#ui-confirm,#item-menu,#terrain-toolbar,#build-toolbar,#import-panel';
const CONTROL = 'button,input,select,textarea,[role="button"],[role="option"],summary';
const EMPHASIS = '.primary,.guide-confirm,[data-item-action="take"]';
const DISMISS = '.close,#ui-confirm-cancel,#import-cancel,#pause-resume,#pause-quit,#options-back';
const CARDS = '.build-card,.wh-cell:not(.empty),.resident-entry,.market-day,.guide-sku,.recipe-row,.research-row';
const GRID_ACTION = '[data-testid^="build-category-"],.wh-cat-option,.wh-order,.guide-pages button,.guide-chip';

type MotionFrames = Keyframe[];

// Scale inward only: a transformed child must never widen its scroll container.
const SHEET: MotionFrames = [
  { opacity: .68, scale: '.973 .967' }, { opacity: 1, scale: '1 1', offset: .66 },
  { scale: '.997 .996', offset: .82 }, { scale: '1 1' },
];
const CARD: MotionFrames = [
  { opacity: .58, scale: '.94 .91' }, { opacity: 1, scale: '1 1', offset: .65 },
  { scale: '.994 .989', offset: .83 }, { scale: '1 1' },
];
const PRESS: MotionFrames = [
  { scale: '.958 .974' }, { scale: '1 .977', offset: .46 }, { scale: '1 1' },
];

/** Presentation only. Let the game own visibility, selection, hit testing and focus. */
export function installPanelMotion(shadow: ShadowRoot, shell: HTMLElement, win: Window) {
  const doc = shell.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = PANEL_MOTION_STYLE;
  shadow.append(style);
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const effects = createUiEffects(shell, win);
  const surfaces = [...shell.querySelectorAll<HTMLElement>(SURFACES)];
  const workspace = shell.querySelector<HTMLElement>('#workspace')!;
  const tabs = shell.querySelector<HTMLElement>('#panel-tabs')!;
  const page = shell.querySelector<HTMLElement>('#panel-content')!;
  const inspector = shell.querySelector<HTMLElement>('#inspector')!;
  const inspectorTitle = shell.querySelector<HTMLElement>('#resident-name')!;
  const inventory = shell.querySelector<HTMLElement>('#hotbar')!;
  const notice = shell.querySelector<HTMLElement>('#inventory-notice')!;
  const active = new Map<HTMLElement, Animation>();
  const bursts = new Map<HTMLElement, () => void>();
  const pending = new Set<number>();
  const visible = new Map(surfaces.map(el => [el, !el.hidden]));
  let route = workspace.dataset.panel;
  let resident = inspectorTitle.textContent;
  let selectedSlot = inventory.dataset.activeSlot;
  let lastNotice = '';
  let inspectorRefresh = false;
  let gridRefresh = false;

  const canMove = () => !shell.hidden && !shell.inert && !reduced.matches;
  const grove = createPanelFx(shadow, shell, canMove);
  const isVisible = (el: HTMLElement) => shell.contains(el) && !el.closest('[hidden],[inert]');
  const modal = () => shell.querySelector('#ui-confirm:not([hidden])') ?? shell.querySelector('#game-options:not([hidden])') ?? shell.querySelector('#pause-menu:not([hidden])');
  const play = (el: HTMLElement, frames: MotionFrames, ms: number, id: string, delay = 0) => {
    if (!canMove() || !el.isConnected) return;
    active.get(el)?.cancel();
    const animation = el.animate(frames, { duration: ms, easing: SETTLE, delay, fill: delay ? 'backwards' : 'none' });
    animation.id = id;
    active.set(el, animation);
    const release = () => { if (active.get(el) === animation) active.delete(el); };
    animation.addEventListener('finish', release, { once: true });
    animation.addEventListener('cancel', release, { once: true });
  };

  const animateGrid = () => {
    // Only animate the first few visible items on a deliberate navigation or filter change.
    // Replacing cards on a simulation snapshot must not restart the motion.
    const viewport = page.getBoundingClientRect();
    const cards = [...page.querySelectorAll<HTMLElement>(CARDS)].slice(0, 24).filter(el => {
      const box = el.getBoundingClientRect();
      return box.width && box.height && box.bottom > viewport.top && box.top < viewport.bottom;
    });
    cards.slice(0, 6).forEach((el, i) => play(el, [
      { opacity: .56, scale: '.98 .965' }, { opacity: 1, scale: '1 1' },
    ], 200, 'ui-card-unfold', i * 16));
  };

  const enter = (el: HTMLElement) => {
    if (el.matches('.pause-overlay')) {
      const card = el.querySelector<HTMLElement>('.pause-card');
      if (card) {
        if (canMove() && el.id !== 'ui-confirm') effects.sweep(card);
        play(card, CARD, 330, 'ui-dialog-sprout');
        if (el.id === 'ui-confirm') grove.choices(el);
      }
    } else if (el.matches('#workspace,#inspector,#settings,#help')) {
      if (canMove()) effects.sweep(el);
      play(el, SHEET, 275, 'ui-sheet-unfurl');
    } else {
      play(el, CARD, 225, 'ui-widget-sprout');
    }
  };

  const prune = () => {
    effects.prune();
    grove.prune();
    for (const [el, animation] of active) if (!isVisible(el)) animation.cancel();
    for (const [el, remove] of bursts) if (!isVisible(el)) remove();
  };
  const sync = () => {
    prune();
    if (surfaces.some(el => el.matches('.pause-overlay') && !el.hidden && !visible.get(el))) {
      effects.stop();
      grove.stop();
    }
    let workspaceOpened = false;
    let inspectorOpened = false;
    for (const el of surfaces) {
      const shown = !el.hidden;
      if (shown === visible.get(el)) continue;
      visible.set(el, shown);
      if (!shown) {
        active.get(el)?.cancel();
        if (el === workspace) active.get(page)?.cancel();
        continue;
      }
      enter(el);
      workspaceOpened ||= el === workspace;
      inspectorOpened ||= el === inspector;
    }
    const nextRoute = workspace.dataset.panel;
    const switched = nextRoute !== route;
    const previousRoute = route;
    route = nextRoute;
    if (!workspace.hidden && canMove() && (workspaceOpened || switched || gridRefresh)) {
      const direction = workspaceOpened || switched ? grove.tab(tabs, previousRoute) : 0;
      if (!workspaceOpened && switched) {
        effects.sweep(workspace);
        // FX-02: reveal from the direction of travel without translating the scroll viewport.
        const edge = direction < 0 ? 'inset(0 0 0 16%)' : direction > 0 ? 'inset(0 16% 0 0)' : 'inset(0 0 12%)';
        play(page, [
          { opacity: .78, clipPath: edge }, { opacity: 1, clipPath: 'inset(0)' },
        ], 310, 'ui-page-turn');
      }
      if ((workspaceOpened || switched) && nextRoute === 'calendar') {
        const today = page.querySelector<HTMLElement>('.market-day[aria-current="date"]');
        if (today) grove.calendar(today);
      }
      animateGrid();
    }
    gridRefresh = false;

    const nextResident = inspectorTitle.textContent;
    if (!inspector.hidden && (inspectorOpened || (inspectorRefresh && nextResident !== resident))) grove.resident(inspector);
    if (inspectorRefresh && !inspectorOpened && nextResident !== resident && !inspector.hidden) {
      const detail = shell.querySelector<HTMLElement>('#resident-content');
      if (detail) play(detail, CARD, 215, 'ui-inspector-detail');
    }
    resident = nextResident;
    inspectorRefresh = false;

    const nextSlot = inventory.dataset.activeSlot;
    if (nextSlot && nextSlot !== selectedSlot) {
      const slot = inventory.querySelector<HTMLElement>('.hotbar-slot.active');
      if (slot && canMove() && isVisible(slot)) {
        effects.ripple(slot, undefined, true);
        play(slot, PRESS, 185, 'ui-hotbar-select');
      }
    }
    selectedSlot = nextSlot;
    const currentNotice = isVisible(notice) ? notice.textContent?.trim() ?? '' : '';
    if (currentNotice && lastNotice !== currentNotice && canMove() && !modal()) {
      effects.sweep(notice, 'notice');
      play(notice, [{ opacity: .64, scale: '.982 .93' }, { opacity: 1, scale: '1 1' }], 190, 'ui-notice-rise');
    }
    lastNotice = currentNotice;
  };

  const observer = new MutationObserver(records => {
    inspectorRefresh ||= records.some(record => record.target === inspectorTitle);
    sync();
  });
  for (const el of surfaces) observer.observe(el, { attributes: true, attributeFilter: el === workspace ? ['hidden', 'data-panel'] : ['hidden'] });
  observer.observe(inspectorTitle, { childList: true });
  observer.observe(inventory, { attributes: true, attributeFilter: ['data-active-slot'] });
  observer.observe(notice, { attributes: true, attributeFilter: ['hidden'], childList: true });
  // Snapshot-driven content can disappear inside a surface without closing the surface itself.
  const descendants = new MutationObserver(prune);
  descendants.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'inert'] });

  const puff = (control: HTMLElement) => {
    const box = control.getBoundingClientRect();
    const bounds = shell.getBoundingClientRect();
    if (!box.width || !box.height) return;
    bursts.get(control)?.();
    if (bursts.size >= 2) bursts.values().next().value?.();
    const spark = doc.createElement('span');
    spark.className = 'ui-leaf-puff';
    spark.setAttribute('aria-hidden', 'true');
    // Keep the cluster just inside the viewport, even on a right-aligned panel.
    spark.style.left = Math.max(44, Math.min(bounds.width - 44, box.left + box.width / 2 - bounds.left)) + 'px';
    spark.style.top = Math.max(50, box.top - bounds.top + Math.min(box.height / 2, 13)) + 'px';
    const animations: Animation[] = [];
    const remove = () => { bursts.delete(control); spark.remove(); for (const animation of animations) animation.cancel(); };
    bursts.set(control, remove);
    shell.append(spark);
    for (const [i, x, y, angle] of [[0, -38, -21, -50], [1, 22, -42, 50], [2, 41, -15, 70], [3, -14, -43, -36], [4, 26, -23, 0], [5, -23, -35, 0], [6, 4, -48, 0], [7, 35, -4, 0], [8, -41, -8, 0]]) {
      const particle = doc.createElement('i');
      if (i >= 4) particle.className = 'ui-dewdrop';
      spark.append(particle);
      const animation = particle.animate([
        { opacity: 0, transform: 'translate(0,0) rotate(0deg) scale(.3)' },
        { opacity: 1, offset: .2 },
        { opacity: .95, transform: 'translate(' + x * .68 + 'px,' + y + 'px) rotate(' + angle + 'deg) scale(1)', offset: .58 },
        { opacity: 0, transform: 'translate(' + x + 'px,' + (y + 7) + 'px) rotate(' + angle * 1.5 + 'deg) scale(.65)' },
      ], { duration: 460 + i * 19, easing: SETTLE });
      animations.push(animation);
    }
    animations.at(-1)!.addEventListener('finish', remove, { once: true });
  };

  const onClick = (event: MouseEvent) => {
    const el = (event.target as Element).closest<HTMLElement>(CONTROL);
    if (!el || el.matches(':disabled,[aria-disabled="true"]') || el.closest('.tool-rail,[hidden],[inert]') || !canMove()) return;
    if (el.matches(GRID_ACTION)) {
      if (!gridRefresh) queueMicrotask(sync);
      gridRefresh = true;
    }
    if (el.matches(DISMISS) || !el.matches('button,[role="button"],[role="option"],summary')) return;
    const before = modal();
    const clickedRoute = workspace.dataset.panel;
    const choice = el.matches('#ui-confirm-choices button');
    const newBuild = el.matches('.build-card[aria-pressed="false"]');
    // The game handles the click first. Don't decorate surfaces that were closed or replaced.
    const frame = win.requestAnimationFrame(() => {
      pending.delete(frame);
      if (!canMove()) return;
      const after = modal();
      if (newBuild && !before && !after && !workspace.hidden && workspace.dataset.panel === clickedRoute) {
        const summary = page.querySelector<HTMLElement>('.selected-build');
        if (summary) grove.build(summary);
      }
      if (choice) {
        const result = shadow.activeElement as HTMLElement | null;
        if (!after && !isVisible(el) && result && isVisible(result)) puff(result);
        return;
      }
      if (!isVisible(el) || after !== before || workspace.dataset.panel !== clickedRoute) {
        if (!after && el.dataset.testid === 'enter-building-placement') {
          const result = shell.querySelector<HTMLElement>('#build-toolbar:not([hidden]) .building-controls');
          if (result && isVisible(result)) puff(result);
        }
        return;
      }
      const accent = el.matches(EMPHASIS);
      effects.ripple(el, event, accent);
      play(el, PRESS, 185, 'ui-control-press');
      if (accent) puff(el);
    });
    pending.add(frame);
  };
  const onChange = (event: Event) => {
    const el = event.target as HTMLElement;
    if (!el.matches('input[type="checkbox"],input[type="radio"],select')) return;
    const row = el.closest<HTMLElement>('.opt-row,label');
    if (canMove() && isVisible(row ?? el)) {
      effects.ripple(row ?? el);
      play(row ?? el, PRESS, 175, 'ui-control-change');
      if (row?.matches('#game-options .opt-row') && el.matches('input[type="checkbox"]')) grove.setting(row, (el as HTMLInputElement).checked);
    }
  };
  const onPointer = (event: PointerEvent) => { if (canMove()) effects.onPointer(event); };
  const clearOverlay = () => { effects.stop(); for (const remove of bursts.values()) remove(); };
  const stop = () => {
    for (const frame of pending) win.cancelAnimationFrame(frame);
    pending.clear();
    for (const animation of active.values()) animation.cancel();
    active.clear();
    clearOverlay();
    grove.stop();
  };
  const handlePreference = () => { if (reduced.matches) stop(); };
  reduced.addEventListener('change', handlePreference);
  shell.addEventListener('click', onClick, true);
  shell.addEventListener('change', onChange, true);
  shell.addEventListener('pointermove', onPointer, { passive: true });
  shell.addEventListener('scroll', clearOverlay, true);
  win.addEventListener('resize', clearOverlay);
  return {
    warehouse: grove.warehouse,
    dispose() {
      observer.disconnect(); descendants.disconnect(); stop();
      style.remove(); grove.dispose();
      reduced.removeEventListener('change', handlePreference);
      shell.removeEventListener('click', onClick, true);
      shell.removeEventListener('change', onChange, true);
      shell.removeEventListener('pointermove', onPointer);
      shell.removeEventListener('scroll', clearOverlay, true);
      win.removeEventListener('resize', clearOverlay);
    },
  };
}
