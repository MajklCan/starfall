/**
 * Shared sim types: the SimWorld shape, def-table interfaces, inputs, events.
 * This file is the contract between every sim module, the render layer, and the UI.
 * Keep it dependency-light: only ids.ts, rng.ts, and bitecs types.
 */

import type { IWorld } from 'bitecs';
import type { Rng } from './rng';
import type {
  BossPatternValue,
  BuildingDefIdValue,
  DecorKindValue,
  EnemyKindIdValue,
  EraIdValue,
  MapIdValue,
  NodeKindValue,
  ProjectileKindValue,
  RarityValue,
  ResourceIdValue,
  SlotIdValue,
  SoundCueKind,
  TierIdValue,
} from './ids';

// ── Items ───────────────────────────────────────────────────────────────────

/** Full stat surface. Item defs use partial subsets. */
export interface ItemStats {
  /** Weapon: melee damage. Bow: projectile damage. */
  damage: number;
  /** Attack-speed bonus, additive multiplier (0.2 = +20% faster Q). */
  attackSpeed: number;
  /** Crit chance, additive (0.08 = +8%). Crits deal ×2. */
  critChance: number;
  /** Bow only: projectile speed in tiles/s (replaces base, take max). */
  projectileSpeed: number;
  /** Flat armor. Damage reduction = armor / (armor + 50). */
  armor: number;
  /** Additive max HP. */
  maxHp: number;
  /** Additive move speed (tiles/s). */
  moveSpeed: number;
  /** Additive HP regen (hp/s). */
  hpRegen: number;
  /** Additive dash-stamina pool. +100 = one extra dash charge (DASH_STAMINA_COST). */
  maxStamina: number;
  /** Faster dash recovery: additive fraction (0.3 = +30% stamina regen). */
  staminaRegen: number;
}
export type PartialItemStats = Partial<ItemStats>;

/**
 * Special mechanics carried by an advanced weapon/bow def (over and above its
 * raw stats). Resolved into a WeaponRuntimeFx by computeDerivedStats when the
 * item is equipped. Every field is optional — a def with no `weapon` block
 * behaves like a vanilla weapon.
 */
export interface WeaponEffectDef {
  /** Melee: shockwave radius around the player; Bow: blast radius on impact. */
  splashRadius?: number;
  /** Splash targets take this fraction of the hit's damage (default 0.6). */
  splashDamageFrac?: number;
  /** On-hit chill: move multiplier (<1) for `durationS` seconds. */
  slow?: { mul: number; durationS: number };
  /** On-hit burn: damage-over-time as a fraction of the hit's damage. */
  burn?: { dpsFrac: number; durationS: number };
  /** Bow: extra enemies the arrow pierces (0 = stop at first). */
  pierce?: number;
  /** Bow: total projectiles per shot (1 = single). >1 fans over `spreadRad`. */
  multishot?: number;
  /** Bow: total fan angle in radians for multishot. */
  spreadRad?: number;
  /** Bow: distinct projectile look (overrides the tier default arrow/bolt). */
  projectileKind?: ProjectileKindValue;
  /**
   * Bow: absolute projectile speed (tiles/s) for this weapon's shots, bypassing
   * the derived projectile-speed stat. Lets a mortar bow lob slowly or a rail
   * bow fire hypersonically regardless of the take-max base-speed rule.
   */
  shotSpeed?: number;
  /**
   * Melee swing shape (arc width/reach + the attack-arc FX). 'slash' = the
   * default 120° sweep; 'cleave' = wide all-but-behind arc; 'thrust' = narrow
   * but long-reach lunge; 'spin' = full 360° whirl.
   */
  attackStyle?: MeleeStyle;
  /**
   * Melee chain length: how many fast swings combo before the full recovery.
   * 1 (default) = single swing. 2/3 = chain that many before SLASH_COOLDOWN_S.
   */
  comboLength?: number;
  /** Short UI tag, e.g. "Chill", "Cleave", "Volley". */
  label?: string;
}

/** Melee swing archetypes (affects arc geometry + attack FX). */
export type MeleeStyle = 'slash' | 'cleave' | 'thrust' | 'spin';

