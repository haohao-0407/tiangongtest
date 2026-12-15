import { dirtIcon } from './dirt-icon.ts';
import { installRailMotion } from './rail-motion.ts';
import { connectPlayer } from '../runtime/zaohua-platform-init.js';
import { game, lifecycle } from 'zaohua-platform-sdk';
import { pauseGameAudio, play as playSound, playThrottled, loop, stopLoop, setMasterVolume, unlockAudio } from '../audio/sound.ts';
import { installPanelMotion } from './panel-motion.ts';
import { installOpeningMotion, revealWorld } from './opening-motion.ts';
import { STOCK_NAMES, pastureUsed } from '../colony/pasture.ts';
import { mountZoneMarquee } from './zone-marquee.ts';
import { renderMarketCalendar } from './market-calendar.ts';
import { materialHud, renderMaterialDetails } from './task-materials.ts';
import { taskMaterials } from '../colony/task-materials.ts';
import { createGuideShop } from './guide-shop.ts';
import { residentMap, residentWindow, type HousingCamera } from './resident-housing.ts';
import { mountPastureCapacity } from './pasture-capacity.ts';
import type { MerchantId } from '../colony/contracts.ts';
import { markLoadTimeline, type GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import {
  BUILDING_CATEGORIES, BUILDING_DEFS, type BuildingCategory, HAMMER, AXE, PICKAXE, JOB_NAMES, JOB_TYPES, PLAYER_DELIVERY_TARGET, PLAYER_SLOTS, SHELF_BAYS, STORAGE_CLASSES, STORAGE_QUARTERS,
  coldEffect, premiumCount, coldSaleValue, RESOURCE_PRICES, CROP_DEFS, CROP_KINDS, CROP_SEEDS, CROP_TYPES, DEFAULT_CROP, DISH_TYPES, RESEARCH_DEFS, RESOURCE_NAMES, RESOURCE_TYPES, SCHEDULES, buildingItemKind, cropPlantingItem, cropForPlantingItem, inventorySpace, isCropKind, isCropSeed, isResource, isSupplyType, itemName, workPercent,
  type ColonyCommand, type ColonySnapshot, type CropSeed, type CropType, type DishType, type ColonistView, type InventoryItem, type InventoryLocation, type PlayerInventorySlot, type Resource, type SupplyType, type MapToolMenu,
} from '../colony/contracts.ts';
import { buildingDimensions, connectionLabel, isManualDoor, resourceProducer } from '../colony/buildings.ts';
import { packageSize, warehouseSlotContents } from '../colony/warehouse.ts';
import { PLAZA_RECIPE } from '../colony/plaza.ts';
import type { TreeInstance } from '../voxel/trees.ts';
import buildingIcons from './building-icons.json';
import { RECIPES, recipeCost, recipeFor } from '../colony/recipes.ts';

const plazaIngredients=PLAZA_RECIPE.map(({name,quantity})=>quantity ? `${name} × ${quantity}` : name).join('、');
const SAVE_BASE = 'homestead.colony.v2';

/** 工作站 → 作业循环音。居民在对应建筑干活时才响 */
const STATION_LOOPS: ReadonlyArray<[string, Parameters<typeof loop>[0]]> = [
  ['carpenterBench', 'sfx_station_carpenter'],
  ['stoneCutter', 'sfx_station_stonecutter'],
  ['forgery', 'sfx_station_forgery'],
  ['stove', 'sfx_station_stove'],
  ['sugarPress', 'sfx_station_sugar'],
  ['flourMill', 'sfx_station_mill'],
  ['loom', 'sfx_station_loom'],
  ['brewBarrel', 'sfx_station_brew'],
  ['cheesePress', 'sfx_station_brew'],
];
const LEGACY_KEY = 'homestead.voxel.v1';
const SHADOW_SETTING_KEY = 'homestead.settings.sunShadows';
/** 音量设置（0~100）的存储键 */
const VOLUME_SETTING_KEY = 'homestead.settings.volume';
import { mountTutorial } from './tutorial.ts';
type State = { tutorial?:import('../voxel/tutorial.ts').Tutorial|null; tutorialMarker?:[number,number,number]; seed: string; selected: number; mode: string; tool?: string; crop?: string; edits: number; undo: boolean; redo: boolean; hoverCell?: unknown; depositHint?:string; status?: string; revision?: number; colony?: ColonySnapshot;
  manualCropEdits?: number; finaleFade?:number; mapToolReturn?: number; contextPoint?:[number,number]|null;
  worldSize?: [number, number, number]; buildHeight?: number | null; buildRotation?: number; selectedBuildingId?: string | null;
  previewConnection?:{connections:number;rotation:number};
  trees?: TreeInstance[]; selectedTreeId?: string | null;
  terrain?: { target: number; size: number; shape: 'brush' | 'rectangle'; sample: boolean; minHeight: number; maxHeight: number; preview?: { cells: number; cut: number; fill: number; anchorHeight?: number } };
  /** 相机状态。mode 决定哪些 HUD 该出现：指挥官视角要菜单，玩家视角不要。 */
  camera?: HousingCamera & { followId?: string | null };
  /** 当前由玩家控制的村民。 */
  player?: {
    id: string; name: string; x: number; y: number; z: number; grounded: boolean; moving: boolean; facing: number;
    embedded: boolean;
    bag: PlayerInventorySlot[];
    bagSelected: number;
    constructionId?: string | null;
    vitals?: { health: number; maxHealth: number; stamina: number; maxStamina: number; gold: number };
    nearHint?: 'chest' | 'follower' | null;
    demolitionHint?: string | null;
    destructionProgress?: number | null;
  } | null };
type SaveIntent = 'auto' | 'manual' | 'export';
const PANEL_GROUPS = [
  { entry: 'build', pages: [['build', '建筑目录'], ['plan', '规划'], ['production', '制作清单'], ['research', '研究'], ['sandbox', '沙盒']] },
  { entry: 'warehouse', pages: [['warehouse', '仓库总览']] },
  { entry: 'logs', pages: [['logs', '家园记事'], ['calendar', '集市日历']] },
  { entry: 'follower', pages: [['follower', '居民列表'], ['residents', '住户'], ['work', '工作配置']] },
];
const MENU_NAMES: Record<string, string> = { build: '为家园添一座建筑', plan: '规划土地与资源', work: '每个人都有擅长的事', production: '制作清单', research: '一点一点，学会新方法', logs: '家园记事', sandbox: '自由塑造这片土地', warehouse: '所有家当都在这里', follower: '一起生活的人', chest: '木箱', followerBag: '随从' };
const BUILD_ICONS: Record<string, string> = {
  bed: '▱', table: '▤', stove: '♨', workbench: '⚒', researchDesk: '◇', solar: '☀', battery: '▥', cooler: '❄', medicalBed: '+', wall: '▧', door: '▯', floor: '▦',
  // 结构
  woodWall: '▧', brickWall: '▨', stoneDoor: '▯', autoDoor: '⊞', fence: '╫',
  // 家具
  chest: '▣', bedroll: '▭', doubleBed: '▬', chair: 'ᑎ', stool: '⊓', shelf: '▤', planter: '❦', painting: '▣', sculpture: '♜', vase: '⌂',
  campfire: '🔥', campfirePlaza: '🔥', torch: '🕯', floorLamp: '💡', chandelier: '✦',
  // 生产
  campStove: '♨', stoneCutter: '◧', flourMill: '◉', forgery: '⚒', fabricator: '⚙', tailorBench: '✂', pickleBarrel: '◍', brewBarrel: '◉', cheesePress: '◎',
  advancedResearchDesk: '◈', artBench: '✎',
  // 农业
  hydroponics: '❋', sprinkler: '☂', greenhouseWall: '▢', scarecrow: 'ᛉ', compostBin: '♻',
};
const SUPPLY_TEXTURES = [
  'egg', 'milk', 'oil', 'blueberryWine', 'flour', 'cheese', 'chickenMeat', 'beef', 'pork', 'sugar', 'wool', 'mutton',
] as const satisfies readonly SupplyType[];
const MATERIAL_TEXTURES = ['components', 'cloth', 'steel', 'wood', 'plank', 'pigIron', 'stone', 'stoneBrick', 'silver'] as const satisfies readonly Resource[];
const RESOURCE_ICONS: Record<Exclude<Resource, 'dirt' | CropSeed | CropType | DishType | typeof SUPPLY_TEXTURES[number] | typeof MATERIAL_TEXTURES[number]>, string> = {
  medicine: '+',
};
const visibleJobs = JOB_TYPES.filter(job => job !== 'doctor');
const visibleResources = RESOURCE_TYPES.filter(resource => resource !== 'medicine');
const int = (value: number) => Math.floor(Number.isFinite(value) ? value : 0);
const percent = (value: number) => Math.max(0, Math.min(100, Math.round(value)));

export async function createBuildUi(asset: UiAsset, host: GameHost): Promise<UiInstance> {
  if (!host.uiRoot) throw new Error('家园界面缺少挂载点');
  const { scope, live } = await connectPlayer();
  const SAVE_KEY = SAVE_BASE + scope, MANUAL_KEY = SAVE_KEY + '.manual';
  let protectSave = false;
  const mounted = mountUi(asset, { root: host.uiRoot, layer: 50 });
  if (!mounted.ok) throw mounted.error;
  const ui = mounted.value, shadow = ui.host.shadowRoot!, port = host.presentationPort ?? host.port;
  const doc = host.uiRoot.ownerDocument, win = doc.defaultView!;
  // 浏览器要求用户先交互才允许出声，第一次按下指针就解锁音频上下文
  win.addEventListener('pointerdown', () => unlockAudio(), { once: true, capture: true });
  const itemImages = new Map<string, string>();
  let buildAtlasUrl: string;
  try {
    itemImages.set('dirt', dirtIcon(doc));
    const buildAtlas = ui.resourceUrl('ui/building-icons.png');
    if (!buildAtlas.ok) throw buildAtlas.error;
    buildAtlasUrl = buildAtlas.value;
    const sugarPressIcon = ui.resourceUrl('ui/sugar-press.png');
    if (!sugarPressIcon.ok) throw sugarPressIcon.error;
    itemImages.set('building:sugarPress', sugarPressIcon.value);
    for (const id of ['extractionStation', 'milker', 'henNest']) {
      const icon = ui.resourceUrl(`ui/facility-icons/${id}.png`);
      if (!icon.ok) throw icon.error;
      itemImages.set(`building:${id}`, icon.value);
    }
    for (const [folder, items] of [['crop-icons', CROP_TYPES], ['dish-icons', DISH_TYPES], ['seed-icons', CROP_SEEDS], ['supply-icons', SUPPLY_TEXTURES], ['material-icons', MATERIAL_TEXTURES]] as const) {
      for (const item of items) {
        const icon = ui.resourceUrl(`ui/${folder}/${item}.png`);
        if (!icon.ok) throw icon.error;
        itemImages.set(item, icon.value);
      }
    }
  } catch (error) {
    ui.dispose();
    throw error;
  }
  const releases: (() => void)[] = [];
  const get = <T extends HTMLElement>(id: string) => shadow.getElementById(id) as T;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
    const el = doc.createElement(tag); el.className = className; if (text !== undefined) el.textContent = text; return el;
  };
  const buildingCardIcon = (id: keyof typeof BUILDING_DEFS) => {
    if (id === 'sugarPress' || id === 'extractionStation' || id === 'milker' || id === 'henNest') {
      const icon = make('img', 'building-thumbnail');
      icon.src = itemImages.get(`building:${id}`)!;
      icon.alt = '';
      icon.width = icon.height = 48;
      return icon;
    }
    if (id === 'pastureGate') return make('span', 'building-thumbnail', '🚪');
    const [column, row] = buildingIcons.tiles[id]!;
    const { columns, rows } = buildingIcons;
    const icon = make('span', 'building-thumbnail');
    icon.setAttribute('aria-hidden', 'true');
    icon.style.cssText = 'flex:0 0 48px;width:48px;height:48px;background-repeat:no-repeat;filter:drop-shadow(0 2px 1px #29382f30)';
    icon.style.backgroundImage = `url("${buildAtlasUrl}")`;
    icon.style.backgroundSize = `${columns * 100}% ${rows * 100}%`;
    icon.style.backgroundPosition = `${column / (columns - 1) * 100}% ${row / (rows - 1) * 100}%`;
    return icon;
  };
  const on = (node: EventTarget, type: string, fn: EventListener) => { node.addEventListener(type, fn); releases.push(() => node.removeEventListener(type, fn)); };
  const worldUi = shadow.querySelector<HTMLElement>('.shell')!;
  releases.push(installRailMotion(shadow.querySelector<HTMLElement>('.tool-rail')!, worldUi, win));
  const panelMotion = installPanelMotion(shadow, worldUi, win);
  releases.push(panelMotion.dispose);
  let state: State | undefined, panel = '', currentTool = 'inspect', selectedResident: string | null = null, selectedBuilding: string | null = null;
  let mapToolSession: { menu: MapToolMenu; scrollTop: number } | null = null, mapToolReturn = 0;
  let planningPanelOpen = false;
  const craftBatches = new Map<Resource, number>();
  let refreshProduction: ((snapshot: ColonySnapshot) => void) | undefined;
  let activeMenu = '';
  let selectedTree: string | null = null, lastSelectedTree: string | null = null;
  // 视角标记挂在 .shell 上（UI 在 Shadow DOM 里，不能用 body）
  let shellEl: HTMLElement | null = null;
  // 快捷栏选中的格子，只在玩家视角有意义
  let booted = false, disposed = false, lastWorldSeed = '', confirmUntil = 0, lastCardsStamp = '', lastPanelStamp = '', lastInspectorStamp = '';
  let lastGoalsStamp = '';
  let pendingSave: SaveIntent | null = null, queuedSave: SaveIntent | null = null;
  let lastSaveTime = -Infinity, lastSavedSim = 0, lastSavedStamp = '', latestStamp = '', savingStamp = '', savingSim = 0;
  /** 上一帧已完工的建筑 ID，用于检测「刚盖好」，首次为 null 不播 */
  let completedBaseline: Set<string> | null = null;
  /** 上一帧进行中的配方任务数，用于检测「刚做好一份」 */
  let craftBaseline: number | null = null;
  /** 上一帧最后一条事件的 id，用于只播新事件 */
  let eventBaseline: string | null = null;
  /** 上一帧的日期，用于检测新的一天 */
  let dayBaseline: number | null = null;
  /** 上一帧的牧场三种产出，用于检测「刚收了一份」 */
  let pastureBaseline: { milk: number; egg: number; wool: number } | null = null;
  /** 上一帧是否在篝火晚会中，用于只播开场一次 */
  let finaleBaseline = false;
  let lastSelectedFromWorld: string | null = null, lastSelectedBuilding: string | null = null, pendingLoadAt = 0;
  const send = (action: string, data: Record<string, unknown> = {}) => port?.postMessage({ type: 'voxel:command', action, ...data });
  let requestedPause = false, paused = false, reportedReady = false;
  let frozen: Animation[] = [];
  const updatePause = () => {
    const next = requestedPause || doc.hidden;
    if (next === paused) return;
    paused = next;
    ui.host.inert = paused;
    pauseGameAudio(paused);
    send('platform-pause', { value: paused });
    if (paused) {
      frozen = ui.host.getAnimations({ subtree: true }).filter(a => a.playState === 'running');
      frozen.forEach(a => a.pause());
    } else {
      frozen.forEach(a => { if (a.playState === 'paused') a.play(); });
      frozen = [];
    }
  };
  on(doc, 'visibilitychange', updatePause);
  if (live) releases.push(lifecycle.register({
    pause() { requestedPause = true; updatePause(); },
    resume() { requestedPause = false; updatePause(); },
    getState: () => ({ paused }),
  }));
  releases.push(() => pauseGameAudio(false));
  const intro = get('game-intro');
  const introGo = get<HTMLButtonElement>('intro-go');
  worldUi.append(make('style','',`
    .item-menu{max-height:calc(100% - 8px);overflow:auto}
    .item-menu-sources:not(:empty){display:grid;gap:2px;border-top:1px solid #d8dccd;padding-top:4px}
    .inspector:not([hidden]){z-index:24}
    .extraction-controls{padding:10px;margin:8px 0;border:1px solid #d5dfc4;border-radius:8px;background:#e9efdf}
    .extraction-controls>.panel-note{margin:0}
    .extraction-order:not([hidden]){display:grid;gap:6px;margin-top:9px}
    .extraction-label{display:flex;justify-content:space-between;gap:8px}
    .extraction-label output{font-weight:700;font-variant-numeric:tabular-nums}
    .extraction-order input{width:100%;accent-color:#467450}
    .extraction-order button{justify-self:start}
    .material .sandbox-dirt{width:22px;height:22px}
    .recipe-status{text-overflow:ellipsis}
    .workspace[data-panel="production"] .panel-content{overflow-anchor:none}
    .material-details ul{list-style:none;padding:0;margin:6px 0 0;display:grid;gap:6px}
    .material-details li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;padding:8px 10px;
      border:1px solid var(--fx-homestead-line);border-radius:8px;background:#fffdf7}
    .material-details li>strong{display:flex;align-items:center;gap:5px}
    .material-details li>b{font-variant-numeric:tabular-nums}
    .material-details li>span{grid-column:1/-1}
    .material-actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:5px}
    .material-actions button{font-size:11px}
    .map-tool-return{flex:0 0 auto;padding:4px 7px;line-height:1.2;white-space:nowrap}
    .market-ledger-entry + .market-ledger-entry{border-top:1px solid var(--fx-homestead-line);margin-top:6px;padding-top:6px}
    .market-ledger-entry p,.resident-arrival-hint{font-size:11px}
    .shell .resident-list-item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px 6px;margin-bottom:5px}
    .shell .resident-list-item .resident-entry{min-width:0;margin:0;grid-column:1/-1}
    .shell .resident-list-item:has(.merchant-locate) .resident-entry{grid-column:1}
    .resident-arrival-hint{grid-column:1/-1;padding:0 6px 3px}
    .merchant-locate{flex:0 0 auto;font-size:11px;white-space:nowrap}
  `));
  const help=get('help');
  const helpRows=[...help.querySelectorAll('.help-row')];
  const leftClick=helpRows.find(row=>row.querySelector('kbd')?.textContent==='左键');
  const rotate=helpRows.find(row=>row.querySelector('kbd')?.textContent==='R');
  const rightClick=make('div','help-row');
  rightClick.append(make('kbd','','右键'),make('span','','打开物体操作菜单，拖动可平移视角'));
  leftClick!.querySelector('span')!.textContent='执行当前规划';
  leftClick!.after(rightClick);
  rotate!.querySelector('span')!.textContent='旋转建筑，或在村民菜单打开时附身，再按返回俯视';
  help.querySelector('.muted')!.textContent='右键门或床的任一部分可操作整座设施。沙盒保留无限材料与方块撤销。';
  let enterRequested = false, revealing = false;
  const opening = installOpeningMotion(get('intro-stage'), get('intro-grid'), get('intro-clouds'), get('intro-title'), introGo, () => paused);
  let stopReveal: (() => void) | undefined;
  releases.push(() => { stopReveal?.(); opening.dispose(); });
  const enterWhenReady = () => {
    if (introGo.disabled && (!port || (booted && !pendingLoadAt))) opening.activate();
    if (live && booted && !pendingLoadAt && !reportedReady) {
      reportedReady = true;
      game.loaded();
    }
    if (!enterRequested || revealing || intro.hidden || (port && (!booted || pendingLoadAt))) return;
    revealing = true;
    worldUi.hidden = false;
    worldUi.inert = true;
    const finish = () => {
      opening.dispose(); stopReveal = undefined;
      intro.hidden = true;
      worldUi.inert = false;
      send('opening', { value: false });
    };
    if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
    else stopReveal = revealWorld(intro, introGo, win, finish, () => paused);
  };
  on(introGo, 'click', () => { enterRequested = true; enterWhenReady(); });
  const zoneMarquee=mountZoneMarquee(worldUi,send);
  releases.push(()=>zoneMarquee.dispose());
  const housingMap=residentMap(worldUi);
  releases.push(()=>housingMap.dispose());
  const pastureCapacity = mountPastureCapacity(worldUi, () => send('cancel-animal-grab'));
  releases.push(() => pastureCapacity.dispose());
  const canvas = host.canvas instanceof HTMLCanvasElement ? host.canvas : undefined;
  let animalCursor: 'grab' | 'grabbing' | null = null, previousCursor = '';
  const setAnimalCursor = (cursor: typeof animalCursor) => {
    if (!canvas || cursor === animalCursor) return;
    if (animalCursor === null || canvas.style.cursor !== animalCursor) previousCursor = canvas.style.cursor;
    canvas.style.cursor = cursor ?? previousCursor;
    animalCursor = cursor;
  };
  if (canvas) {
    on(canvas, 'pointerenter', () => send('animal-pointer', { inside: true }));
    on(canvas, 'pointerleave', () => {
      setAnimalCursor(null);
      send('animal-pointer', { inside: false });
    });
    on(win, 'blur', () => setAnimalCursor(null));
    releases.push(() => setAnimalCursor(null));
  }
  const colonyCommand = (command: ColonyCommand) => send('colony', { command });
  const portrait = ui.resourceUrl('ui/guide-portrait.webp');
  if (!portrait.ok) { ui.dispose(); throw portrait.error; }
  const lessons=mountTutorial(worldUi,portrait.value,send);
  const blacksmith = ui.resourceUrl('ui/blacksmith-portrait.webp');
  if (!blacksmith.ok) { ui.dispose(); throw blacksmith.error; }
  const chef = ui.resourceUrl('ui/chef-portrait.webp');
  const tailor = ui.resourceUrl('ui/tailor-portrait.webp');
  if (!chef.ok) { ui.dispose(); throw chef.error; }
  if (!tailor.ok) { ui.dispose(); throw tailor.error; }
  const guideShop = createGuideShop(doc, {guide:portrait.value, chef:chef.value, tailor:tailor.value, blacksmith:blacksmith.value},
    itemIcon, ()=>renderPanel(true), colonyCommand);
  const updateMaterials = materialHud(worldUi, itemIcon, () => jumpTo('logs', '#material-details-title'));
  get('vital-gold').before(itemIcon('silver', 'coin-icon'));
  get('vital-gold').parentElement!.title = '银币';
  const saySave = (text: string) => { get('save-status').textContent = text; get('quick-save').textContent = text; };
  const button = (text: string, testId: string, command?: ColonyCommand, className = '') => {
    const b = make('button', className, text); b.type = 'button'; b.dataset.testid = testId;
    if (command) b.dataset.command = JSON.stringify(command);
    return b;
  };
  const actionArt = (name: string) => {
    const image = make('img', 'action-art');
    image.alt = '';
    const url = ui.resourceUrl('ui/huan/game-icons/' + name + '.png');
    if (url.ok) image.src = url.value; else image.hidden = true;
    return image;
  };
  const withArt = (control: HTMLButtonElement, name: string) => {
    control.prepend(actionArt(name)); return control;
  };
  const residentBadge = (person: ColonistView) => {
    const badge = make('span', 'resident-badge');
    const portrait = make('span', 'portrait', person.name.slice(0, 1));
    portrait.dataset.tone = String(Array.from(person.id).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 3);
    badge.append(portrait);
    return badge;
  };
  const toolButton = (text: string, tool: string, testId: string, className = '') => {
    const b = button(text, testId, undefined, className); b.dataset.tool = tool; b.classList.toggle('active', currentTool === tool); return b;
  };
  const clear = (el: HTMLElement) => { el.textContent = ''; return el; };
  const note = (text: string) => make('p', 'panel-note', text);
  const empty = (text: string) => make('p', 'empty-message', text);
  const clockText = (hour: number) => `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
  const costText = (cost: Partial<Record<Resource, number>>) => Object.entries(cost).map(([r, amount]) => `${RESOURCE_NAMES[r as Resource]} ${amount}`).join(' · ');
  const buildShortage = (def: typeof BUILDING_DEFS[keyof typeof BUILDING_DEFS], c: ColonySnapshot) =>
    costText(Object.fromEntries(Object.entries(def.cost).flatMap(([key, n]) => {
      const missing = n - c.resources[key as Resource];
      return missing > 0 ? [[key, missing]] : [];
    })));
  const terrainControls = make('div', 'terrain-controls');
  const terrainFields = make('div', 'terrain-fields');
  const numberField = (labelText: string, id: string, value: number) => {
    const label = make('label', 'terrain-field', labelText), input = make('input');
    input.type = 'number'; input.id = id; input.dataset.testid = id; input.step = '1'; input.value = String(value);
    label.append(input); return { label, input };
  };
  const terrainHeight = numberField('目标标高', 'terrain-target', 6);
  const terrainSize = numberField('笔刷宽度（格）', 'terrain-size', 3);
  const terrainShapeLabel = make('label', 'terrain-field', '选区方式'), terrainShape = make('select');
  terrainShape.id = 'terrain-shape'; terrainShape.dataset.testid = 'terrain-shape';
  for (const [value, label] of [['brush', '涂抹笔刷'], ['rectangle', '矩形框选']]) {
    const option = make('option', '', label); option.value = value!; terrainShape.append(option);
  }
  terrainShapeLabel.append(terrainShape);
  const sampleHeight = button('取样地面高度', 'terrain-sample'); sampleHeight.dataset.terrainAction = 'sample';
  const terrainPreview = make('p', 'terrain-preview'); terrainPreview.dataset.testid = 'terrain-preview'; terrainPreview.setAttribute('aria-live', 'polite');
  const terrainInstructions = make('p', 'panel-note', '拖动左键规划，松开提交。Shift + 点击取样。橙角需挖，蓝角需填，绿角已达标。');
  terrainFields.append(terrainHeight.label, terrainSize.label, terrainShapeLabel, sampleHeight);
  terrainControls.append(terrainFields, terrainPreview, terrainInstructions);
  const buildControls = make('div', 'building-controls');
  const buildOrientation = make('strong'); buildOrientation.dataset.testid = 'build-orientation';
  const buildFootprint = make('span'); buildFootprint.dataset.testid = 'build-footprint';
  const buildReadiness = make('span'); buildReadiness.dataset.testid = 'build-readiness';
  const rotateBuild = withArt(button('旋转 90° · R', 'build-rotate'), '05_refresh'); rotateBuild.dataset.voxelAction = 'rotateBuild';
  const buildSummary = make('div', 'building-summary'); buildSummary.append(buildOrientation, buildFootprint, buildReadiness);
  buildControls.append(buildSummary, rotateBuild);
  const orientationText = (rotation = 0) => `${rotation * 90}°`;
  function syncBuildControls() {
    const kind = currentTool.startsWith('build:') ? currentTool.slice(6) as keyof typeof BUILDING_DEFS : null;
    const def = kind ? BUILDING_DEFS[kind] : undefined, rotation = state?.previewConnection?.rotation ?? state?.buildRotation ?? 0;
    const dimensions = def ? buildingDimensions(def.id, rotation) : null;
    buildOrientation.textContent = `${def?.name ?? '建筑'} · 朝向 ${orientationText(rotation)}` +
      (kind && state?.previewConnection ? ' · '+connectionLabel(kind,state.previewConnection.connections) : '');
    buildFootprint.textContent = dimensions ? `占地 ${dimensions.w} × ${dimensions.d} 格 · 高 ${dimensions.h} 格` : '选择建筑后可旋转放置';
    const colony = state?.colony;
    const shortage = def && colony ? buildShortage(def, colony) : '';
    buildReadiness.hidden = !def;
    buildReadiness.textContent = [
      state?.buildHeight == null ? '地基采用落点标高' : `地基标高 ${state.buildHeight}`,
      shortage ? `缺 ${shortage}，下蓝图后等待补料` : '材料齐备',
    ].join(' · ');
    rotateBuild.disabled = !def;
    const floating = get('build-toolbar');
    floating.hidden = !def || (state?.camera?.mode ?? 'god') !== 'god' || !!panel || !get('settings').hidden || !get('help').hidden || !get('inspector').hidden;
    if (!floating.hidden && buildControls.parentElement !== floating) floating.append(buildControls);
  }
  const buildingPhase = (phase?: string) => ({ preparingTerrain: '整平地基', readyToBuild: '等待施工', constructing: '正在施工', completed: '已完工' }[phase ?? ''] ?? '等待施工');
  function syncTerrainControls() {
    if (activeMenu !== panel) {
      activeMenu = panel;
      syncPanelNavigation();
    }
    const t = state?.terrain, active = shadow.activeElement;
    const min = t?.minHeight ?? 1, max = t?.maxHeight ?? (state?.worldSize?.[1] ?? 24) - 2;
    terrainHeight.input.min = String(min); terrainHeight.input.max = String(max);
    terrainSize.input.min = '1'; terrainSize.input.max = String(Math.min(25, state?.worldSize?.[0] ?? 250, state?.worldSize?.[2] ?? 250));
    if (active !== terrainHeight.input) terrainHeight.input.value = String(t?.target ?? 6);
    if (active !== terrainSize.input) terrainSize.input.value = String(t?.size ?? 3);
    if (active !== terrainShape) terrainShape.value = t?.shape ?? 'brush';
    terrainSize.input.disabled = t?.shape === 'rectangle';
    sampleHeight.textContent = t?.sample ? '点击地面完成取样…' : '取样地面高度';
    sampleHeight.classList.toggle('active', t?.sample === true);
    const preview = t?.preview;
    terrainPreview.textContent = preview && preview.cells > 0
      ? `选区 ${preview.cells} 格 · 挖 ${int(preview.cut)} 格层 · 填 ${int(preview.fill)} 格层${preview.anchorHeight===undefined?'':` · 起点标高 ${preview.anchorHeight}`}`
      : `目标标高 ${t?.target ?? 6} · ${t?.shape === 'rectangle' ? '拖动框选任意范围' : `${t?.size ?? 3} × ${t?.size ?? 3} 格笔刷`} · 普通土方只消耗工时`;
    const floating = get('terrain-toolbar');
    const inPlan = panel === 'plan' && !get('workspace').hidden;
    if (inPlan !== planningPanelOpen) {
      planningPanelOpen = inPlan;
      send('planning-panel', { open: inPlan });
    }
    floating.hidden = currentTool !== 'level' || (state?.camera?.mode ?? 'god') !== 'god' || !!panel || !get('settings').hidden || !get('help').hidden || !get('inspector').hidden;
    if (!floating.hidden && terrainControls.parentElement !== floating) floating.append(terrainControls);
    syncBuildControls();
  }
  const workspace = get('workspace');
  const workspaceFrame = workspace.parentElement!;
  const workspaceTitle = workspace.querySelector<HTMLElement>('.panel-heading')!;
  const storageType = make('label', 'storage-type');
  const storageTypeSelect = make('select', 'storage-type-select');
  storageType.append(make('span', '', '存储类型'), storageTypeSelect);
  storageType.hidden = true;
  get('panel-close').before(storageType);
  const workspaceDate = get('date');
  const clockSpeed = get('clock-speed');
  const workspaceDock = workspaceFrame.querySelector<HTMLElement>('.bottom-dock')!;
  const workspaceDockItems = [...workspaceDock.querySelectorAll<HTMLElement>(':scope > *')];
  type WorkspacePoint = { x: number; y: number };
  let workspaceCenter: WorkspacePoint | null = null;
  let shelfCenter: WorkspacePoint | null = null;
  let workspaceDrag: { pointerId: number; offsetX: number; offsetY: number } | null = null;
  workspaceTitle.style.cursor = 'grab';
  workspaceTitle.style.touchAction = 'none';

  const cropPicker = make('dialog', 'crop-picker-overlay');
  cropPicker.dataset.testid = 'farm-crop-dialog';
  cropPicker.setAttribute('aria-labelledby', 'farm-crop-title');
  cropPicker.setAttribute('data-interactive', '');
  const cropPickerHeading = make('div', 'panel-heading');
  const cropPickerTitle = make('h2', '', '选择作物');
  cropPickerTitle.id = 'farm-crop-title';
  const cropPickerClose = withArt(button('', 'farm-crop-close', undefined, 'close'), '01_close');
  cropPickerClose.setAttribute('aria-label', '关闭作物选择');
  cropPickerHeading.append(cropPickerTitle, cropPickerClose);
  const cropGrid = make('div', 'crop-picker-grid');
  const cropPickerCancel = button('取消', 'farm-crop-cancel');
  const cropPickerFooter = make('div', 'crop-picker-footer');
  cropPickerFooter.append(cropPickerCancel);
  const cropPickerCard = make('div', 'panel crop-picker');
  cropPickerCard.append(cropPickerHeading, cropGrid, cropPickerFooter);
  cropPicker.append(cropPickerCard);
  worldUi.append(cropPicker);

  const syncHover = () => {
    const active = shadow.activeElement?.tagName;
    const hovering = [...shadow.querySelectorAll<HTMLElement>('[data-interactive]')].some(el => !el.hidden && el.matches(':hover'));
    send('hover', { value: cropPicker.open || !!workspaceDrag || hovering || active === 'INPUT' || active === 'SELECT' || active === 'TEXTAREA' });
  };
  const endWorkspaceDrag = () => {
    if (!workspaceDrag) return;
    const { pointerId } = workspaceDrag;
    workspaceDrag = null;
    workspaceTitle.style.cursor = 'grab';
    if (workspaceTitle.hasPointerCapture(pointerId)) workspaceTitle.releasePointerCapture(pointerId);
    syncHover();
  };
  const placeWorkspace = (dragCenter?: WorkspacePoint) => {
    if (workspace.hidden) return;
    const margin = 12;
    const frameWidth = workspaceFrame.clientWidth;
    const top = workspaceDate.offsetTop + workspaceDate.offsetHeight + 10;
    const dockTop = workspaceDock.offsetTop;
    const firstVisibleDockItem = workspaceDockItems.find(el => el.offsetHeight && win.getComputedStyle(el).visibility === 'visible');
    const bottom = dockTop + (firstVisibleDockItem?.offsetTop ?? workspaceDock.offsetHeight) - 10;
    workspace.style.setProperty('--workspace-available-height', `${bottom - top}px`);

    // Measure the layout box so the opening scale animation doesn't affect placement.
    const halfWidth = workspace.offsetWidth / 2, halfHeight = workspace.offsetHeight / 2;
    // Keep the map center visible when opening the planning grid on a wide screen.
    const defaultX = panel === 'plan' && frameWidth >= 980 ? frameWidth - margin - halfWidth : frameWidth / 2;
    const isShelf = panel === 'chest' && workspace.dataset.storageKind === 'shelf';
    const savedCenter = isShelf ? shelfCenter : workspaceCenter;
    const center = dragCenter ?? savedCenter ?? { x: defaultX, y: (top + dockTop - 10) / 2 };
    const x = Math.max(margin, Math.min(center.x - halfWidth, frameWidth - margin - 2 * halfWidth));
    const y = Math.max(top, Math.min(center.y - halfHeight, bottom - 2 * halfHeight));
    workspace.style.left = `${x}px`;
    workspace.style.top = `${y}px`;

    // Only a drag changes the shared center. A larger panel may temporarily clamp it.
    if (dragCenter) {
      const clampedCenter = { x: x + halfWidth, y: y + halfHeight };
      if (isShelf) shelfCenter = clampedCenter;
      else workspaceCenter = clampedCenter;
    }
    // A moved panel can overlap the hotbar. Keep its controls above the slots.
    workspace.style.zIndex = dragCenter || savedCenter ? '23' : '';
  };
  workspaceTitle.addEventListener('pointerdown', event => {
    if (!panel || event.button !== 0 || !event.isPrimary || workspaceDrag ||
        (event.target as Element).closest('button, label')) return;
    const { left, top, width, height } = workspace.getBoundingClientRect();
    workspaceTitle.setPointerCapture(event.pointerId);
    workspaceDrag = { pointerId: event.pointerId, offsetX: event.clientX - left - width / 2, offsetY: event.clientY - top - height / 2 };
    workspaceTitle.style.cursor = 'grabbing';
    send('hover', { value: true });
    event.preventDefault();
  });
  workspaceTitle.addEventListener('pointermove', event => {
    const drag = workspaceDrag;
    if (!drag || event.pointerId !== drag.pointerId || workspace.hidden) return;
    const frame = workspaceFrame.getBoundingClientRect();
    placeWorkspace({ x: event.clientX - frame.left - drag.offsetX, y: event.clientY - frame.top - drag.offsetY });
  });
  on(workspaceTitle, 'lostpointercapture', endWorkspaceDrag);
  on(win, 'blur', endWorkspaceDrag);
  const workspaceResize = new ResizeObserver(() => {
    if (workspace.hidden) endWorkspaceDrag();
    placeWorkspace();
  });
  workspaceResize.observe(workspaceFrame);
  workspaceResize.observe(workspace);
  workspaceResize.observe(workspaceDate);
  workspaceResize.observe(workspaceDock);
  releases.push(() => workspaceResize.disconnect());

  const mapReturn = button('', 'map-tool-return');
  mapReturn.className = 'map-tool-return';
  mapReturn.dataset.interactive = '';
  mapReturn.title = '结束当前地图操作 · Esc';
  mapReturn.hidden = true;
  mapReturn.onclick = () => send('cancel-map-tool');
  get('quick-save').before(mapReturn);
  for (const el of shadow.querySelectorAll<HTMLElement>('[data-interactive]')) {
    on(el, 'pointerenter', () => send('hover', { value: true }));
    on(el, 'pointerleave', syncHover);
  }
  on(shadow, 'focusin', () => send('hover', { value: true }));
  on(shadow, 'focusout', () => win.setTimeout(() => { syncHover(); renderPanel(); }, 0));
  on(shadow, 'contextmenu', e => e.preventDefault());
  on(get('hotbar'), 'contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
  });

  const showTool = (tool: string) => {
    const hints: Record<string, string> = { inspect: '查看模式 · 右键村民、设施或树木打开操作', interact: '门交互 · 点击门的任一部分开关 · 关门阻挡通行', clear: '清除 · 点击蓝图取消，点击建筑安排拆除，点击农田收回这一格', 'zone:pasture': '牧场规划 · 拖框选地，外圈留给围栏', 'pasture-gate':'点击牧场外围栏，指定新门位', 'zone:farm': '农田规划 · 拖框划定种植区 · 单击一格', 'zone:stockpile': '仓储规划 · 拖框划定地面仓储 · 单击一格', chop: '伐木规划 · 拖框选择树木，或点击树冠安排单棵砍伐', harvest: '收获规划 · 点击成熟作物', 'place-chest': '木箱 · 左键点击空地放置', 'sandbox:build': '沙盒 · 材料无限 · 左键放置方块', 'sandbox:remove': '沙盒 · 左键拆除 · Ctrl Z / Y 撤销重做' };
    if(state?.camera?.mode==='god')hints.inspect='查看模式 · 按住左键抓起动物 · 右键打开操作';
    if (state?.selected === 10) hints['sandbox:build'] = '铺设道路 · 左键替换地表 · 路沿与台阶随连接自动更新';
    else if (state?.selected === 6) hints['sandbox:build'] = '砖墙 · 三格起宽、两格高自动排窗组 · 留空作入口 · 增删保留有效窗位';
    const placementHint = mapToolSession?.menu !== 'build' ? ''
      : tool.startsWith('build:') && BUILDING_DEFS[tool.slice(6) as keyof typeof BUILDING_DEFS]?.category === 'core'
        ? ' · 放置后返回建造' : ' · 可连续摆放';
    get('tool-hint').textContent = tool === 'level'
      ? `等高整地 · 标高 ${state?.terrain?.target ?? 6} · ${state?.terrain?.shape === 'rectangle' ? '左键拖框' : '左键拖涂'} · 松开提交 · Shift 取样`
      : tool.startsWith('herd:') ? '点击野外的牛、猪、羊或鸡，居民会将其领入选定的牧场' : tool.startsWith('build:') ? `建造 ${BUILDING_DEFS[tool.slice(6) as keyof typeof BUILDING_DEFS]?.name ?? ''} · 朝向 ${orientationText(state?.previewConnection?.rotation ?? state?.buildRotation)} · R 旋转${placementHint} · ${state?.buildHeight == null ? '取落点标高' : `地基标高 ${state.buildHeight}`}`
        : tool === 'place-chest' ? `木箱 · 左键放置${placementHint}` : hints[tool] ?? '点击地图执行当前规划';
    if(tool==='build:extractionStation')get('tool-hint').textContent=state?.depositHint??'采集站 · 在石料点或铁矿点选择一格';
    if(tool.startsWith('house:'))get('tool-hint').textContent='左键插旗 · 右键或 Esc 取消';
    const returnMenu = tool === 'inspect' ? null : mapToolSession?.menu;
    mapReturn.hidden = !returnMenu;
    if (returnMenu) {
      if (returnMenu === 'plan') get('tool-hint').append(' · 右键或 Esc 退出');
      if (returnMenu === 'build') get('tool-hint').append(' · 右键或 Esc 返回建造');
      mapReturn.textContent = {build:'返回建造',plan:'退出规划',residents:'返回住户'}[returnMenu];
    }
    syncTerrainControls();
  };
  const chooseTool = (tool: string, menu?: MapToolMenu) => {
    if (!menu) mapToolSession = null;
    currentTool = tool; send('tool', { value: tool, menu }); showTool(tool);
    lastPanelStamp = ''; renderPanel(true);
  };
  const hideSidePanels = () => { get('settings').hidden = true; get('help').hidden = true; get('inspector').hidden = true; };
  const inspector = get('inspector');
  const bottomDock=worldUi.querySelector<HTMLElement>('.bottom-dock')!;
  let residentMenuPoint: [number,number] | null = null;
  const clearSelection = () => {
    selectedResident = null; selectedBuilding = null; selectedTree = null; residentMenuPoint = null;
    inspector.hidden = true;
    send('clearSelection');
  };
  function placeContextMenu(menu:HTMLElement, x:number, y:number) {
    const frame=worldUi.getBoundingClientRect();
    const date=get('date').getBoundingClientRect(), dock=bottomDock.getBoundingClientRect();
    const top=date.height ? Math.max(4,date.bottom-frame.top+8) : 4;
    const bottom=dock.height ? Math.min(frame.height-4,dock.top-frame.top-8) : frame.height-4;
    menu.style.maxHeight=`${Math.max(0,bottom-top)}px`;
    const box=menu.getBoundingClientRect();
    const fitsRight=x+8+box.width<=frame.width-4;
    const fitsBelow=y+8+box.height<=bottom;
    const left=fitsRight ? x+8 : x-box.width-8;
    const vertical=fitsBelow ? y+8 : y-box.height-8;
    menu.style.left=`${Math.max(4,Math.min(left,frame.width-box.width-4))}px`;
    menu.style.top=`${Math.max(top,Math.min(vertical,bottom-box.height))}px`;
  }
  const closeWorkspace = () => {
    closeCropPicker(false);
    endWorkspaceDrag();
    panel = '';
    workspace.hidden = true;
    workspace.dataset.panel = '';
    syncPanelNavigation();
  };
  const showWorldSettings = (open: boolean) => {
    if (!get('inspector').hidden) clearSelection();
    hideSidePanels(); closeWorkspace();
    get('settings').hidden = !open; syncTerrainControls(); syncHover();
  };
  const openPanel = (next: string, toggle = true) => {
    const wasOpen = !!panel;
    closeCropPicker(false);
    endWorkspaceDrag();
    cancelInventoryDrag?.();
    if (mapToolSession) chooseTool('inspect');
    if (!get('inspector').hidden && (next !== 'warehouse' || !selectedResident)) clearSelection();
    hideSidePanels(); panel = toggle && panel === next ? '' : next;
    // 面板开合音：只在状态真的变化时响。开箱子/储物架用箱子音，其它用通用面板音
    if (panel && !wasOpen) playSound(next === 'chest' || next === 'warehouse' ? 'sfx_chest_open' : 'ui_panel_open', { volume: 0.5 });
    else if (!panel && wasOpen) playSound('ui_panel_close', { volume: 0.5 });
    get('panel-content').scrollTop = 0;
    if (next === 'sandbox' && panel) chooseTool('sandbox:build');
    workspace.dataset.panel = panel;
    workspace.hidden = !panel;
    syncPanelNavigation();
    lastPanelStamp = ''; renderPanel(true); placeWorkspace(); syncTerrainControls(); syncHover();
  };
  const startMapTool = (menu: MapToolMenu, tool: string) => {
    unlockAudio();
    playSound('ui_click');
    const scrollTop = get('panel-content').scrollTop;
    openPanel('', false);
    mapToolSession = { menu, scrollTop };
    chooseTool(tool, menu);
  };

  const cropChoices = CROP_KINDS.map(id => {
    const { name, requires } = CROP_DEFS[id];
    const choice = button(name, `farm-crop-${id}`);
    const lock = make('span', 'crop-picker-lock', '待研究');
    lock.hidden = true;
    choice.append(lock);
    cropGrid.append(choice);
    on(choice, 'click', () => {
      const c = state?.colony;
      if (!cropPicker.open || !c || (requires && !c.research.completed.includes(requires))) return;
      send('crop', { value: id });
      startMapTool('plan', 'zone:farm');
    });
    return { id, choice, lock, requires, plantingItem: cropPlantingItem(id) };
  });

  function syncCropPicker(c: ColonySnapshot) {
    for (const { id, choice, lock, requires, plantingItem } of cropChoices) {
      const locked = !!requires && !c.research.completed.includes(requires);
      choice.disabled = locked;
      lock.hidden = !locked;
      choice.title = locked ? `需完成${RESEARCH_DEFS[requires]!.name}研究`
        : id === 'blueberry' ? `播种消耗 1 颗蓝莓 · 仓库有 ${c.resources[plantingItem]} 颗`
        : `播种消耗 1 包种子 · 仓库有 ${c.resources[plantingItem]} 包`;
      choice.classList.toggle('active', !locked && (state?.crop ?? DEFAULT_CROP) === id);
    }
  }

  function openCropPicker() {
    const c = state?.colony;
    if (!c || cropPicker.open) return;
    endWorkspaceDrag();
    syncCropPicker(c);
    cropPicker.showModal();
    const focused = cropGrid.querySelector<HTMLButtonElement>('.active')
      ?? cropGrid.querySelector<HTMLButtonElement>('button:enabled') ?? cropPickerClose;
    focused.focus({ preventScroll: true });
    syncHover();
  }

  function closeCropPicker(restoreFocus = true) {
    if (!cropPicker.open) return;
    cropPicker.close();
    if (restoreFocus) workspace.querySelector<HTMLElement>('[data-testid="tool-zone-farm"]')?.focus({ preventScroll: true });
    syncHover();
  }

  on(cropPickerClose, 'click', () => closeCropPicker());
  on(cropPickerCancel, 'click', () => closeCropPicker());
  on(cropPicker, 'cancel', event => { event.preventDefault(); closeCropPicker(); });
  function openGuide(id:MerchantId) {
    guideShop.open(id);
    openPanel('guide',false);
  }
  function jumpTo(next: string, selector: string) {
    openPanel(next, false);
    const content = get('panel-content');
    const target = content.querySelector<HTMLElement>(selector);
    if (target) content.scrollTop += target.getBoundingClientRect().top - content.getBoundingClientRect().top - 6;
    if (target && !target.matches(':disabled')) target.focus({preventScroll:true});
  }
  function locateMerchant(id: MerchantId) {
    openPanel('', false);
    send('focus-merchant', { id });
  }
  const godView = () => state?.camera?.mode !== 'character';
  const renderResidents=residentWindow(doc,()=>renderPanel(true),id=>startMapTool('residents','house:'+id),locateMerchant,godView);

  function syncPanelNavigation() {
    const group = PANEL_GROUPS.find(g => g.pages.some(([id]) => id === panel));
    const tabs = clear(get('panel-tabs')); tabs.hidden = !group;
    const back = get<HTMLButtonElement>('panel-back'); back.hidden = !group || panel === group.entry;
    if (group) back.dataset.panelTab = group.entry; else delete back.dataset.panelTab;
    for (const [id, label] of group?.pages ?? []) {
      const tab = button(label, 'tab-' + id); tab.dataset.panelTab = id;
      if (id === panel) tab.setAttribute('aria-current', 'page');
      tabs.append(tab);
    }
    for (const b of shadow.querySelectorAll<HTMLElement>('[data-menu]')) {
      const active = b.dataset.menu === panel || b.dataset.menu === group?.entry;
      b.classList.toggle('active', active); b.setAttribute('aria-expanded', String(active));
    }
  }

  const catalogGroups = Object.entries(BUILDING_CATEGORIES).map(([key, label]) => ({
    key: key as BuildingCategory, label,
    defs: Object.values(BUILDING_DEFS).filter(def =>
      def.category === key && def.id !== 'pastureGate' && def.id !== 'medicalBed'),
  }));
  let buildCategory: BuildingCategory | 'all' = 'all';
  function renderBuild(c: ColonySnapshot, root: HTMLElement) {
    const categories = make('div', 'panel-tabs');
    for (const category of [{ key: 'all' as const, label: '全部' }, ...catalogGroups]) {
      const control = button(category.label, 'build-category-' + category.key);
      control.setAttribute('aria-pressed', String(buildCategory === category.key));
      control.addEventListener('click', () => { buildCategory = category.key; renderPanel(true); root.scrollTop = 0; });
      categories.append(control);
    }
    root.append(categories);
    for (const group of catalogGroups) {
      if (buildCategory !== 'all' && group.key !== buildCategory) continue;
      const defs = group.defs;
      root.append(make('h4', 'build-group-title', group.label));
      const grid = make('div', 'card-grid');
      for (const def of defs) {
        const locked = !!def.research && !c.research.completed.includes(def.research);
        const short = Object.entries(def.cost).some(([r, amount]) => c.resources[r as Resource] < (amount ?? 0));
        const b = button('', `build-${def.id}`, undefined, 'build-card');
        b.disabled = locked;
        b.addEventListener('click', () => startMapTool('build', def.id === 'chest' ? 'place-chest' : 'build:' + def.id));
        const title = make('span', 'card-title'); title.append(buildingCardIcon(def.id), make('span', '', def.name));
        const dimensions = buildingDimensions(def.id, state?.buildRotation ?? 0);
        b.append(title, make('span', 'card-description', `${dimensions.w} × ${dimensions.d} 格 · 高 ${dimensions.h} 格 · ${def.description}`),
          make('span','card-cost',costText(def.cost) || '材料消耗 0'));
        if (def.id==='campfirePlaza') b.title=plazaIngredients;
        if (locked) { const lock = make('span', 'card-lock', `需研究：${RESEARCH_DEFS[def.research!]?.name ?? def.research}`); lock.prepend(actionArt('07_lock')); b.append(lock); }
        else if (short) b.append(make('span', 'card-lock', def.id === 'chest' ? '仓库里的木材不足' : '可先规划 · 施工前等待材料'));
        grid.append(b);
      }
      root.append(grid);
    }
    const pending = c.buildings.filter(b => !b.complete && (buildCategory === 'all' || BUILDING_DEFS[b.kind].category === buildCategory));
    if (pending.length) {
      const section = make('div', 'detail-section'); section.append(make('h3', '', `待建建筑 · ${pending.length}`));
      const list = make('div', 'row-list terrain-plan-list');
      for (const b of pending.slice(-8)) {
        const row = make('div', 'production-row'), main = make('div', 'row-main'); row.dataset.testid = `building-plan-${b.id}`;
        main.append(make('strong', '', `${BUILDING_DEFS[b.kind].name} · ${buildingPhase(b.phase)}`), make('p', '', `${b.w ?? 1} × ${b.d ?? 1} 格 · 地基 ${b.y} · 施工 ${percent(b.progress * 100)}%`));
        if (b.blockedReason) main.append(make('p', 'thought bad', b.blockedReason));
        row.append(main, button('取消建筑', `building-cancel-${b.id}`, { action: 'cancel', id: b.id })); list.append(row);
      }
      if (pending.length > 8) list.append(note(`显示最近 8 项，共 ${pending.length} 项待建。`));
      section.append(list); root.append(section);
    }
  }
  function renderPlan(c: ColonySnapshot, root: HTMLElement) {
    const grid = make('div', 'planning-tools');
    const entries = [
      ['level', '等高整地', '涂抹或框选，将选区填挖到同一标高。', 'tool-level'],
      ['zone:pasture', '牧场', '框选连通空地，居民沿边缘建围栏并留门。', 'tool-zone-pasture'],
      ['zone:farm', '农田', '先选作物，再拖框或单击划地。', 'tool-zone-farm'], ['zone:stockpile', '仓储', '搬运散落物资，集中保管。', 'tool-zone-stockpile'],
      ['chop', '伐木', '俯视拖框安排多棵伐木，也可单击一棵树。', 'tool-chop'],
      ['slaughter', '屠宰', '点击牧场里已安顿的动物，居民会过去作业换取生肉。', 'tool-slaughter'],
      ['clear', '清除', '取消规划、拆除建筑。点一格农田收回作物或种子。', 'tool-clear'],
      ['interact', '开关门', '点击门的任一部分开关；关闭时阻挡通行。', 'tool-interact'],
    ];
    for (const [tool, name, detail, id] of entries) {
      const b = toolButton('', tool!, id!);
      if (tool === 'zone:farm') b.setAttribute('aria-haspopup', 'dialog');
      b.append(make('strong', '', name), make('span', '', detail));
      grid.append(b);
    }
    root.append(grid);
    for(const zone of c.zones){
      const pen=zone.pasture;
      if(!pen)continue;
      const section=make('div','detail-section'),used=pastureUsed(pen);
      section.append(make('h3','',`牧场（${zone.x}, ${zone.z}） · 容量 ${used} / ${pen.capacity??0}`));
      section.append(note(`${pen.ready?'围栏完工':'围栏施工中'} · 入口（${pen.gate.join(', ')}）`));
      const actions=make('div','building-tool-actions');
      const select=toolButton('让居民领入动物','herd:'+zone.id,'herd-'+zone.id);
      select.disabled=!pen.ready;
      const gate=toolButton('更改门位','pasture-gate','gate-'+zone.id);gate.disabled=!pen.ready;
      actions.append(select,gate);
      if(!pen.animals.length){
        const cancel=button('取消牧场规划','cancel-'+zone.id,{action:'cancel',id:zone.id});
        cancel.title='退还蓝图预约材料，已建成的围栏和门按总造价的 80% 回收。';
        actions.append(cancel);
      }
      section.append(actions);
      if(pen.animals.length){
        section.append(note(pen.animals.map(a=>(a.young?'幼年':'成年')+(a.female?'母':'公')+STOCK_NAMES[a.kind]+(a.state==='home'?'':'（领入中）')).join('、')));
        if(pen.animals.some(a=>a.state==='home'))section.append(note('在查看模式左键拖动动物，可安置到其他牧场。'));
        for(const animal of pen.animals.filter(a=>a.state!=='home')){
          const job=c.jobs.find(j=>j.type==='herd'&&j.targetId===animal.id);
          if(job)section.append(button('取消领入'+STOCK_NAMES[animal.kind],`cancel-herd-${job.id}`,{action:'cancel',id:job.id}));
        }
      }
      root.append(section);
    }
  }
  function renderWork(c: ColonySnapshot, root: HTMLElement) {
    root.append(note('点击数字选择优先级：1 最高，4 最低，— 禁用。相同优先级按居民当前可执行工作调度。技能等级见居民档案。'));
    const scroll = make('div', 'table-scroll'), table = make('table', 'work-table'), head = make('thead'), header = make('tr');
    header.append(make('th', '', '居民')); for (const job of visibleJobs) header.append(make('th', '', JOB_NAMES[job])); head.append(header); table.append(head);
    const body = make('tbody');
    for (const person of c.colonists) {
      const row = make('tr'); row.append(make('td', '', person.name));
      for (const job of visibleJobs) { const value = person.priorities[job], td = make('td'); const b = button(value ? String(value) : '—', `priority-${person.id}-${job}`, { action: 'priority', colonistId: person.id, job, value: (value + 1) % 5 }, `priority p${value}`); b.title = `${person.name} · ${JOB_NAMES[job]} · 当前 ${value || '禁用'}`; delete b.dataset.command; b.dataset.priorityOptions = JSON.stringify({ colonistId: person.id, job }); td.append(b); row.append(td); }
      body.append(row);
    }
    table.append(body); scroll.append(table); root.append(scroll);
    root.append(make('div', 'schedule-label', '作息安排'));
    for (const person of c.colonists) {
      const row = make('div', 'schedule-row'); row.append(make('span', 'schedule-name', person.name));
      for (const [id, name] of Object.entries(SCHEDULES)) { const b = button(name, `schedule-${person.id}-${id}`, { action: 'schedule', colonistId: person.id, value: id }); b.classList.toggle('active', person.schedule === id); row.append(b); }
      root.append(row);
    }
    root.append(note('均衡作息兼顾睡眠、工作与娱乐；日班和夜班错峰工作；休养优先恢复需求与健康。'));
  }
  function renderProduction(c: ColonySnapshot, root: HTMLElement) {
    let stationKinds = new Set(c.buildings.filter(b => b.complete).map(b => b.kind));
    const updates: Array<() => void> = [];
    for (const [category, title] of [['craft', '加工材料'], ['cook', '料理']] as const) {
      root.append(make('h3', 'build-group-title', title));
      const list = make('div', 'row-list');
      for (const recipe of RECIPES.filter(recipe => recipe.job === category)) {
        const { output } = recipe;
        const row = make('div', 'production-row recipe-row'), main = make('div', 'row-main');
        row.dataset.testid = `recipe-${output}`; row.tabIndex = -1;
        const name = RESOURCE_NAMES[output];
        const station = recipe.station ? BUILDING_DEFS[recipe.station].name : recipe.plannedStation;
        const heading = make('strong'), ingredients = make('p'), detail = make('p'), shortage = make('p', 'thought bad');
        main.append(heading, ingredients, detail, shortage);

        const controls = make('div', 'recipe-controls'), actions = make('div', 'row-actions');
        const amount = make('input'), value = make('output');
        amount.type = 'range';
        amount.id = amount.dataset.testid = `craft-amount-${output}`;
        amount.setAttribute('aria-label', name + '制作批数');
        amount.min = '1'; amount.max = '20'; amount.step = '1';
        amount.value = String(craftBatches.get(output) ?? 1);
        value.htmlFor.value = amount.id;
        const order = button('下单', `craft-order-${output}`);
        let lastPreview = '';
        const updateQuantity = () => {
          const batches = amount.valueAsNumber;
          const locked = recipe.requires && !c.research.completed.includes(recipe.requires);
          const unavailable = !recipe.station || !stationKinds.has(recipe.station);
          const preview = [batches, locked, unavailable, ...Object.keys(recipe.cost).map(key => c.resources[key as Resource])].join(',');
          if (preview === lastPreview) return;
          lastPreview = preview;
          amount.disabled = order.disabled = unavailable || !!locked;
          const cost = recipeCost(recipe, batches);
          value.value = `${batches} 批`;
          heading.textContent = `${name} × ${recipe.count * batches}`;
          ingredients.textContent = Object.entries(cost).map(([resource, count]) => `${RESOURCE_NAMES[resource as Resource]} × ${count}`).join(' + ');
          detail.textContent = !recipe.station ? `${station} · 设施待加入`
            : locked ? `${station} · 需研究${RESEARCH_DEFS[recipe.requires!]!.name}`
            : unavailable ? `${station} · 待完工`
            : `${station} · ${recipe.work * batches} 工作量`;
          const missing = Object.entries(cost).filter(([resource, count]) => c.resources[resource as Resource] < count);
          shortage.hidden = order.disabled || !missing.length;
          shortage.textContent = shortage.hidden ? '' : '缺少' + missing.map(([resource, count]) =>
            `${RESOURCE_NAMES[resource as Resource]} × ${count - c.resources[resource as Resource]}`).join('、');
          order.dataset.command = JSON.stringify({ action: 'craft', recipe: output, amount: batches });
        };
        amount.addEventListener('input', () => {
          craftBatches.set(output, amount.valueAsNumber);
          updateQuantity();
        });
        actions.append(amount, value, order);
        controls.append(actions);

        // One compact order selector per recipe, independent of queue length.
        const current = make('div', 'row-actions recipe-job'), status = make('span', 'recipe-status');
        const select = make('select'), cancel = button('取消', '');
        select.setAttribute('aria-label', name + '订单');
        select.dataset.testid = `craft-jobs-${output}`;
        current.append(select, status, cancel);
        controls.append(current);
        const updateOrder = () => {
          const jobs = c.jobs.filter(job => job.recipe === output);
          current.hidden = !jobs.length;
          if (!jobs.length) {
            delete current.dataset.testid;
            delete cancel.dataset.testid;
            return;
          }
          const job = jobs.find(j => j.id === select.value) ?? jobs[0]!;
          select.hidden = jobs.length === 1;
          if (jobs.length !== select.length || jobs.some((j,i) => select.options[i]?.value !== j.id)) {
            clear(select);
            jobs.forEach((entry, index) => {
              const option = make('option', '', `${index + 1}/${jobs.length}`);
              option.value = entry.id;
              select.append(option);
            });
            select.value = job.id;
          }
          if (current.dataset.testid !== `craft-order-${job.id}`) {
            current.dataset.testid = `craft-order-${job.id}`;
            cancel.dataset.testid = `craft-cancel-${job.id}`;
            cancel.dataset.command = JSON.stringify({ action: 'cancel', id: job.id });
          }
          const progress = job.state === 'blocked' ? job.label
            : !job.assignedTo ? '等待村民' : job.craftPhase === 'pickup' ? '取料中' : `制作中 ${workPercent(job.progress, job.work)}%`;
          status.classList.toggle('blocked', job.state === 'blocked');
          const text = `${job.craftAmount ?? 1} 批 · ${progress}`;
          if (status.textContent !== text) status.textContent = status.title = text;
        };
        select.addEventListener('change', updateOrder);
        updates.push(updateQuantity, updateOrder);
        row.append(itemIcon(output, 'wh-icon'), main, controls);
        list.append(row);
      }
      root.append(list);
    }
    const summary = note('');
    root.append(make('h3', 'build-group-title', '电力与储存'), summary);
    // Keep the same DOM nodes under the pointer while orders and percentages change.
    refreshProduction = snapshot => {
      c = snapshot;
      stationKinds = new Set(c.buildings.filter(b => b.complete).map(b => b.kind));
      for (const update of updates) update();
      const power = c.power;
      const text = `发电 ${int(power.generation)} W · 需求 ${int(power.demand)} W · 已供 ${int(power.supplied)} W · 电池 ${int(power.stored)} / ${int(power.capacity)} · ${power.coldStorage ? '冷藏运行中' : '冷藏未启用'}`;
      if (summary.textContent !== text) summary.textContent = text;
    };
    refreshProduction(c);
  }
  function renderResearch(c: ColonySnapshot, root: HTMLElement) {
    root.append(note('建好研究桌，并为居民启用研究工作。选择一个项目后，研究员会在空闲且需求满足时积累进度。'));
    const list = make('div', 'row-list');
    for (const def of Object.values(RESEARCH_DEFS)) {
      if (def.id === 'medicine') continue;
      const complete = c.research.completed.includes(def.id), active = c.research.active === def.id;
      const locked = !!def.requires && !c.research.completed.includes(def.requires), progress = c.research.progress[def.id] ?? 0;
      const row = make('div', `research-row${active ? ' active' : ''}`), main = make('div', 'row-main');
      main.append(make('strong', '', def.name), make('p', '', `${def.description}${locked ? ` · 先完成${RESEARCH_DEFS[def.requires!]?.name ?? def.requires}` : ''}`));
      const track = make('div', 'progress-track'), fill = make('span'); fill.style.width = `${complete ? 100 : percent(progress / def.work * 100)}%`; track.append(fill); main.append(track);
      const b = button(complete ? '已完成' : active ? `${int(progress)} / ${def.work}` : '开始研究', `research-${def.id}`, { action: 'research', id: def.id }); b.disabled = complete || locked || active;
      if (locked) withArt(b, '07_lock'); else if (complete) withArt(b, '09_confirm');
      row.append(main, b); row.dataset.research = def.id;
      if (locked && def.requires) {
        const prerequisite = def.requires;
        const link = button('查看前置', 'research-prerequisite-' + def.id);
        link.addEventListener('click', () => {
          const target = Array.from(list.children).find(candidate => (candidate as HTMLElement).dataset.research === prerequisite) as HTMLElement | undefined;
          if (target) { target.tabIndex = -1; target.focus(); target.scrollIntoView({ block: 'nearest' }); }
        }); row.append(link);
      }
      const building = def.unlocks.find((key): key is keyof typeof BUILDING_DEFS => Object.hasOwn(BUILDING_DEFS, key));
      if (complete && building) {
        const link = button('去建造', 'research-build-' + building);
        link.addEventListener('click', () => { buildCategory = BUILDING_DEFS[building].category; jumpTo('build', `[data-testid="build-${building}"]`); }); row.append(link);
      }
      list.append(row);
    }
    root.append(list);
  }
  function renderLogs(c: ColonySnapshot, root: HTMLElement) {
    const todo = make('section', 'detail-section');
    todo.append(make('h3', '', '待办'));
    for (const [name, done] of homeGoals(c)) todo.append(make('p', 'goal' + (done ? ' done' : ''), (done ? '已完成 · ' : '待完成 · ') + name));
    root.append(todo);
    renderMaterialDetails(root,c,itemIcon,(item,hasLoose,needsSupply)=>{
      if (!godView()) return;
      const actions = [];
      if (hasLoose) actions.push({label:'定位地面物资',run:()=>{
        openPanel('',false); send('focus-pile',{resource:item,sharedOnly:true});
      }});
      if (!needsSupply) return actions;
      if (recipeFor(item)?.station) {
        actions.push({label:'查看配方',run:()=>jumpTo('production',`[data-testid="recipe-${item}"]`)});
      } else if (item === 'wood' || isCropKind(item) || item === 'egg' || item === 'milk' || item === 'wool') {
        const tool = item === 'wood' ? 'tool-chop' : isCropKind(item) ? 'tool-zone-farm' : 'tool-zone-pasture';
        actions.push({label:'查看规划',run:()=>jumpTo('plan',`[data-testid="${tool}"]`)});
      } else if (isCropSeed(item)) {
        actions.push({label:'定位向导',run:()=>locateMerchant('guide')});
      } else if ((item === 'stone' || item === 'pigIron') && !c.buildings.some(b=>b.kind==='extractionStation' && b.mining?.resource===item
          && b.mining.remaining>0 && !c.jobs.some(j=>j.type==='demolish' && j.targetId===b.id))) {
        actions.push({label:'查看采集站',run:()=>{
          buildCategory=BUILDING_DEFS.extractionStation.category;jumpTo('build','[data-testid="build-extractionStation"]');
        }});
      }
      return actions;
    });
    root.append(make('h3', '', '家园日记'));
    root.append(note(`工作完成 ${c.metrics.jobsCompleted} · 建成 ${c.metrics.built} · 收获 ${c.metrics.harvested} · 搬运 ${c.metrics.hauled} · 烹饪 ${c.metrics.cooked}`));
    const events = c.events.filter(event => event.type !== 'health' && !/基础医学|医护床|药品/.test(event.text));
    if (!events.length) { root.append(empty('家园的故事刚刚开始。')); return; }
    for (const event of events.reverse().slice(0, 35)) { const row = make('div', 'event'); row.append(make('span', 'event-time', `第 ${event.day} 天 ${clockText(event.hour)}`), make('span', '', event.text)); root.append(row); }
  }
  function renderSandbox(root: HTMLElement) {
    root.append(note('自由编辑地形，材料无限。沙盒操作不会创建居民工作；方块历史只记录沙盒编辑，不能撤销殖民地发展。'));
    const head = make('div', 'sandbox-heading'), modes = make('div', 'sandbox-modes'), history = make('div', 'history');
    modes.append(toolButton('▧ 放置方块', 'sandbox:build', 'sandbox-build'), toolButton('⌫ 拆除方块', 'sandbox:remove', 'sandbox-remove'));
    const undo = button('↶', 'undo'), redo = button('↷', 'redo'); undo.id = 'undo'; redo.id = 'redo'; undo.dataset.voxelAction = 'undo'; redo.dataset.voxelAction = 'redo'; undo.disabled = !state?.undo; redo.disabled = !state?.redo; undo.title = '撤销 Ctrl+Z'; redo.title = '重做 Ctrl+Y'; history.append(undo, redo); head.append(modes, history); root.append(head);
    const materials = make('div', 'materials');
    for (const [index, [id, name, cls]] of ([[5, '木板', 'planks'], [3, '石块', 'stone'], [4, '原木', 'wood'], [6, '砖墙', 'brick'], [1, '草地', 'grass'], [2, '泥土', 'dirt'], [10, '道路', 'road']] as const).entries()) {
      const b = button('', `block-${id}`, undefined, 'material'); b.dataset.block = String(id); b.setAttribute('aria-label', name); b.title = `${index + 1} · ${name}`; b.classList.toggle('active', state?.selected === id); b.append(id === 2 ? itemIcon('dirt','sandbox-dirt') : make('span', `cube ${cls}`), make('span', '', name)); materials.append(b);
    }
    root.append(materials, note(`当前土地 ${state?.edits ?? 0} 格改动 · 1—7 选材 · 左键执行 · 右键拆除`));
    root.append(note('连续砖墙至少三格宽、两格高时，整面墙自动安排跨格联窗与共用窗台；留空或放门的位置会避让。扩建优先保留有效窗位，撤销与读档恢复相同布局。道路点击地表铺设，两侧人行道及一格高差台阶随连接更新。'));
  }
  /**
   * 分类下拉。仓库和木箱共用同一个实现。
   * 照 Unity 的 DropdownList：trigger 展开、竖排选项、点外部收起、选完自动收起。
   */
  function makeCategoryDropdown(
    initial: string,
    onChange: (key: string) => void,
    initiallyOpen = false,
    onToggle: (open: boolean) => void = () => {},
  ) {
    let current = initial;
    const dropdown = make('div', 'wh-dropdown');
    const trigger = make('button', 'wh-cat-trigger');
    const label = make('span', '', CATEGORY_NAMES[current]!);
    trigger.append(label, make('span', 'wh-cat-caret', '▾'));

    const menu = make('div', 'wh-cat-menu');
    if (!initiallyOpen) menu.setAttribute('hidden', '');
    const options = new Map<string, HTMLButtonElement>();
    for (const [key, text] of Object.entries(CATEGORY_NAMES)) {
      const btn = make('button', `wh-cat-option${key === current ? ' active' : ''}`, text);
      btn.dataset.cat = key;
      options.set(key, btn);
      menu.append(btn);
    }
    dropdown.append(trigger, menu);

    // 展开状态由调用方保存：面板重建时新组件的局部变量会归零，
    // 但用户眼里那是一个「还开着」的下拉，不能重建一次就自己合上。
    let open = initiallyOpen;
    if (initiallyOpen) dropdown.classList.add('open');
    const close = () => {
      open = false;
      menu.setAttribute('hidden', '');
      dropdown.classList.remove('open');
      onToggle(false);
    };
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      open = !open;
      if (open) menu.removeAttribute('hidden'); else menu.setAttribute('hidden', '');
      dropdown.classList.toggle('open', open);
      onToggle(open);
    });
    for (const [key, btn] of options) {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        close();
        if (key === current) return;
        current = key;
        label.textContent = CATEGORY_NAMES[key]!;
        for (const [k, other] of options) other.classList.toggle('active', k === key);
        onChange(key);
      });
    }
    // 点外面收起。下拉在 Shadow DOM 里，必须用 composedPath 判断。
    doc.addEventListener('mousedown', (event) => {
      if (!open) return;
      const inside = event.composedPath().some(
        (node) => (node as HTMLElement)?.classList?.contains?.('wh-dropdown'),
      );
      if (!inside) close();
    }, true);

    return dropdown;
  }

  // ---- 物品右键菜单 ----
  // 仓库、木箱和随从共用弹层，获取时保留真实来源。
  let pendingItem: { resource: InventoryItem; from: InventoryLocation } | null = null;
  const itemMenu = get('item-menu');
  const itemMenuQuantity = get('item-menu-quantity');
  const itemMenuStatus = get('item-menu-status');
  const itemAmount = get<HTMLInputElement>('item-amount');
  const itemAmountValue = get('item-amount-value');
  const itemTake = itemMenu.querySelector<HTMLButtonElement>('[data-item-action="take"]')!;
  const itemFocus = itemMenu.querySelector<HTMLButtonElement>('[data-item-action="focus"]')!;
  const itemSources = make('div','item-menu-sources');
  itemMenu.append(itemSources);
  const closeItemMenu = () => { if (itemMenu) itemMenu.hidden = true; };
  function updateItemAmount(reset = false) {
    const c = state?.colony;
    if (!pendingItem || !c || itemMenu.hidden) return;
    const { from, resource } = pendingItem;
    const follower = from.kind === 'follower' || from.kind === 'cargo' ? c.colonists.find(person => person.id === from.id) : undefined;
    const slot = from.kind === 'chest' ? c.chests.find(chest => chest.id === from.id)?.slots[from.slot]
      : from.kind === 'shelf' ? c.warehouseStacks.find(stack=>stack.shelfId===from.id && stack.slot===from.slot && stack.resource===resource)
      : from.kind === 'follower' ? follower?.bag[from.slot??0] : null;
    const available = from.kind === 'warehouse' ? isResource(resource) ? c.resources[resource] : 0
      : from.kind === 'cargo' ? isResource(resource) ? follower?.carrying[resource] ?? 0 : 0
      : slot?.resource === resource ? slot.count : 0;
    const recipient=c.controlledColonistId??c.selectedColonistId;
    const max = recipient ? Math.min(available, inventorySpace(c.playerBag, resource)) : 0;
    const value = max < 1 ? 0 : reset ? 1 : Math.min(max, Math.max(1, Number(itemAmount.value)));
    itemAmount.min = max < 1 ? '0' : '1';
    itemAmount.max = String(max);
    itemAmount.value = String(value);
    itemAmount.disabled = max <= 1;
    itemMenuQuantity.hidden = max <= 1;
    itemTake.disabled = max < 1;
    itemTake.hidden = max < 1;
    itemFocus.hidden = from.kind !== 'warehouse' || !godView() || !resourceProducer(c.buildings, resource);
    itemMenuStatus.hidden = max > 0;
    const reason = !available ? '此处已无该物品' : !recipient ? '请先选择居民' : '背包没有空位';
    if (!max && itemMenuStatus.textContent !== reason) itemMenuStatus.textContent = reason;
    itemAmountValue.textContent = `${value} / ${max}`;
  }
  const openItemMenu = (kind: InventoryItem, clientX: number, clientY: number, from: InventoryLocation = { kind: 'warehouse' }) => {
    if (!itemMenu) return;
    pendingItem = { resource: kind, from };
    const action = from.kind === 'chest' || from.kind === 'shelf' ? '取出' : from.kind === 'warehouse' ? '获取' : '转移';
    itemTake.textContent = `${action}${nameOf(kind)}`;
    itemAmount.setAttribute('aria-label', `${action}数量`);
    withArt(itemTake, '09_confirm');
    itemMenu.setAttribute('aria-label', `${nameOf(kind)}操作`);
    clear(itemSources);
    if(from.kind==='warehouse'&&state?.colony&&godView()){
      const locate = (label:string, testId:string, action:string, data:Record<string,unknown>) => {
        const control=button(label,testId);
        withArt(control,'06_target');
        control.addEventListener('click',()=>{closeItemMenu();openPanel('',false);send(action,data);});
        itemSources.append(control);
      };
      for(const chest of state.colony.chests){
        const count=chest.slots.reduce((total,stack)=>total+(stack?.resource===kind?stack.count:0),0);
        if(count)locate(`定位木箱 · ${count} 件`,'warehouse-chest-'+chest.id,'focus-chest',{id:chest.id});
      }
      const shelfCounts = new Map<string,number>();
      for (const stack of state.colony.warehouseStacks) if (stack.shelfId && stack.resource===kind) {
        shelfCounts.set(stack.shelfId,(shelfCounts.get(stack.shelfId)??0)+stack.count);
      }
      for (const [id,count] of shelfCounts) locate(`定位货架 · ${count} 件`,'warehouse-shelf-'+id,'focus-shelf',{id});
      const loose=state.colony.items.reduce((total,item)=>total+(item.resource===kind?item.amount:0),0);
      if(loose)locate(`定位地面物资 · ${loose} 件`,'warehouse-focus-'+kind,'focus-pile',{resource:kind});
    }
    itemMenu.hidden = false;
    updateItemAmount(true);
    const rect = worldUi.getBoundingClientRect();
    placeContextMenu(itemMenu,clientX-rect.left,clientY-rect.top);
  };
  if (itemMenu) {
    on(itemAmount, 'input', () => updateItemAmount());
    on(itemMenu, 'click', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest?.('[data-item-action]') as HTMLElement | null;
      if (!btn?.dataset.itemAction || !pendingItem) return;
      const action = btn.dataset.itemAction;
      const { resource: kind, from } = pendingItem;
      closeItemMenu();
      if (action === 'take') {
        if (itemTake.disabled) return;
        const amount = Number(itemAmount.value);
        if (from.kind === 'warehouse') send('request-delivery', { resource: kind, amount });
        else transferInventory(from, { kind: 'player' }, { resource: kind, count: amount });
      } else if (action === 'focus') {
        send('focus', { resource: kind });
      }
    });
  }
  const closeMenusOnDown = (event: MouseEvent) => {
    const path=event.composedPath();
    if (!itemMenu.hidden && !path.includes(itemMenu)) closeItemMenu();
    if (!inspector.hidden && event.button===0 && path[0]===host.canvas) {
      clearSelection(); syncHover();
    }
  };
  doc.addEventListener('mousedown', closeMenusOnDown, true);
  releases.push(()=>doc.removeEventListener('mousedown',closeMenusOnDown,true));

  /** 仓库：格子式面板，照 Unity 那边搬过来的。搜索 / 升降序 / 分类 / 网格。 */
  let whQuery = '', whDesc = false, whCategory = 'all', whMenuOpen = false, chestMenuOpen = false;
  // 当前打开的随从面板对应哪个居民
  let followerPanelId: string | null = null;
  let chestPanelId: string | null = null;
  // Unity 那边只分「方块 / 非方块」两类，这里照搬
  const CATEGORY_OF: Record<string, string> = {
    wood: 'block', stone: 'block', steel: 'block', pigIron: 'block', plank: 'block', stoneBrick: 'block', dirt: 'block',
    medicine: 'item', cloth: 'item', silver: 'item', components: 'item',
    wheat: 'crop', corn: 'crop', blueberry: 'crop', sugarcane: 'crop',
    cabbage: 'crop', leek: 'crop', potato: 'crop', tomato: 'crop',
    friedEgg: 'dish', bread: 'dish', salad: 'dish', pasta: 'dish',
    pancake: 'dish', blueberryPie: 'dish', pizza: 'dish', perfectBreakfast: 'dish', lambChopStew: 'dish',
    [HAMMER]: 'tool', [AXE]: 'tool', [PICKAXE]: 'tool',
  };
  const CATEGORY_NAMES: Record<string, string> = {
    all: '全部', block: '方块', item: '非方块', crop: '作物', seed: '种子', dish: '料理', supply: '加工品及畜产', tool: '工具', building: '设施',
  };

  /**
   * 显示名和分类的统一入口。
   * 工具（锤子）不是 Resource，查不到就回退——所有面板必须走这两个函数，
   * 别直接索引 RESOURCE_NAMES / CATEGORY_OF，否则加个新物品就会崩。
   */
  const nameOf = itemName;
  const categoryOf = (resource: string) => buildingItemKind(resource) ? 'building'
    : isCropSeed(resource) ? 'seed' : isSupplyType(resource) ? 'supply' : CATEGORY_OF[resource] ?? 'item';

  function showColdEffect(cell: HTMLElement, resource: InventoryItem, count: number) {
    if (!count) return;
    const effect = coldEffect(resource);
    const price = isResource(resource) ? RESOURCE_PRICES[resource] : undefined;
    const day = state?.colony?.day ?? 0;
    cell.append(make('span', 'cold-mark', effect));
    cell.title += ' · ' + count + ' 件' + effect + '，售价 +20%，次日零点失效';
    if (price !== undefined) cell.title += ' · 加成单价 ' + coldSaleValue(price,1,{premium:{count:1,day}},day) + ' 银币';
  }

  let refreshWarehouseCards: ((snapshot: ColonySnapshot) => void) | undefined;

  function renderWarehouse(c: ColonySnapshot, root: HTMLElement) {
    const recipient=c.colonists.find(person=>person.id===c.selectedColonistId);
    root.append(note(recipient ? '收货村民 '+recipient.name : '在上帝视角右键收货村民，再打开仓库。'));
    const tools = make('div', 'wh-tools');
    const search = make('input', 'wh-search') as HTMLInputElement;
    search.type = 'text';
    search.placeholder = '搜索物品名…';
    search.value = whQuery;
    search.setAttribute('aria-label', '搜索物品');

    const order = make('button', 'wh-order', whDesc ? '降序' : '升序');

    // 分类下拉：和木箱共用同一个组件
    const dropdown = makeCategoryDropdown(whCategory, (key) => { whCategory = key; drawGrid(); }, whMenuOpen, (v) => { whMenuOpen = v; });

    tools.append(search, order, dropdown);
    root.append(tools);

    const grid = make('div', 'wh-grid');
    const emptyHint = note('没有匹配的物品。');
    root.append(grid, emptyHint);

    const cards = new Map<Resource, { cell: HTMLElement; quantity: HTMLElement; count: number; premium: number }>();
    const updateCards = (snapshot: ColonySnapshot) => {
      const quality: Partial<Record<Resource, number>> = {};
      for (const stack of snapshot.warehouseStacks) {
        quality[stack.resource] = (quality[stack.resource] ?? 0) + premiumCount(stack, snapshot.day);
      }
      for (const [resource, card] of cards) {
        const count = Math.floor(snapshot.resources[resource]), premium = quality[resource] ?? 0;
        if (card.count === count && card.premium === premium) continue;
        card.count = count;
        card.premium = premium;
        card.quantity.textContent = String(count);
        card.quantity.hidden = count === 0;
        card.cell.title = `${RESOURCE_NAMES[resource]} · ${count}`;
        const basePrice = RESOURCE_PRICES[resource];
        if (basePrice !== undefined && count > premium) card.cell.title += ` · 普通单价 ${basePrice} 银币`;
        card.cell.querySelector('.cold-mark')?.remove();
        showColdEffect(card.cell, resource, premium);
      }
    };
    refreshWarehouseCards = updateCards;

    /** 只重画网格。搜索框不能跟着重建，否则每敲一个字就丢焦点。 */
    const drawGrid = () => {
      const items = visibleResources
        .filter((r) => whCategory === 'all' || categoryOf(r) === whCategory)
        .filter((r) => !whQuery || RESOURCE_NAMES[r].includes(whQuery))
        .map((r) => ({ kind: r, name: RESOURCE_NAMES[r], count: Math.floor((state?.colony ?? c).resources[r]) }))
        // 照 Unity 的 ChestWindow：按显示名的字典序排，不是按数量。
        // 同名（理论上不会）才拿数量兜底，保证顺序稳定、不会每帧跳。
        .sort((a, b) => {
          const diff = a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
          const result = diff === 0 ? a.count - b.count : diff;
          return whDesc ? -result : result;
        });

      cards.clear();
      clear(grid);
      // 固定 7 列，空位补格子，看起来才像一整个仓库面板
      const slots = Math.max(28, Math.ceil(items.length / 7) * 7);
      for (let i = 0; i < slots; i++) {
        const item = items[i];
        const cell = make(item ? 'button' : 'div', `wh-cell${item ? '' : ' empty'}`);
        if (item) {
          const quantity = make('span', 'wh-count');
          cell.append(itemIcon(item.kind, 'wh-icon'), quantity, make('span', 'wh-label', item.name));
          cards.set(item.kind, { cell, quantity, count: -1, premium: 0 });
          cell.dataset.item = item.kind;
          cell.addEventListener('contextmenu', (event) => {
            event.preventDefault();
            event.stopPropagation();
            const mouse = event as MouseEvent;
            openItemMenu(item.kind, mouse.clientX, mouse.clientY);
            panelMotion.warehouse(cell);
          });
        }
        grid.append(cell);
      }
      emptyHint.hidden = items.length > 0;
      updateCards(state?.colony ?? c);
    };

    search.addEventListener('input', () => { whQuery = search.value; drawGrid(); });
    order.addEventListener('click', () => { whDesc = !whDesc; order.textContent = whDesc ? '降序' : '升序'; drawGrid(); });

    drawGrid();

    const loose = c.items.filter(item => isResource(item.resource) && !item.playerOnly).length;
    const slots = [...warehouseSlotContents(c.warehouseStacks).values()];
    const onShelves = slots.filter(contents => contents[0]!.shelfId).length;
    const inChests = c.chests.reduce((total,chest)=>total+(chest.storageClass ? chest.slots.filter(stack=>stack && isResource(stack.resource)).length : 0),0);
    const ground = slots.length-onShelves;
    const blocked = c.jobs.some(job => job.state === 'blocked' && job.label === '等待可达且有空位的仓储区');
    root.append(note(`架上 ${onShelves} 堆 · 仓储木箱 ${inChests} 堆 · 地面仓储 ${ground} 堆 · 待搬运 ${loose} 堆${blocked ? ' · 等待可达的仓储空位' : ''}`));
    const deliveries = warehouseDeliveries(c);
    if (deliveries.length) {
      const section = make('section', 'warehouse-deliveries');
      section.append(make('h3', '', '配送任务'));
      const list = make('div', 'row-list');
      for (const job of deliveries) {
        const resident = c.colonists.find(person => person.id === job.assignedTo);
        const status = job.state === 'blocked'
          ? resident?.task ?? '等待可到达的储藏区' : !resident ? '等待随从领取'
            : job.deliveryPhase === 'deliver' ? `${resident.name}正在送来` : `${resident.name}正在去储藏区`;
        const line = make('div', 'production-row');
        const body = make('div', 'row-main');
        const recipient=c.colonists.find(person=>person.id===job.recipientId);
        body.append(make('strong', '', costText(job.reserved)), make('p', '', [recipient?.name,status].filter(Boolean).join(' · ')));
        line.append(body, button('取消', `cancel-delivery-${job.id}`, { action: 'cancel', id: job.id }));
        list.append(line);
      }
      section.append(list);
      root.append(section);
    }
  }
  const warehouseDeliveries = (c: ColonySnapshot) => c.jobs.filter(job => job.targetId === PLAYER_DELIVERY_TARGET);

  let chestSort = 0, chestQuery = '', chestCategory = 'all';
  const selectedStorage = (c:ColonySnapshot|undefined) => c?.buildings.find(b=>b.id===chestPanelId && b.complete && (b.kind==='chest' || b.kind==='shelf'));
  storageTypeSelect.addEventListener('change',()=>{
    if (panel==='chest' && chestPanelId) colonyCommand({action:'storageClass',id:chestPanelId,value:storageTypeSelect.value});
  });

  function renderChest(c: ColonySnapshot, root: HTMLElement) {
    const container = selectedStorage(c);
    if (!container) { root.append(empty('找不到这个储物设施')); return; }
    const {id} = container;
    const kind = container.kind==='shelf' ? 'shelf' : 'chest';
    const name = BUILDING_DEFS[kind].name;

    const tools = make('div', 'wh-tools');
    const search = make('input', 'wh-search') as HTMLInputElement;
    search.type = 'search';
    search.value = chestQuery;
    search.placeholder = kind==='chest' ? '搜索箱内物品…' : '搜索架上物品…';
    search.setAttribute('aria-label', search.placeholder.slice(0,-1));
    const sortLabels = ['槽位顺序', '升序', '降序'];
    const order = make('button', 'wh-order', sortLabels[chestSort]);
    const category = makeCategoryDropdown(chestCategory, (key) => { chestCategory = key; draw(); }, chestMenuOpen, (v) => { chestMenuOpen = v; });
    tools.append(search, order, category);
    const grid = make('div', 'chest-grid');
    if (kind==='shelf') grid.dataset.shelfId = id;
    else grid.dataset.chestId = id;
    root.append(tools, grid);
    const demolition=c.jobs.find(job=>job.type==='demolish'&&job.targetId===id);
    const actions=make('div','building-inspector-actions');
    actions.append(demolition
      ? button('取消拆除任务',`${kind}-cancel-demolition`,{action:'cancel',id:demolition.id})
      : button(`安排拆除${name}`,`${kind}-demolish`,{action:'demolish',id},'danger'));
    root.append(actions);

    const entries:{slot:number; stacks:NonNullable<PlayerInventorySlot>[]; covered?:boolean}[] = kind==='chest'
      ? (container.storage ?? []).map((stack,slot)=>({slot,stacks:stack ? [stack] : []}))
      : Array.from({length:SHELF_BAYS*STORAGE_QUARTERS},(_,slot)=>({slot,stacks:[]}));
    if (kind==='shelf') for (const stack of c.warehouseStacks) {
      if (stack.shelfId!==id) continue;
      entries[stack.slot]!.stacks.push(stack);
      for (let offset=1;offset<packageSize(stack.resource);offset++) entries[stack.slot+offset]!.covered = true;
    }
    const draw = () => {
      clear(grid);
      const visible = entries.map(entry=>({...entry,matched:entry.stacks.filter(stack=>(chestCategory==='all' || categoryOf(stack.resource)===chestCategory)
        && nameOf(stack.resource).includes(chestQuery))}));
      if (chestSort) visible.sort((a, b) => {
        if (!a.matched.length || !b.matched.length) return Number(!a.matched.length) - Number(!b.matched.length);
        return (chestSort === 1 ? 1 : -1) * nameOf(a.matched[0]!.resource).localeCompare(nameOf(b.matched[0]!.resource), 'zh-CN');
      });
      for (const {stacks, matched, slot, covered} of visible) {
        const cell = make('div', 'chest-cell' + (covered ? ' covered' : matched.length ? '' : ' empty'));
        cell.dataset.index = String(slot);
        const location:InventoryLocation = {kind,id,slot};
        if (covered) cell.title = '由相邻格的物资占用';
        else if (kind==='chest' && (!stacks.length || matched.length)) bindInventoryCell(cell,matched[0]??null,location,location);
        else if (kind==='shelf' && (!stacks.length || matched.length)) {
          setInventoryTarget(cell,location);
          if (matched.length) {
            const contents = make('div',matched.length>1 ? 'shelf-cell-items multiple' : 'shelf-cell-items');
            for (const stack of matched) {
              const item = make('div','shelf-cell-item');
              bindInventoryCell(item,stack,location,location);
              item.append(make('span','shelf-cell-name',nameOf(stack.resource)));
              contents.append(item);
            }
            cell.append(contents);
          }
        }
        grid.append(cell);
      }
    };
    search.addEventListener('input', () => { chestQuery = search.value; draw(); });
    order.addEventListener('click', () => {
      chestSort = (chestSort + 1) % sortLabels.length;
      order.textContent = sortLabels[chestSort]!;
      draw();
    });
    draw();
  }


  /**
   * 随从面板：左栏数值、右栏背包。照 Unity 的 FollowerPanelUI。
   * 靠近某个居民右键打开，显示的是它自己的状态和身上背的东西。
   */
  function renderFollowerBag(c: ColonySnapshot, root: HTMLElement) {
    const p = c.colonists.find((x) => x.id === followerPanelId);
    if (!p) { root.append(note('找不到这个居民。')); return; }

    const wrap = make('div', 'fb-wrap');
    const left = make('div', 'fb-left');
    const right = make('div', 'fb-right');

    // 血条：天工用 health（0-100）
    const hpRow = make('div', 'fb-bar health');
    hpRow.append(make('i', ''), make('span', 'fb-bar-text', `${Math.round(p.health)} / 100`));
    const hpFill = hpRow.querySelector('i') as HTMLElement;
    hpFill.style.width = `${Math.max(0, Math.min(100, p.health))}%`;

    const spRow = make('div', 'fb-bar stamina');
    spRow.append(make('i', ''), make('span', 'fb-bar-text', `${Math.round(p.stamina)} / 100`));
    const spFill = spRow.querySelector('i') as HTMLElement;
    spFill.style.width = `${Math.max(0, Math.min(100, p.stamina))}%`;

    left.append(hpRow, spRow);
    left.append(make('p', 'fb-line', `状态：${p.task || '待命'}`));
    left.append(make('p', 'fb-line', `任务：${p.jobId ? '进行中' : '无'}`));

    const grid = make('div', 'fb-grid');
    for(let i=0;i<PLAYER_SLOTS;i++){
      const stack=p.bag[i]??null;
      const cell=make('div','fb-cell'+(stack?'':' empty'));
      cell.dataset.index=String(i);
      const location:InventoryLocation={kind:'follower',id:p.id,slot:i};
      bindInventoryCell(cell,stack,location,location);
      grid.append(cell);
    }
    right.append(grid);
    const carrying=RESOURCE_TYPES.flatMap(resource=>p.carrying[resource]?[{resource,count:p.carrying[resource]!}]:[]);
    if(carrying.length){
      right.append(make('p','fb-line','搬运中的物资'));
      const cargo=make('div','fb-grid');
      for(const stack of carrying){
        const cell=make('div','fb-cell');
        bindInventoryCell(cell,stack,{kind:'cargo',id:p.id},{kind:'cargo',id:p.id});
        delete cell.dataset.inventoryTarget;
        cargo.append(cell);
      }
      right.append(cargo);
    }

    wrap.append(left, right);
    root.append(wrap);
  }

  /** 随从：居民的概览页。姓名、在干什么、三项关键需求，点进去看完整档案。 */
  function renderFollower(c: ColonySnapshot, root: HTMLElement) {
    root.append(note('右键村民后，可在菜单里附身。'));
    const list = make('div', 'row-list');
    for (const p of c.colonists) {
      const row = make('div', 'production-row'), main = make('div', 'row-main');
      main.append(
        make('strong', '', p.name),
        make('p', '', `${p.task || '待命'} · ${SCHEDULES[p.schedule]}`),
      );
      const meters = make('div', 'row-actions');
      for (const [label, value] of [['饱食', p.hunger], ['精力', p.rest], ['心情', p.mood]] as [string, number][]) {
        meters.append(make('span', '', `${label} ${percent(value)}%`));
      }
      const profile = button('档案', 'profile-' + p.id, { action: 'select', colonistId: p.id });
      profile.dataset.resident = p.id;
      row.append(residentBadge(p), main, meters, profile);
      list.append(row);
    }
    root.append(list);
  }

  /**
   * 让一个容器格子能被拖到快捷栏。照 Unity 的 ContainerSlot 拖放：
   * 源格知道自己装的是哪件东西，落点格（快捷栏）知道自己收哪一格。
   * 用指针事件手写，不用 HTML5 draggable——后者在 Shadow DOM 里行为不一致。
   */
  const inventoryTargets = new WeakMap<Element, InventoryLocation>();
  let cancelInventoryDrag: (() => void) | undefined;
  let ignoreInventoryClick = false;

  function transferInventory(from: InventoryLocation, to: InventoryLocation, stack: DraggableStack) {
    send('inventory', { from, to, resource: stack.resource, amount: stack.count });
  }

  function setInventoryTarget(cell: HTMLElement, location: InventoryLocation) {
    cell.dataset.inventoryTarget = '';
    inventoryTargets.set(cell, location);
  }

  function bindInventoryCell(cell: HTMLElement, stack: PlayerInventorySlot, from: InventoryLocation, to: InventoryLocation) {
    setInventoryTarget(cell, to);
    if (!stack) return;
    cell.dataset.item = stack.resource;
    cell.title = nameOf(stack.resource) + ' · ' + stack.count;
    showColdEffect(cell,stack.resource,premiumCount(stack,state?.colony?.day ?? 0));
    cell.append(itemIcon(stack.resource, 'wh-icon'), make('span', 'wh-count', String(stack.count)));
    cell.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openItemMenu(stack.resource, event.clientX, event.clientY, from);
    });
    attachInventoryDrag(cell, stack, from);
  }

  function attachInventoryDrag(cell: HTMLElement, stack: DraggableStack, from: InventoryLocation) {
    cell.classList.add('inventory-source');
    cell.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      cancelInventoryDrag?.();
      const { pointerId, clientX, clientY } = event;
      let ghost: HTMLElement | undefined;
      let highlighted: Element | null = null;

      const targetAt = (point: PointerEvent) => {
        const hit = shadow.elementFromPoint(point.clientX, point.clientY);
        return hit?.closest('[data-inventory-target]') ?? null;
      };
      const move = (point: PointerEvent) => {
        if (point.pointerId !== pointerId) return;
        if (!ghost) {
          if (!shellEl || Math.hypot(point.clientX - clientX, point.clientY - clientY) < 6) return;
          closeItemMenu();
          ghost = make('div', 'drag-ghost');
          ghost.append(itemIcon(stack.resource, 'wh-icon'), make('span', 'wh-count', String(stack.count)));
          shellEl.append(ghost);
        }
        const frame = shellEl!.getBoundingClientRect();
        ghost.style.left = String(point.clientX - frame.left - 22) + 'px';
        ghost.style.top = String(point.clientY - frame.top - 22) + 'px';
        highlighted?.classList.remove('drop-target');
        highlighted = targetAt(point);
        highlighted?.classList.add('drop-target');
      };
      const clearDrag = () => {
        doc.removeEventListener('pointermove', move, true);
        doc.removeEventListener('pointerup', finish, true);
        doc.removeEventListener('pointercancel', cancel, true);
        win.removeEventListener('blur', clearDrag);
        ghost?.remove();
        highlighted?.classList.remove('drop-target');
        cancelInventoryDrag = undefined;
      };
      const finish = (point: PointerEvent) => {
        if (point.pointerId !== pointerId) return;
        const target = ghost && targetAt(point);
        const dragged = Boolean(ghost);
        clearDrag();
        if (!dragged) return;
        ignoreInventoryClick = true;
        win.setTimeout(() => { ignoreInventoryClick = false; }, 0);
        const to = target ? inventoryTargets.get(target) : undefined;
        if (to) transferInventory(from, to, stack);
      };
      const cancel = (point: PointerEvent) => {
        if (point.pointerId === pointerId) clearDrag();
      };

      cancelInventoryDrag = clearDrag;
      doc.addEventListener('pointermove', move, true);
      doc.addEventListener('pointerup', finish, true);
      doc.addEventListener('pointercancel', cancel, true);
      win.addEventListener('blur', clearDrag);
    });
  }
  releases.push(() => cancelInventoryDrag?.());


  const destructionLabel = get('demolition-hint');
  const actionHint = make('span', '');
  actionHint.hidden = true;
  actionHint.style.cssText = 'display:grid;gap:3px';
  const destructionMeter = make('span');
  destructionMeter.id = 'destruction-progress';
  destructionMeter.hidden = true;
  destructionMeter.setAttribute('role', 'progressbar');
  destructionMeter.setAttribute('aria-label', '破坏进度');
  destructionMeter.setAttribute('aria-valuemin', '0');
  destructionMeter.setAttribute('aria-valuemax', '100');
  destructionMeter.style.cssText = 'min-width:112px;height:5px;overflow:hidden;border-radius:3px;background:#586b57';
  const destructionFill = make('span');
  destructionFill.style.cssText = 'display:block;width:0;height:100%;background:#ebcc83';
  destructionMeter.append(destructionFill);
  destructionLabel.before(actionHint);
  actionHint.append(destructionLabel, destructionMeter);
  destructionLabel.hidden = false;

  function renderInteractHint() {
    const hint = get('interact-hint');
    const key = get('hint-key');
    const text = get('hint-text');
    const kind = state?.player?.nearHint ?? null;
    const action = state?.player?.demolitionHint;
    const progress = state?.player?.destructionProgress;
    hint.hidden = (!kind && !action) || !!state?.player?.constructionId;
    key.hidden = text.hidden = !kind;
    actionHint.hidden = !action;
    destructionLabel.textContent = action ?? '';
    destructionMeter.hidden = progress == null;
    if (progress != null) {
      destructionMeter.setAttribute('aria-valuenow', String(progress));
      destructionFill.style.width = `${progress}%`;
    }
    text.textContent = kind === 'chest' ? '打开木箱' : '打开随从背包';
  }

  function renderConstruction() {
    const progress = get('construction-progress');
    const id = state?.player?.constructionId;
    const building = id ? state?.colony?.buildings.find(candidate => candidate.id === id) : undefined;
    progress.hidden = !building;
    if (building) {
      progress.textContent = `建造${BUILDING_DEFS[building.kind].name} · ${Math.round(building.progress * 100)}%${building.blockedReason ? ` · ${building.blockedReason}` : ''}`;
    }
  }

  /** 右上角三条数值：血量、体力、金币。照 Unity 的 VitalsUI。 */
  function renderVitals() {
    const v = state?.player?.vitals;
    if (!v) return;
    get('controlled-resident').textContent=state?.player?.name??'';
    const pct = (n: number, max: number) => `${Math.max(0, Math.min(100, max > 0 ? (n / max) * 100 : 0))}%`;
    const hp = get('vital-health');
    const sp = get('vital-stamina');
    const gold = get('vital-gold');
    if (hp) hp.style.width = pct(v.health, v.maxHealth);
    if (sp) sp.style.width = pct(v.stamina, v.maxStamina);
    if (gold) gold.textContent = String(Math.floor(v.gold));
  }

  type DraggableStack = NonNullable<PlayerInventorySlot>;

  /** 工具类物品的图标。资源表里没有它们，单独挂一份。加新工具往这里补一行。 */
  const TOOL_ICONS: Record<string, string> = { [HAMMER]: '🔨', [AXE]: '🪓', [PICKAXE]: '⛏️' };
  function itemIcon(resource: InventoryItem, className = ''): HTMLElement {
    const url = itemImages.get(resource);
    if (url) {
      const icon = make('img', `${className} item-sprite`.trim());
      icon.src = url;
      icon.alt = '';
      icon.draggable = false;
      return icon;
    }
    const building = buildingItemKind(resource);
    const glyph = building ? BUILD_ICONS[building] ?? '▧'
      : TOOL_ICONS[resource] ?? RESOURCE_ICONS[resource as keyof typeof RESOURCE_ICONS] ?? '·';
    return make('span', className, glyph);
  }

  function renderHotbar() {
    const bar = get('hotbar');
    if (!bar) return;
    const player = state?.player;
    const bag = player?.bag ?? [];
    const selected = player?.bagSelected ?? 0;
    const signature = `${player?.id??''}|${selected}|${state?.colony?.day}|${JSON.stringify(bag)}`;
    if (bar.dataset.signature === signature) return;
    bar.dataset.signature = signature;
    bar.dataset.activeSlot = player ? String(selected) : '';
    clear(bar);

    for (let i = 0; i < PLAYER_SLOTS; i++) {
      const item = bag[i] ?? null;
      const slot = make('div', `hotbar-slot${i === selected ? ' active' : ''}${item ? '' : ' empty'}`);
      slot.dataset.index = String(i);
      const location: InventoryLocation = { kind: 'player', id:player?.id, slot: i };
      setInventoryTarget(slot, location);
      slot.append(make('span', 'hotbar-key', String(i + 1)));
      if (item?.resource === HAMMER) {
        slot.dataset.item = HAMMER;
        slot.title = '锤子 · 左键附近的蓝图施工（可拖到其他格）';
        slot.append(make('span', '', '🔨'));
        // 锤子也是普通物品，拖放规则和其它格一样——之前这里跳过了，
        // 所以只有它拖不动。以后加新工具走同一条路就行。
        attachInventoryDrag(slot, item, location);
      } else if (item) {
        const res = item.resource;
        slot.dataset.item = res;
        slot.append(itemIcon(res));
        slot.append(make('span', 'hotbar-count', String(item.count)));
        slot.title = `${nameOf(res)} · ${item.count}`;
        showColdEffect(slot,res,premiumCount(item,state?.colony?.day ?? 0));
        attachInventoryDrag(slot, item, location);
      }
      slot.addEventListener('click', () => { if (!ignoreInventoryClick) send('bagSelect', { index: i }); });
      bar.append(slot);
    }

    const nameEl = get('hotbar-name');
    if (nameEl) {
      const cur = bag[selected];
      const toolHints: Record<string, string> = { hammer: '锤子 · 左键蓝图施工', axe: '木斧 · 左键砍树（更快）', pickaxe: '石镐 · 附身后可挖掘岩石' };
      nameEl.textContent = cur ? (toolHints[cur.resource] ?? (buildingItemKind(cur.resource) ? `${nameOf(cur.resource)} · 左键放置 · T 旋转` : cropForPlantingItem(cur.resource) ? `${nameOf(cur.resource)} · 右键播种` : nameOf(cur.resource))) : '';
    }
  }

  function renderPanel(force = false) {
    if (!panel || !state) return;
    const content = get('panel-content'), focused = shadow.activeElement;
    // A simulation snapshot must not replace a field while the player is typing.
    if (!force && panel !== 'production' && focused && content.contains(focused) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(focused.tagName)) {
      if (panel === 'warehouse' && state.colony) refreshWarehouseCards?.(state.colony);
      return;
    }
    const c = state.colony;
    const follower = panel === 'followerBag' ? c?.colonists.find(p => p.id === followerPanelId) : undefined;
    const storage = panel==='chest' ? selectedStorage(c) : undefined;
    const stamp = JSON.stringify(panel === 'guide' ? [panel,c?.resources,c?.day,c?.guideHousing.status,c?.guideHousing.quality,c?.specialistMarket.availableRooms,c?.specialistMarket.events,c?.specialistMarket.merchants.map(m=>[m.id,m.housing?.status,m.housing?.quality]),c?.warehouseStacks.map(s=>s.premium),c?.chests,c?.jobs.filter(j=>j.guideSale),c?.events[0],c?.events.at(-1)]
      : panel === 'residents' ? [panel,state.camera?.mode,c?.guideHousing.status,c?.guideHousing.roomId,c?.specialistMarket.flags,c?.specialistMarket.availableRooms.length,
          c?.specialistMarket.merchants.map(m=>[m.id,m.status,m.sold,m.arrivalDay,m.housing?.status,m.housing?.roomId])]
      : panel === 'production' ? [panel,c?.resources,c?.research.completed,c?.power,c?.buildings.filter(b=>b.complete).map(b=>b.kind),
        c?.jobs.filter(j=>j.recipe).map(j=>[j.id,j.state,j.label,j.craftPhase,j.assignedTo,workPercent(j.progress,j.work)])]
      : panel === 'calendar' ? [panel,state.camera?.mode,c?.day,c?.guideHousing.status,c?.specialistMarket.events,
        c?.specialistMarket.merchants.map(m => [m.id, m.sold, m.status, m.arrivalDay, m.housing?.status])]
      : panel === 'logs' ? [panel,state.camera?.mode,c && [homeGoals(c),taskMaterials(c),c.metrics,c.events.at(-1)?.id]]
      : panel === 'chest' ? [panel, c?.day, storage?.id, storage?.storageClass, storage?.storage,
        storage?.kind==='shelf' && c?.warehouseStacks.filter(stack=>stack.shelfId===storage.id), state.player?.bag,
        c?.jobs.find(job=>job.type==='demolish'&&job.targetId===chestPanelId)?.id]
      : panel === 'followerBag' ? [panel, c?.day, follower && [follower.id, follower.name, follower.task, follower.jobId,
        Math.round(follower.health), Math.round(follower.stamina), follower.bag, follower.carrying]]
      : panel === 'warehouse' ? [panel, c?.day, c?.resources, c?.items.map(item => [item.id, item.amount]),c?.chests,c?.warehouseStacks,c?.selectedColonistId,
        c?.jobs.some(job => job.state === 'blocked' && job.label === '等待可达且有空位的仓储区'),c && warehouseDeliveries(c)]
      : panel === 'plan' ? [panel, currentTool, c?.zones.filter(z => z.pasture).map(z => [z.id, z.x, z.z, z.pasture]),
        c?.jobs.filter(j => j.type === 'herd').map(j => [j.id, j.targetId])]
      : [panel, currentTool, state.crop, state.selected, state.edits, state.undo, state.redo, state.buildHeight, state.buildRotation, state.terrain && [state.terrain.target, state.terrain.size, state.terrain.shape, state.terrain.sample], c && { resources: c.resources, priorities: c.colonists.map(p => [p.id, p.priorities, p.schedule]), research: c.research, power: c.power, events: c.events.length, buildings: c.buildings.map(b => [b.id, b.complete, b.phase, b.blockedReason, b.rotation, b.doorOpen, percent(b.progress * 100)]), terrainPlans: c.terrainPlans?.map(p => [p.id, p.state, p.remainingCut, p.remainingFill, p.blockedReason]), jobs: c.jobs.map(j => [j.id, j.state, j.label, j.recipe && workPercent(j.progress, j.work)]), zones: c.zones.length, time: Math.floor(c.time) }]);
    if (!force && stamp === lastPanelStamp) return;
    lastPanelStamp = stamp;
    if (!force && panel === 'production' && c && refreshProduction) {
      refreshProduction(c);
      return;
    }
    refreshProduction = undefined;
    // 随从面板的标题是那个人的名字，不是栏目名
    const followerName = follower?.name;
    get('panel-title').textContent = panel === 'guide' ? guideShop.title(c)
      : storage ? BUILDING_DEFS[storage.kind].name : followerName ?? MENU_NAMES[panel] ?? '家园管理';
    storageType.hidden = !storage;
    const kind = storage?.kind ?? '';
    if (workspace.dataset.storageKind!==kind) {
      workspace.dataset.storageKind = kind;
      const options: [string, string][] = Object.entries(STORAGE_CLASSES);
      if (kind==='chest') options.unshift(['independent','独立储物']);
      clear(storageTypeSelect);
      for (const [value,name] of options) {
        const option = make('option','',name);
        option.value = value;
        storageTypeSelect.append(option);
      }
    }
    if (storage) {
      storageTypeSelect.dataset.testid = `storage-type-${storage.id}`;
      storageTypeSelect.value = storage.storageClass ?? (kind==='chest' ? 'independent' : 'general');
    }
    const root = get('panel-content'), scrollTop = root.scrollTop; clear(root);
    refreshWarehouseCards = undefined;
    if (panel === 'sandbox') { renderSandbox(root); root.scrollTop = scrollTop; return; }
    if (!c) { root.append(empty('正在等待居民与世界数据…')); return; }
    if (panel === 'calendar') {
      get('panel-title').textContent = '集市日历';
      renderMarketCalendar(c,root,godView()?locateMerchant:undefined,()=>openPanel('residents',false));
      root.scrollTop = scrollTop;
      return;
    }
    if (panel === 'guide') { guideShop.render(c,root); root.scrollTop=scrollTop; return; }
    if (panel === 'residents') {get('panel-title').textContent='住户';renderResidents(c,root);root.scrollTop=scrollTop;return;}
    ({ build: renderBuild, plan: renderPlan, work: renderWork, production: renderProduction, research: renderResearch, logs: renderLogs, warehouse: renderWarehouse, follower: renderFollower, chest: renderChest, followerBag: renderFollowerBag } as Record<string, (c: ColonySnapshot, root: HTMLElement) => void>)[panel]?.(c, root);
    root.scrollTop = scrollTop;
  }
  type MiningView = NonNullable<ColonySnapshot['buildings'][number]['mining']>;
  let extraction: { id:string; element:HTMLElement; sync:(mining:MiningView|undefined, canOrder:boolean)=>void } | undefined;
  function extractionControls(id:string) {
    const element=make('div','extraction-controls');
    const status=note('');
    status.dataset.testid='extraction-station-status';
    const order=make('div','extraction-order');
    const label=make('label','extraction-label');
    label.htmlFor='extraction-amount';
    const value=make('output');
    value.htmlFor.value='extraction-amount';
    const caption=make('span');
    label.append(caption, value);
    const amount=make('input');
    amount.id='extraction-amount';
    amount.dataset.testid='extraction-amount';
    amount.type='range';
    amount.min='0'; amount.step='1';
    const apply=button('下达采集指令','extraction-apply',undefined,'primary');
    let current:MiningView|undefined;
    let draft:number|undefined;
    const sync=(mining:MiningView|undefined,canOrder:boolean)=>{
      current=mining;
      const text=mining?`${mining.resource==='stone'?'石料点':'铁矿点'} · 剩余 ${mining.remaining} · ${mining.status}`:'地基下的资源点已移除';
      if(status.textContent!==text)status.textContent=text;
      order.hidden=!canOrder || !mining || mining.remaining<1;
      if(order.hidden||!mining){draft=undefined;return;}
      const title=mining.resource==='stone'?'采集石料数量':'采集铁矿数量';
      if(caption.textContent!==title)caption.textContent=title;
      if(draft!==undefined)draft=Math.min(draft,mining.remaining);
      const quantity=draft??mining.requested;
      amount.max=String(mining.remaining);
      amount.value=String(quantity);
      if(value.textContent!==amount.value)value.textContent=amount.value;
      apply.disabled=quantity===mining.requested;
      const action=quantity===0?'停止采集':'下达采集指令';
      if(apply.textContent!==action)apply.textContent=action;
    };
    amount.addEventListener('input',()=>{draft=amount.valueAsNumber;sync(current,!order.hidden);});
    apply.addEventListener('click',()=>{
      if(order.hidden||draft===undefined)return;
      colonyCommand({action:'mining-order',id,amount:draft});
      draft=undefined;
    });
    order.append(label,amount,apply);
    element.append(status,order);
    return {id,element,sync};
  }
  function renderBuildingInspector(c: ColonySnapshot, force = false) {
    const b = c.buildings.find(building => building.id === selectedBuilding);
    if (!b) { selectedBuilding = null; get('inspector').hidden = true; return; }
    const demolition = c.jobs.find(job => job.type === 'demolish' && job.targetId === b.id);
    const worker = demolition?.assignedTo && c.colonists.find(p => p.id === demolition.assignedTo);
    const progress = demolition ? workPercent(demolition.progress, demolition.work) : 0;
    const activity = demolition
      ? [demolition.state === 'blocked' ? '拆除受阻 · 等待可达的工作位置' : worker ? `${worker.name}负责拆除` : '等待居民拆除', `${progress}%`].join(' · ')
      : b.complete ? '' : `${buildingPhase(b.phase)} · ${percent(b.progress * 100)}%`;
    const standingKind=b.previousBoundary?.kind??b.kind;
    const doorReady=isManualDoor(standingKind)&&(b.complete||!!b.previousBoundary);
    if(b.kind==='extractionStation'){
      if(extraction?.id!==b.id)extraction=extractionControls(b.id);
      extraction.sync(b.mining,b.complete&&!demolition);
    } else extraction=undefined;
    const stamp = JSON.stringify(['building', b.id, b.kind, b.complete, b.blockedReason, activity, demolition?.id, doorReady, b.doorOpen, b.powered]);
    if (!force && stamp === lastInspectorStamp) return;
    lastInspectorStamp = stamp;
    inspector.dataset.context = 'building';
    inspector.setAttribute('aria-label', `${BUILDING_DEFS[b.kind].name}操作`);
    const root = clear(get('resident-content')), details = make('div', 'building-inspector');
    details.dataset.testid = 'building-inspector'; details.dataset.buildingId = b.id;
    if (activity) details.append(make('div', 'resident-activity', activity));
    if (extraction) details.append(extraction.element);
    if (b.blockedReason) { const warning = make('p', 'thought bad', b.blockedReason); warning.prepend(actionArt('08_warning')); details.append(warning); }
    const actions = make('div', 'building-inspector-actions');
    if(b.complete && (b.kind==='chest' || b.kind==='shelf')){
      const open=button(`打开${BUILDING_DEFS[b.kind].name}`,`building-open-${b.kind}`,undefined,'primary');
      open.addEventListener('click',()=>showChest(b.id));
      actions.append(open);
    }
    if (isManualDoor(standingKind) || b.kind==='pastureGate') {
      const name=standingKind==='pastureGate'?'牧场门':'门';
      const doorState = make('p', 'door-state', doorReady ? `${name}已${b.doorOpen?'打开 · 可以通行':'关闭 · 阻挡通行'}` : '施工完成后可以开关门');
      doorState.dataset.testid = 'building-door-state'; details.append(doorState);
      if (doorReady) actions.append(button(b.doorOpen ? '关闭门' : '打开门', 'building-toggle-door', { action: 'toggleDoor', id: b.id }, 'primary'));
    } else if(b.kind==='autoDoor') {
      const text=b.complete ? b.doorOpen ? '自动门已打开 · 可以通行' : b.powered ? '自动门已关闭 · 靠近时感应开门' : '自动门已关闭 · 等待供电' : '施工完成后可通电使用';
      const doorState=make('p','door-state',text);
      doorState.dataset.testid='building-door-state';details.append(doorState);
    }
    if (demolition) actions.append(button('取消拆除任务', 'building-cancel-demolition', { action: 'cancel', id: demolition.id }));
    else actions.append(button(b.complete ? '发布拆除任务' : '取消整座蓝图', 'building-demolish', { action: b.complete ? 'demolish' : 'cancel', id: b.id }, 'danger'));
    details.append(actions);
    root.append(details);
  }
  function renderTreeInspector(c: ColonySnapshot, force = false) {
    const tree = state?.trees?.find(t => t.id === selectedTree);
    if (!tree) { selectedTree = null; get('inspector').hidden = true; return; }
    const job = c.jobs.find(j => j.type === 'chop' && j.targetId === tree.id);
    const progress = job ? workPercent(job.progress, job.work) : null;
    const stamp = JSON.stringify(['tree', tree.id, job?.id, progress, job?.state]);
    if (!force && stamp === lastInspectorStamp) return;
    lastInspectorStamp = stamp;
    inspector.dataset.context = 'tree';
    inspector.setAttribute('aria-label', '整棵树木操作');
    const root = clear(get('resident-content')), details = make('div', 'building-inspector');
    details.dataset.testid = 'tree-inspector'; details.dataset.treeId = tree.id;
    if (job) details.append(make('div', 'resident-activity', `${job.state==='blocked'?'伐木受阻':'已安排伐木'} · ${progress}%`));
    const actions = make('div', 'building-inspector-actions');
    if (job) actions.append(button('取消伐木', 'tree-cancel-chop', { action: 'cancel', id: job.id }));
    else actions.append(button('安排整棵伐木', 'tree-chop', { action: 'designate', kind: 'chop', id: tree.id }, 'primary'));
    details.append(actions);
    root.append(details);
  }
  function renderInspector(c: ColonySnapshot, force = false) {
    if (inspector.hidden) {extraction=undefined;return;}
    if (selectedTree) { extraction=undefined; renderTreeInspector(c, force); return; }
    if (selectedBuilding) { renderBuildingInspector(c, force); return; }
    if (!selectedResident || get('inspector').hidden) return;
    const p = c.colonists.find(person => person.id === selectedResident); if (!p) return;
    const stamp = JSON.stringify([p.id, p.task, p.traits, p.schedule, p.skills, ...[p.health, p.hunger, p.rest, p.recreation, p.mood, p.disease, p.comfort].map(Math.floor)]);
    if (!force && stamp === lastInspectorStamp) return; lastInspectorStamp = stamp;
    const scrollTop = get('inspector').scrollTop;
    delete inspector.dataset.context;
    inspector.removeAttribute('aria-label');
    get('inspector-kicker').textContent = '居民档案';
    get('resident-name').textContent = p.name; const root = clear(get('resident-content'));
    const identity = make('div', 'profile-nameplate'); identity.append(residentBadge(p), make('strong', '', p.name)); root.append(identity);
    root.append(make('div', 'resident-activity', `${p.task || '待命'} · ${SCHEDULES[p.schedule]}`));
    const traits = make('div', 'resident-traits'); for (const trait of p.traits) traits.append(make('span', 'tag', trait)); root.append(traits);
    const needs: [string, number][] = [['健康', p.health], ['饱食', p.hunger], ['精力', p.rest], ['娱乐', p.recreation], ['心情', p.mood]];
    for (const [name, value] of needs) { const row = make('div', 'need'), track = make('div', 'need-track'), fill = make('div', `need-fill${value < 25 ? ' bad' : value < 45 ? ' warn' : ''}`); fill.style.width = `${percent(value)}%`; track.append(fill); row.append(make('span', '', name), track, make('span', 'need-value', `${percent(value)}%`)); root.append(row); }
    const skills = make('div', 'detail-section'); skills.append(make('h3', '', '技能')); const grid = make('div', 'skill-grid');
    for (const job of visibleJobs) { const row = make('div', 'skill'); row.append(make('span', '', JOB_NAMES[job]), make('strong', '', p.skills[job].toFixed(1))); grid.append(row); } skills.append(grid); root.append(skills);
    const thoughts = make('div', 'detail-section'); thoughts.append(make('h3', '', '生活感受'));
    const observations: [string, string][] = [];
    if (p.hunger < 30) observations.push(['饥饿：需要进食。', 'bad']);
    if (p.rest < 30) observations.push(['疲惫：需要睡眠。', 'bad']);
    if (p.recreation < 30) observations.push(['单调：需要一些休闲。', 'bad']);
    if (p.comfort > 55) observations.push(['居住环境舒适。', 'good']);
    if (p.mood >= 65) observations.push(['对目前的生活感到满意。', 'good']);
    if (!observations.length) observations.push(['正在适应家园的生活节奏。', '']);
    for (const [text, cls] of observations) thoughts.append(make('p', `thought ${cls}`, text));
    const actions=make('div','building-inspector-actions');
    const possess=button('附身','profile-possess',undefined,'primary');
    possess.addEventListener('click',()=>send('toggle-view'));
    const work=button('调整工作','profile-work');
    work.addEventListener('click',()=>openPanel('work',false));
    actions.append(possess,work);
    root.prepend(actions);
    const carrying = costText(p.carrying); if (carrying) thoughts.append(make('p', 'thought', `携带：${carrying}`)); root.append(thoughts); get('inspector').scrollTop = scrollTop;
  }
  function homeGoals(c: ColonySnapshot): [string, boolean][] {
    return [
      ['规划一片仓储区', c.zones.some(z => z.kind === 'stockpile')], ['规划一片农田', c.zones.some(z => z.kind === 'farm')],
      [`为 ${c.colonists.length} 位居民准备床铺`, c.buildings.filter(b => b.complete && (b.kind === 'bed' || b.kind === 'medicalBed')).length >= c.colonists.length], ['建好炉灶，储备料理', c.buildings.some(b => b.kind === 'stove' && b.complete) && DISH_TYPES.reduce((total, dish) => total + c.resources[dish], 0) >= 6],
    ];
  }
  function renderColony(c: ColonySnapshot) {
    updateMaterials(c);
    get('date').textContent = `第 ${c.day} 天 · ${c.season} · ${clockText(c.hour)}`;
    get('weather').textContent = `${c.weather} · ${Math.round(c.temperature)}°C${c.speed === 0 ? ' · 已暂停' : ''}`;
    for (const b of shadow.querySelectorAll<HTMLElement>('[data-speed]')) {
      const active = Number(b.dataset.speed) === c.speed;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    for (const resource of visibleResources) get(`resource-${resource}`).querySelector('b')!.textContent = String(int(c.resources[resource]));
    get('population').textContent = `${c.colonists.length} 人`;
    const stamp = JSON.stringify(c.colonists.map(p => [p.id, p.name, p.task, Math.round(p.mood)]));
    if (stamp !== lastCardsStamp) {
      lastCardsStamp = stamp; const list = get('colonists'), scrollTop = list.scrollTop; clear(list);
      for (const person of c.colonists) {
        const b = button('', `colonist-${person.id}`, undefined, 'colonist-card');
        b.title='右键打开村民操作';
        b.addEventListener('contextmenu',event=>{
          event.preventDefault();
          const frame=worldUi.getBoundingClientRect();
          residentMenuPoint=[b.getBoundingClientRect().right-frame.left,event.clientY-frame.top];
          selectedResident=person.id;selectedBuilding=null;selectedTree=null;
          closeWorkspace();hideSidePanels();inspector.hidden=false;
          chooseTool('inspect');
          renderInspector(c,true);
          placeContextMenu(inspector,...residentMenuPoint);
          colonyCommand({action:'select',colonistId:person.id});
        });
        const portrait = make('span', 'portrait', person.name.slice(0, 1));
        const summary = make('span', 'colonist-summary'), name = make('span', 'colonist-name'); name.append(make('span', '', person.name), make('small', '', `${percent(person.mood)}%`));
        const meter = make('span', 'tiny-meter'), fill = make('span'); fill.style.width = `${percent(person.mood)}%`; meter.append(fill);
        summary.append(name, make('span', 'colonist-job', person.task || '待命'), meter); b.append(portrait, summary); list.append(b);
      }
      list.scrollTop = scrollTop;
    }
    const goals = homeGoals(c), goalsStamp = JSON.stringify(goals);
    if (goalsStamp !== lastGoalsStamp) {
      lastGoalsStamp = goalsStamp;
      const goalRoot = clear(get('goal-list'));
      for (const [text, done] of goals) {
        const row = make('div', `goal${done ? ' done' : ''}`);
        row.append(make('span', 'goal-mark', done ? '✓' : '○'), make('span', '', text));
        goalRoot.append(row);
      }
    }
    const buildingId = state?.selectedBuildingId ?? null;
    if (buildingId !== lastSelectedBuilding) {
      lastSelectedBuilding = buildingId;
      if (buildingId) {
        selectedBuilding = buildingId; selectedResident = null; selectedTree = null; closeWorkspace();
        hideSidePanels(); get('inspector').hidden = false; lastInspectorStamp = '';
      } else if (selectedBuilding) {
        selectedBuilding = null; get('inspector').hidden = true;
      }
    }
    const treeId = state?.selectedTreeId ?? null;
    if (treeId !== lastSelectedTree) {
      lastSelectedTree = treeId;
      if (treeId) {
        selectedTree = treeId; selectedResident = null; selectedBuilding = null; closeWorkspace();
        hideSidePanels(); get('inspector').hidden = false; lastInspectorStamp = '';
      } else if (selectedTree) { selectedTree = null; get('inspector').hidden = true; }
    }
    if (!c.selectedColonistId) {
      if(lastSelectedFromWorld&&selectedResident){selectedResident=null;inspector.hidden=true;}
      lastSelectedFromWorld = null;
    }
    if (c.selectedColonistId && c.selectedColonistId !== lastSelectedFromWorld) {
      lastSelectedFromWorld = c.selectedColonistId;
      if (!c.controlledColonistId && (state?.contextPoint || residentMenuPoint)) {
        selectedResident = c.selectedColonistId; selectedBuilding = null; selectedTree = null;
        closeWorkspace();
        hideSidePanels();
        get('inspector').hidden = false;
      }
    }
    renderInspector(c);
    if(!inspector.hidden){
      const point=state?.contextPoint;
      if(point){
        const frame=worldUi.getBoundingClientRect();
        placeContextMenu(inspector,point[0]*frame.width,point[1]*frame.height);
      }else if(residentMenuPoint)placeContextMenu(inspector,...residentMenuPoint);
      else{
        inspector.style.removeProperty('left');
        inspector.style.removeProperty('top');
        inspector.style.removeProperty('max-height');
      }
    }
    renderPanel();
  }

  const requestSave = (intent: SaveIntent) => {
    if (!booted || !state || pendingLoadAt) return;
    if (intent !== 'export' && (scope === null || protectSave)) {
      saySave(scope === null ? '未取得账号，本局仅临时游玩，请导出存档' : '读取失败，已保护原存档，请导出本局');
      return;
    }
    if (pendingSave) { if (intent !== 'auto') queuedSave = intent; return; }
    pendingSave = intent; savingStamp = latestStamp; savingSim = state.colony?.time ?? 0; lastSaveTime = Date.now(); send('save');
    if (intent !== 'auto') saySave(intent === 'export' ? '正在准备导出文件…' : '正在保存家园…');
  };
  const readSave = (manual: boolean) => {
    if (scope === null) return null;
    try { return (manual ? win.localStorage.getItem(MANUAL_KEY) : null) ?? win.localStorage.getItem(SAVE_KEY) ?? (scope === '' ? win.localStorage.getItem(LEGACY_KEY) : null); }
    catch { protectSave = true; saySave('浏览器不允许读取存档'); return null; }
  };
  const requestLoad = (data: string, text: string) => { pendingLoadAt = Date.now(); send('load', { data }); saySave(text); };
  const loadSaved = () => { const data = readSave(true); if (data) requestLoad(data, '正在读取家园…'); else saySave('还没有本机存档'); };
  const download = (data: string) => {
    const blob = new Blob([data], { type: 'application/json;charset=utf-8' }), url = URL.createObjectURL(blob), link = doc.createElement('a');
    link.href = url; link.download = `森屿-${(state?.seed ?? '家园').replace(/[<>:"/\\|?*]/g, '_')}.json`; doc.body.append(link); link.click(); link.remove(); win.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const hudArt: Partial<Record<Resource, string>> = { silver: '13_icon_coin' };
  for (const resource of visibleResources) { const el = make('div', 'resource'); el.id = `resource-${resource}`;
    const art = hudArt[resource], url = art ? ui.resourceUrl('ui/huan/frames/slices/' + art + '.png') : undefined;
    const symbol = url?.ok ? make('img', 'resource-symbol huan-resource-icon') : itemIcon(resource, 'resource-symbol');
    if (symbol instanceof HTMLImageElement && url?.ok) { symbol.src = url.value; symbol.alt = ''; }
    el.append(symbol, make('span', '', RESOURCE_NAMES[resource]), make('b', '', '—')); get('resources').append(el); }
  for (const b of shadow.querySelectorAll<HTMLElement>('[data-speed]')) b.dataset.testid = `speed-${b.dataset.speed}`;
  for (const b of shadow.querySelectorAll<HTMLElement>('[data-menu]')) b.dataset.testid = `menu-${b.dataset.menu}`;
  on(clockSpeed, 'keydown', ((event: KeyboardEvent) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !/^Digit[1-3]$/.test(event.code)) return;
    event.preventDefault();
    event.stopPropagation();
    clockSpeed.querySelector<HTMLButtonElement>(`[aria-keyshortcuts="${event.code.slice(-1)}"]`)?.click();
  }) as EventListener);
  on(shadow, 'change', (event) => {
    const field = event.target as HTMLInputElement | HTMLSelectElement | null;
    if (!field) return;
    if (field.id === 'terrain-shape') {
      send('terrain-settings', { shape: field.value }); return;
    }
    if (['terrain-target', 'terrain-size'].includes(field.id)) {
      const input = field as HTMLInputElement, value = input.valueAsNumber;
      if (!Number.isInteger(value) || !input.checkValidity()) { input.reportValidity(); return; }
      send('terrain-settings', input.id === 'terrain-target' ? { target: value } : { size: value });
    }
  });
  on(shadow, 'click', (event) => {
    const b = (event.target as Element | null)?.closest<HTMLButtonElement>('button'); if (!b || b.disabled) return;
    if (b.dataset.priorityOptions) {
      const selected = JSON.parse(b.dataset.priorityOptions) as { colonistId: string; job: typeof JOB_TYPES[number] };
      showUiChoices(b.title, [1, 2, 3, 4, 0].map(value => [value === 0 ? '禁用' : value === 1 ? '1 · 最高' : String(value), () => colonyCommand({ action: 'priority', ...selected, value })]));
      return;
    }
    if (b.dataset.speed) { colonyCommand({ action: 'speed', value: Number(b.dataset.speed) }); return; }
    if (b.id === 'view-toggle') { send('toggle-view'); return; }
    if (b.dataset.panelTab) { openPanel(b.dataset.panelTab, false); return; }
    if (b.dataset.menu) { openPanel(b.classList.contains('active') ? '' : b.dataset.menu, false); return; }
    if (b.dataset.tool) {
      if (panel === 'plan' && b.dataset.tool === 'zone:farm') openCropPicker();
      else if (panel === 'plan') startMapTool('plan', b.dataset.tool);
      else chooseTool(b.dataset.tool);
      return;
    }
    if (b.dataset.block) { send('select', { block: Number(b.dataset.block) }); chooseTool('sandbox:build'); return; }
    if (b.dataset.voxelAction) { send(b.dataset.voxelAction); return; }
    if (b.dataset.terrainAction === 'sample') {
      send('terrain-sample');
      return;
    }
    if (b.dataset.command) {
      if (b.dataset.resident) {
        selectedResident = b.dataset.resident; selectedBuilding = null; selectedTree = null; residentMenuPoint = null;
        closeWorkspace(); hideSidePanels(); inspector.hidden = false; chooseTool('inspect');
        if (state?.colony) renderInspector(state.colony, true);
      }
      colonyCommand(JSON.parse(b.dataset.command) as ColonyCommand);
      return;
    }
    switch (b.id) {
      case 'home': send('home'); break;
      case 'panel-close': openPanel('', false); break;
      case 'inspector-close': get('inspector').hidden = true; clearSelection(); syncTerrainControls(); syncHover(); break;
      case 'settings-toggle': showWorldSettings(!!get('settings').hidden); break;
      case 'help-toggle': { const hidden = !get('help').hidden; if (!get('inspector').hidden) clearSelection(); hideSidePanels(); closeWorkspace(); get('help').hidden = hidden; syncTerrainControls(); break; }
      case 'settings-close': closeWorldSettings(); break;
      case 'help-close': get('help').hidden = true; syncTerrainControls(); syncHover(); break;
      case 'save': requestSave('manual'); break;
      case 'load': {
        if (!readSave(true)) { saySave('还没有本机存档'); break; }
        showUiChoices('读取本机存档会替换当前进度', [['确认读取', loadSaved]]); break;
      }
      case 'export': requestSave('export'); break;
      case 'import': get('import-panel').hidden = false; get<HTMLTextAreaElement>('import-json').focus(); break;
      case 'import-cancel': get('import-panel').hidden = true; get<HTMLTextAreaElement>('import-json').blur(); syncHover(); break;
      case 'import-confirm': {
        const data = get<HTMLTextAreaElement>('import-json').value.trim();
        if (!data || data.length > 8 * 1024 * 1024) { saySave('请粘贴有效的家园 JSON，内容不能超过 8 MB'); break; }
        try { JSON.parse(data); requestLoad(data, '正在校验并导入家园…'); } catch { saySave('这不是有效的 JSON 存档'); }
        break;
      }
      case 'generate': {
        const seed = get<HTMLInputElement>('seed').value.trim(); if (!seed) { saySave('请输入世界种子'); break; }
        if (Date.now() > confirmUntil) { confirmUntil = Date.now() + 5000; get('generate-hint').textContent = '5 秒内再点一次，重建土地与殖民地'; break; }
        confirmUntil = 0; get('generate-hint').textContent = '生成新世界会重置居民与当前规划。'; send('reseed', { seed }); get<HTMLInputElement>('seed').blur(); selectedResident = null; chooseTool('inspect'); break;
      }
    }
  });
  const showChest = (id: string) => {
    const same = chestPanelId === id;
    chestPanelId = id;
    shelfCenter = null;
    if (!same) { chestSort = 0; chestQuery = ''; chestCategory = 'all'; chestMenuOpen = false; }
    openPanel('chest', same);
  };
  let inventoryNoticeTimer = 0;
  releases.push(() => win.clearTimeout(inventoryNoticeTimer));
  const shadowRow = make('label', 'opt-row');
  const sunShadows = make('select');
  sunShadows.id = 'opt-sun-shadows';
  sunShadows.style.cssText = 'color-scheme:dark;color:#eee9d3;background:#1f2923;border:1px solid #50624e;border-radius:3px;padding:3px 6px;font:inherit;cursor:pointer';
  for (const [value, label] of [['auto', '随镜头延伸'], ['near', '仅近处（100 格）'], ['off', '关闭']] as const) {
    const option = make('option', '', label);
    option.value = value;
    sunShadows.append(option);
  }
  shadowRow.append(make('span', '', '日光阴影'), sunShadows);
  get('options-world').before(shadowRow);
  try {
    sunShadows.value = win.localStorage.getItem(SHADOW_SETTING_KEY) ?? 'auto';
    if (!sunShadows.value) sunShadows.value = 'auto';
  } catch { /* Use the default when browser storage is unavailable. */ }
  const message = (event: Event) => {
    const msg = (event as MessageEvent).data;
    if (msg?.type === 'voxel:closeMerchant') {
      if (panel==='guide') openPanel('guide');
      return;
    }
    if (msg?.type === 'voxel:openGuide') { openGuide(msg.merchantId); return; }
    if (msg?.type === 'voxel:guide-receipt') {
      guideShop.finish(msg.merchantId,msg.ok,msg.message);
      if (msg.ok) requestSave('auto');
      return;
    }
    if (msg?.type === 'voxel:load-failed') {
      pendingLoadAt = 0; protectSave = true;
      saySave('读取失败，已保护原存档，请导出本局');
      enterWhenReady();
      return;
    }
    if (msg?.type === 'voxel:loaded' && typeof msg.data === 'string') {
      pendingLoadAt = 0; lastSavedSim = 0; lastSavedStamp = ''; lastSaveTime = Date.now(); selectedResident = null; selectedBuilding = null; lastSelectedFromWorld = null; lastSelectedBuilding = null;
      get('import-panel').hidden = true; get<HTMLTextAreaElement>('import-json').value = '';
      protectSave = false;
      if (scope === null) saySave('本局仅临时游玩，请导出存档');
      else try { win.localStorage.setItem(SAVE_KEY, msg.data); saySave('家园已载入，自动存档已同步'); } catch { saySave('家园已载入，但本机存储不可用'); }
      enterWhenReady();
      return;
    }
    if (msg?.type === 'voxel:pasture-capacity') { pastureCapacity.update(msg.labels); return; }
    if (msg?.type === 'voxel:animal-cursor') { setAnimalCursor(msg.cursor); return; }
    if (msg?.type === 'voxel:zone-preview') {
      zoneMarquee.preview(msg.sequence,msg.faces,msg.anchorHeight,msg.pastureHint);
      if (zoneMarquee.hint) get('status').textContent=zoneMarquee.hint;
      return;
    }
    if (msg?.type === 'voxel:inventory-status' && typeof msg.message === 'string') {
      const notice = get('inventory-notice');
      notice.textContent = msg.message;
      notice.hidden = false;
      win.clearTimeout(inventoryNoticeTimer);
      inventoryNoticeTimer = win.setTimeout(() => { notice.hidden = true; }, 2200);
      return;
    }
    if (msg?.type === 'voxel:openStorage' && typeof msg.id === 'string') { showChest(msg.id); return; }
    if (msg?.type === 'voxel:openFollower' && typeof msg.id === 'string') {
      const same = followerPanelId === msg.id;
      followerPanelId = msg.id;
      openPanel('followerBag', same);
      return;
    }
    if (msg?.type === 'voxel:save') {
      const intent = pendingSave ?? 'auto', data = typeof msg.data === 'string' ? msg.data : JSON.stringify(msg.data);
      pendingSave = null;
      try {
        if (scope === null || protectSave) throw new Error('Protected save');
        win.localStorage.setItem(SAVE_KEY, data); if (intent === 'manual') win.localStorage.setItem(MANUAL_KEY, data);
        lastSavedSim = savingSim; lastSavedStamp = savingStamp;
        if (intent === 'export') { download(data); saySave('已导出家园存档'); } else saySave(intent === 'manual' ? '手动存档已保存到本机' : '家园已自动保存');
      } catch { if (intent === 'export') { try { download(data); saySave('已导出文件；本机存储不可用'); } catch { saySave('保存与导出失败，请检查浏览器权限'); } } else saySave('保存失败，请检查浏览器存储空间'); }
      if (queuedSave) { const next = queuedSave; queuedSave = null; requestSave(next); } return;
    }
    if (msg?.type !== 'voxel:state') return;
    const previousLesson=state?.tutorial?.step;
    state = (msg.state ?? msg) as State;
    // 视角决定 HUD 形态：
    //   俯视 = 指挥官，底部要有建造/规划/研究那排菜单
    //   玩家 = 自己下去干活，那一排反而挡视线
    // 标记挂在 .shell 上而不是 body——UI 在 Shadow DOM 里，
    // 样式规则只认作用域内的选择器，用 body 会被校验直接拒掉。
    const viewMode = state.camera?.mode ?? 'god';
    get('view-toggle').textContent = viewMode === 'god' ? '上帝视角' : '角色视角';
    shellEl = shadow.querySelector('.shell') as HTMLElement | null;
    if(shellEl) {
      shellEl.style.visibility=state.colony?.finale?'hidden':'';
      let fade=shadow.getElementById('finale-fade');
      if (state.colony?.finale && !fade) {
        fade=document.createElement('div');fade.id='finale-fade';
        fade.style.cssText='position:absolute;inset:0;background:#090817;pointer-events:none;z-index:100;transition:opacity .25s linear';
        shellEl.after(fade);
      }
      if (fade) {
        if (state.colony?.finale) fade.style.opacity=String(state.finaleFade??0);
        else fade.remove();
      }
    }
    if(shellEl&&shellEl.dataset.viewMode!==viewMode){
      const switched=!!shellEl.dataset.viewMode;
      shellEl.dataset.viewMode=viewMode;
      if(switched){
        mapToolSession = null;
        cancelInventoryDrag?.();closeItemMenu();
        selectedResident=null; selectedBuilding=null; selectedTree=null; residentMenuPoint=null;
        closeWorkspace();hideSidePanels();syncHover();
      }
    }
    zoneMarquee.setTool(viewMode==='god' && !state.colony?.finale ? state.tool ?? '' : '');
    clockSpeed.hidden = viewMode !== 'god' || !!state.tool?.startsWith('sandbox:');
    if(state.colony && state.camera)housingMap.update(state.colony,state.camera,state.tool??'');
    if (state.tool) { currentTool = state.tool; showTool(currentTool); }
    if ((state.mapToolReturn ?? 0) !== mapToolReturn) {
      mapToolReturn = state.mapToolReturn ?? 0;
      const session = mapToolSession;
      mapToolSession = null;
      if (session && session.menu !== 'plan' && !panel && viewMode === 'god' && !state.colony?.finale
          && get('settings').hidden && get('help').hidden && get('inspector').hidden) {
        openPanel(session.menu, false);
        get('panel-content').scrollTop = session.scrollTop;
      }
    }
    if(mapToolSession?.menu==='residents' && state.tool==='inspect' && !panel)mapToolSession=null;
    get('status').textContent = zoneMarquee.hint || state.status || '选择一项规划，让居民开始工作';
    get('cell').textContent = Array.isArray(state.hoverCell) ? `[ ${state.hoverCell.join(', ')} ]` : '';
    if (state.seed !== lastWorldSeed) { lastWorldSeed = state.seed; get<HTMLInputElement>('seed').value = state.seed; }
    get('world-size').textContent = state.worldSize ? `当前地图 ${state.worldSize[0]} × ${state.worldSize[2]} 格 · 新地图默认 250 × 250` : '新地图默认 250 × 250 格';
    const c = state.colony;
    if (c && cropPicker.open) syncCropPicker(c);
    // 建造完成音：对比上一帧的完工建筑集合，多出来的就是刚盖好的
    if (c) {
      const done = new Set(c.buildings.filter(b => b.complete).map(b => b.id));
      // 首次进入不播，避免一进游戏就把已有建筑全响一遍
      if (completedBaseline) {
        for (const id of done) {
          if (!completedBaseline.has(id)) { playSound('sfx_build_complete', { volume: 0.5 }); break; }
        }
      }
      completedBaseline = done;

      // 制作完成音：带配方的活儿从 N 变 N-1 就是刚做好一份
      const crafting = c.jobs.filter(j => j.recipe).length;
      if (craftBaseline !== null && crafting < craftBaseline) playSound('sfx_craft_complete', { volume: 0.5 });
      craftBaseline = crafting;

      // 事件音：只看最新一条，按类型分。首次进入不播，避免把旧事件重放一遍
      const latest = c.events.at(-1);
      if (latest && eventBaseline !== latest.id) {
        if (eventBaseline !== null) {
          if (latest.type === 'research') playSound('evt_research_done', { volume: 0.55 });
          else if (latest.type === 'arrival') playSound('evt_arrival', { volume: 0.5 });
        }
        eventBaseline = latest.id;
      }

      // 新的一天：鸡鸣一声
      if (dayBaseline !== null && c.day > dayBaseline) playSound('evt_day_start', { volume: 0.45 });
      dayBaseline = c.day;

      // 施工敲打音：有未完工的建筑在推进就响，全局 450ms 限一次，多工地也不会糊
      if (c.buildings.some(b => !b.complete && b.progress > 0)) {
        playThrottled('sfx_hammer_build', 450, { volume: 0.35 });
      }

      // 环境音：按昼夜切换。loop/stopLoop 都是幂等的，每帧调用不会叠音轨
      const night = c.hour < 6 || c.hour >= 19;
      if (night) {
        stopLoop('amb_day');
        loop('amb_night', { volume: 0.28 });
      } else {
        stopLoop('amb_night');
        loop('amb_day', { volume: 0.28 });
      }
      // 风声层常驻，音量更低，压在昼夜音下面
      loop('amb_wind', { volume: 0.12 });

      // 设备运转音：有完工的设备才响，音量压很低，属于环境层
      if (c.buildings.some(b => b.complete && b.kind === 'cooler')) loop('sfx_cooler', { volume: 0.1 });
      else stopLoop('sfx_cooler');
      if (c.buildings.some(b => b.complete && b.kind === 'sprinkler')) loop('sfx_sprinkler', { volume: 0.08 });
      else stopLoop('sfx_sprinkler');

      // 牧场产出音：靠资源数量增加来判断，因为收获散在居民任务里没有统一事件
      if (pastureBaseline) {
        if ((c.resources.milk ?? 0) > pastureBaseline.milk) playSound('sfx_milk', { volume: 0.45 });
        if ((c.resources.egg ?? 0) > pastureBaseline.egg) playSound('sfx_egg_collect', { volume: 0.45 });
        if ((c.resources.wool ?? 0) > pastureBaseline.wool) playSound('sfx_shear', { volume: 0.45 });
      }
      pastureBaseline = {
        milk: c.resources.milk ?? 0,
        egg: c.resources.egg ?? 0,
        wool: c.resources.wool ?? 0,
      };

      // 工作站作业音：有居民在对应建筑干活才循环，同类只响一条（loop 幂等）
      const busy = new Set<string>();
      for (const j of c.jobs) {
        if (j.state !== 'working' || (j.type !== 'cook' && j.type !== 'craft')) continue;
        const b = c.buildings.find(x => x.x === j.x && x.z === j.z);
        if (b) busy.add(b.kind);
      }
      for (const [kind, id] of STATION_LOOPS) {
        if (busy.has(kind)) loop(id, { volume: 0.12 });
        else stopLoop(id);
      }

      // 篝火晚会：开场播一次，散场不播（不用再响一遍）
      if (c.finale && !finaleBaseline) playSound('evt_plaza_finale', { volume: 0.65 });
      finaleBaseline = !!c.finale;
    }
    latestStamp = JSON.stringify([state.seed,state.tutorial, state.revision, state.edits, state.manualCropEdits, c && [c.speed, c.buildings.map(b => [b.id, b.complete, b.phase, b.rotation, b.doorOpen,b.miningOrder,b.mining?.remaining]), c.terrainPlans?.map(p => [p.id, p.target, p.cells.length, p.state]), c.zones, c.research.active, c.playerBag, c.bagSelected, c.chests, c.colonists.map(p => [p.id, p.priorities, p.schedule, p.bag,p.bagSelected]),c.jobs.filter(j => j.type === 'demolish' || j.recipe).map(j => [j.id, j.craftPhase]),c.controlledColonistId,state.player&&[state.player.x,state.player.y,state.player.z].map(n=>Math.round(n*10)),warehouseDeliveries(c)]]);
    if (c?.finale) latestStamp+=`/晚会/${c.finale.phase}/${Math.floor(c.finale.elapsed/3)}`;
    if (c) latestStamp+=JSON.stringify([c.resources,c.warehouseStacks,c.jobs.filter(j=>j.guideSale),c.specialistMarket.flags]);
    updateItemAmount();
    if (c) renderColony(c); else renderPanel();
    if (c) renderHotbar();
    lessons.update(state,panel);
    if (booted && intro.hidden && !pendingLoadAt && previousLesson!==state.tutorial?.step) requestSave('auto');
    renderVitals();
    renderInteractHint();
    renderConstruction();
    syncTerrainControls();
    if (!booted) {
      booted = true; lastSavedStamp = latestStamp; lastSavedSim = c?.time ?? 0;
      markLoadTimeline('colony-hud-ready');
      send('setting', { key: 'sunShadows', value: sunShadows.value });
      const data = readSave(false); if (data !== null) requestLoad(data, '正在恢复上次的家园…');
      else requestSave('auto');
    }
    enterWhenReady();
  };
  if (port) { on(port, 'message', message); port.start?.(); send('opening', { value: true }); send('sync'); } else { saySave('引擎通信不可用'); enterWhenReady(); }

  // 验收脚本要能在不开地图的情况下打开木箱面板（面板挂在 port 消息上，
  // 外部没法直接戳）。只暴露这一件事，不碰别的。
  const hooks = win as unknown as {
    __wbOpenChest?: () => void;
    __wbOpenFollower?: (id: string) => void;
    __wbSend?: (action: string, payload: Record<string, unknown>) => void;
  };
  hooks.__wbOpenChest = () => { const chest = state?.colony?.chests[0]; if (chest) showChest(chest.id); };
  hooks.__wbOpenFollower = (id: string) => { followerPanelId = id; openPanel('followerBag'); };
  // 验收要能直接构造想要的背包/木箱状态，省得靠拖拽一步步摆
  hooks.__wbSend = (action: string, payload: Record<string, unknown>) =>
    send(action as never, payload as never);

  // ---- ESC 暂停层 ----
  // 分两级：先关面板，面板都关了才弹出暂停层。
  // 必须在 UI 层监听——鼠标停在面板上时引擎那边被 uiHover 挡掉，收不到 ESC。
  const pauseLayer = get('pause-menu');
  const optionsLayer = get('game-options');
  let speedBeforePause = 1, worldOpenedFromPause = false;
  function syncSettingsHighlight() {
    const active = !optionsLayer.hidden || worldOpenedFromPause;
    const settings = get('main-settings');
    settings.classList.toggle('active', active);
    settings.setAttribute('aria-expanded', String(active));
  }
  function closeWorldSettings() {
    get('settings').hidden = true;
    if (worldOpenedFromPause) { worldOpenedFromPause = false; pauseLayer.hidden = false; optionsLayer.hidden = false; }
    syncSettingsHighlight(); syncTerrainControls(); syncHover();
  }
  const setPaused = (paused: boolean) => {
    if (!pauseLayer) return;
    pauseLayer.hidden = !paused;
    if (paused) {
      speedBeforePause = state?.colony?.speed || 1;
      if (speedBeforePause === 0) speedBeforePause = 1;
      colonyCommand({ action: 'speed', value: 0 });
    } else {
      colonyCommand({ action: 'speed', value: speedBeforePause });
    }
  };

  const choiceLayer = get('ui-confirm');
  let choiceReturnFocus: HTMLElement | null = null;
  function closeUiChoices() {
    choiceLayer.hidden = true;
    clear(get('ui-confirm-choices'));
    if (choiceReturnFocus?.isConnected && !choiceReturnFocus.closest('[hidden],[inert]')) {
      choiceReturnFocus.focus({ preventScroll: true });
    }
    choiceReturnFocus = null;
  }
  function showUiChoices(title: string, entries: readonly (readonly [string, () => void])[]) {
    choiceReturnFocus = shadow.activeElement as HTMLElement | null;
    get('ui-confirm-title').textContent = title;
    const root = clear(get('ui-confirm-choices'));
    for (const [index, [label, action]] of entries.entries()) {
      const control = button(label, 'ui-confirm-action-' + index);
      if (entries.length === 1) {
        const url = ui.resourceUrl('ui/huan/game-icons/09_confirm.png');
        if (url.ok) { const image = make('img'); image.alt = ''; image.src = url.value; control.prepend(image); }
      }
      control.addEventListener('click', () => { closeUiChoices(); action(); }, { once: true });
      root.append(control);
    }
    choiceLayer.hidden = false; get('ui-confirm-cancel').focus({ preventScroll: true });
  }
  on(get('ui-confirm-cancel'), 'click', closeUiChoices);
  const restartTutorial=button('重新开始新手引导','tutorial-restart');
  get('options-world').before(restartTutorial);
  on(restartTutorial,'click',()=>{
    optionsLayer.hidden=true;
    setPaused(false);
    syncSettingsHighlight();
    send('tutorial',{value:'restart'});
  });
  on(get('pause-resume'), 'click', () => setPaused(false));
  on(get('open-pause'), 'click', () => { openPanel('', false); setPaused(true); });
  on(get('main-settings'), 'click', () => { openPanel('', false); setPaused(true); optionsLayer.hidden = false; syncSettingsHighlight(); });

  const onEscape = (event: KeyboardEvent) => {
    if (event.code !== 'Escape' || event.repeat) return;
    if (!intro.hidden) return;
    if (pastureCapacity.active) {
      send('cancel-animal-grab');
      event.preventDefault(); event.stopImmediatePropagation(); return;
    }
    if (!choiceLayer.hidden || worldOpenedFromPause) {
      if (!choiceLayer.hidden) closeUiChoices(); else closeWorldSettings();
      event.preventDefault(); event.stopImmediatePropagation(); return;
    }
    try {
      if (!pauseLayer.hidden && optionsLayer.hidden) { setPaused(false); event.preventDefault(); return; }
      // 0) 设置页盖在暂停层上面，先退这一层，回到「已暂停」
      if (optionsLayer && !optionsLayer.hidden) {
        optionsLayer.hidden = true;
        syncSettingsHighlight();
        event.preventDefault();
        return;
      }
      if (mapToolSession && !panel) {
        send('cancel-map-tool');
        event.preventDefault();
        return;
      }
      if (!itemMenu.hidden) {
        closeItemMenu();
        syncHover();
        event.preventDefault();
        return;
      }
      const workspaceOpen = !get('workspace').hidden;
      const sideOpen = !get('settings').hidden || !get('help').hidden || !get('inspector').hidden;
      // 1) 有面板：先关面板
      if (panel || workspaceOpen || sideOpen) {
        closeWorkspace();
        hideSidePanels();
        if (currentTool !== 'inspect') chooseTool('inspect');
        clearSelection();
        syncTerrainControls();
        syncHover();
        event.preventDefault();
        return;
      }
      // 2) 有工具：交给引擎取消工具，这时候别弹暂停层
      if (state?.tool && state.tool !== 'inspect') return;
      // 3) 都没有：弹暂停层
      setPaused(pauseLayer.hidden === true);
      event.preventDefault();
    } catch {
      // 面板状态异常时静默跳过，不要让 ESC 把整个 UI 卡死
    }
  };
  // 挂 window 的捕获阶段，这是事件链最早的一站。
  // 引擎的输入扫描会在 document 层拦掉 Escape（实测 document 捕获收不到，
  // 但手动 dispatch 到 shadow host 能收到），所以只能再往前站。
  const onKeydown = (event: KeyboardEvent) => {
    if (paused) return;
    if (!cropPicker.open) { onEscape(event); return; }
    // Keep game shortcuts out of the engine while leaving native button activation intact.
    event.stopImmediatePropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!event.repeat) closeCropPicker();
    } else if (event.key === 'Tab') {
      const controls = [...cropPicker.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const active = controls.indexOf(shadow.activeElement as HTMLButtonElement);
      const next = active < 0 ? (event.shiftKey ? controls.length - 1 : 0)
        : (active + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
      event.preventDefault();
      controls[next]?.focus();
    }
  };
  win.addEventListener('keydown', onKeydown, true);
  releases.push(() => win.removeEventListener('keydown', onKeydown, true));

  on(get('pause-settings'), 'click', () => {
    // 暂停 → 设置 是同一套流程里的两页，不跳去右上角那个「世界与存档」
    if (optionsLayer) optionsLayer.hidden = false; syncSettingsHighlight();
  });
  on(get('options-world'), 'click', () => {
    optionsLayer.hidden = true; pauseLayer.hidden = true; showWorldSettings(true);
    worldOpenedFromPause = true;
  });
  const backBtn = get('options-back');
  if (backBtn) on(backBtn, 'click', () => { if (optionsLayer) optionsLayer.hidden = true; syncSettingsHighlight(); });
  on(get('pause-quit'), 'click', () => {
    // 退出前先把进度落盘，别让人白玩
    requestSave('manual');
    pauseLayer.hidden = true;

    // 浏览器只允许脚本自己开的窗口调用 close()，普通标签页会被静默忽略。
    // 所以这里分三步退化：关窗口 → 跳空白页 → 铺一块「已退出」的黑屏。
    win.close();

    win.setTimeout(() => {
      try {
        // 跳到空白页等效于退出：页面没了，进程交给浏览器回收
        win.location.replace('about:blank');
        return;
      } catch {
        // 被沙箱或 iframe 拦住时兜底
      }

      // 最后兜底：铺占位屏，至少让玩家知道游戏已经关了
      const goodbye = doc.createElement('div');
      goodbye.className = 'goodbye';
      goodbye.textContent = '游戏已退出，可以关闭这个标签页了';
      doc.body.append(goodbye);
      try { send('pause'); } catch { /* 引擎可能已经断了，忽略 */ }
    }, 120);
  });

  // 右键在画布上是「按住拖动平移镜头」，浏览器默认菜单会抢这个操作，拦掉。
  // 只拦 canvas：输入框的右键（复制粘贴）要留着。
  const blockCanvasMenu = (event: MouseEvent) => {
    const target = event.target as HTMLElement | null;
    if (target?.tagName === 'CANVAS') event.preventDefault();
  };
  doc.addEventListener('contextmenu', blockCanvasMenu, true);
  releases.push(() => doc.removeEventListener('contextmenu', blockCanvasMenu, true));

  // 同一条思路：网页的拖拽选字也要拦。CSS 的 user-select 挡不住所有情况
  // （部分浏览器长按会先起一次 selectstart），这里再兜一层，输入框除外。
  const blockSelect = (event: Event) => {
    const target = event.composedPath()[0] as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    event.preventDefault();
  };
  doc.addEventListener('selectstart', blockSelect, true);
  releases.push(() => doc.removeEventListener('selectstart', blockSelect, true));

  // ---- 暂停里的设置页 ----
  const optInvertX = get<HTMLInputElement>('opt-invert-x');
  const optInvertY = get<HTMLInputElement>('opt-invert-y');
  const optSens = get<HTMLInputElement>('opt-sensitivity');
  const optSensValue = get('opt-sensitivity-value');
  on(sunShadows, 'change', () => {
    send('setting', { key: 'sunShadows', value: sunShadows.value });
    try { win.localStorage.setItem(SHADOW_SETTING_KEY, sunShadows.value); }
    catch { /* The selection still applies for this session. */ }
  });
  if (optInvertX) on(optInvertX, 'change', () => send('setting', { key: 'invertPanX', value: optInvertX.checked }));
  if (optInvertY) on(optInvertY, 'change', () => send('setting', { key: 'invertPanY', value: optInvertY.checked }));
  if (optSens) {
    const pushSens = () => {
      const value = Number(optSens.value) / 1000;
      optSensValue.textContent = value.toFixed(3);
      send('setting', { key: 'panSensitivity', value });
    };
    on(optSens, 'input', pushSens);
  }

  // 音量：0~100 直接映射到 masterVolume，能拉到底（静音）和顶（100）
  const optVolume = get<HTMLInputElement>('opt-volume');
  const optVolumeValue = get('opt-volume-value');
  if (optVolume) {
    // 读上次存的音量，没有就用滑条自带的 value
    try {
      const saved = win.localStorage.getItem(VOLUME_SETTING_KEY);
      if (saved !== null && Number.isFinite(Number(saved))) optVolume.value = saved;
    } catch { /* 读不到就用默认 */ }
    const applyVolume = () => {
      const percent = Number(optVolume.value);
      optVolumeValue.textContent = String(percent);
      setMasterVolume(percent / 100);
    };
    applyVolume();   // 进设置页时先把上次的音量套上
    on(optVolume, 'input', () => {
      applyVolume();
      try { win.localStorage.setItem(VOLUME_SETTING_KEY, optVolume.value); }
      catch { /* 存不下就只影响本次会话 */ }
    });
  }

  // 数字键切快捷栏格子。只在玩家视角接管——
  // 俯视视角的 1/2/3 是速度、沙盒里 1-7 是选方块，不能抢。
  on(win, 'keydown', ((event: KeyboardEvent) => {
    if (shellEl?.dataset.viewMode !== 'character') return;
    const match = /^Digit([1-9])$/.exec(event.code);
    if (!match) return;
    const next = Number(match[1]) - 1;
    if (next === (state?.player?.bagSelected ?? 0)) return;
    // 选中态归引擎管，UI 只发指令——这样背包和快捷栏永远是同一份真相
    send('bagSelect', { index: next });
  }) as EventListener);
  updatePause();
  const timer = win.setInterval(() => {
    if (paused) return;
    if (!booted) { send('sync'); return; }
    if (pendingLoadAt) { if (Date.now() - pendingLoadAt > 10000) { pendingLoadAt = 0; protectSave = true; saySave('载入超时，已保护原存档，请导出本局'); enterWhenReady(); } else return; }
    if (!intro.hidden) return;
    if (!state || pendingSave || Date.now() - lastSaveTime < 4000) return;
    const simElapsed = (state.colony?.time ?? 0) - lastSavedSim;
    if (simElapsed >= 8 || latestStamp !== lastSavedStamp) requestSave('auto');
  }, 1000);
  releases.push(() => win.clearInterval(timer));
  return { ...ui, dispose() { disposed = true; for (const release of releases.reverse()) release(); ui.dispose(); } };
}
