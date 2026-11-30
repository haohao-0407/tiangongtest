// Component stylesheet; attached to the engine-mounted UI shadow root.
export const PANEL_MOTION_STYLE = `
/* Grove motion: controls answer quickly; sheets and dialogs settle more softly. */
.shell{--ui-moss:#75945d;--ui-honey:#ecbd60;--ui-settle:cubic-bezier(.18,.75,.28,1)}
.shell #workspace{
  top:calc((100% + var(--ui-workspace-top,50px) - var(--ui-workspace-bottom,180px)) / 2);
  max-height:min(var(--window-height),max(96px,calc(100% - var(--ui-workspace-top,50px) - var(--ui-workspace-bottom,180px))));
}
.shell :is(button,input,select,textarea,summary,[role="button"]){
  transition:background-color 145ms ease-out,border-color 145ms ease-out,box-shadow 145ms ease-out,color 145ms ease-out;
}
.shell :is(button,input,select,textarea,summary,[role="button"]):focus-visible{outline:2px solid #537044;outline-offset:2px}
.shell :is(input[type="range"],input[type="checkbox"],input[type="radio"]){accent-color:#648657}
.shell :is(.primary,.guide-confirm,.merchant-rooms button){background:#e3edd4;border-color:#aabc97;color:#000}
.shell :is(.primary,.guide-confirm,.merchant-rooms button):not(:disabled):hover{background:#d4e7c3;border-color:#77965f}
.shell .opt-row{transition:background-color 145ms ease-out,border-color 145ms ease-out}
.shell :is(.hotbar-slot,.chest-cell,.fb-cell){transition:background-color 145ms ease-out,border-color 145ms ease-out,box-shadow 145ms ease-out}
.shell :is(.hotbar-slot,.chest-cell,.fb-cell):hover{box-shadow:inset 0 0 0 1px #8ba770}
.shell .hotbar-slot.active{box-shadow:inset 0 0 0 2px #97b47f}
.shell .drop-target{background:#dceaca;box-shadow:inset 0 0 0 2px #75945d}
.shell :is(.action-art,.building-thumbnail,.guide-product){transition:translate 190ms var(--ui-settle),rotate 190ms var(--ui-settle)}
.shell .wh-cat-caret{transition:transform 200ms var(--ui-settle)}
.shell :is(.colony-sidebar,.colonist-list,.panel-content,.pause-card){overflow-x:hidden}
.shell :is(.colony-sidebar,.colonist-list){scrollbar-width:thin;scrollbar-color:#a3aa91 transparent}
/* Keep the inspector thumb in its own gutter, inside the panel's rounded ends. */
.shell #inspector{overflow-x:hidden;scrollbar-gutter:stable}
@supports selector(::-webkit-scrollbar){
  .shell #inspector::-webkit-scrollbar{width:8px;background:transparent}
  .shell #inspector::-webkit-scrollbar-track{margin:9px 0;background:transparent}
  .shell #inspector::-webkit-scrollbar-button{display:none}
  .shell #inspector::-webkit-scrollbar-thumb{background:#a3aa91;border:solid transparent;border-width:0 2px 0 1px;border-radius:8px;background-clip:padding-box}
  .shell #inspector::-webkit-scrollbar-thumb:hover{background-color:#78856b}
}
@supports not selector(::-webkit-scrollbar){
  .shell #inspector{scrollbar-width:thin;scrollbar-color:#a3aa91 transparent}
}
.shell .pause-card{position:relative;transform-origin:50% 70%}
.shell .vital-bar i{transition:width 200ms var(--ui-settle)}
.shell .tool-rail button.active{box-shadow:inset 0 -2px 0 #78b88b90,0 0 9px #57ff8c35}
.ui-fx-frame{position:absolute;overflow:hidden;z-index:54;pointer-events:none}
.ui-fx-ripple{position:absolute;left:var(--ui-fx-x);top:var(--ui-fx-y);width:var(--ui-fx-size);height:var(--ui-fx-size);translate:-50% -50%;border-radius:50%;
  border:2px solid #60a869a8;background:radial-gradient(circle,#fffadf99 0%,#a8de7a53 46%,#63bd755e 84%,#d8ffc6bb 100%);}
[data-ui-fx="accent-ripple"] .ui-fx-ripple{border-color:#86ba60;background:radial-gradient(circle,#fff3b8ba 0%,#dbf29b70 49%,#76cb8a66 92%,#f8ffe6);}
[data-ui-fx="accent-ripple"] .ui-fx-ripple-echo{border-color:#fff0aaca;background:transparent}
.ui-fx-sheen{position:absolute;inset:0 -40%;border-radius:inherit;background:linear-gradient(106deg,transparent 35%,#bbec8d69 46%,#fff5cda8 49%,#fffce270 51%,transparent 60%)}
[data-ui-fx="panel"] .ui-fx-sheen{bottom:auto;height:42px;mask-image:linear-gradient(#000,transparent)}
.ui-leaf-puff{position:absolute;z-index:56;width:0;height:0;pointer-events:none}
.ui-leaf-puff i{position:absolute;inset:0 auto auto 0;width:11px;height:7px;background:linear-gradient(145deg,#d8f7a8,var(--ui-moss));border:1px solid #527243;border-radius:0 90% 0 90%;opacity:0}
.ui-leaf-puff i:nth-child(even){width:8px;height:5px}
.ui-leaf-puff i.ui-dewdrop{width:6px;height:6px;background:var(--ui-honey);border:0;border-radius:50%;box-shadow:0 0 0 1px #fff9d9,0 0 7px #edcc64b8}
.ui-leaf-puff i.ui-dewdrop:nth-child(even){width:4px;height:4px;background:#b6e994}

@media (hover:hover) and (prefers-reduced-motion:no-preference){
  .shell button:not(:disabled):hover>.action-art{translate:0 -1px;rotate:-6deg}
  .shell :is(.build-card,.guide-sku):not(:disabled):hover{box-shadow:inset 0 0 0 1px #8ba770,0 2px 6px #3a5e3022}
  .shell :is(.build-card,.guide-sku,.wh-cell:not(.empty),.resident-entry,.market-day,.research-row,.recipe-row):not(:disabled):hover{
    background-image:radial-gradient(ellipse at var(--ui-light-x,50%) var(--ui-light-y,50%),#fffcd6b5 0%,#bce78d65 32%,transparent 72%);
  }
  .shell :is(.build-card,.guide-sku):not(:disabled):hover :is(.building-thumbnail,.guide-product){translate:0 -3px;rotate:-3deg}
}
@media (prefers-reduced-motion:no-preference){
  .shell button:not(:disabled):active{background-color:#dfe9d3}
  .shell :is(.hotbar-slot,.chest-cell,.fb-cell)[data-inventory-target]:active{scale:.98}
  .shell .wh-cat-menu:not([hidden]){animation:grove-menu-in 185ms var(--ui-settle)}
  .shell details[open]>:not(summary){animation:grove-menu-in 185ms var(--ui-settle)}
}
@keyframes grove-menu-in{from{opacity:.62;scale:.985 .96}to{opacity:1;scale:1}}
@media (prefers-reduced-motion:reduce){
  .shell :is(button,input,select,textarea,summary,[role="button"],.opt-row,.hotbar-slot,.chest-cell,.fb-cell,.action-art,.building-thumbnail,.guide-product,.wh-cat-caret,.vital-bar i){transition:none}
}
`;
