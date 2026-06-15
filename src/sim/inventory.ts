/**
 * Items: stat aggregation, rolls, inventory/equipment ops, potions, shop
 * buy/sell. Contract: docs/CONTRACTS.md §items.
 *
 * Every invalid op pushes an `error` event with a human message + `error`
 * cue and mutates NOTHING. Valid ops mutate, recompute world.stats, clamp
 * Health.hp to the new max, and push their cue.
 */

import { DIFFICULTY, ECONOMY, EFFECTS, PLAYER, secondsToTicks } from '../config';
import { Health, Position, StatusEffect } from './components';
import {
  BuildingDefId,
  ERA_NAMES,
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
  type ItemDef,
  type ItemInstance,
  type ItemStats,
  type PartialItemStats,
  type SimWorld,
  type WeaponRuntimeFx,
} from './types';
import { ITEM_TABLE, START_BOW_ID, START_SWORD_ID, sellValue } from './defs/item-defs';
import {
  POTION_GREATER_HEALTH_ID,
  POTION_HEALTH_ID,
  addPotion,
  potionCount,
  potionDef,
} from './defs/potion-defs';

export { sellValue };

// ── Derived stats ───────────────────────────────────────────────────────────

/** A weapon/bow with no `weapon` block behaves vanilla — neutral mechanics. */
function neutralFx(): WeaponRuntimeFx {
  return {
    splashRadius: 0,
    splashDamageFrac: 0,
    slowMul: 1,
    slowTicks: 0,
    burnDps: 0,
    burnTicks: 0,
    pierce: 0,
    multishot: 1,
    spreadRad: 0,
    projectileKind: -1,
    shotSpeed: 0,
    attackStyle: 'slash',
    comboLength: 1,
    label: '',
  };
}

/**
 * Resolve an advanced weapon's `weapon` block into concrete sim numbers.
 * Burn dps scales with the equipped weapon's resolved damage so it keeps pace
 * with the player's power curve. `damage` is the slot's final damage stat.
 */
function resolveWeaponFx(def: ItemDef | undefined, damage: number): WeaponRuntimeFx {
  const fx = neutralFx();
  const w = def?.weapon;
  if (!w) return fx;
  if (w.slow) {
    fx.slowMul = w.slow.mul;
    fx.slowTicks = secondsToTicks(w.slow.durationS);
  }
  if (w.burn) {
    fx.burnDps = Math.max(0, damage * w.burn.dpsFrac);
    fx.burnTicks = secondsToTicks(w.burn.durationS);
  }
  if (w.splashRadius && w.splashRadius > 0) {
    fx.splashRadius = w.splashRadius;
    fx.splashDamageFrac = w.splashDamageFrac ?? EFFECTS.DEFAULT_SPLASH_FRAC;
  }
  fx.pierce = w.pierce ?? 0;
  fx.multishot = Math.max(1, w.multishot ?? 1);
  fx.spreadRad = w.spreadRad ?? 0;
  fx.projectileKind = w.projectileKind ?? -1;
  fx.shotSpeed = w.shotSpeed ?? 0;
  fx.attackStyle = w.attackStyle ?? 'slash';
  fx.comboLength = Math.max(1, w.comboLength ?? 1);
  fx.label = w.label ?? '';
  return fx;
}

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
  let maxStamina = PLAYER.BASE_MAX_STAMINA;
  let staminaRegen = 0;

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
    if (s.maxStamina) maxStamina += s.maxStamina;
    if (s.staminaRegen) staminaRegen += s.staminaRegen;
  }

  // Active drink buffs stack on top of gear. Damage is a multiplier (applied
  // last); everything else is additive into the same accumulators as gear.
  let damageMul = 1;
  for (const buff of p.activeBuffs) {
    const b = potionDef(buff.id)?.buff;
    if (!b) continue;
    if (b.damageMul) damageMul *= b.damageMul;
    if (b.attackSpeedAdd) attackSpeedBonus += b.attackSpeedAdd;
    if (b.critAdd) critChance += b.critAdd;
    if (b.moveSpeedAdd) moveSpeed += b.moveSpeedAdd;
    if (b.armorAdd) armor += b.armorAdd;
    if (b.hpRegenAdd) hpRegen += b.hpRegenAdd;
    if (b.projectileSpeedAdd) projectileSpeed += b.projectileSpeedAdd;
    if (b.staminaRegenAdd) staminaRegen += b.staminaRegenAdd;
  }
  meleeDamage *= damageMul;
  rangedDamage *= damageMul;

  const weaponDef = p.equipment[SlotId.WEAPON]
    ? ITEM_TABLE[p.equipment[SlotId.WEAPON]!.defId]
    : undefined;
  const bowDef = p.equipment[SlotId.BOW] ? ITEM_TABLE[p.equipment[SlotId.BOW]!.defId] : undefined;

  return {
    maxHp,
    hpRegen,
    moveSpeed,
    meleeDamage,
    rangedDamage,
    attackSpeed: Math.max(0.4, 1 + attackSpeedBonus),
    critChance: Math.min(1, critChance),
    damageReduction: Math.min(DIFFICULTY.ARMOR_DR_CAP, armor / (armor + 50)),
    projectileSpeed,
    maxStamina,
    staminaRegen,
    meleeEffect: resolveWeaponFx(weaponDef, meleeDamage),
    rangedEffect: resolveWeaponFx(bowDef, rangedDamage),
  };
}