/** Equipped-weapon mechanics resolved to concrete sim numbers (ticks, dps). */
export interface WeaponRuntimeFx {
  splashRadius: number;
  splashDamageFrac: number;
  slowMul: number; // 1 = none
  slowTicks: number; // 0 = none
  burnDps: number; // 0 = none (already resolved against weapon damage)
  burnTicks: number;
  pierce: number;
  multishot: number; // 1 = single
  spreadRad: number;
  /** Bow projectile look override, or -1 to use the tier default. */
  projectileKind: number;
  /** Absolute shot speed (tiles/s), or 0 to use the derived projectile speed. */
  shotSpeed: number;
  /** Melee swing archetype. */
  attackStyle: MeleeStyle;
  /** Melee chain length (1 = single swing). */
  comboLength: number;
  label: string;
}

export interface ItemDef {
  /** Index into ITEM_TABLE. */
  id: number;
  name: string;
  slot: SlotIdValue;
  tier: TierIdValue;
  /** Blacksmith stock gating: sold once world.era >= era. */
  era: EraIdValue;
  baseStats: PartialItemStats;
  /** Blacksmith price. 0 = not sold (drop-only / unique). */
  goldCost: number;
  /** Boss legendaries: guaranteed LEGENDARY rarity, never sold. */
  unique?: boolean;
  /** Shop-exclusive: never appears in the enemy/chest drop pool (bought only). */
  shopOnly?: boolean;
  /** Advanced weapons/bows: special on-hit mechanic. */
  weapon?: WeaponEffectDef;
  /**
   * Voxel icon model key (see CONTRACTS §models): one of
   * 'sword'|'bow'|'helmet'|'armor'|'boots'|'ring'|'amulet'. Icon texture key is
   * `vx-item-<modelKind>-<tier>`.
   */
  modelKind: string;
  desc: string;
}

export interface ItemInstance {
  /** world.nextUid++ at roll time. */
  uid: number;
  defId: number;
  rarity: RarityValue;
  /** Rolled stats: baseStats × RARITY_MULT × jitter(0.9–1.1, via world.rng). */
  stats: PartialItemStats;
}

/** Aggregated player stats = base + level + equipment. Recompute on any change. */
export interface DerivedStats {
  maxHp: number;
  hpRegen: number;
  moveSpeed: number;
  meleeDamage: number;
  rangedDamage: number;
  /** Multiplier ≥ ~0.4; cooldowns divide by this. */
  attackSpeed: number;
  critChance: number;
  /** Final fraction of damage BLOCKED, 0..0.8. */
  damageReduction: number;
  projectileSpeed: number;
  /** Dash stamina pool (base + gear/abilities). */
  maxStamina: number;
  /** Dash-recovery speed bonus (additive fraction; 0 = base 10s refill). */
  staminaRegen: number;
  /** Resolved mechanics of the equipped melee weapon (Q). */
  meleeEffect: WeaponRuntimeFx;
  /** Resolved mechanics of the equipped bow (E). */
  rangedEffect: WeaponRuntimeFx;
}

// ── Potions / alchemy ───────────────────────────────────────────────────────

/**
 * Three flavours of consumable:
 *  - 'heal'  — drink: instantly restore HP.
 *  - 'buff'  — drink: a timed self-enhancement folded into world.stats.
 *  - 'throw' — lob a flask at the cursor; it bursts into an area effect and may
 *              leave a lingering hazard cloud.
 */
export type PotionKind = 'heal' | 'buff' | 'throw';

/** A timed drink buff. All stat fields are optional bonuses, applied for `durationS`. */
export interface PotionBuffDef {
  durationS: number;
  /** Outgoing-damage multiplier (×melee & ranged), e.g. 1.4 = +40%. */
  damageMul?: number;
  /** Additive attack-speed bonus (stacks with gear). */
  attackSpeedAdd?: number;
  /** Additive crit chance. */
  critAdd?: number;
  /** Additive move speed (tiles/s). */
  moveSpeedAdd?: number;
  /** Additive flat armor. */
  armorAdd?: number;
  /** Additive HP regen (hp/s). */
  hpRegenAdd?: number;
  /** Additive projectile speed (tiles/s). */
  projectileSpeedAdd?: number;
  /** Faster dash recovery (additive fraction) for the duration. */
  staminaRegenAdd?: number;
  /** Strip active burn/slow (and the outgoing-damage curse) on drink. */
  cleanse?: boolean;
}

