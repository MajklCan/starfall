/**
 * The alchemy catalog: every drinkable and thrown potion ECHO can distill at the
 * Apothecary. Three families — heals, timed buffs, thrown area-effect flasks.
 *
 * Ids are stable save data (append only). The two original heals (0, 1) are
 * still counted on player.potions / player.greaterPotions for save
 * compatibility (see `legacy`); every other potion is counted in
 * player.potionCounts. Era gating mirrors the gear catalog: a potion is sold
 * once world.era ≥ eraRequired.
 *
 * Contract: docs/CONTRACTS.md §items (alchemy extension). Pure data + helpers —
 * no system imports, so both inventory.ts and combat.ts can read it.
 */

import { PLAYER } from '../../config';
import { EraId, ProjectileKind, type EraIdValue } from '../ids';
import type { PlayerState, PotionDef } from '../types';

export const POTION_HEALTH_ID = 0;
export const POTION_GREATER_HEALTH_ID = 1;

/**
 * Liquid tints (also the flask projectile glow). Kept here so the HUD, shop and
 * voxel flasks all read from one place.
 */
export const POTION_COLORS = {
  health: '#ff4d5e',
  greater: '#ff8bd0',
  rage: '#ff5a4a',
  swift: '#56e6cf',
  stone: '#c2b089',
  panacea: '#8fe06a',
  focus: '#c79bff',
  fire: '#ff7a3a',
  frost: '#7fdcff',
  toxic: '#9bd84a',
  shock: '#cfe8ff',
  void: '#b07cff',
} as const;

export const POTION_TABLE: PotionDef[] = [
  // ── Heals (drink) ─────────────────────────────────────────────────────────
  {
    id: 0,
    name: 'Health Potion',
    kind: 'heal',
    desc: 'A red brew of local roots and salvaged nanomeds. Stings going down. Works.',
    goldCost: 25,
    eraRequired: EraId.MEDIEVAL,
    color: POTION_COLORS.health,
    heal: PLAYER.POTION_HEAL,
    label: 'Heal',
    legacy: 'potions',
  },
  {
    id: 1,
    name: 'Greater Potion',
    kind: 'heal',
    desc: 'Distilled, concentrated, faintly glowing. The herbalist asks no questions.',
    goldCost: 90,
    eraRequired: EraId.ELECTRIC,
    color: POTION_COLORS.greater,
    heal: PLAYER.GREATER_POTION_HEAL,
    label: 'Greater Heal',
    legacy: 'greaterPotions',
  },

  // ── Buffs (drink) ─────────────────────────────────────────────────────────
  {
    id: 2,
    name: "Berserker's Draught",
    kind: 'buff',
    desc: 'Bottled fury. Your blows land harder and faster — for as long as the red lasts.',
    goldCost: 70,
    eraRequired: EraId.STEAM,
    color: POTION_COLORS.rage,
    label: 'Rage',
    buff: { durationS: 12, damageMul: 1.4, attackSpeedAdd: 0.15 },
  },
  {
    id: 3,
    name: 'Swiftstep Tonic',
    kind: 'buff',
    desc: 'Effervescent and cold. Your feet remember they used to run from things.',
    goldCost: 60,
    eraRequired: EraId.STEAM,
    color: POTION_COLORS.swift,
    label: 'Swift',
    buff: { durationS: 14, moveSpeedAdd: 1.8 },
  },
  {
    id: 4,
    name: 'Stoneskin Brew',
    kind: 'buff',
    desc: 'Thick as mortar. For a while, blows land on you like complaints on ECHO.',
    goldCost: 110,
    eraRequired: EraId.INDUSTRIAL,
    color: POTION_COLORS.stone,
    label: 'Stoneskin',
    buff: { durationS: 12, armorAdd: 80 },
  },
  {
    id: 5,
    name: 'Panacea',
    kind: 'buff',
    desc: 'Clears poison, frost and curse in one bitter swallow, then knits you back together.',
    goldCost: 90,
    eraRequired: EraId.INDUSTRIAL,
    color: POTION_COLORS.panacea,
    label: 'Panacea',
    buff: { durationS: 8, cleanse: true, hpRegenAdd: 10 },
  },
  {
    id: 6,
    name: 'Hawkeye Elixir',
    kind: 'buff',
    desc: 'Time thins to honey. Every weak point lights up — and your shots fly true and fast.',
    goldCost: 160,
    eraRequired: EraId.ELECTRIC,
    color: POTION_COLORS.focus,
    label: 'Focus',
    buff: { durationS: 12, critAdd: 0.25, attackSpeedAdd: 0.1, projectileSpeedAdd: 4 },
  },

  // ── Thrown flasks (lob at the cursor → area effect) ───────────────────────
  {
    id: 7,
    name: 'Firebomb',
    kind: 'throw',
    desc: 'A corked gourd of volatile pitch. Shatters into a blast and leaves the ground ablaze.',
    goldCost: 55,
    eraRequired: EraId.STEAM,
    color: POTION_COLORS.fire,
    label: 'Firebomb',
    throw: {
      radius: 2.2,
      damage: 40,
      burn: { dpsFrac: 0.6, durationS: 3 },
      linger: { durationS: 4, radius: 2.0, tickDamage: 6, reapplyBurn: true },
      flavor: 'fire',
      projectileKind: ProjectileKind.FLASK_FIRE,
      shotSpeed: 7,
    },
  },
  {
    id: 8,
    name: 'Cryo Flask',
    kind: 'throw',
    desc: 'Supercooled coolant from the med-bay. Bursts into a rime field that drags foes to a crawl.',
    goldCost: 90,
    eraRequired: EraId.INDUSTRIAL,
    color: POTION_COLORS.frost,
    label: 'Cryo',
    throw: {
      radius: 2.4,
      damage: 22,
      slow: { mul: 0.45, durationS: 2.5 },
      linger: { durationS: 4.5, radius: 2.2, tickDamage: 3, reapplySlow: true },
      flavor: 'frost',
      projectileKind: ProjectileKind.FLASK_FROST,
      shotSpeed: 7,
    },
  },
  {
    id: 9,
    name: 'Plague Vial',
    kind: 'throw',
    desc: 'A sealed vial of something the swamp made. The cloud lingers, and so does the regret.',
    goldCost: 120,
    eraRequired: EraId.INDUSTRIAL,
    color: POTION_COLORS.toxic,
    label: 'Toxin',
    throw: {
      radius: 2.0,
      damage: 8,
      linger: { durationS: 6, radius: 2.4, tickDamage: 14 },
      flavor: 'toxic',
      projectileKind: ProjectileKind.FLASK_TOXIC,
      shotSpeed: 6.5,
    },
  },
  {
    id: 10,
    name: 'Thunderclap Vial',
    kind: 'throw',
    desc: 'A capacitor wrapped in glass. One deafening discharge — and everything nearby goes flying.',
    goldCost: 180,
    eraRequired: EraId.ELECTRIC,
    color: POTION_COLORS.shock,
    label: 'Thunderclap',
    throw: {
      radius: 2.6,
      damage: 70,
      knockback: 1.7,
      flavor: 'impact',
      projectileKind: ProjectileKind.FLASK_SHOCK,
      shotSpeed: 9,
    },
  },
  {
    id: 11,
    name: 'Singularity Vial',
    kind: 'throw',
    desc: 'A pinch of collapsed hull-matter. It drinks the light, and pins whatever wanders too close.',
    goldCost: 240,
    eraRequired: EraId.INFORMATION,
    color: POTION_COLORS.void,
    label: 'Singularity',
    throw: {
      radius: 2.2,
      damage: 18,
      slow: { mul: 0.3, durationS: 3 },
      linger: { durationS: 5, radius: 2.2, tickDamage: 10, reapplySlow: true },
      flavor: 'void',
      projectileKind: ProjectileKind.FLASK_VOID,
      shotSpeed: 6,
    },
  },
];

