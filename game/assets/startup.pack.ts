import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import type { DevKitAppOptions } from '@forgeax/engine/devkit/plugin-build';
import type { Plugin } from '@forgeax/engine/plugin';
import { ok } from '@forgeax/engine/types';
import { CLOUD_CLUSTER, INTRO_CLOUDS } from './colony/cloud-shape.ts';

export const startup: Plugin.Object<DevKitAppOptions> = {
  name: 'homestead/startup',
  provide: ['devkitAppOptions'],
  apply(ctx, config) { ctx.provide('devkitAppOptions', config); },
};

// Inline the same pixel clouds as the HUD before any game assets have loaded.
const blocks = ([ [4, '#cee2e9'], [0, '#f9fdff'] ] as const).map(([edge, fill]) =>
  CLOUD_CLUSTER.map(([x, z, w, h]) =>
    `<rect fill="${fill}" x="${56 + (x - w / 2) * 62}" y="${36 + (z - h / 2) * 33 + edge}" width="${w * 62}" height="${h * 33}"/>`
  ).join('')
).join('');
const clouds = INTRO_CLOUDS.map(([y, , opacity]) =>
  `<svg class="senyu-cloud" aria-hidden="true" style="top:${y}%;opacity:${opacity}" viewBox="0 0 120 64">${blocks}</svg>`
).join('');
const html = `<div class="senyu-load"><div class="senyu-field">
  ${clouds}
  <div class="senyu-title"><span>森</span><div role="progressbar" aria-label="加载森屿" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">0%</div><span>屿</span></div>
  <button class="senyu-retry" hidden type="button">加载较慢，重新加载</button>
</div></div>`;

const css = `
.senyu-load{position:absolute;inset:0;overflow:hidden;border:16px solid #000;border-top:0;background:#57ff8c;color:#000;font:12px/1.5 "Microsoft YaHei","PingFang SC",system-ui,sans-serif}
.senyu-field{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden}
.senyu-field:before{content:"";position:absolute;inset:0;top:min(18px,2.5%);background:linear-gradient(to right,#000 1px,transparent 1px) 0 0 / calc(100% / 12) 100%,linear-gradient(#000 1px,transparent 1px) 0 0 / 100% 12.5%}
.senyu-cloud{position:absolute;left:0;pointer-events:none}
.senyu-title{position:relative;display:flex;align-items:center;justify-content:center;gap:clamp(12px,4vw,64px);font-size:clamp(46px,9vw,116px);line-height:1;font-weight:900}
.senyu-title [role=progressbar]{display:grid;place-items:center;border-radius:50%;width:96px;height:96px;background:#000;color:#57ff8c;font:900 31px/1 system-ui,sans-serif;letter-spacing:-1px;cursor:wait}
.senyu-retry{position:absolute;bottom:8%;padding:8px 14px;border:2px solid #000;background:#57ff8c;color:#000;cursor:pointer}
@media(max-width:799px){.senyu-field:before{background-size:12.5% 100%,100% 12.5%}}
@media(max-width:600px){.senyu-load{border-width:0 8px 8px}.senyu-title [role=progressbar]{width:72px;height:72px;font-size:23px}}
@media(prefers-reduced-motion:no-preference){.senyu-title span{animation:senyu-arrive .64s cubic-bezier(.22,1,.36,1) .12s backwards}.senyu-title span:last-child{animation-delay:.225s}}
@keyframes senyu-arrive{0%{opacity:0;transform:translateY(22px) scale(.91)}76%{transform:translateY(-5px) scale(1.025)}100%{transform:none}}
`;

const script = `
const field = screen.root.querySelector('.senyu-field');
const label = field.querySelector('[role=progressbar]');
const retry = field.querySelector('.senyu-retry');
const clouds = field.querySelectorAll('.senyu-cloud');
const layout = ${JSON.stringify(INTRO_CLOUDS)};
const win = screen.document.defaultView;
const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
let frame, width;
function draw(now) {
  const resize = width !== field.clientWidth;
  width = field.clientWidth;
  clouds.forEach((cloud,i) => {
    const [,fraction,,phase,seconds] = layout[i];
    const size = Math.max(74,Math.min(320,width*fraction));
    if (resize) cloud.style.width = size + 'px';
    const p = (phase + (reduced.matches ? 0 : now / 1000 / seconds)) % 1;
    cloud.style.transform = 'translateX(' + (p*(width+size*2)-size) + 'px)';
  });
  frame = win.requestAnimationFrame(draw);
}
draw(win.performance.now());
retry.onclick = () => screen.reload();
const unsubscribe = screen.subscribe(({progress, slow}) => {
  label.textContent = progress.percent + '%';
  label.setAttribute('aria-valuenow', String(progress.percent));
  retry.hidden = !slow;
});
return () => { win.cancelAnimationFrame(frame); unsubscribe(); retry.onclick = null; };`;

export default definePack({
  schemaVersion: '2.0.0', plugins: true,
  packageId: definePackageId('019fb7ce-3f00-7000-8000-000000000000'),
  build: () => ok({
    'plugin/build': {
      kind: 'plugin',
      module: { specifier: './startup.pack.ts', export: 'startup' },
      config: { startupUi: { loading: { html, css, script } } },
    },
  }),
});