/** A thrown flask's on-impact burst + optional lingering ground hazard. */
export interface PotionThrowDef {
  /** Burst radius (tiles). */
  radius: number;
  /** Flat burst damage to every enemy caught in the blast. */
  damage: number;
  /** Knockback shove (tiles) away from the blast centre. */
  knockback?: number;
  /** Ignite caught enemies: dps as a fraction of `damage`, for durationS. */
  burn?: { dpsFrac: number; durationS: number };
  /** Chill caught enemies: move multiplier (<1) for durationS. */
  slow?: { mul: number; durationS: number };
  /** Lingering ground cloud left after the burst (zone control). */
  linger?: {
    durationS: number;
    /** Cloud radius (defaults to the burst radius). */
    radius?: number;
    /** Damage per HAZARD_TICK_INTERVAL to enemies standing inside. */
    tickDamage?: number;
    /** Re-apply the burst's burn to enemies inside each tick window. */
    reapplyBurn?: boolean;
    /** Re-apply the burst's slow to enemies inside each tick window. */
    reapplySlow?: boolean;
  };
  /** Render flavour for the burst + cloud FX. */
  flavor: HazardFlavor;
  /** Flask projectile look (ProjectileKind). */
  projectileKind: ProjectileKindValue;
  /** Lob speed (tiles/s). */
  shotSpeed: number;
}

/** Burst / cloud render flavour (extends the weapon explode flavours). */
export type HazardFlavor = 'fire' | 'frost' | 'impact' | 'toxic' | 'void';

export interface PotionDef {
  /** Index into POTION_TABLE — stable save data, append-only. */
  id: number;
  name: string;
  kind: PotionKind;
  desc: string;
  /** Apothecary price (gold). */
  goldCost: number;
  /** Sold once world.era ≥ this. */
  eraRequired: EraIdValue;
  /** UI flask tint (hex). */
  color: string;
  /** kind 'heal': HP restored. */
  heal?: number;
  /** kind 'buff': the timed enhancement. */
  buff?: PotionBuffDef;
  /** kind 'throw': the flask's area effect. */
  throw?: PotionThrowDef;
  /** Short HUD/tooltip effect tag, e.g. "Rage", "Firebomb". */
  label?: string;
  /**
   * Legacy storage bridge: the two original heals are still counted on
   * player.potions / player.greaterPotions (save compatibility). Everything
   * else lives in player.potionCounts.
   */
  legacy?: 'potions' | 'greaterPotions';
}

/** A live drink buff on the player (transient — not serialized, like StatusEffect). */
export interface ActiveBuff {
  /** PotionDef id. */
  id: number;
  /** Remaining ticks. */
  ticksLeft: number;
}

/**
 * A lingering area hazard left by a thrown flask (wildfire patch, frost field,
 * toxin cloud, tar well). Ticked by hazardSystem (combat.ts): it re-applies its
 * effect to enemies inside `radius` every POTIONS.HAZARD_TICK_INTERVAL ticks.
 * Transient — not saved (clouds dissipate across a load, like projectiles).
 */
export interface GroundHazard {
  x: number;
  y: number;
  radius: number;
  /** Ticks until the cloud blooms (≈ flask flight time); 0 = active. */
  delayTicks: number;
  /** Remaining active ticks once bloomed. */
  ticksLeft: number;
  /** Damage applied per tick-window to enemies inside. */
  tickDamage: number;
  /** Re-applied chill (mul<1, 0 ticks = none). */
  slowMul: number;
  slowTicks: number;
  /** Re-applied burn dps + ticks (0 = none). */
  burnDps: number;
  burnTicks: number;
  flavor: HazardFlavor;
  /** 0 = player-owned (hits enemies). Reserved for future enemy hazards. */
  source: 0 | 1;
}

// ── Enemies ─────────────────────────────────────────────────────────────────

