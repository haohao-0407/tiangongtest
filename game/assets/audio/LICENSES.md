# 音频素材清单与授权

> 来源：**Mixkit**（https://mixkit.co/free-sound-effects/）
> 获取时间：2026-12-05
> 处理：原始 WAV（44.1kHz / 16bit / 立体声）→ 裁长 + 转码（≤2s 用 OGG Vorbis，>2s 用 MP3）

---

## 授权

**Mixkit Sound Effects Free License**

- ✅ 可用于商业项目（含游戏）
- ✅ 无需署名
- ✅ 无需注册即可下载
- ❌ **不得**把音效本身作为素材包转售或在其它平台分发
- ❌ **不得**用在商标、NFT 等场景

**用在游戏内是完全许可的。** 但**不要把 `assets/audio/` 整个目录当成素材包公开分发**。

官方条款：https://mixkit.co/license/#sfxFree

---

## 是一手素材还是占位

**全部是占位素材。**

这 59 条的作用是：**让游戏现在就有声音，而不是等外包交付**。等真正的音频设计进来，逐条替换即可。

**为什么先占位：**
- 项目此前 0 音频，玩家完全无声
- 有声音才能测手感（比如砍树频率、UI 反馈密度）
- 占位素材能暴露出「哪些地方其实不需要音效」这种问题

---

## 清单

### 环境音 ambience（6）

| 文件 | 来源 | 时长 | 用途 |
|:--|:--|:--|:--|
| `amb_day.mp3` | Morning birds (2472) | 60s | 白天户外 |
| `amb_night.mp3` | Night forest with insects (2414) | 60s | 夜间户外 |
| `amb_wind.mp3` | Wind blowing ambience (2658) | 60s | 风声层 |
| `amb_bird.ogg` | Little birds singing (17) | 1.6s | 鸟鸣点缀 |
| `amb_insect.ogg` | Crickets and insects (39) | 1.0s | 虫鸣点缀 |
| `amb_rain.mp3` | Light rain loop (2393) | 60s | 雨声（预留） |

### 玩家动作 sfx/player（16）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `sfx_chop_wood.ogg` | Wood hard hit (2182) | 0.5s |
| `sfx_tree_fall.ogg` | Twig breaking (2945) | 0.8s |
| `sfx_mine_stone.ogg` | Metal hammer hit (833) | 0.7s |
| `sfx_mine_iron.ogg` | Metallic sword strike (2160) | 1.4s |
| `sfx_pickup.ogg` | Unlock game notification (253) | 1.2s |
| `sfx_hammer_build.ogg` | Hammer hit on wood (830) | 0.5s |
| `sfx_build_complete.mp3` | Achievement bell (600) | 2.4s |
| `sfx_demolish.mp3` | Falling bricks (388) | 2.6s |
| `sfx_harvest_crop.ogg` | Clinking coins (1993) | 1.4s |
| `sfx_plant_seed.ogg` | Digging in the garden (1915) | 2.7s |
| `sfx_terraform_dig.ogg` | Hard shovel stab (1923) | 0.4s |
| `sfx_water.ogg` | Filling sink with water (1819) | 3.0s |
| `sfx_footstep_grass.mp3` | Footsteps on tall grass (532) | 2.2s |
| `sfx_footstep_wood.ogg` | Wooden floorboard creak (337) | 1.6s |
| `sfx_footstep_stone.mp3` | Walking on stones loop (1269) | 2.4s |

### 加工站 sfx/station（9）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `sfx_station_carpenter.ogg` | Hand saw tool on wood (827) | 2.0s |
| `sfx_station_stonecutter.ogg` | Metal hammer hit (833) | 0.7s |
| `sfx_station_forgery.ogg` | Metallic sword strike (2160) | 1.4s |
| `sfx_station_stove.mp3` | Frying fish on a hot pan (123) | 3.4s |
| `sfx_station_sugar.mp3` | Kettle boiling (1817) | 2.4s |
| `sfx_station_mill.ogg` | Gear metallic lock (2858) | 1.2s |
| `sfx_station_loom.ogg` | Gear fast lock tap (2857) | 0.6s |
| `sfx_station_brew.mp3` | Kettle boiling (1817) | 2.4s |
| `sfx_craft_complete.ogg` | Correct answer tone (2870) | 1.0s |

