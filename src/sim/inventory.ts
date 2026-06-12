/**
 * Items: stat aggregation, rolls, inventory/equipment ops, potions, shop
 * buy/sell.
 *
 * ⚠ STUB — owned by the `sim-items` agent (phase 1). Replace wholesale.
 * Export signatures are the contract (docs/CONTRACTS.md §items);
 * world.ts and combat.ts already call them.
 */

import { PLAYER } from '../config';
import type { RarityValue, SlotIdValue } from './ids';
import type { DerivedStats, ItemInstance, SimWorld } from './types';

/** base (config.PLAYER) + level bonuses + equipped item stats. */
export function computeDerivedStats(world: SimWorld): DerivedStats {
  void world;
  return {
    maxHp: PLAYER.BASE_HP,
    hpRegen: PLAYER.BASE_HP_REGEN,
    moveSpeed: PLAYER.BASE_MOVE_SPEED,
    meleeDamage: PLAYER.BASE_MELEE_DAMAGE,
    rangedDamage: PLAYER.BASE_RANGED_DAMAGE,
    attackSpeed: 1,
    critChance: PLAYER.BASE_CRIT,
    damageReduction: 0,
    projectileSpeed: PLAYER.PROJECTILE_BASE_SPEED,
  };
}

/** Crude Sword + Crude Bow, equipped. Called once from createSimWorld. */
export function grantStartingKit(world: SimWorld): void {
  void world;
}

/** Roll an instance: rarity (weighted, optionally boosted), stats × mult × jitter. */
export function rollItem(
  world: SimWorld,
  defId: number,
  forcedRarity?: RarityValue
): ItemInstance {
  void forcedRarity;
  return { uid: world.nextUid++, defId, rarity: 0, stats: {} };
}

/** Place in first free slot. False (and no mutation) when full. */
export function addToInventory(world: SimWorld, item: ItemInstance): boolean {
  void world; void item;
  return false;
}

export function applyEquip(world: SimWorld, invIdx: number): void {
  void world; void invIdx;
}

export function applyUnequip(world: SimWorld, slot: SlotIdValue): void {
  void world; void slot;
}

export function applyUsePotion(world: SimWorld): void {
  void world;
}

export function applyBuyItem(world: SimWorld, defId: number): void {
  void world; void defId;
}

export function applySellItem(world: SimWorld, invIdx: number): void {
  void world; void invIdx;
}

export function applyBuyPotion(world: SimWorld, greater: boolean): void {
  void world; void greater;
}

export function applyDropItem(world: SimWorld, invIdx: number): void {
  void world; void invIdx;
}