export interface EnemyDef {
  id: EnemyKindIdValue;
  name: string;
  map: MapIdValue;
  boss: boolean;
  maxHp: number;
  damage: number;
  attackKind: 'melee' | 'ranged';
  /** Attack reach (melee) or fire range (ranged), tiles. */
  attackRange: number;
  attackCooldownTicks: number;
  /** Ranged only. */
  projectileSpeed?: number;
  projectileKind?: ProjectileKindValue;
  moveSpeed: number; // tiles/s
  aggroRadius: number;
  leashRadius: number;
  xp: number;
  goldMin: number;
  goldMax: number;
  /** 0..1 chance to drop one item. */
  dropChance: number;
  /** Tiers this enemy can drop (uniform pick). */
  dropTiers: TierIdValue[];
  /** Boss: ITEM_TABLE id of the guaranteed unique legendary. */
  uniqueDropDefId?: number;
  /** Collision/hit radius, tiles. */
  radius: number;
  /** Render hint: regulars 1, the Mire Warden soldier-boss 1.5, big bosses 2. */
  scale: 1 | 1.5 | 2;
  /**
   * Chill applied to the player on this enemy's basic attack AND on every
   * projectile it fires (boss specials included). Winter realm + all bosses.
   */
  onHitSlow?: { mul: number; durationS: number };
  /** Burn applied to the player on hit (fire-themed enemies / drake). */
  onHitBurn?: { dps: number; durationS: number };
  /**
   * Boss ranged-attack patterns, cycled on special1. Omit → a single RADIAL
   * ring (legacy behavior). See ids.ts BossPattern.
   */
  patterns?: BossPatternValue[];
  /**
   * Boss: periodically summon helper units (existing kinds) near itself.
   * `cooldownS` between waves, `count` per wave, capped at `max` live adds.
   */
  summon?: { kinds: EnemyKindIdValue[]; count: number; cooldownS: number; max: number };

  // ── Non-boss behavior archetypes (all optional; none → today's generic AI).
  // A def picks at most one LOCOMOTION archetype (lunge | kite | burrow |
  // phaseSwitch); guard/curse/deathBlast are layers that stack on top.

  /**
   * PACK_LUNGE / WINDUP_STRIKE: orbit a standoff band, then commit a
   * telegraphed dash. `requireAllies` gates the commit on ≥1 ally within
   * `packRadius` (pack hunters); false = lone charger. `melee` true = the dash
   * ends in a fixed hit at the locked point (charge); else an overlap bite.
   */
  lunge?: {
    standoff: number;
    dashSpeed: number;
    windupTicks: number;
    dashTicks: number;
    dashRange?: number;
    recoverTicks: number;
    cooldownS: number;       // re-arm time between lunges
    packRadius?: number;
    requireAllies?: boolean;
    melee?: boolean;
    /**
     * RELENTLESS (wolves): pounce to engage / re-close the gap, then run the
     * player down and bite like a normal fast melee chaser — NO standoff orbit.
     * The orbit is what circled and snagged on terrain; relentless chasers
     * pathfind straight in (never stick) and, paired with a high moveSpeed,
     * outrun the player. The lunge becomes a gap-closer rather than a cadence.
     */
    relentless?: boolean;
  };

  /** FRONT_GUARD: incoming player damage inside the facing arc is ×blockMul
   *  (0 = full block). `always` → braces whenever chasing; else braces except
   *  during its own lunge windup+recover. */
  guard?: { arcDeg: number; blockMul: number; moveMul?: number; always?: boolean };

  /** KITER: hold `keepDist`; backpedal when the player closes inside
   *  `fleeInside`. A repositioning layer over the existing ranged attack. */
  kite?: { keepDist: number; fleeInside: number; fleeMul?: number };

  /** SUPPORT_CHANNEL (implies kite): periodic group heal; any hit interrupts. */
  heal?: { amount: number; radius: number; channelTicks: number; cooldownS: number; includesSelf?: boolean };

  /** PHASE_SWITCH: ranged/kite outside `meleeExit`, melee+guard inside `meleeEnter`. */
  phaseSwitch?: { meleeEnter: number; meleeExit: number };

  /** BURROW_REPOSITION: on a hit (cooldown-gated) go invulnerable+hidden,
   *  tunnel toward the player, re-emerge adjacent. */
  burrow?: { cooldownS: number; invulnTicks: number; moveMul: number };

  /**
   * SOLDIER_BOSS (bosses only): opt this boss out of the caster specials
   * (radial bursts / slam / summon) and into a man-to-man routine instead — it
   * sword-fights behind a raised shield (`guard`), commits a telegraphed
   * charge (`lunge`, melee) during which the shield drops (exposed, like the
   * Bandit Spearman's thrust), and looses a single aimed arrow on its own
   * cadence (`projectileKind`/`projectileSpeed`). Enrages in-tick under 35% HP.
   */
  soldier?: {
    /** Seconds between single aimed arrows (loosed at mid range). */
    arrowCooldownS: number;
    /** Won't bother shooting closer than this (it would rather sword you). */
    arrowMinRange: number;
    /** Max range it will loose an arrow from (≈ aggroRadius). */
    arrowMaxRange: number;
  };

