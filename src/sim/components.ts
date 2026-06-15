/**
 * bitECS component definitions (struct-of-arrays, indexed by eid). Only data the
 * sim mutates per-entity. Player meta (inventory, xp…) lives on world.player;
 * static defs live in defs/. Render-only state stays in the render layer.
 */

import { defineComponent, defineQuery, Types } from 'bitecs';

/** Position in tile coordinates (fractional, free movement). */
export const Position = defineComponent({
  x: Types.f32,
  y: Types.f32,
});

/**
 * Position at the START of the current sim tick. step() copies Position →
 * PrevPosition before integrating so render can lerp (accumulator/TICK_MS).
 */
export const PrevPosition = defineComponent({
  x: Types.f32,
  y: Types.f32,
});

/** 8-way facing: 0=E 1=SE 2=S 3=SW 4=W 5=NW 6=N 7=NE (matches FACINGS_8). */
export const Facing = defineComponent({
  dir: Types.ui8,
});

export const Health = defineComponent({
  hp: Types.f32,
  max: Types.f32,
});

export const PlayerTag = defineComponent();

export const EnemyC = defineComponent({
  /** EnemyKindIdValue */
  kind: Types.ui8,
  /** EnemyStateValue */
  state: Types.ui8,
  stateTicks: Types.ui16,
  /** Spawn anchor (wander center + leash reference). */
  anchorX: Types.f32,
  anchorY: Types.f32,
  /** Current wander target. */
  wanderX: Types.f32,
  wanderY: Types.f32,
  /** Ticks until next basic attack allowed. */
  atkCd: Types.ui16,
  /** Boss special-move cooldowns (unused for regular enemies). */
  special1Cd: Types.ui16,
  special2Cd: Types.ui16,
  /** Boss: 1 once enraged (<35% HP). */
  enraged: Types.ui8,
  /** Index of owning spawner in mapData.spawners, or 255 (boss/none). */
  spawnerIdx: Types.ui8,
  /** Wall-steering: perpendicular detour side (±1) while detourTicks > 0. */
  detourSign: Types.i8,
  detourTicks: Types.ui8,
  /** Boss: extra special timer (summons; 0 for non-summoners). */
  special3Cd: Types.ui16,
  /** Boss: which entry of def.patterns special1 fires next (cycles). */
  patternIdx: Types.ui8,
  /** Boss: rolling angle (radians) advanced by SPIRAL casts. */
  patternPhase: Types.f32,
});

export const BossTag = defineComponent();

export const ProjectileC = defineComponent({
  /** Normalized direction (tile space). */
  dirX: Types.f32,
  dirY: Types.f32,
  /** Tiles per second. */
  speed: Types.f32,
  damage: Types.f32,
  /** Despawn when 0. */
  ticksLeft: Types.ui16,
  /** 0 = player-owned, 1 = enemy-owned. */
  source: Types.ui8,
  /** ProjectileKindValue (visual + impact sound). */
  kindOf: Types.ui8,
  /** 1 = crit (player projectiles). */
  crit: Types.ui8,
  /** Ground elevation at spawn — projectiles fly level and stop at a ≥2 rise. */
  elev0: Types.ui8,
  /** On-hit slow: ticks of slow to apply (0 = none) and the move multiplier. */
  slowTicks: Types.ui16,
  slowMul: Types.f32,
  /** On-hit burn: ticks of DoT (0 = none) and damage-per-second. */
  burnTicks: Types.ui16,
  burnDps: Types.f32,
  /** On-hit curse (enemy shots → player): weaken ticks + outgoing-dmg mult. */
  curseTicks: Types.ui16,
  curseMul: Types.f32,
  /** Splash radius (tiles, 0 = none) + damage dealt to splash targets. */
  splashR: Types.f32,
  splashDmg: Types.f32,
  /** Player projectiles: extra enemies it pierces (0 = stop at first). */
  pierce: Types.ui8,
  /** Brief no-hit window after a pierce so it doesn't re-hit the same target. */
  pierceCd: Types.ui8,
});

/** Brief red flash after taking damage (render reads, sim decrements). */
export const HurtFlash = defineComponent({
  ticks: Types.ui8,
});

/**
 * Transient debuffs on the player or an enemy (slow + burn). Not serialized
 * (resets on load, like HurtFlash). Slow is a move-speed multiplier; the
 * strongest active slow wins. statusSystem (combat.ts) decrements + ticks burn.
 */
export const StatusEffect = defineComponent({
  /** >0 while slowed; counts down. */
  slowTicks: Types.ui16,
  /** Move-speed multiplier while slowed (1 = none). */
  slowMul: Types.f32,
  /** >0 while burning; counts down. */
  burnTicks: Types.ui16,
  /** Burn damage per second. */
  burnDps: Types.f32,
  /** Slow diminishing-returns window: re-slows land weakened while >0. */
  slowDrTicks: Types.ui16,
});

// ── Shared queries ──────────────────────────────────────────────────────────
export const enemyQuery = defineQuery([EnemyC, Position, Health]);
export const projectileQuery = defineQuery([ProjectileC, Position]);
export const positionQuery = defineQuery([Position, PrevPosition]);
export const statusQuery = defineQuery([StatusEffect, Position, Health]);

/** Facing helper: angle (tile-space dx/dy) → 8-way dir index (0=E … 7=NE). */
export function dirFromVector(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 1;
  const angle = Math.atan2(dy, dx); // tile-space
  const oct = Math.round(angle / (Math.PI / 4));
  return ((oct % 8) + 8) % 8;
}
