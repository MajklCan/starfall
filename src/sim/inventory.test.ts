import { describe, expect, it } from 'vitest';
import { ECONOMY, PLAYER, secondsToTicks } from '../config';
import { Health, Position } from './components';
import { BuildingDefId, EnemyKindId, EraId, Rarity, ResourceId, SlotId } from './ids';
import { BOSS_UNIQUE_IDS, ITEM_TABLE } from './defs/item-defs';
import {
  addToInventory,
  applyBuyItem,
  applyBuyPotion,
  applyDropItem,
  applyEquip,
  applySellItem,
  applyUnequip,
  applyUsePotion,
  computeDerivedStats,
  rollItem,
  sellValue,
} from './inventory';
import type { SimWorld } from './types';
import { createSimWorld } from './world';

// Catalog layout (item-defs.ts): tier block = tier*12; +0 budget weapon,
// +1 budget bow, +2 premium weapon, +4 helmet, +5 heavy armor, +7 boots.
const T0_PREM_WEAPON = 2;
const T0_HELMET = 4;
const T0_ARMOR = 5;
const T0_BOOTS = 7;
const T1_WEAPON = 12;
const T1_PREM_WEAPON = 14;

function errors(world: SimWorld) {
  return world.events.filter((e) => e.kind === 'error');
}

function cues(world: SimWorld, kind: string) {
  return world.soundCues.filter((c) => c.kind === kind);
}

describe('starting kit + derived stats', () => {
  it('equips COMMON Crude Sword + Crude Bow and aggregates their damage', () => {
    const world = createSimWorld(7);
    const sword = world.player.equipment[SlotId.WEAPON];
    const bow = world.player.equipment[SlotId.BOW];
    expect(sword?.defId).toBe(0);
    expect(sword?.rarity).toBe(Rarity.COMMON);
    expect(bow?.defId).toBe(1);
    expect(bow?.rarity).toBe(Rarity.COMMON);
    expect(world.stats.meleeDamage).toBe(PLAYER.BASE_MELEE_DAMAGE + (sword?.stats.damage ?? 0));
    expect(world.stats.rangedDamage).toBe(PLAYER.BASE_RANGED_DAMAGE + (bow?.stats.damage ?? 0));
    expect(Health.max[world.player.eid]).toBe(world.stats.maxHp);
  });

  it('adds level-up bonuses to hp and both damage stats', () => {
    const world = createSimWorld(7);
    world.player.level = 5;
    const sword = world.player.equipment[SlotId.WEAPON];
    const s = computeDerivedStats(world);
    expect(s.maxHp).toBe(PLAYER.BASE_HP + 4 * PLAYER.HP_PER_LEVEL);
    expect(s.meleeDamage).toBe(
      PLAYER.BASE_MELEE_DAMAGE + 4 * PLAYER.DAMAGE_PER_LEVEL + (sword?.stats.damage ?? 0)
    );
  });

  it('equipping armor raises maxHp and damageReduction; unequip clamps hp', () => {
    const world = createSimWorld(7);
    const armor = rollItem(world, T0_ARMOR, Rarity.LEGENDARY);
    expect(addToInventory(world, armor)).toBe(true);
    const before = world.stats.maxHp;
    applyEquip(world, 0);
    expect(world.stats.maxHp).toBe(before + (armor.stats.maxHp ?? 0));
    const a = armor.stats.armor ?? 0;
    expect(world.stats.damageReduction).toBeCloseTo(a / (a + 50), 5);

    Health.hp[world.player.eid] = world.stats.maxHp; // full
    applyUnequip(world, SlotId.ARMOR);
    expect(world.stats.maxHp).toBe(before);
    expect(Health.hp[world.player.eid]).toBeLessThanOrEqual(world.stats.maxHp);
    expect(errors(world)).toHaveLength(0);
  });

  it('floors attackSpeed at 0.4 and caps damageReduction at 0.8', () => {
    const world = createSimWorld(7);
    world.player.inventory[0] = { uid: 9001, defId: 8, rarity: Rarity.COMMON, stats: { attackSpeed: -2 } };
    applyEquip(world, 0);
    expect(world.stats.attackSpeed).toBe(0.4);
    world.player.inventory[1] = { uid: 9002, defId: T0_ARMOR, rarity: Rarity.COMMON, stats: { armor: 100000 } };
    applyEquip(world, 1);
    expect(world.stats.damageReduction).toBe(0.8);
  });

  it('takes the max projectileSpeed instead of summing', () => {
    const world = createSimWorld(7);
    world.player.inventory[0] = { uid: 9003, defId: 3, rarity: Rarity.COMMON, stats: { damage: 4, projectileSpeed: 14 } };
    applyEquip(world, 0);
    expect(world.stats.projectileSpeed).toBe(14);
  });
});

