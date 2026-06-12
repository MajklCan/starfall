/**
 * The item catalog: ~60–75 defs across 7 slots × 6 tiers + 4 boss uniques.
 *
 * ⚠ STUB — owned by the `sim-items` agent (phase 1). Replace wholesale.
 * Contract: docs/CONTRACTS.md §items. IDs are stable save data — append only.
 */

import { SlotId, TierId, type RarityValue, type TierIdValue } from '../ids';
import type { ItemDef } from '../types';

/** Stable ids: index into this table. */
export const ITEM_TABLE: ItemDef[] = [
  {
    id: 0,
    name: 'Crude Sword',
    slot: SlotId.WEAPON,
    tier: TierId.CRUDE,
    era: 0,
    baseStats: { damage: 4 },
    goldCost: 20,
    modelKind: 'sword',
    desc: 'Hammered from a hull strut. It cuts, mostly.',
  },
  {
    id: 1,
    name: 'Crude Bow',
    slot: SlotId.BOW,
    tier: TierId.CRUDE,
    era: 0,
    baseStats: { damage: 3 },
    goldCost: 20,
    modelKind: 'bow',
    desc: 'Sapling wood and parachute cord.',
  },
];

export const START_SWORD_ID = 0;
export const START_BOW_ID = 1;

/** UI colors. */
export const TIER_COLORS: Record<TierIdValue, string> = {
  0: '#9c8a6e', 1: '#b8b8c0', 2: '#7fd4ff', 3: '#5cb8e8', 4: '#a98ee0', 5: '#6ef0ff',
};
export const RARITY_COLORS: Record<RarityValue, string> = {
  0: '#c8c8c8', 1: '#4fa8ff', 2: '#c46bff', 3: '#ffb83d',
};

/** Blacksmith stock: non-unique, goldCost > 0, def.era ≤ era. */
export function shopStock(era: number): ItemDef[] {
  return ITEM_TABLE.filter((d) => !d.unique && d.goldCost > 0 && d.era <= era);
}