  /** EXPLODE_ON_DEATH: AoE blast to the player within radius on death. */
  deathBlast?: { radius: number; damageFrac: number; burnDps?: number; burnDurationS?: number };

  /** CURSE_ON_HIT: a connecting attack weakens the player's outgoing damage. */
  curse?: { outMul: number; durationS: number };
}

// ── Buildings ───────────────────────────────────────────────────────────────

export interface BuildingDef {
  id: BuildingDefIdValue;
  name: string;
  kind: 'production' | 'utility' | 'keystone' | 'wreck';
  eraRequired: EraIdValue;
  cost: Partial<Record<ResourceIdValue, number>>;
  /** Production buildings: passive trickle. */
  produces?: { resource: ResourceIdValue; perMinute: number };
  /** Keystones: building it advances world.era to this. */
  unlocksEra?: EraIdValue;
  /** Footprint in tiles. */
  footprint: { w: number; h: number };
  /** Keystones true: only one per save. */
  uniquePerSave?: boolean;
  desc: string;
}

export interface Building {
  uid: number;
  defId: BuildingDefIdValue;
  /** Tile anchor = top-left of footprint. */
  x: number;
  y: number;
}

// ── Maps ────────────────────────────────────────────────────────────────────

export interface MapDef {
  id: MapIdValue;
  name: string;
  biome: 'meadow' | 'forest' | 'snow' | 'desert' | 'volcanic' | 'swamp' | 'summit' | 'castle' | 'jungle';
  width: number;
  height: number;
  /** 0 (safe) .. 4. Scales loot rarity weights. */
  difficulty: number;
  safe: boolean;
  /** The 3 regular enemy kinds. Empty for BASE. */
  enemies: EnemyKindIdValue[];
  boss?: EnemyKindIdValue;
  /** Music director theme key. */
  musicTheme: string;
}

export interface ResourceNode {
  id: number; // stable per map (index order from generation) — used by save diffs
  kind: NodeKindValue;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  /** 0 = alive; >0 = ticks until respawn. */
  respawnTicks: number;
}

export interface SpawnerZone {
  x: number;
  y: number;
  radius: number;
  enemyKind: EnemyKindIdValue;
  maxAlive: number;
  respawnTicks: number;
  /** Runtime countdown until next spawn attempt. */
  cooldown: number;
  /** Runtime: eids of alive spawned enemies. */
  alive: number[];
  /**
   * Runtime: true once this zone has been populated for the current visit.
   * Enemies are spawned up to maxAlive on map ENTRY and are NOT replaced while
   * the player stays on the map — leaving (despawnMapEntities) clears this so
   * re-entering the map restocks. Persists nothing (zones come from map-gen).
   */
  stocked: boolean;
}

export interface Decoration {
  kind: DecorKindValue;
  x: number;
  y: number;
  /** CRATE/CHEST: true once smashed open (persisted). */
  opened?: boolean;
}

export interface MapData {
  id: MapIdValue;
  width: number;
  height: number;
  /** TileKindValue per cell, row-major y*width+x. */
  tiles: Uint8Array;
  /** 1 = walkable. Mutated in place when buildings are placed. */
  walkability: Uint8Array;
  /**
   * Elevation step per cell (0..7, render offsets y by ISO.VPER px/step).
   * Cliff edges (|Δ| ≥ 2 between neighbors) must be baked unwalkable by
   * map-gen; ramps are 1-step transitions. Buildable areas stay flat.
   */
  elevation: Uint8Array;
  /** BASE only: 1 = building placement allowed. */
  buildable?: Uint8Array;
  decorations: Decoration[];
  nodes: ResourceNode[];
  spawners: SpawnerZone[];
  waystone: { x: number; y: number };
  playerSpawn: { x: number; y: number };
  /** Wild maps: boss spawn point. */
  bossArena?: { x: number; y: number };
  /** BASE only: the Prométheus wreck anchor (footprint blocked in walkability). */
  wreck?: { x: number; y: number };
  /**
   * Static environmental hazard zones (Mawgrove spore clouds). A standing
   * danger the PLAYER must avoid — `environmentalHazardSystem` poisons + slows
   * the player inside one. Placed deterministically by map-gen; transient (not
   * saved — regenerated with the map), so no save-compat impact.
   */
  hazardZones?: { x: number; y: number; radius: number }[];
}

// ── Inputs (render/UI → sim) ────────────────────────────────────────────────

