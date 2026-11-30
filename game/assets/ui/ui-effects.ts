const SPOTLIGHT = '.build-card,.guide-sku,.wh-cell:not(.empty),.resident-entry,.market-day,.research-row,.recipe-row';
const FINISH = 'cubic-bezier(.18,.7,.32,1)';

export function createUiEffects(shell: HTMLElement, win: Window) {
  const doc = shell.ownerDocument;
  const effects = new Map<HTMLElement, () => void>();

  const frame = (target: HTMLElement, effect: string, followTarget = false) => {
    const bounds = target.getBoundingClientRect(), root = shell.getBoundingClientRect();
    if (!bounds.width || !bounds.height || !root.width || !root.height) return;
    effects.get(target)?.();
    if (effects.size >= 8) effects.values().next().value?.();
    const node = doc.createElement('span');
    node.className = 'ui-fx-frame';
    node.dataset.uiFx = effect;
    node.setAttribute('aria-hidden', 'true');
    if (followTarget) node.style.inset = '0';
    else {
      node.style.left = `${bounds.left - root.left}px`;
      node.style.top = `${bounds.top - root.top}px`;
      node.style.width = `${bounds.width}px`;
      node.style.height = `${bounds.height}px`;
    }
    node.style.borderRadius = win.getComputedStyle(target).borderRadius;
    const animations: Animation[] = [];
    const clear = () => {
      if (effects.get(target) === clear) effects.delete(target);
      node.remove();
      for (const animation of animations) animation.cancel();
    };
    const add = (className: string) => {
      const element = doc.createElement('span');
      element.className = className;
      node.append(element);
      return element;
    };
    const play = (element: HTMLElement, frames: Keyframe[], duration: number, delay = 0) => {
      animations.push(element.animate(frames, { duration, delay, easing: FINISH, fill: 'backwards' }));
    };
    const launch = () => {
      effects.set(target, clear);
      (followTarget ? target : shell).append(node);
      void Promise.all(animations.map(animation => animation.finished)).then(clear, clear);
    };
    return { node, bounds, add, play, launch };
  };

  const ripple = (target: HTMLElement, event?: MouseEvent, accent = false) => {
    const effect = frame(target, accent ? 'accent-ripple' : 'ripple');
    if (!effect) return;
    const { node, bounds, add, play, launch } = effect;
    const x = event?.detail ? Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)) : bounds.width / 2;
    const y = event?.detail ? Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)) : bounds.height / 2;
    const diameter = 2 * Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y));
    node.style.setProperty('--ui-fx-x', `${x}px`);
    node.style.setProperty('--ui-fx-y', `${y}px`);
    node.style.setProperty('--ui-fx-size', `${diameter}px`);
    const expanding: Keyframe[] = [
      { scale: .045, opacity: 0 }, { opacity: 1, offset: .19 },
      { opacity: .55, offset: .56 }, { scale: 1, opacity: 0 },
    ];
    play(add('ui-fx-ripple'), expanding, accent ? 520 : 410);
    if (accent) play(add('ui-fx-ripple ui-fx-ripple-echo'), expanding, 470, 75);
    launch();
  };

  const sweep = (target: HTMLElement, kind: 'panel' | 'notice' = 'panel') => {
    const effect = frame(target, kind, win.getComputedStyle(target).position !== 'static');
    if (!effect) return;
    const { add, play, launch } = effect;
    play(add('ui-fx-sheen'), [
      { translate: '-34% 0', opacity: 0 }, { opacity: .6, offset: .25 },
      { translate: '34% 0', opacity: 0 },
    ], kind === 'panel' ? 420 : 360);
    launch();
  };

  const onPointer = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const card = (event.target as Element).closest<HTMLElement>(SPOTLIGHT);
    if (!card || card.matches(':disabled,[aria-disabled="true"]')) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--ui-light-x', `${event.clientX - rect.left}px`);
    card.style.setProperty('--ui-light-y', `${event.clientY - rect.top}px`);
  };

  const prune = () => {
    for (const [target, clear] of effects) {
      if (!shell.contains(target) || target.closest('[hidden],[inert]')) clear();
    }
  };
  return { ripple, sweep, onPointer, prune, stop: () => { for (const clear of effects.values()) clear(); } };
}
