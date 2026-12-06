import type { CropSeed, CropType, DishType, SupplyType } from './contracts.ts';
import heldItems from '../models/crops/held-items.glb.meta.json';

const PRODUCE_MESHES: Record<CropType, string> = {
  blueberry: '01a1efdb-b959-71b1-8ad3-626e46b86571',
  cabbage: '01a1efdb-b95a-728a-a024-f379aab2575d',
  corn: '01a1efdb-b95a-728a-a024-f37ab37d2a39',
  leek: '01a1efdb-b95a-728a-a024-f37bb4b5d99b',
  potato: '01a1efdb-b95a-728a-a024-f37c1b678212',
  sugarcane: '01a1efdb-b95a-728a-a024-f37d509080e4',
  tomato: '01a1efdb-b95a-728a-a024-f37ef58dcc91',
  wheat: '01a1efdb-b95a-728a-a024-f37ffe23b2c3',
};

const SEED_ITEM_MESHES: Record<CropSeed, string> = {
  cabbageSeed: '01a1f3fb-2a1f-7238-8ac3-04ff43534a5d',
  tomatoSeed: '01a1f3fb-2a1f-7238-8ac3-0500af905f71',
  sugarcaneSeed: '01a1f3fb-2a1f-7238-8ac3-050119a3cf20',
  leekSeed: '01a1f3fb-2a1f-7238-8ac3-0502ef916604',
  potatoSeed: '01a1f3fb-2a1f-7238-8ac3-05034adfa5ea',
  wheatSeed: '01a1f3fb-2a1f-7238-8ac3-05043a3917b5',
  cornSeed: '01a1f3fb-2a1f-7238-8ac3-05053e8b8930',
};

const FOOD_AND_SUPPLY_MESHES = {
  blueberryWine: '01a1f41a-056b-7fa4-adad-548a24188318',
  flour: '01a1f41a-056b-7fa4-adad-548b2ae46ec1',
  cheese: '01a1f41a-056b-7fa4-adad-548c9277b8b5',
  chickenMeat: '01a1f41a-056b-7fa4-adad-548d6764b801',
  beef: '01a1f41a-056b-7fa4-adad-548ecdf554fa',
  pork: '01a1f41a-056b-7fa4-adad-548f92b44e99',
  sugar: '01a1f41a-056b-7fa4-adad-54901049b389',
  lambChopStew: '01a1fa01-d067-7fe2-88de-cfb33287de32',
  // 三道新菜暂时借用同类菜品的 3D 模型（目前只有 2D 图标，缺手持模型）
  beefSteak: '01a1fa01-d067-7fe2-88de-cfb33287de32',
  chickenRings: '01a1fa01-d067-7fe2-88de-cfb33287de32',
  iberianHam: '01a1fa01-d067-7fe2-88de-cfb33287de32',
  mutton: '01a1fa01-d067-7fe2-88de-cfb42d633b6a',
  wool: '01a1fa01-d067-7fe2-88de-cfb55560f7a9',
} satisfies Partial<Record<SupplyType | DishType, string>>;

const PROP_NAMES = new Set(['hammer', 'axe', 'pickaxe', 'medicine', 'components']);
const importedMeshes = heldItems.subAssets.flatMap(asset =>
  asset.kind === 'mesh' && asset.name ? [{ name: asset.name, guid: asset.guid }] : []);
export const ITEM_CARD_MESHES: Readonly<Record<string, string>> = {
  ...PRODUCE_MESHES, ...SEED_ITEM_MESHES, ...FOOD_AND_SUPPLY_MESHES,
};
// Keep the existing warehouse packing assignments even when more items gain a world-space card.
export const CARRIED_ITEM_CARD_MESHES = new Map(importedMeshes.filter(asset => !PROP_NAMES.has(asset.name)).map(asset => [asset.name, asset.guid]));
export const ITEM_PROP_MESHES = new Map(importedMeshes.filter(asset => PROP_NAMES.has(asset.name)).map(asset => [asset.name, asset.guid]));
