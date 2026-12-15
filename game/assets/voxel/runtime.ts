import { mark, newTutorial, restoreTutorial, tutorialAction, tutorialOrder, tutorialWorld, type Tutorial } from './tutorial.ts';
import { isMarqueeTool, mapProjection, selectZone, zoneFace, type ZoneSelection, type ZoneGesture } from './zone-selection.ts';
import type {} from '@forgeax/engine/app';
import type { GameProjectionValue } from '@forgeax/engine/app';
import { Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { createBoxGeometry } from '@forgeax/engine/geometry';
import { INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import { quat, ray, vec3 } from '@forgeax/engine/math';
import { viewportToWorld } from '@forgeax/engine/picking';
import type { Plugin } from '@forgeax/engine/plugin';
import {
  ANTIALIAS_FXAA, Camera, DirectionalLight, Materials, MeshFilter, MeshRenderer,
  orthographic, perspective, setActiveCamera, Skylight,
  TONEMAP_ACES_FILMIC, ShadowParticipation,
} from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { skinningPlugin } from '@forgeax/engine/skinning';
import { play as playSound, playThrottled, unlockAudio } from '../audio/sound.ts';
import { RenderQueue, type AssetHandle } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from '../shared/asset-refs.ts';
import { SceneAssets } from '../shared/scene-assets.ts';
import { BLOCK, BLOCKS, VoxelWorld } from './model.ts';
import { buildChunkMesh } from './mesh.ts';
import { PcgView } from './pcg/view.ts';
import { TreeView } from './tree-view.ts';
import { WildPlantView } from './wild-plant-view.ts';
import { landFootprintKey, WILD_PLANT_KINDS, type WildPlantKind } from './wild-plants.ts';
import { WildAnimalView, type AnimalPick } from './wild-animal-view.ts';
import { PastureGrabView, type PastureCapacityLabel } from './pasture-grab-view.ts';
import { WILD_ANIMAL_KINDS, type WildAnimalKind } from './wild-animals.ts';
import { treeParts, type TreeInstance } from './trees.ts';
import { overlaps, raycastTree, treesBlockBox, treeSupportHeight, treeProtectingVoxel } from './tree-interaction.ts';
import { ColonySimulation, DAY_SECONDS, playerTerrainRule, withinPlayerWorkReach, withinTerrainReach } from '../colony/simulation.ts';
import { ColonyView } from '../colony/view.ts';
import { PlanningGridEntrance } from '../colony/planning-grid-entrance.ts';
import { footprintCells } from '../colony/zone-cells.ts';
import { pastureLayout } from '../colony/pasture.ts';
import { ColonyModels, type ColonyModelConfig } from '../colony/colony-models.ts';
import { inConversationRange, pickMerchant, townMerchants } from '../colony/merchant-interaction.ts';
import type { MerchantId } from '../colony/contracts.ts';
import { SPECIALISTS, housingToolResident } from '../colony/specialist-catalog.ts';
import { TerrainPlanView } from '../colony/terrain-view.ts';
import {
  BUILDING_DEFS, HAMMER, AXE, PICKAXE, buildingItemKind, cropForPlantingItem, PLAYER_CHOP_SECONDS, PLAYER_CHOP_SECONDS_AXE,
  PLAYER_CHOP_STAMINA, PLAYER_CHOP_STAMINA_AXE, PLAYER_STAMINA_REGEN, RESIDENT_RADIUS, RESIDENT_HEIGHT, CHOP_WORK, workPercent,
  CROP_DEFS, DEFAULT_CROP, RESEARCH_DEFS, isCropKind, type CropKind, type BuildingKind, type ColonyCommand, type ColonySnapshot, type ChestView, type MapToolMenu,
} from '../colony/contracts.ts';
import { CropCards } from '../colony/crop-cards.ts';
import { buildingDimensions, resourceProducer, type BuildingPart } from '../colony/buildings.ts';
import { DUSK_SECONDS, PAN_SECONDS, FINALE_SECONDS, smooth } from '../colony/plaza.ts';
import { NEAR_SUN_SHADOW_DISTANCE, stableSunShadowDistance } from './sun-shadow-range.ts';
import { skyNightBlend, worldLighting } from './daylight.ts';
import { createSkyDome } from './sky-dome.ts';
import { raycastBuilding, raycastCrop, buildingProtectingVoxel } from '../colony/interaction.ts';

type Point = [number, number, number];
type PlanningKind = 'farm' | 'stockpile' | 'pasture' | 'level';
type PlanningSubmission = { kind: PlanningKind; wave: PlanningGridEntrance };
const PALETTE = [5, 3, 4, 6, 1, 2, 10];
const CAMERA_SYSTEM = 'voxel-camera';
const EDIT_SYSTEM = 'voxel-edit';
const CAMERA_FOV = Math.PI / 4;
const TAN_HALF_FOV = Math.tan(CAMERA_FOV / 2);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function submittedPlanningCells(kind: PlanningKind, id: string, before: ColonySnapshot, after: ColonySnapshot, width: number) {
  const key = ([x, z]: [number, number]) => x + z * width;
  if (kind === 'level') {
    const plan = after.terrainPlans.find(plan => plan.id === id && plan.state !== 'completed');
    if (!plan) return [];
    const previous = new Map<number, number>();
    for (const old of before.terrainPlans) {
      if (old.state !== 'completed') for (const cell of old.cells) previous.set(key(cell), old.target);
    }
    return plan.cells.map(key).filter(cell => previous.get(cell) !== plan.target);
  }
  const zone = after.zones.find(zone => zone.id === id);
  if (!zone) return [];
  const cells = Array.from(footprintCells(zone), key);
  if (kind !== 'pasture') return cells;

  // Compare each former paddock's footprint and boundary roles, ignoring its zone ID and color baseline.
  const remaining = new Set(after.zones.filter(zone => zone.id !== id).map(zone => zone.id));
  const previous = new Map<number, string>();
  const gates = (state: ColonySnapshot) => new Map(state.buildings.filter(b => b.kind === 'pastureGate')
    .map(b => [key([b.x, b.z]), `gate:${b.rotation}`] as const));
  const oldGates = gates(before);
  for (const pen of before.zones) {
    if (pen.kind !== 'pasture' || remaining.has(pen.id)) continue;
    for (const cell of footprintCells(pen)) previous.set(key(cell), 'interior');
    for (const cell of pastureLayout(pen).border) previous.set(key(cell), oldGates.get(key(cell)) ?? 'fence');
  }
  if (!previous.size) return cells;
  const border = new Set(pastureLayout(zone).border.map(key));
  const newGates = gates(after);
  return cells.filter(cell => previous.get(cell) !== (border.has(cell) ? newGates.get(cell) ?? 'fence' : 'interior'));
}

export const voxelGame: Plugin.Object<ColonyModelConfig & { readonly environment?: string; wildPlants: Record<WildPlantKind,string>; wildAnimals: Record<WildAnimalKind,string> }> = {
  name: 'voxel-homestead',
  inject: ['world', 'assets', 'gameHost'],
  async apply(ctx, config) {
    ctx.plugin(skinningPlugin());
    const world = ctx.world, assets = ctx.assets!, host = ctx.gameHost!;
    const port = host.port;
    await ctx.effect(async function* () {
      const random = crypto.getRandomValues(new Uint32Array(4));
      const seed = '森屿-' + Array.from(random, n => n.toString(16).padStart(8, '0')).join('');
      let voxels = new VoxelWorld(seed);
      let colony = new ColonySimulation(voxels);
      let colonyState = colony.snapshot();
      const sceneAssets = new SceneAssets(assets);
      const cropCards = new CropCards(world, assets, sceneAssets);
      let colonyView: ColonyView;
      const terrainView = new TerrainPlanView(world, assets, () => voxels);
      const pcgView = new PcgView(world, assets);
      const treeView = new TreeView(world, assets);
      const plantModels = new Map<WildPlantKind, AssetHandle<'mesh'>>();
      const plantView = new WildPlantView(world, plantModels);
      const animalModels = new Map<WildAnimalKind, AssetHandle<'mesh'>>();
      let animalView: WildAnimalView;
      colony.setWalkSurfaceSampler((x,z,fallback)=>pcgView.walkHeight(x,z,fallback));
      const entities = new Set<EntityHandle>();
      const chunks = new Map<string, { entity: EntityHandle; handle: AssetHandle<'mesh'> }>();
      const ownedHandles = new Set<number>();
      const own = <T extends number>(handle: T): T => { ownedHandles.add(handle); return handle; };
      const release = (handle: number) => { ownedHandles.delete(handle); assets.release(handle).unwrap(); };
      let cameraSystemAdded = false, editSystemAdded = false;
      let unregister: (() => void) | undefined;
      let receive: (event: MessageEvent) => void = () => {};
      let selected = 5, mode: 'build' | 'remove' = 'build', uiHover = false;
      let opening = true, platformPaused = false;
      // 右键拖动平移：水平和垂直各自可反转，灵敏度可调（都在暂停 → 设置里）
      let invertPanX = false, invertPanY = false, panSensitivity = 0.009;
      const vitals = { maxHealth: 100, stamina: 100, maxStamina: 100 };

      // 仓库里右键「聚焦」时，相机要飞过去的点
      let focusTarget: Point | null = null;
      let tool = 'inspect';
      let conversation: { id: MerchantId; mode: typeof viewMode } | null = null;
      let mapToolMenu: MapToolMenu | null = null, mapToolReturn = 0;
      let planningPanelOpen = false, planningPanelClosing = false, planningGridVisible = false;
      let planningGridEntrance: PlanningGridEntrance | undefined;
      let planningGridEntries = 0;
      let pendingPlanningSubmission: (PlanningSubmission & { cells: ReadonlySet<number> }) | undefined;
      let planningSubmissions: PlanningSubmission[] = [];
      let planningSubmissionCount = 0;
      let buildRotation = 0, selectedBuildingId: string | null = null;
      let contextPoint: [number, number] | null = null;
      let rightDrag: { x:number; y:number; moved:boolean } | null = null;
      let mapContextClick = false;
      let previewConnection:ReturnType<typeof colony.placementConnection>;
      let hoverBuildingId: string | null = null, hoverBuildingPart: BuildingPart | null = null;
      let selectedTreeId: string | null = null, hoverTreeId: string | null = null;
      // 玩家手工拆建筑：按住左键推进，换目标或松手归零。
      let playerDemolish: { id: string; progress: number } | null = null;
      let playerExcavation: {target:string;seconds:number} | null = null;
      let manualCropEdits = 0;
      let waitForLeftRelease = false;
      let demolitionHint: string | null = null;
      let destructionProgress: number | null = null;
      let hoverTreePart: 'trunk' | 'branch' | 'crown' | null = null;
      let terrainTarget = 6, terrainSize = 3, terrainShape: 'brush' | 'rectangle' = 'brush', terrainSample = false;
      let buildHeight: number | null = null;
      let terrainPreview: { cells: number; cut: number; fill: number; anchorHeight?: number } = { cells: 0, cut: 0, fill: 0 };
      let previewKey = '';
      type Stroke = { target: number; anchorHeight: number; shape: 'brush' | 'rectangle'; size: number; start: [number, number]; last: [number, number]; cells: Map<number, [number, number]> };
      let stroke: Stroke | null = null;
      let zoneDrag: {sequence:number; gesture:ZoneGesture; submit:boolean; anchorHeight?:number} | null=null;
      let zonePreview:ZoneSelection|null=null, zonePreviewKey='';
      const clearZoneDrag=()=>{zoneDrag=null;zonePreview=null;zonePreviewKey='';};
      let crop: CropKind = DEFAULT_CROP;
      let status = '和平殖民地 · 规划家园，照顾每一位居民';
      let target: Point = [voxels.width / 2 + 3, 5, voxels.depth / 2 + 3], yaw = Math.PI / 4, pitch = 0.82, distance = 47;

      // ---- 双视角 ----
      // god = 俯视上帝视角，自由平移；character = 贴着某位居民看。
      // 切到角色视角时把俯视的构图存进 godReturn，切回来原样恢复，
      // 否则玩家切一圈回来发现自己被丢到地图角落。
      let viewMode: 'god' | 'character' = 'god';
      const overhead=()=>viewMode==='god' && (isMarqueeTool(tool) || !!housingToolResident(tool));
      let overheadProjection='';
      let followId: string | null = null;
      let godReturn = { target: [...target] as Point, yaw: Math.PI / 4, pitch: 0.82, distance: 47 };
      const FOLLOW_HEIGHT_SMOOTH = 8;
      const ZOOM_RESPONSE = 22;
      const PAN_ACCELERATION_TIME = .09, PAN_BRAKE_TIME = .06;
      let zoomTarget: number | null = null;
      let panRight = 0, panBack = 0;
      const resetCameraMotion = () => { zoomTarget = null; panRight = 0; panBack = 0; };
      type CameraPose={target:Point;yaw:number;pitch:number;distance:number};
      let beforeFinale:(CameraPose & {resident:string|null})|null=null;
      let screenBlend=0;
      const blendPose=(from:CameraPose,to:CameraPose,t:number)=>{
        target=from.target.map((v,i)=>v+(to.target[i]!-v)*t) as Point;
        const delta=to.yaw-from.yaw;
        yaw=from.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*t;
        pitch=from.pitch+(to.pitch-from.pitch)*t;
        distance=from.distance+(to.distance-from.distance)*t;
      };

      // ---- 玩家角色 ----
      // 不进 simulation：殖民地那套需求/工作/优先级对"你"没有意义，
      // 物理控制器在附身时接管村民的姿态。
      // 碰撞不挂物理引擎，和 Unity 那边一个思路——直接查体素，
      // 规则可预测，也不会出现"人贴着墙缝钻过去"。
      // 角色碰撞：AABB 包围盒 + 分轴扫掠，和 Unity 的 CharacterController 一个路数。
      // 之前用「四个探点 + 硬推」，三样毛病都出在那儿：
      //   探点各偏 0.32 米 → 撞墙停在半米外，看着像空气墙
      //   只探轴对齐四向 → 斜着能挤过对角缝
      //   推出一次跳半米 → 看起来像瞬移
      // 换成真实包围盒后，撞墙时位置会被压到方块表面，斜走靠分轴自然滑墙。
      const PLAYER_HALF = RESIDENT_RADIUS;
      const PLAYER_HEIGHT = RESIDENT_HEIGHT;
      const MOVE_STEP = 0.05;     // 每步 5 厘米，够细，撞墙误差不超过这个数
      const PLAYER_SPEED = 4.5;   // 米/秒
      const TURN_SPEED = 14;      // 转身平滑系数，和 Unity 的 PlayerController 一致
      const PLAYER_JUMP = 1.1;    // 能跳多高
      const PLAYER_GRAVITY = -26; // 重力加速度
      const player = {
        x: voxels.width / 2, z: voxels.depth / 2,
        y: 0, vy: 0, grounded: true, facing: 0, moving: false,
      };
      player.y = voxels.terrainHeight(Math.floor(player.x), Math.floor(player.z));
      const connectPlayerOccupancy = () => colony.setExternalOccupancySampler((x,y,z,w,h,d) =>
        followId!==null && player.x + PLAYER_HALF > x && player.x - PLAYER_HALF < x+w && player.z + PLAYER_HALF > z && player.z - PLAYER_HALF < z+d && player.y + PLAYER_HEIGHT > y && player.y < y+h);
      connectPlayerOccupancy();
      const canContinueConversation = () => {
        const session = conversation;
        if (!session || session.mode !== viewMode || colony.finale) return false;
        const merchant = townMerchants(colonyState).find(m=>m.npcId===session.id);
        return !!merchant && (viewMode==='god' || (!!followId
          && inConversationRange([player.x,player.y,player.z],colony.merchantPosition(session.id))));
      };
      const openMerchantConversation = (id: MerchantId) => {
        conversation = { id, mode: viewMode };
        port?.postMessage({type:'voxel:openGuide',merchantId:id});
      };
      const closeMerchantConversation = () => {
        if (!conversation) return;
        conversation = null;
        port?.postMessage({type:'voxel:closeMerchant'});
      };

      const nearChest = () => {
        const px = Math.floor(player.x), pz = Math.floor(player.z);
        let nearest: ChestView | undefined;
        let distance = Infinity;
        for (const chest of colonyState.chests) {
          if (Math.abs(px - chest.x) > 1 || Math.abs(pz - chest.z) > 1) continue;
          const candidate = Math.hypot(player.x - chest.x - .5, player.z - chest.z - .5);
          if (candidate < distance) { nearest = chest; distance = candidate; }
        }
        return nearest;
      };

      /** 玩家脚边一格内（格子曼哈顿距离）最近的居民。照 Unity 的 FollowerInteract。 */
      const nearColonist = () => {
        const px = Math.floor(player.x), pz = Math.floor(player.z);
        let best: { id: string; dist: number } | null = null;
        for (const p of colonyState.colonists) {
          if(p.id===followId)continue;
          const cx = Math.floor(p.position[0]), cz = Math.floor(p.position[2]);
          const d = Math.abs(cx - px) + Math.abs(cz - pz);
          if (d > 1) continue;
          if (!best || d < best.dist) best = { id: p.id, dist: d };
        }
        return best;
      };

      /** AABB 覆盖到的格子范围，四个方向都用这个，别再用中心格近似。 */
      const boxCells = (cx: number, cz: number, footY: number) => ({
        minX: Math.floor(cx - PLAYER_HALF),
        maxX: Math.floor(cx + PLAYER_HALF - 1e-6),
        minZ: Math.floor(cz - PLAYER_HALF),
        maxZ: Math.floor(cz + PLAYER_HALF - 1e-6),
        minY: Math.floor(footY + 1e-4),
        maxY: Math.floor(footY + PLAYER_HEIGHT - 1e-6),
      });

      /** 这个位置会不会和实心方块撞上。整盒遍历，斜向自然也覆盖到了。 */
      const blocked = (cx: number, cz: number, footY: number): boolean => {
        const b = boxCells(cx, cz, footY);
        for (let x = b.minX; x <= b.maxX; x++) {
          for (let y = b.minY; y <= b.maxY; y++) {
            for (let z = b.minZ; z <= b.maxZ; z++) {
              if (!voxels.inBounds(x, y, z)) return true;
              if (voxels.get(x, y, z) !== BLOCK.Air) return true;
              if (colony.blocksVoxel(x, y, z)) return true;
            }
          }
        }
        const min: Point = [cx - PLAYER_HALF, footY + 1e-4, cz - PLAYER_HALF], max: Point = [cx + PLAYER_HALF, footY + PLAYER_HEIGHT, cz + PLAYER_HALF];
        return treesBlockBox(voxels, min, max) || pcgView.blocks(min, max);
      };

      /** 脚下这片（整个 AABB 覆盖范围）最高的地面高度，取最高才不会踩进旁边的高台。 */
      const groundUnder = (cx: number, cz: number, fromY: number, maximum = fromY + .25): number => {
        const b = boxCells(cx, cz, fromY);
        const start = Math.min(voxels.height - 1, b.minY);
        let top = 0;
        for (let x = b.minX; x <= b.maxX; x++) {
          for (let z = b.minZ; z <= b.maxZ; z++) {
            for (let y = start; y >= 0; y--) {
              if (voxels.get(x, y, z) !== BLOCK.Air || colony.blocksVoxel(x,y,z)) { if (y + 1 > top) top = y + 1; break; }
            }
          }
        }
        top = treeSupportHeight(voxels, cx - PLAYER_HALF, cz - PLAYER_HALF, cx + PLAYER_HALF, cz + PLAYER_HALF, top, Math.min(maximum, fromY + .25));
        return pcgView.supportHeight(cx - PLAYER_HALF, cz - PLAYER_HALF, cx + PLAYER_HALF, cz + PLAYER_HALF, top, maximum);
      };
      colony.setCrowdObstacleSampler(blocked);
      const constrainResidentHeight = (nextY:number) => followId
        ? colony.residentVerticalLimit([player.x,player.y,player.z],nextY,followId) : nextY;

      /**
       * 沿单轴推进，一小步一小步走，撞上就停在最后那个合法位置。
       * 分轴调用（先 X 再 Z）等于自动获得贴墙滑行：
       * 斜着撞墙时 X 被挡住，Z 还能继续走，人就顺着墙滑过去了。
       */
      const sweep = (axis: 0 | 1, delta: number): boolean => {
        if (Math.abs(delta) < 1e-6) return true;
        const steps = Math.max(1, Math.ceil(Math.abs(delta) / MOVE_STEP));
        const step = delta / steps;
        for (let i = 0; i < steps; i++) {
          const nx = axis === 0 ? player.x + step : player.x;
          const nz = axis === 1 ? player.z + step : player.z;
          // Walk up actual generated risers/curbs, while ordinary one-cell cliffs still require jumping.
          const ground = player.grounded ? groundUnder(nx, nz, player.y) : player.y;
          const raised = ground > player.y + 1e-5 && ground <= player.y + .25001;
          const footY = raised ? ground : player.y;
          if (blocked(nx, nz, footY) || followId && !colony.tryPlayerCrowdStep([player.x, player.y, player.z], [nx, footY, nz])) return false;
          player.x = nx;
          player.z = nz;
          if (raised) player.y = footY;
        }
        return true;
      };
      const SCENE_REFRESH_INTERVAL = .05;
      const HUD_MOTION_INTERVAL = .1;
      let publishElapsed = 0, simViewElapsed = 0, lastTerrainRevision = voxels.revision;
      let nextMotionPublish = 0, motionHudDirty = false, resetCharacterInterpolation = false;
      let eye: Point = [0, 0, 0], lastEdit: Record<string, unknown> | null = null;
      let hoverCell: Point | null = null, hoverKey = '', refreshState = true, stopped = false;
      const pastureGrabView = new PastureGrabView(world, assets);
      yield () => {
        stopped = true; unregister?.(); port?.removeEventListener('message', receive);
        if (cameraSystemAdded) world.removeSystem(Update, CAMERA_SYSTEM).unwrap();
        if (editSystemAdded) world.removeSystem(Update, EDIT_SYSTEM).unwrap();
        colonyView?.dispose(); terrainView.dispose(); pcgView.dispose(); treeView.dispose(); cropCards.dispose();
        plantView.dispose();
        animalView?.dispose();
        pastureGrabView.dispose();
        for (const entity of entities) world.despawn(entity).unwrap();
        for (const handle of ownedHandles) assets.release(handle).unwrap();
        ownedHandles.clear();
        sceneAssets.dispose();
      };
      const track = (entity: EntityHandle) => {
        entities.add(entity); return entity;
      };
      const terrainMaterial = own(assets.create(Materials.standard({
        baseColor: [1, 1, 1, 1], metallic: 0, roughness: 0.94,
      })).unwrap());
      animalView = new WildAnimalView(world, animalModels, terrainMaterial);
      const models = new ColonyModels(assets, sceneAssets, config, terrainMaterial);
      const ghost = (rgba: [number, number, number, number]) => own(assets.create(Materials.unlit(rgba, {
        renderState: {
          cullMode: 'none', depthWriteEnabled: false,
          blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } },
        }, queue: RenderQueue.Transparent,
      })).unwrap());
      const buildMaterial = ghost([0.25, 0.95, 0.52, 0.32]);
      const removeMaterial = ghost([1, 0.24, 0.2, 0.32]);
      const cursorMesh = own(assets.create(createBoxGeometry(1.015, 1.015, 1.015).unwrap()).unwrap());
      const cursor = track(world.spawn(
        { component: Name, data: { value: '建造预览' } },
        { component: Transform, data: { pos: [0, -100, 0] } },
        { component: MeshFilter, data: { assetHandle: cursorMesh } },
        { component: MeshRenderer, data: { materials: [buildMaterial] } },
        { component: ShadowParticipation, data: { cast: false, receive: false } },
      ).unwrap());
      const cameraStyle={antialias:ANTIALIAS_FXAA,tonemap:TONEMAP_ACES_FILMIC,exposure:1,
        clearColor:[.55,.73,.76,1] as [number,number,number,number]};
      const camera = track(world.spawn(
        { component: Name, data: { value: '家园相机' } },
        { component: Transform, data: {} },
        { component: Camera, data: { ...perspective({ fov: CAMERA_FOV, aspect: 16 / 9, near: 0.1, far: 1200 }),
          ...cameraStyle } },
      ).unwrap());
      setActiveCamera(world, camera);
      let shadowDistance = NEAR_SUN_SHADOW_DISTANCE;
      let shadowRevision = 0;
      let sunShadows: 'auto' | 'near' | 'off' = 'auto';
      let lighting = worldLighting(colonyState.hour);
      const sunEntity = track(world.spawn({ component: Name, data: { value: '日月主光' } }, { component: DirectionalLight, data: {
        direction: lighting.sunDirection, color: lighting.sunColor, intensity: lighting.sunIntensity,
        castShadow: true, cascadeCount: 2, mapSize: 1536, shadowDistance, shadowRadius: 1.65,
        shadowIntensity: lighting.shadowIntensity,
      } }).unwrap());
      const skyGuid = config.environment ?? guidText(assetGuid(PACKAGE_IDS.environment, 'environment/daylight'));
      const [sky, , plants, animals] = await Promise.all([
        sceneAssets.preload(skyGuid, 'equirect'),
        models.prepareOpening(colonyState),
        Promise.all(WILD_PLANT_KINDS.map(kind => sceneAssets.preload(config.wildPlants[kind], 'mesh'))),
        Promise.all(WILD_ANIMAL_KINDS.map(kind => sceneAssets.preload(config.wildAnimals[kind], 'mesh'))),
        cropCards.prepareOpening(colonyState.crops),
      ]);
      WILD_PLANT_KINDS.forEach((kind, i) => plantModels.set(kind, plants[i]!));
      WILD_ANIMAL_KINDS.forEach((kind, i) => animalModels.set(kind, animals[i]!));
      colonyView = new ColonyView(world, assets, () => voxels, models, cropCards, pcgView.windowedWalls, terrainMaterial);
      const ambientEntity = track(world.spawn({ component: Name, data: { value: '柔和天光' } }, { component: Skylight, data: {
        equirect: sky, color: lighting.skyColor, intensity: lighting.skyIntensity,
      } }).unwrap());
      let skyBlend = skyNightBlend(colonyState.hour);
      let skyCenter: Point = [0,0,0];
      const dome = createSkyDome(skyBlend);
      const domeMesh = own(assets.create(dome.mesh).unwrap());
      const domeMaterial = own(assets.create(Materials.unlit([1,1,1,1], {
        queue: RenderQueue.Background, renderState: { cullMode:'front', depthWriteEnabled:false },
      })).unwrap());
      const backdrop = track(world.spawn(
        { component: Name, data: { value:'昼夜天空' } },
        { component: Transform, data: { scale:[850,850,850] } },
        { component: MeshFilter, data: { assetHandle:domeMesh } },
        { component: MeshRenderer, data: { materials:[domeMaterial] } },
        { component: ShadowParticipation, data: { cast:false, receive:false } },
      ).unwrap());
      host.setPointerLockAllowed?.(false);

      const updateHabitat = (land: Pick<ReturnType<typeof colony.renderState>,'zones'|'buildings'|'crops'>) => {
        const plantLand = { ...land, roomFloorCells: colony.roomFloor.cells };
        plantView.update(voxels, plantLand, landFootprintKey(voxels.width, plantLand));
        animalView.animate(colony, true);
      };
      const updateChunks = () => {
        for (const chunk of voxels.consumeDirtyChunks()) {
          const key = `${chunk.x},${chunk.y},${chunk.z}`;
          const previous = chunks.get(key), mesh = buildChunkMesh(voxels, chunk);
          if (!mesh) {
            if (previous) { world.despawn(previous.entity).unwrap(); entities.delete(previous.entity); release(previous.handle); chunks.delete(key); }
          } else if (previous) {
            assets.replace(previous.handle, mesh).unwrap();
          } else {
            const handle = own(assets.create(mesh).unwrap());
            const entity = track(world.spawn(
              { component: Name, data: { value: `体素区块 ${key}` } },
              { component: Transform, data: {} },
              { component: MeshFilter, data: { assetHandle: handle } },
              { component: MeshRenderer, data: { materials: [terrainMaterial] } },
            ).unwrap());
            chunks.set(key, { entity, handle });
          }
        }
        pcgView.update(voxels, colony.renderState().buildings);
        treeView.update(voxels, selectedTreeId, colonyState.jobs);
        updateHabitat(colony.renderState());
      };
      const firstChestPosition = (): Point | null => {
        const chest = colonyState.buildings.find(b => b.storage);
        return chest ? [chest.x, chest.y, chest.z] : null;
      };
      let animalGrab: AnimalPick | undefined;
      let animalCursor: 'grab' | 'grabbing' | null = null;
      let animalPointerOutside = false;
      let releaseLanding: Point | null = null;
      const setAnimalCursor = (cursor: typeof animalCursor) => {
        if (animalCursor === cursor) return;
        animalCursor = cursor;
        port?.postMessage({ type: 'voxel:animal-cursor', cursor });
      };
      let pastureTargets: ReturnType<ColonySimulation['pastureDropTargets']> = [];
      let pastureTargetSnapshot: ColonySnapshot | undefined;
      let pastureLabels: PastureCapacityLabel[] = [], pastureLabelKey = '';
      const stopAnimalGrab = (message = '已取消抓取', placed = false) => {
        setAnimalCursor(null);
        if (!animalGrab) return;
        animalGrab = undefined;
        animalView.release(colony, world.getResource(Time).elapsed, placed);
        pastureGrabView.clear();
        releaseLanding = null;
        pastureTargetSnapshot = undefined; pastureTargets = []; pastureLabels = []; pastureLabelKey = '';
        port?.postMessage({ type: 'voxel:pasture-capacity', labels: null });
        waitForLeftRelease = true;
        status = message; refreshState = true;
      };
      let tutorial:Tutorial|null = newTutorial();
      let marker:Point|undefined, markerKey='';
      const tutorialMarker = ():Point|undefined => {
        const step=tutorial?.step;
        if (step!==4 && step!==10 && step!==11) return;
        const x=Math.floor(target[0]), z=Math.floor(target[2]);
        const nearest=(points:readonly {x:number;y:number;z:number}[])=>{
          let best=Infinity, pos:Point|undefined;
          for (const p of points) {
            const d=(p.x-x)**2+(p.z-z)**2;
            if(d<best){best=d;pos=[p.x,p.y,p.z];}
          }
          return pos;
        };
        if(step===10) return nearest(animalView.readPoses().filter(a=>a.state==='wild'));
        const key=[step,Math.floor(x/6),Math.floor(z/6),voxels.revision,tutorial?.trees.length,colonyState.buildings.length].join('/');
        if(key===markerKey) return marker;
        markerKey=key;
        if(step===4){
          const tree=nearest(voxels.getTrees().filter(p=>!tutorial?.trees.includes(p.id)));
          return marker=tree && [tree[0]+.5,tree[1]+2,tree[2]+.5];
        }
        const station=colonyState.buildings.find(b=>b.kind==='extractionStation' && b.mining?.remaining);
        if(station) return marker=[station.x+.5,station.y+1,station.z+.5];
        marker=undefined;
        for(let r=0;r<=40;r++) for(let i=-r;i<=r;i++) for(const [a,b] of [[x+i,z-r],[x+i,z+r],[x-r,z+i],[x+r,z+i]] as const){
          if(a>=0&&b>=0&&a<voxels.width&&b<voxels.depth&&colony.depositAt(a,b)?.remaining)
            return marker=[a+.5,voxels.terrainHeight(a,b),b+.5];
        }
        return marker;
      };
      const readHud = () => ({
        tutorial, tutorialMarker:tutorialMarker(),
        seed: voxels.seed, platformPaused, selected, mode, tool, crop, colony: colonyState,
        edits: voxels.editCount, revision: voxels.revision, manualCropEdits, mapToolReturn,
        undo: tool.startsWith('sandbox:') && voxels.canUndo, redo: tool.startsWith('sandbox:') && voxels.canRedo, hoverCell: hoverCell ? [...hoverCell] : null,
        depositHint: tool==='build:extractionStation' && hoverCell ? colony.depositHint(hoverCell[0],hoverCell[2]) : undefined,
        status: demolitionHint ?? status, buildRotation, selectedBuildingId, selectedTreeId, contextPoint,
        trees: selectedTreeId ? [voxels.getTree(selectedTreeId)].filter(Boolean) : [], previewConnection,
        camera: { target: [...target], eye: [...eye], distance, yaw:overhead()?0:yaw, pitch:overhead()?Math.PI/2:pitch, overhead:overhead(), sunShadows,
          shadowDistance: sunShadows === 'off' ? 0 : shadowDistance, mode: viewMode, followId },
        player: followId ? { id:followId, name:colony.controlledColonist?.name, x: player.x, y: player.y, z: player.z, grounded: player.grounded, moving: player.moving, facing: player.facing,
          bag: colonyState.playerBag,
          bagSelected: colonyState.bagSelected,
          constructionId: colony.playerConstructionId,
          demolitionHint,
          destructionProgress,
          vitals: { ...vitals, health: colony.controlledColonist?.health??0, gold: Math.floor((colonyState.resources as Record<string, number>).silver ?? 0) },
          // 靠近提示用：贴着箱子还是贴着人
          nearHint: viewMode !== 'character' ? null
            : nearChest() ? 'chest'
            : nearColonist() ? 'follower' : null } : null,
        worldSize: [voxels.width, voxels.height, voxels.depth],
        terrain: { target: terrainTarget, size: terrainSize, shape: terrainShape, sample: terrainSample, preview: { ...terrainPreview }, minHeight: 1, maxHeight: voxels.height - 2 }, buildHeight,
        finaleFade:screenBlend,
      });
      const read = () => {
        const hud = readHud(), blocks = voxels.count();
        return { ...hud, generatorVersion: voxels.generatorVersion, blocks, nonAirCount: blocks,
          minerals: { steelOre: { cells: voxels.count(BLOCK.SteelOre) }, stoneDeposit:{cells:voxels.count(BLOCK.StoneDeposit)} },
          editCount: voxels.editCount, planningGridVisible,
          planningGridMotion: { entries: planningGridEntries, wave: planningGridEntrance?.read() ?? null },
          planningGridSubmission: { count: planningSubmissionCount, waves: planningSubmissions.map(({kind, wave}) => ({kind, ...wave.read()})) },
          zonePreview: zonePreview && {end:zoneDrag?.gesture.end,cells:zonePreview.cells,invalid:zonePreview.invalid,anchorHeight:zonePreview.anchorHeight},
          lastEdit, hoverBuildingId, hoverBuildingPart: hoverBuildingPart ? {...hoverBuildingPart} : null,
          hoverTreeId, hoverTreePart, trees: voxels.getTrees(), treeModel: treeView.read(),
          wildPlants: plantView.read(), wildAnimals: animalView.read(), animalPoses: animalView.readPoses(), clouds: colonyView.readClouds(),
          animalGrab: animalGrab ? { id: animalGrab.id, labels: pastureLabels, releaseLanding } : null,
          characters: colonyView.readCharacters(followId), placementPreview: colonyView.readPlacementPreview(),
          facilityModels: colonyView.readFacilityModels(), cropModels: cropCards.read(), roomFloor: colonyView.roomFloor.read(),
          lighting: { ...lighting, skyNightBlend: skyBlend },
          player: hud.player && { ...hud.player, embedded: blocked(player.x, player.z, player.y), chest: firstChestPosition(),
            nearChest: viewMode === 'character' ? nearChest()?.id ?? null : null,
            nearColonist: viewMode === 'character' ? nearColonist()?.id ?? null : null },
          chunks: chunks.size, dimensions: hud.worldSize, pcg: pcgView.read(),
        };
      };
      const publish = () => {
        if(tutorial) tutorialWorld(tutorial,colonyState);
        port?.postMessage({ type: 'voxel:state', ...readHud() });
        refreshState = false;
        motionHudDirty = false;
        nextMotionPublish = world.getResource(Time).elapsed + HUD_MOTION_INTERVAL;
      };
      const publishIfNeeded = (elapsed: number) => {
        if (refreshState || motionHudDirty && elapsed >= nextMotionPublish) publish();
      };
      const pickVisibleMerchant = (playerPosition: Point | null, origin: Point, direction: Point, limit: number) => {
        const actors = townMerchants(colonyState).map(({npcId}) => ({npcId,
          position: colonyView.merchantPosition(npcId) ?? colony.merchantPosition(npcId),
        }));
        const id = pickMerchant(actors, playerPosition, origin, direction, limit);
        return id && (!playerPosition || inConversationRange(playerPosition, colony.merchantPosition(id))) ? id : null;
      };
      const changed = (message: string) => { status = message; updateChunks(); refreshState = true; };
      const editHistory = (redo:boolean) => {
        const allow = (edits: readonly {x:number;y:number;z:number}[]) => {
          const valid=edits.every(e=>!buildingProtectingVoxel(colonyState.buildings,e.x,e.y,e.z) && !treeProtectingVoxel(voxels,e.x,e.y,e.z));
          if(!valid){status='此操作会改变设施占用格或地基，请先整体拆除设施';refreshState=true;}
          return valid;
        };
        const allowTrees = (trees: readonly TreeInstance[]) => {
          const occupied = trees.some(tree => treeParts(tree).some(part =>
            colonyState.buildings.some(b => overlaps(part.min, part.max, [b.x,b.y,b.z], [b.x+b.w,b.y+b.h,b.z+b.d])) ||
            followId!==null && overlaps(part.min, part.max, [player.x-PLAYER_HALF,player.y,player.z-PLAYER_HALF], [player.x+PLAYER_HALF,player.y+PLAYER_HEIGHT,player.z+PLAYER_HALF]) ||
            colonyState.colonists.some(p=>overlaps(part.min,part.max,[p.position[0]-.28,p.position[1],p.position[2]-.28],[p.position[0]+.28,p.position[1]+1.8,p.position[2]+.28]))));
          if(occupied){status='树木原位置已被设施或人物占用，暂时无法恢复';refreshState=true;}
          return !occupied;
        };
        if(redo?voxels.redo(allow,allowTrees):voxels.undo(allow,allowTrees))changed(redo?'已重做上一步':'已撤销上一步');
      };
      const home = () => {
        resetCameraMotion(); focusTarget = null;
        // 玩家视角回位 = 站回自己背后；俯视视角才是回地图中心
        if (viewMode === 'character') {
          yaw = player.facing + Math.PI; pitch = 0.36; distance = 12;
          target = [player.x, player.y + 1.1, player.z];
          refreshState = true;
          return;
        }
        const pawn = colonyState.colonists[0];
        target = pawn ? [pawn.position[0] + 1, Math.max(1, pawn.position[1] - 1), pawn.position[2] + 1] : [voxels.width / 2, 5, voxels.depth / 2];
        yaw = Math.PI / 4; pitch = 0.82; distance = 47; refreshState = true;
      };
      const execute = (command: ColonyCommand) => {
        const result = colony.command(command); status = result.message; colonyState = colony.snapshot(); refreshState = true;
        if(result.ok && tutorial) tutorialOrder(tutorial,command,colonyState);
        // 音效：命令成功/失败按动作分支，失败统一走 error 音
        if (!result.ok) playThrottled('ui_error', 600, { volume: 0.45 });
        else if (command.action === 'build' || command.action === 'place-chest') playSound('ui_build_place', { volume: 0.55 });
        else if (command.action === 'toggleDoor') {
          const door = colonyState.buildings.find(b => b.id === command.id);
          playSound(door?.doorOpen ? 'sfx_door_open' : 'sfx_door_close', { volume: 0.5 });
        }
        else if (command.action === 'guide-trade') playSound('ui_shop_buy', { volume: 0.5 });
        else if (command.action === 'designate' && command.kind === 'harvest') playThrottled('sfx_harvest_crop', 250, { volume: 0.5 });
        else if (command.action === 'clear') playSound('sfx_demolish', { volume: 0.45 });
        if (result.ok && (command.action === 'herdAnimal' || command.action === 'cancel')) animalView.animate(colony, true);
        if (result.ok && (command.action === 'build' || command.action === 'place-chest' ||
          command.action === 'designate' && command.kind === 'pasture')) animalView.animate(colony, true, world.getResource(Time).elapsed);
        if (selectedBuildingId && !colonyState.buildings.some(b=>b.id===selectedBuildingId)) selectedBuildingId = null;
        if (command.action === 'select') { selectedBuildingId = null; selectedTreeId = null; contextPoint = null; }
        hoverKey = '';
        return result;
      };
      const planningWave = (elapsed: number, aspect: number, topDown: boolean) => {
        const [cx, , cz] = target, halfHeight = distance * TAN_HALF_FOV;
        const project = topDown
          ? (x: number, _y: number, z: number): [number, number] => [
            .5 + (x - cx) / (2 * halfHeight * aspect),
            .5 + (z - cz) / (2 * halfHeight),
          ]
          : mapProjection(eye, target, aspect, TAN_HALF_FOV).project;
        return new PlanningGridEntrance(elapsed, aspect, project);
      };
      const runPlanTool = (command: ColonyCommand) => {
        const result = execute(command);
        if (result.ok && mapToolMenu === 'plan') finishMapTool();
        return result;
      };
      const commitPlanning = (kind: PlanningKind, command: ColonyCommand) => {
        const before = colony.snapshot();
        const topDown = overhead();
        const result = runPlanTool(command);
        if (!result.ok || !result.id) return;
        const cells = submittedPlanningCells(kind, result.id, before, colonyState, voxels.width);
        if (!cells.length) return;
        const size = host.drawingBufferSize?.();
        const aspect = size && size.height ? size.width / size.height : 16 / 9;
        pendingPlanningSubmission = {
          kind, cells: new Set(cells),
          wave: planningWave(world.getResource(Time).elapsed, aspect, topDown),
        };
      };
      const rotateBuild = () => {
        if (!tool.startsWith('build:')) return;
        buildRotation = (buildRotation + 1) % 4; hoverKey = ''; previewKey = '';
        status = `朝向 ${['北','东','南','西'][buildRotation]} · 点击放置，R 继续旋转`; refreshState = true;
      };
      const toggleView = (leftDown: boolean) => {
        stopAnimalGrab();
        if (viewMode==='god') {
          const resident=tool==='inspect' ? colony.possessColonist(colonyState.selectedColonistId) : null;
          if(!resident){status='右键村民，再按 R 附身';}
          else {
            resetCameraMotion();
            godReturn={target:[...target],yaw,pitch,distance};
            viewMode='character';followId=resident.id;
            [player.x,player.y,player.z]=resident.position;
            player.y=pcgView.walkHeight(player.x,player.z,player.y);
            player.facing=resident.facing;player.vy=0;player.grounded=true;player.moving=false;
            vitals.stamina=resident.stamina;
            yaw=player.facing+Math.PI; pitch=.36; distance=12;
            target=[player.x,player.y+1.1,player.z];
            status='已附身'+resident.name+' · 再按 R 返回俯视';
            selectedBuildingId=null;selectedTreeId=null;hoverKey='';
            waitForLeftRelease=leftDown;
            colonyState=colony.snapshot();
          }
        } else {
          resetCameraMotion();
          const ground=groundUnder(player.x,player.z,player.y+.01,Infinity);
          colony.updateControlledPose([player.x,ground>=1?ground:player.y,player.z],player.facing,vitals.stamina);
          colony.releaseControl();
          viewMode='god';followId=null;
          target=[...godReturn.target];yaw=godReturn.yaw;pitch=godReturn.pitch;distance=godReturn.distance;
          status='已返回俯视 · 右键村民打开操作';
          demolitionHint=null;destructionProgress=null;hoverKey='';
          colonyState=colony.snapshot();
        }
        simViewElapsed = SCENE_REFRESH_INTERVAL;
        refreshState = true;
      };
      const cancelStroke = () => { clearZoneDrag(); stroke = null; terrainView.clearPreview(); previewKey = ''; terrainPreview = { cells: 0, cut: 0, fill: 0 }; };
      const finishMapTool = () => {
        mapToolMenu = null;
        tool = 'inspect';
        mapToolReturn++;
        terrainSample = false;
        cancelStroke();
        hoverKey = '';
        world.set(cursor, Transform, { pos: [0, -100, 0] }).unwrap();
        refreshState = true;
      };
      const cancelMapTool = () => {
        status = mapToolMenu === 'residents' ? '已取消安排入住' : mapToolMenu === 'build' ? '已取消摆放' : '已退出当前规划工具';
        finishMapTool();
      };
      const finishStroke = () => {
        if (!stroke) return;
        const pending = stroke; cancelStroke();
        if (pending.cells.size) commitPlanning('level', { action: 'level', target: pending.target, anchorHeight: pending.anchorHeight, cells: [...pending.cells.values()] });
      };
      const putBrush = (cells: Map<number, [number, number]>, x: number, z: number, size: number) => {
        const half = Math.floor(size / 2);
        for (let zz = Math.max(0, z - half); zz < Math.min(voxels.depth, z - half + size); zz++)
          for (let xx = Math.max(0, x - half); xx < Math.min(voxels.width, x - half + size); xx++) cells.set(xx + zz * voxels.width, [xx, zz]);
      };
      const extendStroke = (x: number, z: number) => {
        if (!stroke) return;
        if (stroke.cells.size && stroke.last[0] === x && stroke.last[1] === z) return;
        if (stroke.shape === 'rectangle') {
          stroke.cells.clear();
          for (let zz = Math.min(z, stroke.start[1]); zz <= Math.max(z, stroke.start[1]); zz++)
            for (let xx = Math.min(x, stroke.start[0]); xx <= Math.max(x, stroke.start[0]); xx++) stroke.cells.set(xx + zz * voxels.width, [xx, zz]);
        } else {
          const [sx, sz] = stroke.last, n = Math.max(1, Math.abs(x - sx), Math.abs(z - sz));
          for (let i = 0; i <= n; i++) putBrush(stroke.cells, Math.round(sx + (x - sx) * i / n), Math.round(sz + (z - sz) * i / n), stroke.size);
        }
        stroke.last = [x, z];
      };
      const settlePlanningGrid = () => {
        planningGridEntrance?.advance(Infinity, [0, 0, 0]);
        planningGridEntrance = undefined;
        for (const {wave} of planningSubmissions) wave.advance(Infinity, [0, 0, 0]);
        planningSubmissions = [];
        pendingPlanningSubmission = undefined;
        terrainView.flushPlanningTiles();
      };
      const resetPlanningGrid = () => {
        settlePlanningGrid();
        terrainView.clear();
        if (planningGridVisible) terrainView.update(colonyState.terrainPlans);
      };
      const loadSave = (text: string) => {
        stopAnimalGrab();
        const parsed = JSON.parse(text);
        const nextWorld = VoxelWorld.deserialize(parsed?.version === 2 ? parsed.voxel : text);
        const nextColony = new ColonySimulation(nextWorld);
        if (parsed?.version === 2) nextColony.load(parsed.colony);
        closeMerchantConversation();
        tutorial=restoreTutorial(parsed?.tutorial); markerKey='';
        voxels = nextWorld; colony = nextColony; colonyState = colony.snapshot();
        resetCharacterInterpolation = true; simViewElapsed = SCENE_REFRESH_INTERVAL;
        connectPlayerOccupancy(); selectedBuildingId = null; hoverBuildingId = null; hoverBuildingPart = null; buildRotation = 0;
        selectedTreeId = null; contextPoint = null; hoverTreeId = null; hoverTreePart = null;
        colony.setCrowdObstacleSampler(blocked);
        colony.setWalkSurfaceSampler((x,z,fallback)=>pcgView.walkHeight(x,z,fallback));
        resetPlanningGrid(); pcgView.clear();
        cancelStroke(); terrainTarget = clamp(terrainTarget, 1, voxels.height - 2); buildHeight = null; viewMode = 'god'; followId = null;
        for (const entry of chunks.values()) { world.despawn(entry.entity).unwrap(); entities.delete(entry.entity); release(entry.handle); }
        chunks.clear();
        lastTerrainRevision = -1; lastEdit = null; tool = 'inspect'; mapToolMenu = null; crop = DEFAULT_CROP; home(); changed('已恢复地图、居民、任务和生产进度');
        godReturn = { target: [...target], yaw, pitch, distance };
        port?.postMessage({ type: 'voxel:loaded', data: JSON.stringify({ version: 2, tutorial, voxel: voxels.serialize(), colony: colony.serialize() }) });
      };
      receive = (event: MessageEvent) => {
        const c = event.data;
        if (stopped || c?.type !== 'voxel:command') return;
        if (c.action === 'platform-pause') {
          platformPaused = c.value === true;
          if (platformPaused) { stopAnimalGrab(); zoneDrag = null; }
          waitForLeftRelease = true;
          publish();
          return;
        }
        if (platformPaused && !['opening','sync','load','save','setting'].includes(c.action)) return;
        if(c.action==='tutorial'){
          tutorial=tutorialAction(tutorial,c.value,c.step);
          markerKey=''; publish(); return;
        }
        if (c.action === 'cancel-animal-grab') { stopAnimalGrab(); return; }
        if (c.action === 'animal-pointer') {
          animalPointerOutside = c.inside !== true;
          if (animalPointerOutside) stopAnimalGrab();
          return;
        }
        if (c.action === 'opening') {
          opening = c.value === true;
          if (opening) stopAnimalGrab();
          if (!opening) { uiHover = false; waitForLeftRelease = true; }
          return;
        }
        if (colony.finale && !['save','load','reset','hover'].includes(c.action)) return;
        try {
          if (c.action==='zone-abort') { clearZoneDrag(); return; }
          if (c.action==='zone-preview' || c.action==='zone-submit') {
            if (overhead()) {
              const anchorHeight=zoneDrag?.sequence===c.sequence?zoneDrag?.anchorHeight:undefined;
              zoneDrag={sequence:c.sequence,gesture:c.gesture,submit:c.action==='zone-submit',anchorHeight};
            }
            return;
          }
          if (c.action === 'select' && PALETTE.includes(c.block)) { selected = c.block; mode = 'build'; tool = 'sandbox:build'; execute({action:'speed',value:0}); status = `沙盒 · 已选择 ${BLOCKS[selected]!.name}`; }
          if (c.action === 'mode' && (c.value === 'build' || c.value === 'remove')) { mode = c.value; tool = `sandbox:${mode}`; execute({action:'speed',value:0}); }
          if (c.action === 'tool' && typeof c.value === 'string') {
            if (c.value !== 'inspect') stopAnimalGrab();
            cancelStroke(); terrainSample = false;
            tool = c.value==='mine'?'inspect':c.value; hoverKey = '';
            mapToolMenu = housingToolResident(tool) ? 'residents' : c.menu === 'plan' ? 'plan'
              : c.menu === 'build' && (tool.startsWith('build:') || tool === 'place-chest') ? 'build' : null;
            if(tool.startsWith('sandbox:')) {mode = tool.endsWith('remove')?'remove':'build';execute({action:'speed',value:0});status='沙盒编辑 · 已暂停居民模拟，材料无限';}
            else status = tool==='inspect'?'右键村民、设施或树木打开操作':tool==='place-chest'?'点击空地放置木箱':tool.startsWith('build:')?'安放建筑蓝图 · R 旋转 · 先整平地基，再施工':tool==='clear'?'点击蓝图取消，点击建筑安排拆除，点击农田收回这一格':tool==='chop'?'俯视框选树木，或点击树冠安排单棵砍伐':tool==='slaughter'?'点击牧场里已安顿的动物，居民会过去屠宰换生肉':tool==='interact'?'点击门的任一部分开关门':tool==='level'?'等高整地 · 拖动规划，松开下达蓝图 · Shift 点击取样':tool.startsWith('zone:')?'左键拖框规划，松开提交 · 单击一格 · Esc 或右键取消':'点击地面下达工作订单';
          }
          if (c.action === 'cancel-map-tool' && mapToolMenu) cancelMapTool();
          if (c.action === 'tool' && housingToolResident(tool)) status = colonyState.specialistMarket.availableRooms.length
            ? '绿色地格可入住 · 左键插旗，右键或 Esc 取消' : '当前没有合格空房。住房须有围墙、床和餐桌，门内外须畅通';
          if (c.action === 'planning-panel') {
            planningPanelOpen = c.open === true;
            planningPanelClosing = !planningPanelOpen;
          }
          if (c.action === 'rotateBuild') rotateBuild();
          if (c.action === 'clearSelection') execute({action:'select'});
          if (c.action === 'terrain-settings') {
            if (c.target !== undefined && (!Number.isInteger(c.target) || c.target < 1 || c.target > voxels.height - 2)) throw new Error(`目标高度为 1–${voxels.height - 2}`);
            if (c.size !== undefined && (!Number.isInteger(c.size) || c.size < 1 || c.size > 25)) throw new Error('笔刷宽度为 1–25 格；大范围可用框选');
            if (c.shape !== undefined && !['brush', 'rectangle'].includes(c.shape)) throw new Error('未知笔刷形状');
            if (c.target !== undefined) terrainTarget = c.target;
            if (c.size !== undefined) terrainSize = c.size;
            if (c.shape !== undefined) terrainShape = c.shape;
            previewKey = ''; hoverKey = '';
          }
          if (c.action === 'terrain-sample') { cancelStroke(); tool = 'level'; terrainSample = true; status = '点击地面取样标高，不产生整地蓝图'; }
          if (c.action === 'build-height') {
            if (c.value !== null && (!Number.isInteger(c.value) || c.value < 1 || c.value > voxels.height - 2)) throw new Error(`地基标高为 1–${voxels.height - 2}`);
            buildHeight = c.value; hoverKey = ''; previewKey = '';
          }
          if (c.action === 'colony' && c.command && typeof c.command === 'object') {
            const personal = c.command.action === 'guide-trade' || c.command.action === 'assign-merchant-room';
            const merchantId: MerchantId = c.command.merchantId ?? 'guide';
            const result = personal && (conversation?.id !== merchantId || !canContinueConversation())
              ? {ok:false,message:viewMode==='god'?'请右键这位商人':'请走近并右键这位商人'} : execute(c.command);
            if (personal) {
              publish();
              port?.postMessage({type:'voxel:guide-receipt',merchantId, ...result});
            }
          }
          const chosenCrop: unknown = c.value;
          if (c.action === 'crop' && isCropKind(chosenCrop)) {
            const { name, requires } = CROP_DEFS[chosenCrop];
            if (requires && !colonyState.research.completed.includes(requires)) status = `${name}需要先完成${RESEARCH_DEFS[requires]!.name}研究`;
            else { crop = chosenCrop; status = `新农田将种植${name}`; }
          }
          if (c.action === 'focus' && typeof c.id === 'string') {const pawn=colonyState.colonists.find(p=>p.id===c.id);if(pawn){target=[...pawn.position];target[1]-=1;}}
          if (c.action === 'hover') uiHover = c.value === true;
          if (c.action === 'inventory' || c.action === 'request-delivery') {
            const result = c.action === 'request-delivery' ? colony.requestDelivery(c.resource, c.amount)
              : colony.transferInventory(c.from, c.to, c.resource, c.amount);
            if (result.message) {
              status = result.message;
              port?.postMessage({ type: 'voxel:inventory-status', message: status });
            }
            if (result.ok) colonyState = colony.snapshot();
            refreshState = true;
          }
          if (c.action === 'bagSelect') {
            colony.selectBagSlot(c.index);
            colonyState = colony.snapshot();
            refreshState = true;
          }

          if (c.action === 'toggle-view') toggleView(true);
          if (c.action === 'focus-merchant') {
            const merchant = townMerchants(colonyState).find(m => m.npcId === c.id);
            if (viewMode === 'god' && merchant) {
              focusTarget = colony.merchantPosition(merchant.npcId);
              const name = merchant.npcId === 'guide' ? '向导' : SPECIALISTS[merchant.npcId].name;
              status = `已定位${name} · 右键${merchant.status === 'housed' ? '交易' : '安排住所'}`;
            } else status = viewMode !== 'god' ? '切回上帝视角后可定位商人' : '商人尚未到镇';
            refreshState = true;
          }
          if (c.action === 'focus-chest' || c.action === 'focus-shelf' || c.action === 'focus-pile') {
            const site = c.action === 'focus-pile' ? colonyState.items.find(item => item.resource === c.resource && item.amount > 0 && (!c.sharedOnly || !item.playerOnly))
              : colonyState.buildings.find(b=>b.id===c.id && b.complete && b.kind===(c.action==='focus-shelf' ? 'shelf' : 'chest'));
            if (site && viewMode === 'god') {
              focusTarget = [site.x + 0.5, target[1], site.z + 0.5]; status = c.action === 'focus-pile' ? '镜头已对准地面物资' : c.action==='focus-shelf' ? '镜头已对准货架' : '镜头已对准木箱';
            } else status = '在上帝视角定位现存物资';
            refreshState = true;
          }
          if (c.action === 'focus') {
            const site = resourceProducer(colonyState.buildings, String(c.resource || ''));
            if (site) { focusTarget = [site.x + 0.5, site.y + 1, site.z + 0.5]; status = '镜头已对准产出地'; }
            else status = '没有产出它的建筑，只能去地图上采集';
            refreshState = true;
          }
          if (c.action === 'setting') {
            if (c.key === 'sunShadows' && (c.value === 'auto' || c.value === 'near' || c.value === 'off') && c.value !== sunShadows) {
              sunShadows = c.value;
              world.set(sunEntity, DirectionalLight, { castShadow: sunShadows !== 'off', shadowRevision: ++shadowRevision }).unwrap();
            }
            if (c.key === 'invertPanX') invertPanX = c.value === true;
            if (c.key === 'invertPanY') invertPanY = c.value === true;
            if (c.key === 'panSensitivity') panSensitivity = Number(c.value) || 0.009;
            refreshState = true;
          }
          if (c.action === 'undo' && tool.startsWith('sandbox:')) editHistory(false);
          if (c.action === 'redo' && tool.startsWith('sandbox:')) editHistory(true);
          if (c.action === 'reseed' && typeof c.seed === 'string' && c.seed.trim()) {
            stopAnimalGrab();
            cancelStroke(); buildHeight = null;
            tutorial=newTutorial(); markerKey='';
            voxels = new VoxelWorld(c.seed.trim().slice(0, 80)); colony = new ColonySimulation(voxels); colonyState = colony.snapshot();
            resetCharacterInterpolation = true; simViewElapsed = SCENE_REFRESH_INTERVAL;
            closeMerchantConversation();
            connectPlayerOccupancy(); selectedBuildingId = null; hoverBuildingId = null; hoverBuildingPart = null; buildRotation = 0;
            selectedTreeId = null; contextPoint = null; hoverTreeId = null; hoverTreePart = null;
            colony.setCrowdObstacleSampler(blocked);
            colony.setWalkSurfaceSampler((x,z,fallback)=>pcgView.walkHeight(x,z,fallback));
            resetPlanningGrid(); pcgView.clear();
            viewMode = 'god'; followId = null; terrainTarget = clamp(terrainTarget, 1, voxels.height - 2);
            for (const entry of chunks.values()) { world.despawn(entry.entity).unwrap(); entities.delete(entry.entity); release(entry.handle); } chunks.clear();
            lastEdit = null; lastTerrainRevision = -1; tool = 'inspect'; mapToolMenu = null; crop = DEFAULT_CROP; home(); changed('新的和平殖民地已生成');
            godReturn = { target: [...target], yaw, pitch, distance };
          }
          if (c.action === 'save') {
            if(followId)colony.updateControlledPose([player.x,player.y,player.z],player.facing,vitals.stamina);
            pcgView.update(voxels, colony.renderState().buildings);
            port?.postMessage({ type: 'voxel:save', data: JSON.stringify({version:2,tutorial,voxel:voxels.serialize(),colony:colony.serialize()}) });
          }
          if (c.action === 'load' && typeof c.data === 'string') loadSave(c.data);
          if (c.action === 'home') home();
          if (c.action === 'status' && typeof c.value === 'string') status = c.value.slice(0, 120);
          refreshState = true;
        } catch (error) {
          if (c.action === 'load') port?.postMessage({ type: 'voxel:load-failed' });
          status = error instanceof Error ? error.message : '操作失败'; refreshState = true;
        }
      };
      port?.addEventListener('message', receive); port?.start();
      updateChunks(); colonyView.update(colony.renderState(),0); colonyView.animateCharacters(0,0,null); publish();
      unregister = host.gameProjection?.registerRead({ id: 'voxel.world', title: '和平殖民地',
        description: '程序化地图、居民需求、资源任务、设施农田、研究电力和相机的只读状态。',
        read: () => read() as unknown as GameProjectionValue,
      });
      let firstUpdate = true;
      world.addSystem(Update, {
        name: CAMERA_SYSTEM, before: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn: () => {
          if (!firstUpdate) sceneAssets.update();
          firstUpdate = false;
          if (platformPaused) return;
          const input = world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY);
          const { elapsed, delta } = world.getResource(Time);
          const dt = Math.min(delta, 0.1);
          const constructionId = colony.playerConstructionId;
          if (!opening) colony.tick(dt);
          publishElapsed += dt; simViewElapsed += dt;
          const finale=colony.finale;
          if (finale && !beforeFinale) {
            stopAnimalGrab();
            resetCameraMotion();
            beforeFinale={target:[...target],yaw,pitch,distance,resident:followId};
            followId=null;viewMode='god';cancelStroke();tool='inspect';mapToolMenu=null;focusTarget=null;
            playerDemolish=null;playerExcavation=null;hoverCell=null;
            selectedBuildingId=null;selectedTreeId=null;hoverTreeId=null;
            terrainView.clearPreview();world.set(cursor,Transform,{pos:[0,-100,0]}).unwrap();
            colonyState=colony.snapshot();refreshState=true;
          }
          const size=host.drawingBufferSize?.();
          const aspect=size && size.height ? size.width/size.height : 16/9;
          if (!finale && beforeFinale) {
            const prior=beforeFinale;beforeFinale=null;screenBlend=0;
            target=[...prior.target];yaw=prior.yaw;pitch=prior.pitch;distance=prior.distance;
            const resident=prior.resident && colony.possessColonist(prior.resident);
            if (resident) {
              followId=resident.id;viewMode='character';[player.x,player.y,player.z]=resident.position;
              player.vy=0;player.grounded=true;player.moving=false;player.facing=resident.facing;
            }
            world.set(camera,Camera,{...perspective({fov:CAMERA_FOV,aspect,near:.1,far:1200}),...cameraStyle,bloom:0}).unwrap();
            status='晚会散场，居民已恢复日常安排';colonyState=colony.snapshot();refreshState=true;
          }
          if (constructionId && !colony.playerConstructionId) {
            colonyState = colony.snapshot();
            refreshState = true;
            const building = colonyState.buildings.find(candidate => candidate.id === constructionId && candidate.complete);
            if (building) {
              status = `${BUILDING_DEFS[building.kind].name}已建成`;
              port?.postMessage({ type: 'voxel:inventory-status', message: status });
            }
          }
          const delivery = colony.takeDeliveryMessage();
          if (delivery) {
            status = delivery;
            colonyState = colony.snapshot();
            refreshState = true;
            port?.postMessage({ type: 'voxel:inventory-status', message: delivery });
          }
          // The HUD closes the panel and selects its map tool in separate messages.
          const wantsPlanningGrid = planningPanelOpen || mapToolMenu === 'plan'
            || (planningGridVisible && planningPanelClosing);
          if ((viewMode !== 'god' || finale) && (planningGridEntrance || pendingPlanningSubmission || planningSubmissions.length)) settlePlanningGrid();
          const submission = pendingPlanningSubmission;
          // Let the short release animation finish when leaving the planning tools on the map.
          const showPlanningGrid = viewMode === 'god' && !finale
            && (wantsPlanningGrid || !!submission || planningSubmissions.length > 0);
          planningPanelClosing = false;
          const planningGridChanged = showPlanningGrid !== planningGridVisible;
          if (planningGridChanged && !showPlanningGrid) settlePlanningGrid();
          if (simViewElapsed >= SCENE_REFRESH_INTERVAL || planningGridChanged || submission) {
            simViewElapsed %= SCENE_REFRESH_INTERVAL;
            if (selectedTreeId && !voxels.getTree(selectedTreeId)) { selectedTreeId = null; refreshState = true; }
            if (treeView.update(voxels, selectedTreeId ?? hoverTreeId, colonyState.jobs)) motionHudDirty = true;
            const previewKind=tool.startsWith('build:')?tool.slice(6) as BuildingKind:null;
            const proposal=previewKind&&BUILDING_DEFS[previewKind]&&hoverCell&&!uiHover?{
              id:'placement-preview',kind:previewKind,x:hoverCell[0],y:buildHeight??hoverCell[1],z:hoverCell[2],
              ...buildingDimensions(previewKind,buildRotation),rotation:buildRotation as 0|1|2|3,doorOpen:false,complete:true,progress:0,
            }:null;
            const connection=proposal ? colony.placementConnection(proposal) : undefined;
            if(connection?.rotation!==previewConnection?.rotation || connection?.connections!==previewConnection?.connections) refreshState=true;
            previewConnection=connection;
            const buildPreview=proposal && {...proposal,...previewConnection};
            const renderState = colony.renderState(proposal);
            animalView.animate(colony);
            if (selectedBuildingId && !renderState.buildings.some(b => b.id === selectedBuildingId)) {
              selectedBuildingId = null;
              refreshState = true;
            }
            if (pcgView.update(voxels, renderState.buildings)) refreshState = true;
            // Ground the displayed residents on the same derived steps used by player collision.
            if (planningGridChanged) {
              planningGridVisible = showPlanningGrid;
              refreshState = true;
            }
            if (planningGridChanged || submission?.kind === 'level') terrainView.update(showPlanningGrid ? colonyState.terrainPlans : []);
            colonyView.update({ ...renderState, merchants:townMerchants(colonyState).map(m=>({...m,position:colony.merchantPosition(m.npcId)})), selectedBuildingId, buildPreview, finale, showPlanningGrid, hideClouds:overhead(),
              colonists: renderState.colonists.map(p => ({ ...p,
              position: [p.position[0], pcgView.walkHeight(p.position[0], p.position[2], p.position[1]), p.position[2]] as Point,
            })) }, elapsed);
            if (voxels.revision !== lastTerrainRevision) {
              updateChunks(); lastTerrainRevision = voxels.revision;
              if (followId && player.grounded) player.y = groundUnder(player.x, player.z, Math.max(player.y, voxels.terrainHeight(Math.floor(player.x), Math.floor(player.z))), Infinity);
            }
          }
          const motionInterval = colony.motionInterval;
          const interval = motionInterval || followId ? Math.max(motionInterval, SCENE_REFRESH_INTERVAL) : 0;
          colonyView.animateCharacters(elapsed, resetCharacterInterpolation ? 0 : interval, followId);
          resetCharacterInterpolation = false;
          if (publishElapsed >= 0.4) {
            publishElapsed = 0; colonyState = colony.snapshot(); refreshState = true;
            if (planningGridVisible) terrainView.update(colonyState.terrainPlans);
            updateHabitat(colonyState);
            const next = worldLighting(colonyState.hour);
            if (next.sunIntensity !== lighting.sunIntensity || next.sunDirection.some((v,i) => v !== lighting.sunDirection[i])) {
              world.set(sunEntity,DirectionalLight,{direction:next.sunDirection,intensity:next.sunIntensity,
                color:next.sunColor,shadowIntensity:next.shadowIntensity}).unwrap();
              world.set(ambientEntity,Skylight,{intensity:next.skyIntensity,color:next.skyColor}).unwrap();
              lighting = next;
            }
          }
          // 注意：外层不再用 !uiHover 包住整块。
          // 鼠标停在 HUD 上只该屏蔽「鼠标操作」，键盘走照常——
          // 否则玩家一边按 W 一边把鼠标划过快捷栏，人就会莫名其妙停住。
          if (finale && beforeFinale) {
            const b=colonyState.buildings.find(b=>b.id===finale.buildingId)!;
            const entry=finale.phase==='gathering'?smooth((finale.elapsed-DUSK_SECONDS)/PAN_SECONDS):1;
            const push=finale.phase==='show'?smooth(finale.elapsed/5.5):finale.phase==='departing'?1:0;
            const exit=finale.phase==='departing'?smooth(finale.elapsed/2):0;
            const halfHeight=Math.max(12.6,18.2/aspect)*(1-.11*push);
            const shot:CameraPose={target:[b.x+b.w/2,b.y+1.8,b.z+b.d/2],yaw:Math.atan2(21,30)-b.rotation*Math.PI/2,
              pitch:.69+.025*push,distance:halfHeight/TAN_HALF_FOV};
            blendPose(beforeFinale,shot,entry*(1-exit));
            if(entry===1 && exit===0){
              world.set(camera,Camera,{...orthographic({left:-halfHeight*aspect,right:halfHeight*aspect,top:halfHeight,bottom:-halfHeight,near:.1,far:1200}),...cameraStyle,bloom:1,bloomThreshold:1.3,bloomIntensity:.21}).unwrap();
            }else{
              world.set(camera,Camera,{...perspective({fov:CAMERA_FOV,aspect,near:.1,far:1200}),...cameraStyle,bloom:0}).unwrap();
            }
            screenBlend=finale.phase==='show'?smooth((finale.elapsed-(FINALE_SECONDS-.75))/.75)
              :finale.phase==='departing'?1-smooth(finale.elapsed/1.1):0;
          } else if (input && !opening) {
            const k = input.keyboard;
            const cancelToolWithMouse = mapToolMenu && !uiHover && input.mouse.justPressed(2);
            mapContextClick = false;
            const pointer = input.mouse.position;
            if(input.mouse.justPressed(2)){
              rightDrag = !uiHover && !cancelToolWithMouse && viewMode==='god' && pointer
                ? { x:pointer.x, y:pointer.y, moved:false } : null;
            }
            if(rightDrag && pointer && Math.hypot(pointer.x-rightDrag.x,pointer.y-rightDrag.y)>5) rightDrag.moved=true;
            if(input.mouse.justReleased(2)){
              mapContextClick=!!rightDrag&&!rightDrag.moved&&!uiHover;
              rightDrag=null;
            }
            const dx = Number(k.downCode('KeyD') || k.downCode('ArrowRight')) - Number(k.downCode('KeyA') || k.downCode('ArrowLeft'));
            const dz = Number(k.downCode('KeyS') || k.downCode('ArrowDown')) - Number(k.downCode('KeyW') || k.downCode('ArrowUp'));

            // ---- R 切换视角 ----
            if (k.justPressedCode('KeyR') && tool.startsWith('build:')) rotateBuild();
            else if (k.justPressedCode('KeyR')) toggleView(input.mouse.button(0));

            if (viewMode === 'character') {
              // 角色视角 = 玩家本人。WASD 相对相机朝向移动，空格跳跃。
              const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
              const rgtX = Math.cos(yaw), rgtZ = -Math.sin(yaw);
              // dz 是 S - W，所以 W 对应 -dz
              let mx = rgtX * dx + fwdX * (-dz);
              let mz = rgtZ * dx + fwdZ * (-dz);
              const len = Math.hypot(mx, mz);

              if (len > 1e-4) {
                mx /= len; mz /= len;
                // 平滑转向，帧率无关：t = 1 - exp(-k*dt)，和 Unity 那边同一个公式。
                // 角度要按最短路径插值——直接线性插值会在 ±π 附近绕一大圈。
                const want = Math.atan2(mx, mz);
                const t = 1 - Math.exp(-TURN_SPEED * dt);
                let diff = ((want - player.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
                if (diff < -Math.PI) diff += Math.PI * 2;
                player.facing += diff * t;
                // 分轴推进：先 X 再 Z。
                // 斜着撞墙时 X 被挡、Z 照走，位置会被压到方块表面而不是停在半米外。
                const step = PLAYER_SPEED * dt;
                const x=player.x,z=player.z;
                sweep(0, mx * step);
                sweep(1, mz * step);
                player.moving = Math.hypot(player.x-x,player.z-z)>1e-5;
              } else {
                player.moving = false;
              }

              // 空格只管跳跃。俯视视角按空格不做任何事——
              // 之前那里还绑了「暂停」，结果一次按键既跳又暂停，手感是坏的。
              // 跳跃不消耗体力。体力留给后面的采集/战斗，先不在这里扣。
              if (k.justPressedCode('Space') && viewMode === 'character' && player.grounded) {
                player.vy = Math.sqrt(-2 * PLAYER_GRAVITY * PLAYER_JUMP);
                player.grounded = false;
                refreshState = true;
              }

              if (!player.grounded) {
                player.vy += PLAYER_GRAVITY * dt;
                const nextY = player.y + player.vy * dt;
                const g = groundUnder(player.x, player.z, player.y + 0.1);
                colony.clearLanding([player.x,player.y,player.z],Math.max(g,nextY),dt);
                const ny=constrainResidentHeight(nextY);
                if (ny <= g) { player.y = g; player.vy = 0; player.grounded = true; }
                else { player.y = ny; if (ny !== nextY)player.vy=0; }
              } else {
                // 走出台沿：脚下空了就开始掉
                const g = groundUnder(player.x, player.z, player.y + 0.1);
                if (player.y > g + 0.05) { player.grounded = false; player.vy = 0; }
                else player.y = g;
              }

              // Keep horizontal movement synchronized with the player. Smooth steps and jumps vertically.
              target[0] = player.x;
              target[1] += (player.y + 1.1 - target[1]) * (1 - Math.exp(-FOLLOW_HEIGHT_SMOOTH * dt));
              target[2] = player.z;

              yaw += (Number(k.downCode('KeyE')) - Number(k.downCode('KeyQ'))) * dt * 1.2;
              if (!uiHover) {
                if (input.mouse.button(1)) {
                  yaw -= input.mouse.movementDelta.x * 0.005;
                  pitch = clamp(pitch + input.mouse.movementDelta.y * 0.004, 0.15, 1.2);
                }
              }
            } else {
              if (dx || dz || rightDrag?.moved) focusTarget = null;
              if (focusTarget) {
                const t = 1 - Math.exp(-7 * dt);
                target[0] += (focusTarget[0] - target[0]) * t;
                target[2] += (focusTarget[2] - target[2]) * t;
                if (Math.hypot(focusTarget[0] - target[0], focusTarget[2] - target[2]) < 0.05) focusTarget = null;
                motionHudDirty = true;
              }
              const panYaw=overhead()?0:yaw;
              const panLength = Math.max(1, Math.hypot(dx, dz));
              const changeRight = dx / panLength - panRight, changeBack = dz / panLength - panBack;
              const rampTime = Math.hypot(changeRight, changeBack) * (dx || dz ? PAN_ACCELERATION_TIME : PAN_BRAKE_TIME);
              const rampSeconds = Math.min(dt, rampTime);
              const progress = rampTime ? rampSeconds / rampTime : 1;
              const nextRight = panRight + changeRight * progress, nextBack = panBack + changeBack * progress;
              // Integrate the ramp, including any part of the frame after it reaches full speed.
              const right = (nextRight * dt - changeRight * progress * rampSeconds / 2) * distance * .32;
              const back = (nextBack * dt - changeBack * progress * rampSeconds / 2) * distance * .32;
              panRight = nextRight; panBack = nextBack;
              if (right || back) {
                if(dx || dz) mark(tutorial,'pan');
                target[0] = clamp(target[0] + Math.cos(panYaw) * right + Math.sin(panYaw) * back, 0, voxels.width);
                target[2] = clamp(target[2] - Math.sin(panYaw) * right + Math.cos(panYaw) * back, 0, voxels.depth);
                motionHudDirty = true;
                if (housingToolResident(tool)) refreshState = true;
              }
              if (!overhead()) yaw += (Number(k.downCode('KeyE')) - Number(k.downCode('KeyQ'))) * dt * 1.2;
              if (!uiHover) {
                if (input.mouse.button(1) && !overhead()) {
                  yaw -= input.mouse.movementDelta.x * 0.005;
                  pitch = clamp(pitch + input.mouse.movementDelta.y * 0.004, 0.35, 1.25);
                }
                // 右键按住拖动 = 平移镜头，和 Unity 那边手感一致。
                // 拉得越远，同样的像素位移扫过的地面越多，所以系数带上 distance。
                if (input.mouse.button(2) && rightDrag?.moved) {
                  const k2 = distance * panSensitivity;
                  const rx = Math.cos(panYaw), rz = -Math.sin(panYaw);
                  const fx = -Math.sin(panYaw), fz = -Math.cos(panYaw);
                  // 方向照 Unity 的 GridCamera.HandleDragPan：
                  //   pivot += (right * dx + forward * dy) * scale
                  // 是加不是减。DOM 的 movementY 向下为正，Unity 的 delta.y 向上为正，
                  // 所以垂直那一项要取负号，否则「抓地图」的手感会反。
                  const mx = input.mouse.movementDelta.x * k2 * (invertPanX ? -1 : 1);
                  const mz = -input.mouse.movementDelta.y * k2 * (invertPanY ? -1 : 1);
                  target[0] = clamp(target[0] + rx * mx + fx * mz, 0, voxels.width);
                  target[2] = clamp(target[2] + rz * mx + fz * mz, 0, voxels.depth);
                }
              }
            }

            // Engine wheelDelta accumulates signed notches for the current frame.
            if (!uiHover && input.mouse.wheelDelta) {
              mark(tutorial,'zoom');
              const [nearest, farthest] = viewMode === 'character' ? [5, 40] : [15, 100];
              const zoomFactor = Math.exp(clamp(input.mouse.wheelDelta, -3, 3) * 0.12);
              const base = zoomTarget !== null && (zoomTarget - distance) * input.mouse.wheelDelta > 0 ? zoomTarget : distance;
              zoomTarget = clamp(base * zoomFactor, nearest, farthest);
            }

            if (k.justPressedCode('KeyF')) home();
            if (animalGrab && k.justPressedCode('Escape')) stopAnimalGrab();
            else if (mapToolMenu && k.justPressedCode('Escape')) cancelMapTool();
            else if (k.justPressedCode('Escape')) {cancelStroke();terrainSample=false;tool='inspect';refreshState=true;}
            if ((viewMode === 'character' && (dx || dz)) || input.mouse.button(1) || input.mouse.button(2) || k.downCode('KeyQ') || k.downCode('KeyE')) {
              motionHudDirty = true;
              if (housingToolResident(tool)) refreshState = true;
            }
          }
          if (zoomTarget !== null) {
            const remaining = (zoomTarget - distance) * Math.exp(-ZOOM_RESPONSE * dt);
            distance = Math.abs(remaining) < .025 ? zoomTarget : zoomTarget - remaining;
            if (distance === zoomTarget) zoomTarget = null;
            motionHudDirty = true;
            if (housingToolResident(tool)) refreshState = true;
          }
          const horizontal = distance * Math.cos(pitch);
          const topDown=overhead();
          eye = topDown ? [target[0],Math.max(voxels.height+2,target[1]+distance),target[2]] :
            [target[0] + Math.sin(yaw) * horizontal, target[1] + Math.sin(pitch) * distance, target[2] + Math.cos(yaw) * horizontal];
          const projection=topDown ? distance+':'+aspect : String(aspect);
          if (projection!==overheadProjection) {
            overheadProjection=projection;
            const h=distance*TAN_HALF_FOV;
            if (!finale) world.set(camera,Camera,{...(topDown
              ? orthographic({left:-h*aspect,right:h*aspect,top:h,bottom:-h,near:.1,far:1200})
              : perspective({fov:CAMERA_FOV,aspect,near:.1,far:1200})),...cameraStyle}).unwrap();
          }
          // Fit the farthest potentially visible ground in camera-space depth.
          let nextShadowDistance = NEAR_SUN_SHADOW_DISTANCE;
          if (sunShadows === 'auto' && viewMode === 'god') {
            let groundDepth = eye[1];
            if (!topDown) {
              const sinPitch = Math.sin(pitch), cosPitch = Math.cos(pitch);
              const topRayDrop = sinPitch - cosPitch * TAN_HALF_FOV;
              const topRayDepth = topRayDrop > 0 ? eye[1] / topRayDrop : Infinity;
              const forwardX = -Math.sin(yaw), forwardZ = -Math.cos(yaw);
              const farX = forwardX > 0 ? voxels.width : 0;
              const farZ = forwardZ > 0 ? voxels.depth : 0;
              const mapDepth = distance + target[1] * sinPitch + cosPitch *
                ((farX - target[0]) * forwardX + (farZ - target[2]) * forwardZ);
              groundDepth = Math.min(topRayDepth, mapDepth);
            }
            nextShadowDistance = stableSunShadowDistance(groundDepth + 2, shadowDistance);
          }
          if (nextShadowDistance !== shadowDistance) {
            shadowDistance = nextShadowDistance;
            world.set(sunEntity, DirectionalLight, { shadowDistance, shadowRevision: ++shadowRevision }).unwrap();
          }
          const rotation = quat.fromLookAt(quat.create(), eye, target, topDown?[0,0,-1]:[0,1,0]);
          world.set(camera, Transform, { pos: eye, quat: [rotation[0]!, rotation[1]!, rotation[2]!, rotation[3]!] }).unwrap();
          if (eye.some((value,index) => value !== skyCenter[index])) {
            world.set(backdrop,Transform,{pos:eye}).unwrap();
            skyCenter = eye;
          }
          const hour = (colony.simulationTime % DAY_SECONDS) * 24 / DAY_SECONDS;
          const nightMix = Math.round(skyNightBlend(hour) * 256) / 256;
          if (nightMix !== skyBlend) {
            assets.writeRange(domeMesh,{attribute:'color',first:0,values:dome.blend(nightMix)}).unwrap();
            skyBlend = nightMix;
          }
          if (planningGridChanged && showPlanningGrid && wantsPlanningGrid) {
            planningGridEntries++;
            planningGridEntrance = planningWave(elapsed, aspect, topDown);
            colonyView.addPlanningTiles(planningGridEntrance);
            terrainView.addPlanningTiles(planningGridEntrance);
            planningGridEntrance.start();
          }
          if (submission) {
            pendingPlanningSubmission = undefined;
            const {kind, wave, cells} = submission;
            if (kind === 'level') terrainView.addPlanningTiles(wave, cells);
            else colonyView.addPlanningTiles(wave, cells);
            if (wave.start()) {
              planningSubmissionCount++;
              planningSubmissions.push({kind, wave});
            }
          }
          if (planningGridEntrance || planningSubmissions.length) {
            // Screen up supplies the visible fall, while a lift toward the camera clears the terrain in overhead view.
            const rise: Point = topDown ? [0, .60, -.72] : [
              Math.sin(yaw) * (.60 * Math.cos(pitch) - .72 * Math.sin(pitch)),
              .60 * Math.sin(pitch) + .72 * Math.cos(pitch),
              Math.cos(yaw) * (.60 * Math.cos(pitch) - .72 * Math.sin(pitch)),
            ];
            if (!planningGridEntrance?.advance(elapsed, rise)) planningGridEntrance = undefined;
            planningSubmissions = planningSubmissions.filter(({wave}) => wave.advance(elapsed, rise));
          }
          terrainView.flushPlanningTiles();
          if (followId) {
            colony.updateControlledPose([player.x,player.y,player.z], player.facing, vitals.stamina);
            colonyView.drawResident(colony.controlledColonist!, elapsed,
              player.grounded, 0, { moving:player.moving, grounded:player.grounded });
          }
        },
      }).unwrap();
      cameraSystemAdded = true;
      world.addSystem(Update, {
        name: EDIT_SYSTEM, after: [PROPAGATE_TRANSFORMS_SYSTEM], queries: [],
        fn: () => {
          if (platformPaused) return;
          const input = world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY);
          const size = host.drawingBufferSize?.() ?? { width: host.canvas?.width ?? 1280, height: host.canvas?.height ?? 720 };
          const elapsed = world.getResource(Time).elapsed;
          animalView.updateLanding(colony, elapsed);
          if (conversation && !canContinueConversation()) closeMerchantConversation();
          if (zoneDrag && !colony.finale) {
            const {gesture,sequence,submit}=zoneDrag;
            const aspect=size.width/size.height;
            const key=[tool,sequence,...gesture.start,...gesture.end,gesture.dragged,...target,distance,aspect,voxels.revision,colonyState.time].join(',');
            if (zonePreviewKey!==key || !zonePreview) {
              zonePreviewKey=key;
              zonePreview=selectZone(voxels,target,distance*TAN_HALF_FOV,aspect,gesture,(x,z)=>colony.zoneCellBlocker(x,z,tool==='zone:pasture'),tool==='chop',zoneDrag.anchorHeight);
              zoneDrag.anchorHeight=zonePreview.anchorHeight;
              const pen=tool==='zone:pasture'&&!zonePreview.invalid.length?colony.pasturePreview(zonePreview.cells):undefined;
              if(pen){
                const border=new Set(pen.border.map(p=>p.join(','))),gates=new Set(pen.gates.map(p=>p.join(',')));
                zonePreview.faces=pen.cells.map(([x,z])=>{
                  const face=zoneFace(voxels,x,z,target,distance*TAN_HALF_FOV,aspect,false),key=[x,z].join(',');
                  face.pasture=gates.has(key)?'gate':border.has(key)?'fence':undefined;
                  return face;
                });
              }
              const mergeHint=pen?.merged?`合并 ${pen.merged} 片已有牧场 · 共 ${pen.cells.length} 格 · `:'';
              port?.postMessage({type:'voxel:zone-preview',sequence,faces:zonePreview.faces,anchorHeight:zonePreview.anchorHeight,pastureHint:pen?mergeHint+(pen.gate?`净容量 ${pen.capacity} · 绿框为入口`:'无可用入口，请调整选区'):undefined});
            }
            if (submit) {
              const {cells,invalid,anchorHeight}=zonePreview;
              clearZoneDrag();
              if (invalid.length) {status=`含 ${invalid.length} 格禁止规划，本次未提交。请重新框选空地。`;refreshState=true;}
              else {
                const kind = tool === 'chop' ? 'chop' : tool.slice(5);
                const command = {action:'designate',kind,cells,crop,anchorHeight};
                if (kind === 'farm' || kind === 'stockpile' || kind === 'pasture') commitPlanning(kind, command);
                else runPlanTool(command);
              }
            }
          }
          const pointerCancelled = input?.pointerEvents.some(event => event.pointerType === 'mouse' && event.phase === 'cancel');
          if (stroke && pointerCancelled) cancelStroke();
          const releasedStroke = !!stroke && !!input && (!input.mouse.button(0) || input.mouse.justReleased(0));
          if (!input?.mouse.button(0) || input.mouse.justReleased(0)) waitForLeftRelease = false;
          const pointer = input?.mouse.position;
          const onMap = !animalPointerOutside && !!pointer && pointer.x >= 0 && pointer.x < size.width && pointer.y >= 0 && pointer.y < size.height;
          if (!onMap || uiHover || opening || viewMode !== 'god' || tool !== 'inspect' || pointerCancelled || colony.finale) stopAnimalGrab();
          let nextDemolitionHint: string | null = null;
          let nextDestructionProgress: number | null = null;
          if (input && !opening && !uiHover && !colony.finale) {
            if (mapToolMenu && input.mouse.justPressed(2)) {
              cancelMapTool();
              publish();
              return;
            }
            const k = input.keyboard, ctrl = k.downCode('ControlLeft') || k.downCode('ControlRight') || k.downCode('MetaLeft') || k.downCode('MetaRight');
            const sandbox = tool.startsWith('sandbox:');
            if (sandbox && ctrl && k.justPressedCode('KeyZ')) editHistory(false);
            else if (sandbox && ctrl && k.justPressedCode('KeyY')) editHistory(true);
            if(sandbox) PALETTE.forEach((block, index) => { if (k.justPressedCode(`Digit${index + 1}`)) { selected = block; mode = 'build'; tool='sandbox:build'; refreshState = true; } });
            else if(viewMode !== 'character') {if(k.justPressedCode('Digit1'))execute({action:'speed',value:1});if(k.justPressedCode('Digit2'))execute({action:'speed',value:3});if(k.justPressedCode('Digit3'))execute({action:'speed',value:6});}
            if (!mapToolMenu && k.justPressedCode('KeyB')) { if(sandbox){mode='build';tool='sandbox:build';}else tool='build:wall';refreshState=true; }
            if (!mapToolMenu && k.justPressedCode('KeyX')) { if(sandbox){mode='remove';tool='sandbox:remove';}else tool='clear';refreshState=true; }
            if (tool !== 'inspect') stopAnimalGrab();
            const m = input.mouse.position;
            const tenant=housingToolResident(tool);
            if(tenant && viewMode==='god'){
              if(m && input.mouse.justPressed(0) && !waitForLeftRelease){
                const span=2*distance*TAN_HALF_FOV/size.height;
                const x=Math.floor(target[0]+(m.x-size.width/2)*span);
                const z=Math.floor(target[2]+(m.y-size.height/2)*span);
                if(execute({action:'assign-merchant-room',merchantId:tenant,x,z}).ok){
                  // Keep the map visible so the player sees the newly planted flag.
                  mapToolMenu=null;tool='inspect';hoverKey='';waitForLeftRelease=true;
                }
              }
              publishIfNeeded(elapsed);
              return;
            }
            const r = m ? viewportToWorld(world, camera, m.x, m.y, size.width, size.height) : undefined;
            const origin = r ? Array.from(ray.getOrigin(vec3.create(), r)) as Point : null;
            const direction = r ? Array.from(ray.getDirection(vec3.create(), r)) as Point : null;
            const hit = origin && direction ? voxels.raycast(origin, direction, 1200) : null;
            // 建筑/树的射线不能严格卡在地形距离上：
            // 角色视角平视时射线常常先扫到脚前的地面，命中距离很短，
            // 身后的床和工作台就被截掉了，看起来像「点不到」。
            // 给个至少 8 米的下限，近处的东西一定点得到。
            const pickLimit = Math.max(hit?.distance ?? 1200, 8);
            const buildingHit = origin && direction ? raycastBuilding(colonyState.buildings, origin, direction, pickLimit) : null;
            const treeHit = origin && direction ? raycastTree(voxels.getTrees(), origin, direction, buildingHit?.distance ?? pickLimit) : null;
            const objectHit = treeHit ? null : buildingHit;
            if (onMap && origin && direction && viewMode === 'god' && (tool === 'inspect' || tool === 'slaughter' || tool.startsWith('herd:'))) {
              const obstruction = Math.min(buildingHit?.distance ?? Infinity, treeHit?.distance ?? Infinity);
              const depth = Math.min(obstruction, hit?.distance ?? Infinity);
              const pickAnimal = () => animalView.pick(origin, direction, depth, kind => assets.read(animalModels.get(kind)!).unwrap());
              // 屠宰：点牧场里的动物下工单，居民会走过去作业（和伐木同一条路）
              if (tool === 'slaughter' && !waitForLeftRelease && input.mouse.justPressed(0)) {
                const animal = pickAnimal();
                if (animal?.state !== 'home') {
                  status = '请点击牧场里已经安顿的动物。';
                  refreshState = true;
                } else {
                  const result = runPlanTool({ action: 'designate', kind: 'slaughter', id: animal.id });
                  if (!result.ok) port?.postMessage({ type: 'voxel:inventory-status', message: result.message });
                }
                publishIfNeeded(elapsed);
                return;
              }
              if (tool.startsWith('herd:') && !waitForLeftRelease && input.mouse.justPressed(0)) {
                const animal = pickAnimal();
                if (animal?.state === 'wild') runPlanTool({ action: 'herdAnimal', id: tool.slice(5), animalId: animal.id });
                else { status = '请点击可领入的野生动物。'; refreshState = true; }
                publishIfNeeded(elapsed);
                return;
              }
              if (tool === 'inspect' && !animalGrab) {
                const pressingAnimal = input.mouse.justPressed(0);
                // Panning changes the ray every frame, even with a stationary pointer.
                const panningWithKeys = panRight !== 0 || panBack !== 0;
                const animal = waitForLeftRelease || pointerCancelled || input.mouse.button(1) || input.mouse.button(2) ||
                  ((panningWithKeys || input.mouse.button(0)) && !pressingAnimal) ? undefined : pickAnimal();
                const grabbable = animal?.state === 'wild' || animal?.state === 'home';
                setAnimalCursor(grabbable ? 'grab' : null);
                if (grabbable && pressingAnimal && input.mouse.button(0)) {
                  animalGrab = animal;
                  animalView.beginCarry(animal, elapsed);
                  setAnimalCursor('grabbing');
                  status = animal.state === 'home'
                    ? '拖入牧场空地，或松手在野外空地放归 · Esc 取消'
                    : '拖入高亮的牧场空地 · 松开安置 · Esc 取消';
                  refreshState = true;
                }
              }
              if (animalGrab) {
                const ground = hit?.normal?.[1] === 1 && hit.distance < obstruction ? hit.adjacent : null;
                if (input.mouse.justReleased(0)) {
                  const result = ground && (animalGrab.state === 'home'
                    ? colony.movePastureAnimal(animalGrab.id, ground) : colony.placeWildAnimal(animalGrab.id, ground));
                  if (result?.ok) colonyState = colony.snapshot();
                  stopAnimalGrab(result?.message ?? (animalGrab.state === 'home'
                    ? '请选择牧场内部或野外未被占用的空地。' : '请松手在牧场内部的空地上。'), !!result && result.ok);
                } else if (!input.mouse.button(0)) stopAnimalGrab();
                else {
                  const travel = Math.min(depth, distance * 2);
                  const position: Point = [origin[0]+direction[0]*travel, origin[1]+direction[1]*travel, origin[2]+direction[2]*travel];
                  animalView.carry(colony, position, elapsed);
                  if (!animalView.readPoses().some(a => a.id === animalGrab?.id && a.state === 'held')) stopAnimalGrab();
                  else {
                    const targetsChanged = colonyState !== pastureTargetSnapshot;
                    if (targetsChanged) { pastureTargets = colony.pastureDropTargets(animalGrab); pastureTargetSnapshot = colonyState; }
                    const nextRelease = ground && animalGrab.state === 'home' && colony.canReleasePastureAnimal(animalGrab.id, ground) ? ground : null;
                    if (nextRelease?.join(',') !== releaseLanding?.join(',')) refreshState = true;
                    releaseLanding = nextRelease;
                    pastureLabels = pastureGrabView.update(voxels, pastureTargets, ground && [ground[0], ground[2]],
                      mapProjection(eye, target, size.width / size.height, TAN_HALF_FOV).project, targetsChanged, !!releaseLanding);
                    const key = JSON.stringify(pastureLabels);
                    if (key !== pastureLabelKey) {
                      pastureLabelKey = key;
                      port?.postMessage({ type: 'voxel:pasture-capacity', labels: pastureLabels });
                    }
                  }
                }
                publishIfNeeded(elapsed);
                return;
              }
            } else setAnimalCursor(null);
            if(tool==='inspect' && viewMode==='god' && mapContextClick && m){
              let pawn:ColonySnapshot['colonists'][number]|undefined;
              let nearest=Math.min(hit?.distance??1200,objectHit?.distance??Infinity,treeHit?.distance??Infinity);
              if(origin && direction){
                for(const resident of colonyState.colonists){
                  const position=colonyView.residentPosition(resident.id)??resident.position;
                  const dx=position[0]-origin[0], dy=position[1]+.8-origin[1], dz=position[2]-origin[2];
                  const distance=dx*direction[0]+dy*direction[1]+dz*direction[2];
                  if(distance>0&&distance<nearest&&Math.hypot(dx-direction[0]*distance,dy-direction[1]*distance,dz-direction[2]*distance)<.8){
                    nearest=distance; pawn=resident;
                  }
                }
                const id=pickVisibleMerchant(null,origin,direction,nearest);
                if(id){
                  openMerchantConversation(id);
                  return;
                }
              }
              if(!pawn&&!objectHit&&!treeHit&&hit){
                const [x,,z]=hit.cell;
                pawn=colonyState.colonists.find(p=>{
                  const position=colonyView.residentPosition(p.id)??p.position;
                  return Math.hypot(position[0]-x-.5,position[2]-z-.5)<1.1;
                });
              }
              execute({action:'select',colonistId:pawn?.id});
              const storage = objectHit?.building;
              if (!pawn && storage?.complete && (storage.kind==='shelf' || storage.kind==='chest')
                  && !k.downCode('ShiftLeft') && !k.downCode('ShiftRight')) {
                port?.postMessage({type:'voxel:openStorage',id:storage.id});
                status=`打开${BUILDING_DEFS[storage.kind].name}`;refreshState=true;
              } else {
                if(!pawn){selectedBuildingId=objectHit?.building.id??null;selectedTreeId=treeHit?.tree.id??null;}
                if(pawn||objectHit||treeHit)contextPoint=[m.x/size.width,m.y/size.height];
                if(pawn)status=pawn.name;
                else if(objectHit)status=BUILDING_DEFS[objectHit.building.kind].name;
                else if(treeHit)status='整棵树木';
                else if(hit?.block===BLOCK.SteelOre||hit?.block===BLOCK.StoneDeposit)status=colony.depositHint(hit.cell[0],hit.cell[2]);
                else status=hit ? BLOCKS[hit.block]?.name??'地块' : '右键物体打开操作';
              }
            }
            if (viewMode==='character' && tool==='inspect' && origin && direction) {
              const id=pickVisibleMerchant([player.x,player.y,player.z],origin,direction,
                Math.min(hit?.distance??Infinity,buildingHit?.distance??Infinity,treeHit?.distance??Infinity));
              if (id) {
                const actor=townMerchants(colonyState).find(m=>m.npcId===id)!;
                nextDemolitionHint=(id==='guide'?'向导':SPECIALISTS[id].name)+(actor.status==='housed'?' · 右键交易':' · 右键安排住所');
                if (input.mouse.justPressed(2)) {
                  openMerchantConversation(id);
                  return;
                }
              }
            }
            const held = colonyState.playerBag[colonyState.bagSelected]?.resource ?? null;
            const carriedBuilding = viewMode==='character' && tool==='inspect' ? buildingItemKind(held??undefined) : undefined;
            if (carriedBuilding && k.justPressedCode('KeyT')) {
              buildRotation = (buildRotation + 1) % 4;
              refreshState = true;
            }
            // 树的悬停高亮和「整棵树」面板是上帝视角的东西——那是经营视角下给随从派活用的。
            // 角色视角下鼠标指着树是要自己砍，不该弹面板抢焦点。
            const hoverTree = viewMode === 'god' ? treeHit : null;
            if (hoverTreeId !== (hoverTree?.tree.id ?? null) || hoverTreePart !== (hoverTree?.part.role ?? null)) motionHudDirty = true;
            hoverTreeId = hoverTree?.tree.id ?? null; hoverTreePart = hoverTree?.part.role ?? null;

            const cropHit = viewMode === 'character' && tool === 'inspect' && origin && direction
              ? raycastCrop(colonyState.crops, origin, direction, Math.min(hit?.distance ?? Infinity, treeHit?.distance ?? Infinity, buildingHit?.distance ?? Infinity))
              : null;
            const playerPosition: Point = [player.x, player.y, player.z];
            if (viewMode === 'character' && tool === 'inspect' && !cropHit && objectHit?.building.complete) {
              nextDemolitionHint = `右键操作${BUILDING_DEFS[objectHit.building.kind].name}`;
            }

            const terrainAhead = !objectHit || (!objectHit.building.complete && held===PICKAXE && hit && hit.distance<=objectHit.distance+.001);
            const characterTerrain = viewMode === 'character' && tool === 'inspect' && !treeHit && terrainAhead ? hit : null;
            const terrainHit = characterTerrain && withinTerrainReach(playerPosition, characterTerrain.cell) ? characterTerrain : null;
            const terrainRule = terrainHit ? playerTerrainRule(terrainHit.block) : undefined;
            if(terrainHit && (terrainHit.block===BLOCK.SteelOre || terrainHit.block===BLOCK.StoneDeposit))
              nextDemolitionHint=colony.depositHint(terrainHit.cell[0],terrainHit.cell[2]);
            const excavating = !!terrainRule && !carriedBuilding && !waitForLeftRelease && input.mouse.button(0);
            if (terrainHit && terrainRule && !carriedBuilding && !cropHit) {
              const name=BLOCKS[terrainHit.block]!.name;
              const blocked = colony.playerTerrainBlocked(terrainHit.cell);
              const equipped = held===terrainRule.tool;
              if (blocked || !equipped || !excavating) {
                playerExcavation=null;
                nextDemolitionHint = blocked ? '此处有设施、树根或作物需要保护'
                  : !equipped ? (terrainRule.tool ? `${name}需要石镐` : '切换到空格后挖土') : `按住左键挖掘${name}`;
              } else {
                const target = `${terrainHit.cell.join(',')}:${terrainHit.block}`;
                if (playerExcavation?.target!==target) playerExcavation={target,seconds:0};
                // 挖掘音：铁矿用更脆的那条，石头和土用闷响。350ms 一次，和挥镐节奏对齐
                playThrottled(terrainHit.block === BLOCK.SteelOre ? 'sfx_mine_iron' : 'sfx_mine_stone', 350, { volume: 0.55 });
                playerExcavation.seconds+=Math.min(world.getResource(Time).delta,.1);
                if (playerExcavation.seconds>=terrainRule.seconds) {
                  const result=colony.playerHarvestTerrain(terrainHit.cell,terrainHit.block,playerPosition);
                  playerExcavation=null;
                  if (result.ok) { playSound('sfx_pickup', { volume: 0.45 }); colonyState=colony.snapshot(); changed(result.message); }
                  port?.postMessage({type:'voxel:inventory-status',message:result.message});
                } else {
                  nextDestructionProgress = workPercent(playerExcavation.seconds, terrainRule.seconds);
                  nextDemolitionHint = `挖掘${name} ${nextDestructionProgress}%`;
                }
              }
            } else playerExcavation=null;

            const plantingCell: Point | null = !cropForPlantingItem(held) ? null
              : cropHit ? [cropHit.x, cropHit.y - 1, cropHit.z]
              : !objectHit && characterTerrain?.normal?.[1] === 1 ? characterTerrain.cell : null;
            if (plantingCell) {
              nextDemolitionHint = withinTerrainReach(playerPosition, plantingCell) ? '右键播种' : '靠近一格内再播种';
              if (input.mouse.justPressed(2)) {
                const result = colony.playerPlantCrop(plantingCell);
                if (result.ok) {
                  playSound('sfx_plant_seed', { volume: 0.5 });
                  manualCropEdits++;
                  colonyState = colony.snapshot();
                }
                status = result.message;
                refreshState = true;
                port?.postMessage({ type: 'voxel:inventory-status', message: result.message });
              }
            }

            const placingCarried = carriedBuilding && !cropHit && !objectHit && characterTerrain?.normal?.[1] === 1;
            if (placingCarried) {
              const [x,,z]=characterTerrain.cell;
              nextDemolitionHint=`左键放置${BUILDING_DEFS[carriedBuilding].name} · T 旋转 ${buildRotation*90}°`;
              if (input.mouse.justPressed(0)) {
                const result=colony.placeCarriedBuilding(x,z,buildRotation as 0|1|2|3,playerPosition);
                if (result.ok) {
                  colonyState=colony.snapshot(); animalView.animate(colony,true,elapsed);
                  nextDemolitionHint=null; waitForLeftRelease=true;
                }
                status=result.message;refreshState=true;
                port?.postMessage({type:'voxel:inventory-status',message:result.message});
              }
            }

            if (cropHit) {
              const name = CROP_DEFS[cropHit.kind].name;
              nextDemolitionHint = withinTerrainReach(playerPosition, [cropHit.x, cropHit.y - 1, cropHit.z])
                ? `左键破坏${name}` : '靠近一格内再破坏作物';
              if (input.mouse.justPressed(0) && !waitForLeftRelease) {
                const result = colony.playerBreakCrop(cropHit.id);
                if (result.ok) {
                  manualCropEdits++;
                  colonyState = colony.snapshot();
                  waitForLeftRelease = true;
                  nextDemolitionHint = null;
                }
                status = result.message;
                refreshState = true;
                port?.postMessage({ type: 'voxel:inventory-status', message: result.message });
              }
            }

            // 玩家和居民推进同一条砍伐任务，松开左键后仍能继续。
            const canopyChop = viewMode === 'character' && !cropHit && treeHit
              && withinPlayerWorkReach(playerPosition, treeHit.tree.x, treeHit.tree.z);
            const chopHeld = canopyChop && input.mouse.button(0) && !waitForLeftRelease;
            if (canopyChop && treeHit) {
              const treeId = treeHit.tree.id;
              const chopping = chopHeld && vitals.stamina > 0;
              let progress: number | null;
              if (chopping) {
                const chopDt = Math.min(world.getResource(Time).delta, 0.1);
                const hasAxe = held === AXE;
                const seconds = hasAxe ? PLAYER_CHOP_SECONDS_AXE : PLAYER_CHOP_SECONDS;
                // 砍树音：每 380ms 响一下，和挥动节奏对齐。斧头音高略低一点
                playThrottled('sfx_chop_wood', 380, { volume: 0.6, rate: hasAxe ? 0.92 : 1 });
                const chip = colony.playerChipTree(treeId, (CHOP_WORK / seconds) * chopDt);
                const spent = (hasAxe ? PLAYER_CHOP_STAMINA_AXE : PLAYER_CHOP_STAMINA) * (chopDt / seconds);
                vitals.stamina = Math.max(0, vitals.stamina - spent);
                progress = chip.felled ? null : chip.progress;
                if (chip.felled) {
                  playSound('sfx_tree_fall', { volume: 0.6 });
                  colonyState = colony.snapshot();
                  changed(chip.message);
                }
              } else {
                progress = colony.treeChopProgress(treeId);
              }
              if (progress !== null) {
                nextDestructionProgress = workPercent(progress, 1);
                const publishedJob = colonyState.jobs.find(job => job.type === 'chop' && job.targetId === treeId);
                if (!publishedJob || workPercent(publishedJob.progress, publishedJob.work) !== nextDestructionProgress) {
                  colonyState = colony.snapshot();
                  refreshState = true;
                }
              }
              if (voxels.getTree(treeId)) {
                const action = chopping ? '砍树' : chopHeld ? '体力不足，松开左键休息'
                  : progress ? '按住左键继续砍树' : '按住左键砍树';
                nextDemolitionHint = nextDestructionProgress === null ? action : `${action} ${nextDestructionProgress}%`;
              }
            }
            // 体力回复：手上没在砍就慢慢回，站着回得更快（这里不区分，先统一）
            if (followId && !chopHeld) {
              vitals.stamina = Math.min(vitals.maxStamina, vitals.stamina + Math.min(world.getResource(Time).delta, 0.1) * PLAYER_STAMINA_REGEN);
            }
            if(hoverBuildingId!==(objectHit?.building.id??null)||hoverBuildingPart?.role!==objectHit?.part.role)motionHudDirty=true;
            hoverBuildingId=objectHit?.building.id??null; hoverBuildingPart=objectHit?.part??null;
            const removing = sandbox && (mode === 'remove' || input.mouse.button(2));
            const paving = sandbox && !removing && selected === BLOCK.Road;
            const roadAllowed = !!hit && hit.normal?.[1] === 1 && !([BLOCK.Air, BLOCK.Water, BLOCK.Wood, BLOCK.Leaves] as readonly number[]).includes(hit.block)
              && !colonyState.buildings.some(b => hit.cell[0] >= b.x && hit.cell[0] < b.x + b.w && hit.cell[2] >= b.z && hit.cell[2] < b.z + b.d);
            const clearCropHit = tool === 'clear' && origin && direction
              ? raycastCrop(colonyState.crops, origin, direction, Math.min(hit?.distance ?? Infinity, treeHit?.distance ?? Infinity, buildingHit?.distance ?? Infinity))
              : null;
            const objectTarget=objectHit && (sandbox || ['inspect','interact','clear'].includes(tool));
            const treeTarget=treeHit && (sandbox || ['inspect','chop','clear'].includes(tool));
            const cell = treeTarget ? [treeHit.tree.x,treeHit.tree.y,treeHit.tree.z] as Point : objectTarget ? [objectHit.part.x,objectHit.part.y,objectHit.part.z] as Point : hit ? (sandbox ? (removing || paving ? hit.cell : hit.adjacent) : [hit.cell[0],voxels.terrainHeight(hit.cell[0],hit.cell[2]),hit.cell[2]] as Point) : null;
            const point: Point | null = clearCropHit ? [clearCropHit.x,clearCropHit.y,clearCropHit.z] : cell ? [...cell] : null;
            const valid = point !== null && voxels.inBounds(...point) && point[1] > 0 && (!sandbox || removing || (paving ? roadAllowed : voxels.get(...point) === 0 || voxels.get(...point) === 8));
            hoverCell = valid ? point : null;
            // Include a final mouse move delivered in the same frame as release.
            if (releasedStroke && stroke) {
              if (hoverCell) extendStroke(hoverCell[0], hoverCell[2]);
              finishStroke();
            }
            const nextKey = `${hoverCell?.join(',') ?? ''}:${removing}:${selected}:${tool}:${buildRotation}:${hoverBuildingId}:${hoverTreeId}`;
            if (nextKey !== hoverKey) {
              hoverKey = nextKey; motionHudDirty = true;
              const {w,d} = tool.startsWith('build:') ? buildingDimensions(tool.slice(6) as BuildingKind,buildRotation) : {w:1,d:1};
              const surfacePreview = paving && !removing;
              const highlighted=!clearCropHit && objectTarget?objectHit.building:null;
              world.set(cursor, Transform, { pos: highlighted?[highlighted.x+highlighted.w/2,highlighted.y+.025,highlighted.z+highlighted.d/2]:hoverCell && tool!=='inspect' && tool!=='level' && !tool.startsWith('zone:') ? [hoverCell[0] + w/2, (tool.startsWith('build:') ? buildHeight ?? hoverCell[1] : hoverCell[1]) + (surfacePreview ? 1.04 : sandbox ? .5 : .04), hoverCell[2] + d/2] : [0, -100, 0],scale:highlighted?[highlighted.w+.04,.05,highlighted.d+.04]:surfacePreview?[1,.08,1]:sandbox?[1,1,1]:[w,.08,d] }).unwrap();
              world.set(cursor, MeshRenderer, { materials: [removing||tool==='clear' ? removeMaterial : buildMaterial] }).unwrap();
            }
            const leveling = tool === 'level';
            if (leveling && hoverCell) {
              const [x, y, z] = hoverCell;
              if (input.mouse.justPressed(2)) { cancelStroke(); terrainSample = false; tool = 'inspect'; status = '已取消当前工具'; refreshState = true; }
              else if (input.mouse.justPressed(0)) {
                if (terrainSample || k.downCode('ShiftLeft') || k.downCode('ShiftRight')) {
                  terrainTarget = clamp(y, 1, voxels.height - 2); terrainSample = false; previewKey = ''; status = `已取样地面标高 ${terrainTarget}`; refreshState = true;
                } else {
                  stroke = { target: terrainTarget, anchorHeight: y, size: terrainSize, shape: terrainShape, start: [x, z], last: [x, z], cells: new Map() }; extendStroke(x, z);
                }
              } else if (stroke && input.mouse.button(0)) extendStroke(x, z);
            }
            if ((tool === 'level' || tool.startsWith('build:')) && hoverCell) {
              const [x, y, z] = hoverCell, height = stroke?.target ?? (tool === 'level' ? terrainTarget : buildHeight ?? y);
              const anchorHeight = tool === 'level' ? stroke?.anchorHeight ?? y : height;
              const key = `${tool}:${buildRotation}:${voxels.revision}:${x}:${z}:${height}:${anchorHeight}:${terrainSize}:${terrainShape}:${stroke?.cells.size ?? 0}:${stroke?.start.join(',') ?? ''}`;
              if (key !== previewKey) {
                previewKey = key;
                const cells = stroke ? new Map(stroke.cells) : new Map<number, [number, number]>();
                if (!stroke) {
                  if (tool === 'level') putBrush(cells, x, z, terrainShape === 'rectangle' ? 1 : terrainSize);
                  else {
                    const {w,d} = buildingDimensions(tool.slice(6) as BuildingKind,buildRotation);
                    for (let zz = z; zz < Math.min(z + d, voxels.depth); zz++) for (let xx = x; xx < Math.min(x + w, voxels.width); xx++) cells.set(xx + zz * voxels.width, [xx, zz]);
                  }
                }
                terrainPreview = { cells: cells.size, cut: 0, fill: 0, anchorHeight };
                for (const [xx, zz] of cells.values()) { const actual = voxels.terrainHeight(xx, zz); terrainPreview.cut += Math.max(0, actual - height); terrainPreview.fill += Math.max(0, height - actual); }
                terrainView.preview([...cells.values()], height, anchorHeight); refreshState = true;
              }
            } else if (!stroke) { terrainView.clearPreview(); previewKey = ''; }
            if (!sandbox && !canopyChop && !leveling && !overhead() && (hit||objectTarget||treeTarget||clearCropHit)
              && (input.mouse.justPressed(0) && (tool!=='inspect'||viewMode==='character') && !cropHit && !placingCarried && !excavating
                || input.mouse.justPressed(2) && !plantingCell && (viewMode==='character'||tool!=='inspect'))) {
              const x=treeTarget?treeHit.tree.x:objectTarget?objectHit.part.x:clearCropHit?.x??hit!.cell[0],z=treeTarget?treeHit.tree.z:objectTarget?objectHit.part.z:clearCropHit?.z??hit!.cell[2];
              if(input.mouse.justPressed(2)){
                const storage = objectTarget ? objectHit.building : undefined;
                const near = viewMode === 'character' ? nearColonist() : null;
                if (viewMode==='character' && tool==='inspect' && storage?.complete
                    && (storage.kind==='chest' || storage.kind==='shelf')
                    && Math.abs(Math.floor(player.x)-x)<=1 && Math.abs(Math.floor(player.z)-z)<=1) {
                  execute({action:'select'});
                  port?.postMessage({type:'voxel:openStorage',id:storage.id});
                  status=`打开${BUILDING_DEFS[storage.kind].name}`;
                }
                else if (viewMode==='character' && tool==='inspect' && objectHit && m) {
                  execute({action:'select'}); selectedBuildingId=objectHit.building.id;
                  contextPoint=[m.x/size.width,m.y/size.height]; status=BUILDING_DEFS[objectHit.building.kind].name;
                }
                else if (near) { port?.postMessage({ type: 'voxel:openFollower', id: near.id }); status = '打开随从'; }
                else { tool='inspect'; status='已取消当前工具'; }
                refreshState=true;
              }

              else if(viewMode === 'character' && tool === 'inspect' && objectHit && !objectHit.building.complete
                && colonyState.playerBag[colonyState.bagSelected]?.resource === HAMMER) {
                const result = colony.startPlayerConstruction(objectHit.building.id, [player.x, player.y, player.z]);
                status = result.message;
                refreshState = true;
                if (!result.ok) port?.postMessage({ type: 'voxel:inventory-status', message: status });
              }
              else if (tool === 'place-chest' || tool.startsWith('build:')) {
                const result = tool === 'place-chest' ? execute({ action: 'place-chest', x, z })
                  : execute({ action: 'build', kind: tool.slice(6), x, z, target: buildHeight ?? voxels.terrainHeight(x, z), rotation: buildRotation });
                if (result.ok && mapToolMenu === 'build' && tool.startsWith('build:')
                    && BUILDING_DEFS[tool.slice(6) as BuildingKind].category === 'core') finishMapTool();
              }
              else if(tool==='pasture-gate')runPlanTool({action:'pastureGate',x,z});
              else if(['chop','harvest'].includes(tool))runPlanTool({action:'designate',kind:tool,x,z,...(tool==='chop'&&treeHit?{id:treeHit.tree.id}: {})});
              else if(tool==='interact'){
                if(objectHit)runPlanTool({action:'toggleDoor',id:objectHit.building.id});
                else{status='点击门的任一部分开关门';refreshState=true;}
              }
              else if(tool==='clear'){
                runPlanTool({action:'clear',id:clearCropHit ? undefined : objectHit?.building.id ?? treeHit?.tree.id,
                  x:clearCropHit?.x ?? x,z:clearCropHit?.z ?? z});
              }
            }
            if (sandbox && (hit||objectHit||treeHit) && (input.mouse.justPressed(0) || input.mouse.justPressed(2))) {
              const shouldRemove = input.mouse.justPressed(2) || mode === 'remove';
              const paintRoad = !shouldRemove && selected === BLOCK.Road;
              const editCell = hit?(shouldRemove || paintRoad ? hit.cell : hit.adjacent):null;
              const protectedBuilding=editCell?buildingProtectingVoxel(colonyState.buildings,...editCell):undefined;
              if(treeHit){
                if(shouldRemove && voxels.removeTree(treeHit.tree.id)){
                  lastEdit={action:'remove-tree',treeId:treeHit.tree.id,x:treeHit.tree.x,y:treeHit.tree.y,z:treeHit.tree.z};
                  selectedTreeId=null;colony.tick(0);colonyState=colony.snapshot();changed('已移除整棵树 · Ctrl + Z 恢复 · 沙盒移除不产出木材');
                }else{status='此处属于整棵树木，请先整体移除或选择其他位置';refreshState=true;}
              } else if(objectHit){
                if(shouldRemove)execute({action:'demolish',id:objectHit.building.id});
                else{status='设施占用此处，请先整体拆除或选择其他位置';refreshState=true;}
              } else if(protectedBuilding){status='此格属于设施或它的地基，请先整体拆除设施';refreshState=true;}
              else if(editCell&&treeProtectingVoxel(voxels,...editCell)){status='此格属于树木或树根地基，请先移除整棵树';refreshState=true;}
              else if (editCell && voxels.inBounds(...editCell) && editCell[1] > 0) {
                const block = shouldRemove ? 0 : selected;
                if (shouldRemove || (paintRoad ? roadAllowed : voxels.get(...editCell) === 0 || voxels.get(...editCell) === 8)) {
                  try {
                    if (voxels.edit([{ x: editCell[0], y: editCell[1], z: editCell[2], block }])) {
                      lastEdit = { x: editCell[0], y: editCell[1], z: editCell[2], block, action: shouldRemove ? 'remove' : 'build' };
                      changed(shouldRemove ? '已拆除方块 · 周边细节已更新 · Ctrl + Z 撤销' : paintRoad ? '已铺设道路 · 人行道与高差台阶自动连接 · Ctrl + Z 撤销' : `已放置${BLOCKS[selected]!.name} · Ctrl + Z 撤销`);
                    }
                  } catch (error) { status = error instanceof Error ? error.message : '此处无法建造'; refreshState = true; }
                }
              }
            }
          } else if (hoverCell || playerExcavation) {
            playerExcavation = null;
            hoverCell = null; hoverBuildingId=null;hoverBuildingPart=null;hoverTreeId=null;hoverTreePart=null;hoverKey = ''; if(!stroke){terrainView.clearPreview();previewKey='';} world.set(cursor, Transform, { pos: [0, -100, 0] }).unwrap(); refreshState = true;
          }
          if (demolitionHint !== nextDemolitionHint || destructionProgress !== nextDestructionProgress) {
            demolitionHint = nextDemolitionHint;
            destructionProgress = nextDestructionProgress;
            refreshState = true;
          }
          // Releasing over a panel commits only the area already painted on the map.
          if (releasedStroke && stroke) finishStroke();
          publishIfNeeded(elapsed);
        },
      }).unwrap();
      editSystemAdded = true;
    }, 'voxel-world');
  },
};