### 动物 sfx/animal（6）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `sfx_chicken_idle.mp3` | Rooster crowing (2462) | 3.4s |
| `sfx_cow_idle.mp3` | Cow moo in the barn (1751) | 2.6s |
| `sfx_sheep_idle.ogg` | Sheep sounds (1741) | 1.5s |
| `sfx_milk.mp3` | Filling sink with water (1819) | 3.2s |
| `sfx_shear.ogg` | Gear fast lock tap (2857) | 0.6s |
| `sfx_egg_collect.ogg` | Unlock game notification (253) | 1.2s |

### 建筑 sfx/building（8）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `sfx_door_open.mp3` | Creaky door open (195) | 3.6s |
| `sfx_door_close.mp3` | Creaky closing wood door (189) | 2.8s |
| `sfx_chest_open.mp3` | Door key in door lock (2842) | 2.2s |
| `sfx_chest_close.ogg` | Prison metal door close (201) | 1.4s |
| `sfx_shelf_store.ogg` | Bowl placed on table (1799) | 0.9s |
| `sfx_generator.mp3` | Gas stove hum (1831) | 3.0s |
| `sfx_cooler.mp3` | Gas stove hum (1831) | 2.9s |
| `sfx_sprinkler.mp3` | Water flowing ambience (3126) | 3.6s |

### UI sfx/ui（9）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `ui_click.ogg` | Select click (1109) | 0.5s |
| `ui_panel_open.mp3` | Software interface start (2574) | 2.3s |
| `ui_panel_close.ogg` | Software interface back (2575) | 1.2s |
| `ui_tab_switch.ogg` | Interface option select (2573) | 1.6s |
| `ui_build_place.ogg` | Cool interface click tone (2568) | 0.6s |
| `ui_build_cancel.mp3` | Software interface remove (2576) | 2.0s |
| `ui_error.ogg` | Click error (1110) | 0.5s |
| `ui_shop_buy.ogg` | Clinking coins (1993) | 1.0s |
| `ui_shop_sell.ogg` | Coins handling (1939) | 1.1s |

### 事件 sfx/event（6）

| 文件 | 来源 | 时长 |
|:--|:--|:--|
| `evt_hunger.mp3` | Classic alarm (995) | 3.0s |
| `evt_disease.mp3` | Retro game emergency alarm (1000) | 2.9s |
| `evt_research_done.mp3` | Correct answer reward (952) | 1.5s |
| `evt_day_start.mp3` | Rooster crowing (2462) | 2.9s |
| `evt_arrival.ogg` | Unlock game notification (253) | 1.2s |
| `evt_plaza_finale.mp3` | Huge crowd cheering victory (462) | 8.0s |

---

## 还缺的

### 音乐（0 / 4）

**Mixkit 的 music 分类只有短通知音，没有完整 BGM。**

需要另找：

| 需要 | 建议来源 | 授权 |
|:--|:--|:--|
| `mus_menu` 主菜单 | Pixabay Music / Incompetech | 免署名 / 需署名 |
| `mus_day` 日间 | 同上 | 同上 |
| `mus_night` 夜间 | 同上 | 同上 |
| `mus_plaza` 篝火晚会 | **建议定制** | — |

**`mus_plaza` 是全游戏唯一的高潮时刻，强烈建议专门做一首，不要用素材库凑。**

### 音效（3 条）

| 缺的 | 原因 |
|:--|:--|
| `sfx_tree_fall` | 现在用的「树枝断裂」，**真正的树倒声应更长更重** |
| `sfx_mine_stone` | 现在用金属敲击代替，**石头应该是闷响不是清脆** |
| `sfx_harvest_crop` | 现在用硬币声代替，**摘菜应该是叶茎断裂声** |

---

## 技术说明

| 项 | 值 |
|:--|:--|
| 采样率 | 44.1kHz |
| 声道 | 立体声（原文件如此） |
| 格式 | ≤2s 用 OGG Vorbis，>2s 用 MP3 |
| 裁剪 | 音效 ≤4s，环境音 ≤60s，末尾 0.3s 淡出 |
| 总体积 | **5.5 MB**（原始 WAV 151MB，压缩到 3.6%） |

**注意：这些是立体声素材，如果引擎要做 3D 定位，需要转成单声道。** 那一步留给音频实现阶段处理。

---

## 替换时要做的

1. 从 Mixkit 重新下载对应编号的 WAV（编号见上表括号）
2. 按同样的规则裁长 + 转码
3. 覆盖同名文件即可，**代码里不用改任何东西**（文件名就是 ID）