export type SimInput =
  | { kind: 'move'; dx: number; dy: number } // tile-space unit vector, len ≤ 1
  | { kind: 'aim'; tx: number; ty: number } // cursor tile pos, updates facing only
  | { kind: 'slash'; tx: number; ty: number }
  | { kind: 'shoot'; tx: number; ty: number }
  | { kind: 'dash'; dx: number; dy: number } // dodge in a tile-space direction
  | { kind: 'usePotion' } // drink the best available heal (legacy quick-key)
  | { kind: 'usePotionId'; potionId: number } // drink a specific heal/buff
  | { kind: 'throwPotion'; potionId: number; tx: number; ty: number } // lob a flask
  | { kind: 'travel'; mapId: MapIdValue }
  | { kind: 'build'; defId: BuildingDefIdValue; x: number; y: number }
  | { kind: 'buyItem'; defId: number }
  | { kind: 'sellItem'; invIdx: number }
  | { kind: 'buyPotion'; greater: boolean } // legacy: buy heal / greater heal
  | { kind: 'buyPotionId'; potionId: number } // buy any potion by id
  | { kind: 'equip'; invIdx: number }
  | { kind: 'unequip'; slot: SlotIdValue }
  | { kind: 'dropItem'; invIdx: number }
  | { kind: 'buildRocketStage' }
  | { kind: 'launchRocket' }
  | { kind: 'cheatGrant'; resource: ResourceIdValue; amount: number };

// ── Events (sim → render/UI, append-only, drained each frame) ──────────────

export type SimEvent =
  | { kind: 'damage'; x: number; y: number; amount: number; crit: boolean; target: 'player' | 'enemy' | 'node' }
  | { kind: 'slashFx'; x: number; y: number; dirX: number; dirY: number; style?: MeleeStyle; step?: number }
  | { kind: 'dash'; x: number; y: number; dirX: number; dirY: number } // dodge afterimage streak
  | { kind: 'enemyDied'; x: number; y: number; enemyKind: EnemyKindIdValue }
  | { kind: 'playerDied' }
  | { kind: 'respawned' }
  | { kind: 'levelUp'; level: number }
  | { kind: 'pickup'; gold: number; itemName?: string; rarity?: RarityValue }
  | { kind: 'eraAdvanced'; era: EraIdValue }
  | { kind: 'bossKilled'; mapId: MapIdValue }
  | { kind: 'bossSpawned'; enemyKind: EnemyKindIdValue; eid: number }
  | { kind: 'mapChanged'; mapId: MapIdValue }
  | { kind: 'echo'; text: string } // ECHO (ship AI) HUD toast
  | { kind: 'toast'; text: string } // neutral UI toast
  | { kind: 'error'; text: string } // "Not enough resources" etc.
  | { kind: 'nodeBroken'; x: number; y: number; nodeKind: NodeKindValue }
  | { kind: 'chestOpened'; x: number; y: number }
  | { kind: 'rocketStage'; stage: number }
  // status FX (render only)
  | { kind: 'effect'; x: number; y: number; effect: 'slow' | 'burn' | 'heal' | 'curse'; target: 'player' | 'enemy' }
  | { kind: 'explode'; x: number; y: number; radius: number; flavor: HazardFlavor }
  | { kind: 'summon'; x: number; y: number; enemyKind: EnemyKindIdValue }
  // enemy-behavior telegraphs / tells (render only)
  | { kind: 'telegraph'; x: number; y: number; dirX: number; dirY: number; variant: 'lunge' | 'charge' | 'thrust'; ticks: number }
  | { kind: 'block'; x: number; y: number }
  | { kind: 'channel'; x: number; y: number; progress: number }
  | { kind: 'burrow'; x: number; y: number; surfacing: boolean }
  | { kind: 'victory' };

export interface SoundCue {
  kind: SoundCueKind;
  /** Tile position for spatial pan; -1 = UI/global. */
  x: number;
  y: number;
}

// ── Player / world ──────────────────────────────────────────────────────────

