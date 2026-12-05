export const PANEL_FX_STYLE = `
/* Decorations stay inside their anchors and never participate in layout. */
.shell :is(#panel-tabs,.building-controls,.profile-nameplate,.market-day,.opt-row){position:relative}
.grove-fx{position:absolute;pointer-events:none;overflow:clip;z-index:1}
.grove-fx[data-grove-fx="FX-01"]{height:3px;border-radius:8px;background:linear-gradient(90deg,#65874f,#57ff8c 68%,#fff4b4)}
.shell #panel-tabs button[aria-current="page"]{box-shadow:inset 0 -2px #80a370}

/* FX-03: the art keeps the existing pointer light; a separate edge reveals on focus/hover. */
.shell :is(.build-card,.guide-sku){position:relative}
@media (prefers-reduced-motion:no-preference){
  .shell :is(.build-card,.guide-sku)::after{
    content:"";position:absolute;inset:2px;pointer-events:none;border-radius:inherit;opacity:0;
    background:linear-gradient(#61874a,#61874a) left top/14px 2px no-repeat,
      linear-gradient(#61874a,#61874a) left top/2px 10px no-repeat,
      linear-gradient(#98ba66,#98ba66) right bottom/14px 2px no-repeat,
      linear-gradient(#98ba66,#98ba66) right bottom/2px 10px no-repeat,
      conic-gradient(from -32deg at 12% 115%,transparent 0 6deg,#efffd79c 10deg,#fff4c858 15deg,transparent 22deg);
    transition:opacity 140ms ease-out;
  }
  .shell :is(.build-card,.guide-sku):not(:disabled,[aria-disabled="true"]):focus-visible::after{opacity:1;animation:grove-card-edge 380ms var(--ui-settle)}
  @media (hover:hover){
    .shell :is(.build-card,.guide-sku):not(:disabled,[aria-disabled="true"]):hover::after{opacity:1;animation:grove-card-edge 380ms var(--ui-settle)}
  }
}
@keyframes grove-card-edge{from{clip-path:inset(0 72% 0 0);opacity:.2}to{clip-path:inset(0);opacity:1}}

.grove-fx:not([data-grove-fx="FX-01"]){inset:1px;border-radius:inherit}
/* FX-04 / FX-05: selection light on the new DOM nodes after game state has updated. */
.grove-fx[data-grove-fx="FX-04"]{box-shadow:inset 0 0 0 2px #81aa56;background:linear-gradient(100deg,#cef59b97,#fff7be82 38%,transparent 75%)}
.grove-fx[data-grove-fx="FX-05"]{box-shadow:inset 0 0 0 2px #77a161;background:linear-gradient(132deg,transparent 12%,#effbc5cf 44%,#a7d78279 60%,transparent 79%)}

/* FX-06: leaf glint behind the far corner of the resident nameplate. */
.grove-fx[data-grove-fx="FX-06"]::after{content:"";position:absolute;right:9px;top:5px;width:24px;height:10px;border-radius:100% 0 100% 0;background:linear-gradient(155deg,#eff7be,#97bd6d);rotate:-18deg}

/* FX-07: a low sunrise confined to today's cell. */
.grove-fx[data-grove-fx="FX-07"]{background:radial-gradient(ellipse 80% 92% at 50% 105%,#fff6ae90,transparent 73%);box-shadow:inset 0 -2px #efdb86}

/* FX-09: small gold-green tick beside the setting without moving its label. */
.grove-fx[data-grove-fx="FX-09"]{background:linear-gradient(100deg,#abde7766,transparent 60%);box-shadow:inset 3px 0 #7eaa62}
.grove-fx[data-grove-fx="FX-09"]::after{content:"";position:absolute;right:9px;top:calc(50% - 5px);width:6px;height:10px;border:solid #65894a;border-width:0 2px 2px 0;rotate:42deg}
`;
