/**
 * 音频播放器
 *
 * 为什么不用引擎的资产系统：引擎的资产类型只有 mesh / animation-clip /
 * material / scene / skeleton / skin，没有 audio。所以音频走浏览器原生
 * Web Audio API。
 *
 * 路径策略：用 `new URL(相对路径, import.meta.url)` 取音频地址。打包器会
 * 把这个相对资源一起复制到产物目录并改写 URL。
 *
 * 用法：
 *   await preloadAll();          // 进游戏时预热，避免第一次播放卡顿
 *   play('ui_click');            // 播一次
 *   play('sfx_chop_wood', { rate: 0.9 + Math.random() * 0.2 });  // 随机音高
 */

export type PlayOptions = {
  /** 0~1，默认 0.7 */
  volume?: number;
  /** 音高倍率，1 为原速。做变体用，比如 0.92~1.08 */
  rate?: number;
};





/**
 * 音频 URL 表
 *
 * 必须写成 `new URL('字面量', import.meta.url)` —— 打包器只认这种静态形式，
 * 才会把资源一起复制到产物目录。写成拼接或用 Object.fromEntries 生成，
 * 打包器分析不到，产物里就没有音频文件。
 */
const URLS = {
  amb_day: new URL('../audio/ambience/amb_day.mp3', import.meta.url).href,
  amb_night: new URL('../audio/ambience/amb_night.mp3', import.meta.url).href,
  amb_wind: new URL('../audio/ambience/amb_wind.mp3', import.meta.url).href,
  amb_bird: new URL('../audio/ambience/amb_bird.ogg', import.meta.url).href,
  amb_insect: new URL('../audio/ambience/amb_insect.ogg', import.meta.url).href,
  amb_rain: new URL('../audio/ambience/amb_rain.mp3', import.meta.url).href,

  sfx_chop_wood: new URL('../audio/sfx/player/sfx_chop_wood.ogg', import.meta.url).href,
  sfx_tree_fall: new URL('../audio/sfx/player/sfx_tree_fall.ogg', import.meta.url).href,
  sfx_mine_stone: new URL('../audio/sfx/player/sfx_mine_stone.ogg', import.meta.url).href,
  sfx_mine_iron: new URL('../audio/sfx/player/sfx_mine_iron.ogg', import.meta.url).href,
  sfx_pickup: new URL('../audio/sfx/player/sfx_pickup.ogg', import.meta.url).href,
  sfx_hammer_build: new URL('../audio/sfx/player/sfx_hammer_build.ogg', import.meta.url).href,
  sfx_build_complete: new URL('../audio/sfx/player/sfx_build_complete.mp3', import.meta.url).href,
  sfx_demolish: new URL('../audio/sfx/player/sfx_demolish.mp3', import.meta.url).href,
  sfx_harvest_crop: new URL('../audio/sfx/player/sfx_harvest_crop.ogg', import.meta.url).href,
  sfx_plant_seed: new URL('../audio/sfx/player/sfx_plant_seed.ogg', import.meta.url).href,
  sfx_footstep_grass: new URL('../audio/sfx/player/sfx_footstep_grass.mp3', import.meta.url).href,
  sfx_footstep_wood: new URL('../audio/sfx/player/sfx_footstep_wood.ogg', import.meta.url).href,
  sfx_footstep_stone: new URL('../audio/sfx/player/sfx_footstep_stone.mp3', import.meta.url).href,

  sfx_station_carpenter: new URL('../audio/sfx/station/sfx_station_carpenter.ogg', import.meta.url).href,
  sfx_station_stonecutter: new URL('../audio/sfx/station/sfx_station_stonecutter.ogg', import.meta.url).href,
  sfx_station_forgery: new URL('../audio/sfx/station/sfx_station_forgery.ogg', import.meta.url).href,
  sfx_station_stove: new URL('../audio/sfx/station/sfx_station_stove.mp3', import.meta.url).href,
  sfx_station_sugar: new URL('../audio/sfx/station/sfx_station_sugar.mp3', import.meta.url).href,
  sfx_station_mill: new URL('../audio/sfx/station/sfx_station_mill.ogg', import.meta.url).href,
  sfx_station_loom: new URL('../audio/sfx/station/sfx_station_loom.ogg', import.meta.url).href,
  sfx_station_brew: new URL('../audio/sfx/station/sfx_station_brew.mp3', import.meta.url).href,
  sfx_craft_complete: new URL('../audio/sfx/station/sfx_craft_complete.ogg', import.meta.url).href,

  sfx_chicken_idle: new URL('../audio/sfx/animal/sfx_chicken_idle.mp3', import.meta.url).href,
  sfx_cow_idle: new URL('../audio/sfx/animal/sfx_cow_idle.mp3', import.meta.url).href,
  sfx_sheep_idle: new URL('../audio/sfx/animal/sfx_sheep_idle.ogg', import.meta.url).href,
  sfx_milk: new URL('../audio/sfx/animal/sfx_milk.mp3', import.meta.url).href,
  sfx_shear: new URL('../audio/sfx/animal/sfx_shear.ogg', import.meta.url).href,
  sfx_egg_collect: new URL('../audio/sfx/animal/sfx_egg_collect.ogg', import.meta.url).href,

  sfx_door_open: new URL('../audio/sfx/building/sfx_door_open.mp3', import.meta.url).href,
  sfx_door_close: new URL('../audio/sfx/building/sfx_door_close.mp3', import.meta.url).href,
  sfx_chest_open: new URL('../audio/sfx/building/sfx_chest_open.mp3', import.meta.url).href,
  sfx_chest_close: new URL('../audio/sfx/building/sfx_chest_close.ogg', import.meta.url).href,
  sfx_shelf_store: new URL('../audio/sfx/building/sfx_shelf_store.ogg', import.meta.url).href,
  sfx_generator: new URL('../audio/sfx/building/sfx_generator.mp3', import.meta.url).href,
  sfx_cooler: new URL('../audio/sfx/building/sfx_cooler.mp3', import.meta.url).href,
  sfx_sprinkler: new URL('../audio/sfx/building/sfx_sprinkler.mp3', import.meta.url).href,

  ui_click: new URL('../audio/sfx/ui/ui_click.ogg', import.meta.url).href,
  ui_panel_open: new URL('../audio/sfx/ui/ui_panel_open.mp3', import.meta.url).href,
  ui_panel_close: new URL('../audio/sfx/ui/ui_panel_close.ogg', import.meta.url).href,
  ui_tab_switch: new URL('../audio/sfx/ui/ui_tab_switch.ogg', import.meta.url).href,
  ui_build_place: new URL('../audio/sfx/ui/ui_build_place.ogg', import.meta.url).href,
  ui_build_cancel: new URL('../audio/sfx/ui/ui_build_cancel.mp3', import.meta.url).href,
  ui_error: new URL('../audio/sfx/ui/ui_error.ogg', import.meta.url).href,
  ui_shop_buy: new URL('../audio/sfx/ui/ui_shop_buy.ogg', import.meta.url).href,
  ui_shop_sell: new URL('../audio/sfx/ui/ui_shop_sell.ogg', import.meta.url).href,

  evt_hunger: new URL('../audio/sfx/event/evt_hunger.mp3', import.meta.url).href,
  evt_disease: new URL('../audio/sfx/event/evt_disease.mp3', import.meta.url).href,
  evt_research_done: new URL('../audio/sfx/event/evt_research_done.mp3', import.meta.url).href,
  evt_day_start: new URL('../audio/sfx/event/evt_day_start.mp3', import.meta.url).href,
  evt_arrival: new URL('../audio/sfx/event/evt_arrival.ogg', import.meta.url).href,
  evt_plaza_finale: new URL('../audio/sfx/event/evt_plaza_finale.mp3', import.meta.url).href,
};