/** Recompute world.stats and clamp player hp + stamina to the new maxes. */
function refreshStats(world: SimWorld): void {
  world.stats = computeDerivedStats(world);
  const eid = world.player.eid;
  if (eid >= 0) {
    Health.max[eid] = world.stats.maxHp;
    if (Health.hp[eid] > world.stats.maxHp) Health.hp[eid] = world.stats.maxHp;
  }
  // Unequipping a stamina trinket shrinks the pool — never leave the bar overfull.
  if (world.player.stamina > world.stats.maxStamina) world.player.stamina = world.stats.maxStamina;
}

function fail(world: SimWorld, text: string): void {
  pushEvent(world, { kind: 'error', text });
  pushSoundCue(world, 'error');
}

function hasBuilt(world: SimWorld, defId: number): boolean {
  return world.buildings.some((b) => b.defId === defId);
}

// ── Rolling ─────────────────────────────────────────────────────────────────

/** Fixed iteration order keeps rolls deterministic for a given rng state.
 *  New keys appended at the END so existing items' rolls stay byte-identical. */
const STAT_KEYS: readonly (keyof ItemStats)[] = [
  'damage', 'attackSpeed', 'critChance', 'projectileSpeed',
  'armor', 'maxHp', 'moveSpeed', 'hpRegen',
  'maxStamina', 'staminaRegen',
];
const INT_STATS: ReadonlySet<keyof ItemStats> = new Set(['damage', 'armor', 'maxHp', 'maxStamina']);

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

/**
 * Drink a SPECIFIC potion by id (HUD belt). Heals restore HP; buffs apply a
 * timed enhancement. Thrown flasks can't be drunk — that's applyThrowPotion.
 * Shares the drink cooldown with applyUsePotion.
 */
export function applyUsePotionId(world: SimWorld, id: number): void {
  const p = world.player;
  const def = potionDef(id);
  if (!def) return fail(world, 'Unknown brew.');
  if (def.kind === 'throw') return fail(world, `${def.name} is for throwing — aim and hurl it.`);
  if (p.potionCd > 0) return fail(world, 'Potion still settling.');
  if (potionCount(p, id) <= 0) return fail(world, `No ${def.name} left.`);

  addPotion(p, id, -1);
  p.potionCd = secondsToTicks(PLAYER.POTION_COOLDOWN_S);

  if (def.kind === 'heal') {
    Health.hp[p.eid] = Math.min(world.stats.maxHp, Health.hp[p.eid] + (def.heal ?? 0));
    pushSoundCue(world, 'potion');
    return;
  }
  applyBuff(world, def.id);
}

/** Apply (or refresh) a drink buff; recompute stats. Cleanse strips debuffs. */
function applyBuff(world: SimWorld, id: number): void {
  const p = world.player;
  const def = potionDef(id);
  const b = def?.buff;
  if (!b) return;

  if (b.cleanse) {
    const eid = p.eid;
    StatusEffect.slowTicks[eid] = 0;
    StatusEffect.slowMul[eid] = 1;
    StatusEffect.burnTicks[eid] = 0;
    StatusEffect.burnDps[eid] = 0;
    p.curseTicks = 0;
    p.curseOutMul = 1;
  }

  const ticks = secondsToTicks(b.durationS);
  const existing = p.activeBuffs.find((a) => a.id === id);
  if (existing) existing.ticksLeft = Math.max(existing.ticksLeft, ticks);
  else p.activeBuffs.push({ id, ticksLeft: ticks });

  refreshStats(world);
  pushSoundCue(world, 'potion');
  // Green power-up shimmer + a name toast so the buff reads clearly.
  pushEvent(world, { kind: 'effect', x: Position.x[p.eid], y: Position.y[p.eid], effect: 'heal', target: 'player' });
  pushEvent(world, { kind: 'toast', text: `${def!.name} — ${def!.label ?? 'buff'} active` });
}

/**
 * Tick down active drink buffs (called from playerSystem each tick). Recomputes
 * world.stats only when one actually expires, so it's cheap on idle frames.
 */
export function tickBuffs(world: SimWorld): void {
  const buffs = world.player.activeBuffs;
  if (buffs.length === 0) return;
  let expired = false;
  for (const buff of buffs) {
    if (buff.ticksLeft > 0) buff.ticksLeft--;
    if (buff.ticksLeft <= 0) expired = true;
  }
  if (expired) {
    world.player.activeBuffs = buffs.filter((b) => b.ticksLeft > 0);
    refreshStats(world);
  }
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

/** Buy any potion at the Apothecary by id (era-gated, paid in gold). */
export function applyBuyPotionId(world: SimWorld, id: number): void {
  if (!hasBuilt(world, BuildingDefId.APOTHECARY)) {
    return fail(world, 'Build an Apothecary first.');
  }
  const def = potionDef(id);
  if (!def) return fail(world, 'Not in stock.');
  if (world.era < def.eraRequired) {
    return fail(world, `${def.name} unlocks in the ${ERA_NAMES[def.eraRequired]}.`);
  }
  if (world.bank[ResourceId.GOLD] < def.goldCost) {
    return fail(world, 'Not enough gold.');
  }
  world.bank[ResourceId.GOLD] -= def.goldCost;
  addPotion(world.player, id, 1);
  pushSoundCue(world, 'buy');
  pushEvent(world, { kind: 'toast', text: `Bought ${def.name}` });
}

/** Legacy bridge: buy basic / greater heal (kept for old input + tests). */
export function applyBuyPotion(world: SimWorld, greater: boolean): void {
  applyBuyPotionId(world, greater ? POTION_GREATER_HEALTH_ID : POTION_HEALTH_ID);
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