/** Lookup by id (stable index into POTION_TABLE). */
export function potionDef(id: number): PotionDef | undefined {
  return POTION_TABLE[id];
}

// ── Count helpers (legacy-aware storage bridge) ──────────────────────────────

/** How many of potion `id` the player holds (routes legacy heals correctly). */
export function potionCount(player: PlayerState, id: number): number {
  const def = POTION_TABLE[id];
  if (!def) return 0;
  if (def.legacy === 'potions') return player.potions;
  if (def.legacy === 'greaterPotions') return player.greaterPotions;
  return player.potionCounts[id] ?? 0;
}

/** Add `n` (can be negative) to potion `id`, clamped at 0. Routes legacy heals. */
export function addPotion(player: PlayerState, id: number, n: number): void {
  const def = POTION_TABLE[id];
  if (!def) return;
  if (def.legacy === 'potions') {
    player.potions = Math.max(0, player.potions + n);
  } else if (def.legacy === 'greaterPotions') {
    player.greaterPotions = Math.max(0, player.greaterPotions + n);
  } else {
    const next = Math.max(0, (player.potionCounts[id] ?? 0) + n);
    if (next === 0) delete player.potionCounts[id];
    else player.potionCounts[id] = next;
  }
}

// ── Selection helpers (shop + HUD belt) ──────────────────────────────────────

/** Apothecary stock for an era: everything distillable now, in catalog order. */
export function shopPotions(era: EraIdValue): PotionDef[] {
  return POTION_TABLE.filter((d) => d.eraRequired <= era);
}

/**
 * The utility belt (HUD hotkeys 2–6): every owned NON-heal potion (buffs +
 * thrown flasks) in catalog order. Heals stay on the dedicated [1] key, so the
 * belt is reserved for the things you choose between mid-fight.
 */
export function beltPotions(player: PlayerState): PotionDef[] {
  return POTION_TABLE.filter((d) => d.kind !== 'heal' && potionCount(player, d.id) > 0);
}
