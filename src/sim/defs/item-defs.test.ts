import { describe, expect, it } from 'vitest';
import { EnemyKindId, Rarity, SlotId, type SlotIdValue } from '../ids';
import {
  BOSS_UNIQUE_IDS,
  ITEM_TABLE,
  RARITY_COLORS,
  START_BOW_ID,
  START_SWORD_ID,
  TIER_COLORS,
  sellValue,
  shopStock,
} from './item-defs';

const SLOT_MODEL: Record<SlotIdValue, string> = {
  [SlotId.WEAPON]: 'sword',
  [SlotId.BOW]: 'bow',
  [SlotId.HELMET]: 'helmet',
  [SlotId.ARMOR]: 'armor',
  [SlotId.BOOTS]: 'boots',
  [SlotId.RING]: 'ring',
  [SlotId.AMULET]: 'amulet',
};

describe('ITEM_TABLE catalog invariants', () => {
  it('has at least 70 defs and ids equal to indices', () => {
    expect(ITEM_TABLE.length).toBeGreaterThanOrEqual(70);
    ITEM_TABLE.forEach((def, i) => expect(def.id).toBe(i));
  });

  it('keeps the starting items stable at ids 0 and 1', () => {
    expect(START_SWORD_ID).toBe(0);
    expect(START_BOW_ID).toBe(1);
    expect(ITEM_TABLE[0].name).toBe('Crude Sword');
    expect(ITEM_TABLE[0].slot).toBe(SlotId.WEAPON);
    expect(ITEM_TABLE[0].tier).toBe(0);
    expect(ITEM_TABLE[1].name).toBe('Crude Bow');
    expect(ITEM_TABLE[1].slot).toBe(SlotId.BOW);
    expect(ITEM_TABLE[1].tier).toBe(0);
  });

  it('covers every slot at every tier (non-unique)', () => {
    for (let slot = 0; slot < 7; slot++) {
      for (let tier = 0; tier < 6; tier++) {
        const found = ITEM_TABLE.some(
          (d) => !d.unique && d.slot === slot && d.tier === tier
        );
        expect(found, `slot ${slot} tier ${tier}`).toBe(true);
      }
    }
  });

  it('era-gates each item by its tier (era === tier)', () => {
    for (const def of ITEM_TABLE) {
      expect(def.era, def.name).toBe(def.tier);
    }
  });

  it('uses a valid modelKind matching each slot, and a name + desc per def', () => {
    for (const def of ITEM_TABLE) {
      expect(def.modelKind, def.name).toBe(SLOT_MODEL[def.slot]);
      expect(def.name.length).toBeGreaterThan(2);
      expect(def.desc.length).toBeGreaterThan(5);
    }
  });

  it('prices all non-uniques (goldCost > 0) and weapons follow the damage curve', () => {
    const curve = [4, 9, 18, 36, 70, 140];
    for (const def of ITEM_TABLE) {
      if (!def.unique) expect(def.goldCost, def.name).toBeGreaterThan(0);
    }
    for (let tier = 0; tier < 6; tier++) {
      const weapons = ITEM_TABLE.filter(
        (d) => !d.unique && d.slot === SlotId.WEAPON && d.tier === tier
      );
      const budget = weapons.reduce((a, b) => (a.goldCost <= b.goldCost ? a : b));
      expect(budget.baseStats.damage).toBe(curve[tier]);
    }
  });

  it('maps every boss to a unique legendary def (goldCost 0, correct slot)', () => {
    const expected: Array<[number, SlotIdValue]> = [
      [EnemyKindId.TREANT_BOSS, SlotId.BOW],
      [EnemyKindId.FROST_GIANT_BOSS, SlotId.ARMOR],
      [EnemyKindId.TOMB_COLOSSUS_BOSS, SlotId.AMULET],
      [EnemyKindId.INFERNAL_DRAKE_BOSS, SlotId.WEAPON],
      [EnemyKindId.BLACK_CASTELLAN_BOSS, SlotId.HELMET],
      [EnemyKindId.MIRE_WARDEN_BOSS, SlotId.RING],
      [EnemyKindId.KORRGAX_BOSS, SlotId.WEAPON],
      [EnemyKindId.STORM_TITAN_BOSS, SlotId.BOOTS],
    ];
    expect(Object.keys(BOSS_UNIQUE_IDS)).toHaveLength(8);
    for (const [boss, slot] of expected) {
      const defId = BOSS_UNIQUE_IDS[boss];
      expect(defId, `boss ${boss}`).toBeTypeOf('number');
      const def = ITEM_TABLE[defId];
      expect(def.unique).toBe(true);
      expect(def.goldCost).toBe(0);
      expect(def.slot).toBe(slot);
    }
  });

  it('exposes UI colors for all tiers and rarities', () => {
    for (let t = 0; t < 6; t++) expect(TIER_COLORS[t as 0]).toMatch(/^#/);
    for (let r = 0; r < 4; r++) expect(RARITY_COLORS[r as 0]).toMatch(/^#/);
  });
});

describe('shopStock', () => {
  it('filters by era and never includes uniques or free items', () => {
    const medieval = shopStock(0);
    expect(medieval.length).toBeGreaterThan(0);
    expect(medieval.every((d) => d.tier === 0)).toBe(true);

    const space = shopStock(5);
    const uniques = ITEM_TABLE.filter((d) => d.unique).length;
    expect(space.length).toBe(ITEM_TABLE.length - uniques);
    expect(space.every((d) => !d.unique && d.goldCost > 0)).toBe(true);
  });

  it('grows monotonically with era', () => {
    let prev = 0;
    for (let era = 0; era < 6; era++) {
      const n = shopStock(era).length;
      expect(n).toBeGreaterThan(prev);
      prev = n;
    }
  });
});

describe('sellValue', () => {
  it('resells shop items at goldCost × SELL_RATIO × rarity mult, floored', () => {
    const def = ITEM_TABLE[START_SWORD_ID]; // goldCost 20
    expect(sellValue(def, Rarity.COMMON)).toBe(Math.floor(20 * 0.4));
    expect(sellValue(def, Rarity.LEGENDARY)).toBe(Math.floor(20 * 0.4 * 2));
  });

  it('prices drop-only items via tier (15 × 3^tier × rarity mult)', () => {
    const heartwood = ITEM_TABLE[BOSS_UNIQUE_IDS[EnemyKindId.TREANT_BOSS]];
    expect(heartwood.goldCost).toBe(0);
    const base = 15 * Math.pow(3, heartwood.tier);
    expect(sellValue(heartwood, Rarity.COMMON)).toBe(Math.floor(base));
    expect(sellValue(heartwood, Rarity.LEGENDARY)).toBe(Math.floor(base * 2));
  });
});
