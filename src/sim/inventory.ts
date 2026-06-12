/**
 * Items: stat aggregation, rolls, inventory/equipment ops, potions, shop
 * buy/sell. Contract: docs/CONTRACTS.md §items.
 *
 * Every invalid op pushes an `error` event with a human message + `error`
 * cue and mutates NOTHING. Valid ops mutate, recompute world.stats, clamp
 * Health.hp to the new max, and push their cue.
 */

import { ECONOMY, PLAYER, secondsToTicks } from '../config';
import { Health, Position } from './components';
import {
  BuildingDefId,
  EraId,
  RARITY_MULT,
  RARITY_NAMES,
  Rarity,
  ResourceId,
  SlotId,
  type RarityValue,
  type SlotIdValue,
} from './ids';
import {
  pushEvent,
  pushSoundCue,
  type DerivedStats,
  type ItemInstance,
  type ItemStats,
  type PartialItemStats,
  type SimWorld,
} from './types';
import { ITEM_TABLE, START_BOW_ID, START_SWORD_ID, sellValue } from './defs/item-defs';

export { sellValue };

// ── Derived stats ───────────────────────────────────────────────────────────

/** base (config.PLAYER) + level bonuses + equipped item stats. */
export function computeDerivedStats(world: SimWorld): DerivedStats {
  const p = world.player;
  const lvl = p.level - 1;
  let maxHp = PLAYER.BASE_HP + lvl * PLAYER.HP_PER_LEVEL;
  let hpRegen = PLAYER.BASE_HP_REGEN;
  let moveSpeed = PLAYER.BASE_MOVE_SPEED;
  let meleeDamage = PLAYER.BASE_MELEE_DAMAGE + lvl * PLAYER.DAMAGE_PER_LEVEL;
  let rangedDamage = PLAYER.BASE_RANGED_DAMAGE + lvl * PLAYER.DAMAGE_PER_LEVEL;
  let attackSpeedBonus = 0;
  let critChance = PLAYER.BASE_CRIT;
  let armor = 0;
  let projectileSpeed: number = PLAYER.PROJECTILE_BASE_SPEED;

  for (let slot = 0; slot < p.equipment.length; slot++) {
    const item = p.equipment[slot];
    if (!item) continue;
    const s = item.stats;
    if (s.damage) {
      if (slot === SlotId.BOW) rangedDamage += s.damage;
      else meleeDamage += s.damage;
    }
    if (s.attackSpeed) attackSpeedBonus += s.attackSpeed;
    if (s.critChance) critChance += s.critChance;
    // Bow projectile speed replaces the base — take the max.
    if (s.projectileSpeed) projectileSpeed = Math.max(projectileSpeed, s.projectileSpeed);
    if (s.armor) armor += s.armor;
    if (s.maxHp) maxHp += s.maxHp;
    if (s.moveSpeed) moveSpeed += s.moveSpeed;
    if (s.hpRegen) hpRegen += s.hpRegen;
  }

  return {
    maxHp,
    hpRegen,
    moveSpeed,
    meleeDamage,
    rangedDamage,
    attackSpeed: Math.max(0.4, 1 + attackSpeedBonus),
    critChance: Math.min(1, critChance),
    damageReduction: Math.min(0.8, armor / (armor + 50)),
    projectileSpeed,
  };
}

/** Recompute world.stats and clamp player hp to the (possibly lower) new max. */
function refreshStats(world: SimWorld): void {
  world.stats = computeDerivedStats(world);
  const eid = world.player.eid;
  if (eid >= 0) {
    Health.max[eid] = world.stats.maxHp;
    if (Health.hp[eid] > world.stats.maxHp) Health.hp[eid] = world.stats.maxHp;
  }
}

function fail(world: SimWorld, text: string): void {
  pushEvent(world, { kind: 'error', text });
  pushSoundCue(world, 'error');
}

function hasBuilt(world: SimWorld, defId: number): boolean {
  return world.buildings.some((b) => b.defId === defId);
}

// ── Rolling ─────────────────────────────────────────────────────────────────

