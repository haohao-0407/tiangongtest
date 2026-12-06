import { describe, expect, it } from 'vitest';
import { RESOURCE_TYPES, TOOL_KINDS } from '../contracts.ts';
import { CARRIED_ITEM_CARD_MESHES, ITEM_CARD_MESHES, ITEM_PROP_MESHES } from '../item-cards.ts';
import { packageSize } from '../warehouse.ts';

describe('inventory item meshes', () => {
  it('provides a model or card for every item other than the native dirt voxel', () => {
    const items = [...RESOURCE_TYPES.filter(resource => resource !== 'dirt'), ...TOOL_KINDS];
    expect(items.filter(item => !Object.hasOwn(ITEM_CARD_MESHES, item)
      && !CARRIED_ITEM_CARD_MESHES.has(item) && !ITEM_PROP_MESHES.has(item))).toEqual([]);
    expect(TOOL_KINDS.every(tool => ITEM_PROP_MESHES.has(tool))).toBe(true);
  });

  it('keeps the packing size of materials that gained a holding card', () => {
    const materials = ['wood', 'stone', 'cloth', 'plank'] as const;
    expect(materials.every(resource => CARRIED_ITEM_CARD_MESHES.has(resource))).toBe(true);
    expect(materials.map(packageSize)).toEqual([4, 4, 2, 2]);
  });
});