describe('rollItem', () => {
  it('is deterministic for the same seed and respects forced rarity', () => {
    const a = createSimWorld(42);
    const b = createSimWorld(42);
    const ra = rollItem(a, T1_PREM_WEAPON, Rarity.EPIC);
    const rb = rollItem(b, T1_PREM_WEAPON, Rarity.EPIC);
    expect(ra.rarity).toBe(Rarity.EPIC);
    expect(ra.stats).toEqual(rb.stats);
    expect(ra.uid).toBe(rb.uid);
  });

  it('jitters every stat within base × rarityMult × [0.9, 1.1] and rounds sensibly', () => {
    const world = createSimWorld(123);
    const def = ITEM_TABLE[T1_PREM_WEAPON];
    for (let i = 0; i < 30; i++) {
      const roll = rollItem(world, T1_PREM_WEAPON, Rarity.EPIC);
      for (const [key, value] of Object.entries(roll.stats)) {
        const base = (def.baseStats as Record<string, number>)[key];
        expect(value).toBeGreaterThanOrEqual(base * 1.55 * 0.9 - 0.51);
        expect(value).toBeLessThanOrEqual(base * 1.55 * 1.1 + 0.51);
      }
      expect(Number.isInteger(roll.stats.damage)).toBe(true);
    }
  });

  it('rolls only valid rarities when unforced and forces LEGENDARY for uniques', () => {
    const world = createSimWorld(5);
    for (let i = 0; i < 40; i++) {
      const roll = rollItem(world, T0_HELMET);
      expect(roll.rarity).toBeGreaterThanOrEqual(0);
      expect(roll.rarity).toBeLessThanOrEqual(3);
    }
    const heartwood = rollItem(world, BOSS_UNIQUE_IDS[EnemyKindId.TREANT_BOSS]);
    expect(heartwood.rarity).toBe(Rarity.LEGENDARY);
  });
});

describe('equip / unequip', () => {
  it('swaps the previous same-slot item back into the freed inventory slot', () => {
    const world = createSimWorld(7);
    const startSword = world.player.equipment[SlotId.WEAPON];
    const newSword = rollItem(world, T1_WEAPON, Rarity.COMMON);
    addToInventory(world, newSword);
    applyEquip(world, 0);
    expect(world.player.equipment[SlotId.WEAPON]?.uid).toBe(newSword.uid);
    expect(world.player.inventory[0]?.uid).toBe(startSword?.uid);
    applyEquip(world, 0); // round-trip
    expect(world.player.equipment[SlotId.WEAPON]?.uid).toBe(startSword?.uid);
    expect(world.player.inventory[0]?.uid).toBe(newSword.uid);
    expect(errors(world)).toHaveLength(0);
    expect(cues(world, 'equip')).toHaveLength(2);
  });

  it('errors (no mutation) on empty inventory slot or empty equipment slot', () => {
    const world = createSimWorld(7);
    applyEquip(world, 3);
    applyUnequip(world, SlotId.HELMET);
    expect(errors(world)).toHaveLength(2);
    expect(cues(world, 'error')).toHaveLength(2);
    expect(world.player.inventory.every((s) => s === null)).toBe(true);
  });

  it('refuses to unequip into a full inventory', () => {
    const world = createSimWorld(7);
    for (let i = 0; i < world.player.inventory.length; i++) {
      world.player.inventory[i] = rollItem(world, T0_BOOTS, Rarity.COMMON);
    }
    applyUnequip(world, SlotId.WEAPON);
    expect(errors(world)).toHaveLength(1);
    expect(world.player.equipment[SlotId.WEAPON]).not.toBeNull();

    world.player.inventory.splice(5, 1, null); // free exactly slot 5
    applyUnequip(world, SlotId.WEAPON);
    expect(world.player.equipment[SlotId.WEAPON]).toBeNull();
    expect(world.player.inventory[5]?.defId).toBe(0);
  });
});

describe('potions', () => {
  it('heals, consumes normal potions before greater, and gates on cooldown', () => {
    const world = createSimWorld(7);
    const eid = world.player.eid;
    Health.hp[eid] = world.stats.maxHp - 80;
    world.player.potions = 2;
    world.player.greaterPotions = 1;

    applyUsePotion(world);
    expect(Health.hp[eid]).toBeCloseTo(world.stats.maxHp - 80 + PLAYER.POTION_HEAL, 3);
    expect(world.player.potions).toBe(1);
    expect(world.player.greaterPotions).toBe(1);
    expect(world.player.potionCd).toBe(secondsToTicks(PLAYER.POTION_COOLDOWN_S));
    expect(cues(world, 'potion')).toHaveLength(1);

    applyUsePotion(world); // still on cooldown
    expect(world.player.potions).toBe(1);
    expect(errors(world)).toHaveLength(1);

    world.player.potionCd = 0;
    world.player.potions = 0;
    applyUsePotion(world); // greater, clamped to max
    expect(Health.hp[eid]).toBe(world.stats.maxHp);
    expect(world.player.greaterPotions).toBe(0);

    world.player.potionCd = 0;
    applyUsePotion(world); // none left
    expect(errors(world)).toHaveLength(2);
  });
});