export interface PlayerState {
  eid: number;
  level: number;
  xp: number;
  potions: number;
  greaterPotions: number;
  /**
   * Counts for every NON-legacy potion (buffs + thrown flasks), keyed by
   * PotionDef id. The two original heals stay on potions/greaterPotions above.
   */
  potionCounts: Record<number, number>;
  /** Live drink buffs (transient — recomputed into world.stats, not serialized). */
  activeBuffs: ActiveBuff[];
  /** Indexed by SlotIdValue, length 7. */
  equipment: (ItemInstance | null)[];
  /** Length PLAYER.INVENTORY_SIZE. */
  inventory: (ItemInstance | null)[];
  /** Cooldowns in remaining ticks. */
  slashCd: number;
  shootCd: number;
  potionCd: number;
  /** Thrown-flask cooldown (separate from the drink cooldown). */
  throwCd: number;
  /** Dash stamina (0..stats.maxStamina). Regenerates; a dash costs a chunk. */
  stamina: number;
  /** >0 while mid-dash: moves along (dashDirX,dashDirY) at DASH_SPEED. Transient. */
  dashTicks: number;
  /** >0 while invulnerable (dash i-frames). Transient. */
  iframeTicks: number;
  /** Locked dash direction (unit vector) while dashTicks > 0. Transient. */
  dashDirX: number;
  dashDirY: number;
  /** Last aim tile (facing + UI). */
  aimX: number;
  aimY: number;
  /** >0 while dead, counts down to respawn. */
  respawnTicks: number;
  kills: number;
  deaths: number;
  /** Melee combo: swings done in the current chain (0 = none/reset). Transient. */
  comboStep: number;
  /** Ticks left to continue the chain before it resets. Transient. */
  comboWindow: number;
  /** CURSE_ON_HIT debuff: outgoing-damage multiplier (1 = none). Transient. */
  curseOutMul: number;
  /** Ticks left on the curse. Transient (not serialized). */
  curseTicks: number;
}

export interface RocketState {
  /** 0 = none, 1 = Hull, 2 = Guidance, 3 = Fuel (complete). */
  stage: 0 | 1 | 2 | 3;
  launched: boolean;
}

export interface SimWorld {
  /** bitECS world — components are indexed by eid. */
  ecs: IWorld;
  tick: number;
  paused: boolean;
  victory: boolean;
  seed: number;
  rng: Rng;
  mapId: MapIdValue;
  /** Lazily generated via ensureMap(); mutated in place (nodes, walkability). */
  maps: Partial<Record<MapIdValue, MapData>>;
  inputs: SimInput[];
  events: SimEvent[];
  soundCues: SoundCue[];
  /** Indexed by ResourceIdValue, length 8. */
  bank: number[];
  era: EraIdValue;
  /** BASE-map buildings (the wreck is defs-level, not in this list). */
  buildings: Building[];
  groundItems: GroundItem[];
  /** Lingering thrown-potion clouds (transient — not serialized). */
  hazards: GroundHazard[];
  /**
   * Flask projectiles in flight → their PotionDef id, so the burst can spawn the
   * right aftermath (knockback + cloud) at the exact impact point. Transient.
   */
  thrownPotions: Map<number, number>;
  player: PlayerState;
  rocket: RocketState;
  /** Indexed by MapIdValue. */
  bossesKilled: boolean[];
  /** Current map's live boss eid, or -1. */
  bossEid: number;
  /** Monotonic uid for items/buildings/ground drops. */
  nextUid: number;
  /** One-shot ECHO line keys already shown. */
  echoSeen: Record<string, boolean>;
  /** Derived stats cache; recompute via computeDerivedStats() after any equip/level change. */
  stats: DerivedStats;
}

export interface GroundItem {
  uid: number;
  x: number;
  y: number;
  /** >0 = gold pile (item null). */
  gold: number;
  item: ItemInstance | null;
  ttlTicks: number;
}

// ── Helpers shared by systems ───────────────────────────────────────────────

export function pushEvent(world: SimWorld, ev: SimEvent): void {
  if (world.events.length < 512) world.events.push(ev);
}

export function pushSoundCue(world: SimWorld, kind: SoundCueKind, x = -1, y = -1): void {
  if (world.soundCues.length < 128) world.soundCues.push({ kind, x, y });
}

/** Elevation step at integer tile coords (0 outside bounds). */
export function elevationAt(map: MapData, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 0;
  return map.elevation[ty * map.width + tx];
}

/** One-shot ECHO flavor line (deduped per save). */
export function pushEcho(world: SimWorld, key: string, text: string): void {
  if (world.echoSeen[key]) return;
  world.echoSeen[key] = true;
  pushEvent(world, { kind: 'echo', text });
  pushSoundCue(world, 'echo_blip');
}