/** Fixed iteration order keeps rolls deterministic for a given rng state. */
const STAT_KEYS: readonly (keyof ItemStats)[] = [
  'damage', 'attackSpeed', 'critChance', 'projectileSpeed',
  'armor', 'maxHp', 'moveSpeed', 'hpRegen',
];
const INT_STATS: ReadonlySet<keyof ItemStats> = new Set(['damage', 'armor', 'maxHp']);

/** Drop/shop rarity weights: Common/Rare/Epic/Legendary. */
function rollRarity(world: SimWorld): RarityValue {
  const r = world.rng.next() * 100;
  if (r < 70) return Rarity.COMMON;
  if (r < 90) return Rarity.RARE;
  if (r < 98) return Rarity.EPIC;
  return Rarity.LEGENDARY;
}

/** Roll an instance: rarity (weighted, optionally forced), stats × mult × jitter. */
export function rollItem(
  world: SimWorld,
  defId: number,
  forcedRarity?: RarityValue
): ItemInstance {
  const def = ITEM_TABLE[defId];
  if (!def) {
    // Programmer error (bad defId) — keep the sim alive with an inert instance.
    return { uid: world.nextUid++, defId, rarity: Rarity.COMMON, stats: {} };
  }
  const rarity: RarityValue = def.unique
    ? Rarity.LEGENDARY
    : forcedRarity ?? rollRarity(world);
  const mult = RARITY_MULT[rarity];
  const stats: PartialItemStats = {};
  for (const key of STAT_KEYS) {
    const base = def.baseStats[key];
    if (base === undefined) continue;
    const jitter = 0.9 + world.rng.next() * 0.2;
    const v = base * mult * jitter;
    stats[key] = INT_STATS.has(key) ? Math.max(1, Math.round(v)) : Math.round(v * 100) / 100;
  }
  return { uid: world.nextUid++, defId, rarity, stats };
}

/** Crude Sword + Crude Bow (COMMON rolls), equipped. Called once from createSimWorld. */
export function grantStartingKit(world: SimWorld): void {
  world.player.equipment[SlotId.WEAPON] = rollItem(world, START_SWORD_ID, Rarity.COMMON);
  world.player.equipment[SlotId.BOW] = rollItem(world, START_BOW_ID, Rarity.COMMON);
  world.stats = computeDerivedStats(world);
}

// ── Inventory / equipment ops ───────────────────────────────────────────────

/** Place in first free slot. False (and no mutation) when full. */
export function addToInventory(world: SimWorld, item: ItemInstance): boolean {
  const inv = world.player.inventory;
  const free = inv.indexOf(null);
  if (free === -1) return false;
  inv[free] = item;
  return true;
}

/** Equip from inventory; the previous same-slot item swaps into the freed slot. */
export function applyEquip(world: SimWorld, invIdx: number): void {
  const p = world.player;
  const item = p.inventory[invIdx];
  if (!item) return fail(world, 'Nothing to equip there.');
  const def = ITEM_TABLE[item.defId];
  if (!def) return fail(world, 'Unknown item.');
  p.inventory[invIdx] = p.equipment[def.slot] ?? null;
  p.equipment[def.slot] = item;
  refreshStats(world);
  pushSoundCue(world, 'equip');
}

/** Unequip to the first free inventory slot (error when full). */
export function applyUnequip(world: SimWorld, slot: SlotIdValue): void {
  const p = world.player;
  const item = p.equipment[slot];
  if (!item) return fail(world, 'Nothing equipped in that slot.');
  const free = p.inventory.indexOf(null);
  if (free === -1) return fail(world, 'Inventory is full.');
  p.inventory[free] = item;
  p.equipment[slot] = null;
  refreshStats(world);
  pushSoundCue(world, 'equip');
}

// ── Potions ─────────────────────────────────────────────────────────────────

/** Drink a potion (normal first, then greater). Shared cooldown. */
export function applyUsePotion(world: SimWorld): void {
  const p = world.player;
  if (p.potionCd > 0) return fail(world, 'Potion still settling.');
  let heal: number;
  if (p.potions > 0) {
    p.potions--;
    heal = PLAYER.POTION_HEAL;
  } else if (p.greaterPotions > 0) {
    p.greaterPotions--;
    heal = PLAYER.GREATER_POTION_HEAL;
  } else {
    return fail(world, 'No potions left.');
  }
  Health.hp[p.eid] = Math.min(world.stats.maxHp, Health.hp[p.eid] + heal);
  p.potionCd = secondsToTicks(PLAYER.POTION_COOLDOWN_S);
  pushSoundCue(world, 'potion');
}