/** 音频 ID 联合类型，由 URLS 的键推导 */
export type SoundId = keyof typeof URLS;

let ctx: AudioContext | null = null;
let mutedByPlatform = false, resumeAudio = false;
export function pauseGameAudio(paused: boolean) {
  if (paused === mutedByPlatform) return;
  mutedByPlatform = paused;
  if (paused) {
    resumeAudio = ctx?.state === 'running';
    if (resumeAudio) void ctx?.suspend().catch(() => {});
  } else if (resumeAudio) void ctx?.resume().catch(() => {});
}
const buffers = new Map<SoundId, AudioBuffer>();
const loading = new Map<SoundId, Promise<AudioBuffer | null>>();

/** 浏览器策略要求用户交互后才能出声，这个标记记录是否已解锁 */
let unlocked = false;

function context(): AudioContext | null {
  if (mutedByPlatform) return null;
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

/** 第一次点击/按键时调用，解锁音频上下文 */
export function unlockAudio(): void {
  if (unlocked) return;
  const c = context();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  unlocked = true;
}

async function load(id: SoundId): Promise<AudioBuffer | null> {
  const hit = buffers.get(id);
  if (hit) return hit;
  const inflight = loading.get(id);
  if (inflight) return inflight;
  const c = context();
  if (!c) return null;
  const task = (async () => {
    try {
      const res = await fetch(URLS[id]);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      const data = await res.arrayBuffer();
      const buffer = await c.decodeAudioData(data);
      buffers.set(id, buffer);
      return buffer;
    } catch (err) {
      // 缺文件不应该让游戏崩，安静降级
      console.warn(`[sound] 加载失败 ${id}`, err);
      return null;
    } finally {
      loading.delete(id);
    }
  })();
  loading.set(id, task);
  return task;
}

/** 预热：进游戏时调一次，避免第一声有明显延迟 */
export async function preloadAll(ids?: SoundId[]): Promise<void> {
  const list = ids ?? (Object.keys(URLS) as SoundId[]);
  await Promise.all(list.map(load));
}

/** 播放一次 */
export function play(id: SoundId, options: PlayOptions = {}): void {
  const c = context();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  const { volume = 0.7, rate = 1 } = options;

  const start = (buffer: AudioBuffer | null) => {
    if (!buffer) return;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const gain = c.createGain();
    gain.gain.value = Math.max(0, Math.min(1, volume * masterVolume));
    src.connect(gain).connect(c.destination);
    src.start();
  };

  const cached = buffers.get(id);
  if (cached) {
    start(cached);
    return;
  }
  void load(id).then(start);
}

/** 播放并随机微扰音高，避免连打时听出重复 */
export function playVaried(id: SoundId, options: PlayOptions = {}): void {
  play(id, { ...options, rate: (options.rate ?? 1) * (0.94 + Math.random() * 0.12) });
}

/**
 * 节流播放：同一个 ID 在 intervalMs 内只响一次。
 * 用于每帧都会触发的动作（砍树、挖掘、施工），否则会糊成一片。
 */
const lastPlayed = new Map<SoundId, number>();
export function playThrottled(id: SoundId, intervalMs: number, options: PlayOptions = {}): void {
  const now = performance.now();
  const last = lastPlayed.get(id) ?? -Infinity;
  if (now - last < intervalMs) return;
  lastPlayed.set(id, now);
  playVaried(id, options);
}

/** 全部已加载的 ID（调试用） */
export function loadedIds(): SoundId[] {
  return [...buffers.keys()];
}

// ─────────────────────────────────────────────────────────────
// 循环播放（环境音、电器运转、工作站作业）
// ─────────────────────────────────────────────────────────────

type LoopHandle = { src: AudioBufferSourceNode; gain: GainNode; volume: number };
const loops = new Map<SoundId, LoopHandle>();

/**
 * 循环播放。已经响着的不重复启动 —— 同名 loop 调用是幂等的，
 * 所以每帧无脑调用也不会叠出一堆音轨。
 */
export function loop(id: SoundId, options: PlayOptions = {}): void {
  const c = context();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  if (loops.has(id)) return;   // 已在循环，幂等返回

  const { volume = 0.4, rate = 1 } = options;

  const start = (buffer: AudioBuffer | null) => {
    if (!buffer || loops.has(id)) return;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.loop = true;                       // 关键：无缝循环
    src.playbackRate.value = rate;
    const gain = c.createGain();
    gain.gain.value = 0;                   // 从 0 淡入，避免突然开始
    src.connect(gain).connect(c.destination);
    src.start();
    gain.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, volume)), c.currentTime + 0.4);
    loops.set(id, { src, gain, volume: Math.max(0, Math.min(1, volume)) });
  };

  const cached = buffers.get(id);
  if (cached) start(cached);
  else void load(id).then(start);
}

