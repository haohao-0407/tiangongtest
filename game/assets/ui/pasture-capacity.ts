import type { PastureCapacityLabel } from '../voxel/pasture-grab-view.ts';
import type { PastureDropStatus } from '../colony/pasture.ts';

const captions: Record<PastureDropStatus, string> = {
  available: '', building: '施工中', full: '已满', 'too-small': '当前动物装不下', occupied: '落点暂被占用',
};

export function mountPastureCapacity(shell: HTMLElement, cancel: () => void) {
  const doc = shell.ownerDocument, win = doc.defaultView!;
  const layer = doc.createElement('div'), style = doc.createElement('style');
  layer.className = 'pasture-capacity-map';
  layer.hidden = true;
  style.textContent = `
    .pasture-capacity-map{position:absolute;inset:0;z-index:2;pointer-events:none}
    .pasture-capacity-marker{position:absolute;transform:translate(-50%,-50%);color:#fff8d9;text-align:center;white-space:nowrap;
      text-shadow:0 2px 2px #181f15,0 4px 8px #181f15}
    .pasture-capacity-count{display:block;font:900 clamp(25px,4.2vh,40px)/1 Impact,"Arial Narrow",sans-serif;
      letter-spacing:.04em;font-variant-numeric:tabular-nums;-webkit-text-stroke:3px #283326;paint-order:stroke fill}
    .pasture-capacity-meta{display:block;position:absolute;top:100%;left:50%;transform:translateX(-50%);
      padding-top:3px;font-size:13px;font-weight:800;-webkit-text-stroke:2px #283326;paint-order:stroke fill}
    .pasture-capacity-marker[data-status="available"] .pasture-capacity-count{color:#e4ffb7}
    .pasture-capacity-marker[data-status="full"] .pasture-capacity-meta,
    .pasture-capacity-marker[data-status="too-small"] .pasture-capacity-meta{color:#ffd090}
    .pasture-capacity-marker[data-landing="true"] .pasture-capacity-count{color:#fff4a5}
  `;
  shell.prepend(layer, style);
  const markers = new Map<string, { node: HTMLElement; count: HTMLElement; meta: HTMLElement; caption: HTMLElement }>();
  const listeners = new AbortController(), options = { capture: true, signal: listeners.signal };
  const pointerLost = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') cancel();
  };
  win.addEventListener('pointercancel', pointerLost, options);
  win.addEventListener('lostpointercapture', e => { if (e.buttons & 1) pointerLost(e); }, options);
  win.addEventListener('pointerout', e => {
    if (e.buttons & 1 && e.composedPath().some(node => (node as Element).tagName === 'CANVAS')) pointerLost(e);
  }, options);
  win.addEventListener('blur', cancel, options);
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) cancel(); }, options);

  return {
    get active() { return !layer.hidden; },
    update(labels: PastureCapacityLabel[] | null) {
      layer.hidden = !labels;
      const visible = new Set(labels?.map(label => label.id));
      for (const [id, marker] of markers) if (!visible.has(id)) { marker.node.remove(); markers.delete(id); }
      for (const { id, point, used, capacity, fits, status, landing } of labels ?? []) {
        let marker = markers.get(id);
        if (!marker) {
          const node = doc.createElement('div'), count = doc.createElement('strong'), meta = doc.createElement('span');
          const remaining = doc.createElement('span'), caption = doc.createElement('span');
          node.className = 'pasture-capacity-marker';
          node.dataset.pastureCapacity = id;
          count.className = 'pasture-capacity-count';
          meta.className = 'pasture-capacity-meta';
          caption.style.display = 'block';
          meta.append(remaining, caption);
          node.append(count, meta);
          layer.append(node);
          marker = { node, count, meta: remaining, caption };
          markers.set(id, marker);
        }
        marker.node.style.left = point[0] * 100 + '%';
        marker.node.style.top = point[1] * 100 + '%';
        marker.node.dataset.status = status;
        marker.node.dataset.landing = String(landing);
        marker.count.textContent = used + '/' + capacity;
        marker.meta.textContent = '剩余 ' + Math.max(0, capacity - used)
          + (status === 'building' ? ' · 完工后可放 ' : ' · 同体型可放 ') + fits + ' 只';
        marker.caption.textContent = landing ? '松开安置' : captions[status];
      }
    },
    dispose() { listeners.abort(); layer.remove(); style.remove(); },
  };
}