describe('shop buy/sell', () => {
  it('requires a Blacksmith, era-unlocked stock, gold, and inventory space', () => {
    const world = createSimWorld(7);
    world.bank[ResourceId.GOLD] = 200;

    applyBuyItem(world, 0); // no blacksmith
    expect(errors(world)).toHaveLength(1);
    expect(world.bank[ResourceId.GOLD]).toBe(200);

    world.buildings.push({ uid: 99, defId: BuildingDefId.BLACKSMITH, x: 0, y: 0 });
    applyBuyItem(world, T1_WEAPON); // tier 1, era still MEDIEVAL
    expect(errors(world)).toHaveLength(2);

    applyBuyItem(world, 0); // Crude Sword, 20 gold
    expect(world.bank[ResourceId.GOLD]).toBe(180);
    expect(world.player.inventory[0]?.defId).toBe(0);
    expect(cues(world, 'buy')).toHaveLength(1);

    world.bank[ResourceId.GOLD] = 5;
    applyBuyItem(world, 0); // too poor
    expect(errors(world)).toHaveLength(3);
    expect(world.bank[ResourceId.GOLD]).toBe(5);

    world.bank[ResourceId.GOLD] = 1000;
    for (let i = 0; i < world.player.inventory.length; i++) {
      if (!world.player.inventory[i]) world.player.inventory[i] = rollItem(world, T0_BOOTS, Rarity.COMMON);
    }
    applyBuyItem(world, 0); // inventory full
    expect(errors(world)).toHaveLength(4);
    expect(world.bank[ResourceId.GOLD]).toBe(1000);
  });

  it('unlocks higher tiers as the era advances', () => {
    const world = createSimWorld(7);
    world.buildings.push({ uid: 1, defId: BuildingDefId.BLACKSMITH, x: 0, y: 0 });
    world.era = EraId.STEAM;
    world.bank[ResourceId.GOLD] = ITEM_TABLE[T1_WEAPON].goldCost;
    applyBuyItem(world, T1_WEAPON);
    expect(errors(world)).toHaveLength(0);
    expect(world.bank[ResourceId.GOLD]).toBe(0);
    expect(world.player.inventory[0]?.defId).toBe(T1_WEAPON);
  });

  it('sells for sellValue and clears the slot', () => {
    const world = createSimWorld(7);
    const item = rollItem(world, T0_PREM_WEAPON, Rarity.RARE);
    addToInventory(world, item);
    const expected = sellValue(ITEM_TABLE[T0_PREM_WEAPON], Rarity.RARE);
    applySellItem(world, 0);
    expect(world.bank[ResourceId.GOLD]).toBe(expected);
    expect(world.player.inventory[0]).toBeNull();
    expect(cues(world, 'sell')).toHaveLength(1);

    applySellItem(world, 0); // empty slot
    expect(errors(world)).toHaveLength(1);
    expect(world.bank[ResourceId.GOLD]).toBe(expected);
  });

  it('buyPotion needs the Apothecary, and greater needs the Electric era', () => {
    const world = createSimWorld(7);
    world.bank[ResourceId.GOLD] = 1000;

    applyBuyPotion(world, false); // no apothecary
    expect(errors(world)).toHaveLength(1);

    world.buildings.push({ uid: 2, defId: BuildingDefId.APOTHECARY, x: 1, y: 1 });
    applyBuyPotion(world, false);
    expect(world.player.potions).toBe(2); // starts with 1
    expect(world.bank[ResourceId.GOLD]).toBe(1000 - ECONOMY.POTION_COST);

    applyBuyPotion(world, true); // era gate
    expect(errors(world)).toHaveLength(2);
    expect(world.player.greaterPotions).toBe(0);

    world.era = EraId.ELECTRIC;
    applyBuyPotion(world, true);
    expect(world.player.greaterPotions).toBe(1);
    expect(world.bank[ResourceId.GOLD]).toBe(1000 - ECONOMY.POTION_COST - ECONOMY.GREATER_POTION_COST);
  });
});

describe('dropItem', () => {
  it('moves the item to groundItems near the player with LOOT_TTL', () => {
    const world = createSimWorld(7);
    const item = rollItem(world, T0_BOOTS, Rarity.COMMON);
    addToInventory(world, item);
    applyDropItem(world, 0);

    expect(world.player.inventory[0]).toBeNull();
    expect(world.groundItems).toHaveLength(1);
    const g = world.groundItems[0];
    expect(g.item?.uid).toBe(item.uid);
    expect(g.gold).toBe(0);
    expect(g.ttlTicks).toBe(secondsToTicks(ECONOMY.LOOT_TTL_S));
    const d = Math.hypot(g.x - Position.x[world.player.eid], g.y - Position.y[world.player.eid]);
    expect(d).toBeGreaterThan(PLAYER.PICKUP_MAGNET_RADIUS); // not re-vacuumed
    expect(d).toBeLessThan(2.5);

    applyDropItem(world, 0); // now empty
    expect(errors(world)).toHaveLength(1);
    expect(world.groundItems).toHaveLength(1);
  });
});