/** 停止循环，带淡出 */
export function stopLoop(id: SoundId, fadeMs = 400): void {
  const handle = loops.get(id);
  if (!handle) return;
  loops.delete(id);
  const c = context();
  if (!c) { try { handle.src.stop(); } catch { /* 已停 */ } return; }
  const now = c.currentTime;
  handle.gain.gain.cancelScheduledValues(now);
  handle.gain.gain.setValueAtTime(handle.gain.gain.value, now);
  handle.gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
  const stopAt = now + fadeMs / 1000 + 0.05;
  try { handle.src.stop(stopAt); } catch { /* 已停 */ }
}

/** 调整正在循环的音量（用于距离衰减或玩家设置） */
export function setLoopVolume(id: SoundId, volume: number): void {
  const handle = loops.get(id);
  if (!handle) return;
  const c = context();
  const v = Math.max(0, Math.min(1, volume));
  handle.volume = v;
  if (c) handle.gain.gain.linearRampToValueAtTime(v, c.currentTime + 0.15);
}

/** 当前正在循环的 ID（调试用） */
export function loopingIds(): SoundId[] {
  return [...loops.keys()];
}

/** 全局音量（0~1），影响之后所有新播放的声音。默认 1 */
let masterVolume = 1;
export function setMasterVolume(v: number): void {
  masterVolume = Math.max(0, Math.min(1, v));
  for (const [id, handle] of loops) setLoopVolume(id, handle.volume * masterVolume);
}
export function getMasterVolume(): number {
  return masterVolume;
}