// ── Shop ────────────────────────────────────────────────────────────────────

/** Buy from the Blacksmith. The instance still ROLLS rarity — shop gambling. */
export function applyBuyItem(world: SimWorld, defId: number): void {
  if (!hasBuilt(world, BuildingDefId.BLACKSMITH)) {
    return fail(world, 'Build a Blacksmith first.');
  }
  const def = ITEM_TABLE[defId];
  if (!def || def.unique || def.goldCost <= 0 || def.era > world.era) {
    return fail(world, 'Not in stock.');
  }
  if (world.bank[ResourceId.GOLD] < def.goldCost) {
    return fail(world, 'Not enough gold.');
  }
  if (!world.player.inventory.includes(null)) {
    return fail(world, 'Inventory is full.');
  }
  world.bank[ResourceId.GOLD] -= def.goldCost;
  const item = rollItem(world, defId);
  addToInventory(world, item);
  pushSoundCue(world, 'buy');
  pushEvent(world, { kind: 'toast', text: `Bought ${def.name} (${RARITY_NAMES[item.rarity]})` });
}

/** Sell an inventory item for gold (see sellValue in defs/item-defs.ts). */
export function applySellItem(world: SimWorld, invIdx: number): void {
  const p = world.player;
  const item = p.inventory[invIdx];
  if (!item) return fail(world, 'Nothing to sell there.');
  const def = ITEM_TABLE[item.defId];
  if (!def) return fail(world, 'Unknown item.');
  const value = sellValue(def, item.rarity);
  p.inventory[invIdx] = null;
  world.bank[ResourceId.GOLD] += value;
  pushSoundCue(world, 'sell');
  pushEvent(world, { kind: 'toast', text: `Sold ${def.name} for ${value} gold` });
}

/** Buy a potion at the Apothecary (greater requires the Electric era). */
export function applyBuyPotion(world: SimWorld, greater: boolean): void {
  if (!hasBuilt(world, BuildingDefId.APOTHECARY)) {
    return fail(world, 'Build an Apothecary first.');
  }
  if (greater && world.era < EraId.ELECTRIC) {
    return fail(world, 'Greater potions unlock in the Electric era.');
  }
  const price = greater ? ECONOMY.GREATER_POTION_COST : ECONOMY.POTION_COST;
  if (world.bank[ResourceId.GOLD] < price) {
    return fail(world, 'Not enough gold.');
  }
  world.bank[ResourceId.GOLD] -= price;
  if (greater) world.player.greaterPotions++;
  else world.player.potions++;
  pushSoundCue(world, 'buy');
}

// ── Drop ────────────────────────────────────────────────────────────────────

/**
 * Drop an inventory item on the ground at the player's feet — offset just past
 * the pickup-magnet radius so it isn't vacuumed straight back up.
 */
export function applyDropItem(world: SimWorld, invIdx: number): void {
  const p = world.player;
  const item = p.inventory[invIdx];
  if (!item) return fail(world, 'Nothing to drop there.');
  p.inventory[invIdx] = null;
  const angle = world.rng.next() * Math.PI * 2;
  const dist = PLAYER.PICKUP_MAGNET_RADIUS + 0.4;
  const map = world.maps[world.mapId];
  const maxX = (map ? map.width : 48) - 0.5;
  const maxY = (map ? map.height : 48) - 0.5;
  const x = Math.min(maxX, Math.max(0.5, Position.x[p.eid] + Math.cos(angle) * dist));
  const y = Math.min(maxY, Math.max(0.5, Position.y[p.eid] + Math.sin(angle) * dist));
  world.groundItems.push({
    uid: world.nextUid++,
    x,
    y,
    gold: 0,
    item,
    ttlTicks: secondsToTicks(ECONOMY.LOOT_TTL_S),
  });
}
