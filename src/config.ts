/**
 * Global game constants. Sim logic in /sim imports only from here and /sim itself —
 * never from /render. Same conventions as the kingdoms engine.
 */

export const SIM = {
  /** Fixed simulation tick rate (Hz). Deterministic, cheap, interpolated by render. */
  TICK_HZ: 20,
  /** Derived: ms per sim tick. */
  TICK_MS: 1000 / 20,
} as const;

/** Convert seconds to whole sim ticks. */
export function secondsToTicks(seconds: number): number {
  return Math.max(1, Math.round(SIM.TICK_HZ * seconds));
}

export const ISO = {
  /** Iso tile width in pixels (2:1 diamond). */
  TILE_W: 64,
  /** Iso tile height in pixels. */
  TILE_H: 32,
  /**
   * Vertical pixels per elevation step. Terrain uses two bold masses (ground
   * 0, plateau 2; level 1 exists only on ramps), so a plateau wall is a
   * 28px cliff — elevation must READ as distinct levels, never as noise.
   */
  VPER: 14,
} as const;

export const RENDER = {
  /** Internal Phaser canvas. Keep 1280×720 — nearest-neighbour upscale stays crisp. */
  WIDTH: 1280,
  HEIGHT: 720,
  BACKGROUND_COLOR: 0x10101c,
} as const;

/** Player base tuning. Derived stats add equipment on top (see inventory.ts). */
export const PLAYER = {
  BASE_HP: 100,
  BASE_HP_REGEN: 0.5,        // hp per second in the wild
  BASE_REGEN_MULT: 4,        // regen multiplier while at the Crash Site
  BASE_MOVE_SPEED: 4.2,      // tiles per second
  BASE_MELEE_DAMAGE: 10,
  BASE_RANGED_DAMAGE: 6,
  BASE_CRIT: 0.05,
  SLASH_COOLDOWN_S: 0.5,
  SLASH_RANGE: 1.6,          // tiles
  SLASH_ARC_RAD: (120 * Math.PI) / 180,
  /** Recovery between hits MID-combo (chain swords) — much shorter than the
   *  full SLASH_COOLDOWN_S that applies after a combo's final hit. */
  COMBO_STEP_COOLDOWN_S: 0.22,
  /** Time after a mid-combo hit during which the next Q continues the chain. */
  COMBO_WINDOW_S: 0.55,
  SHOOT_COOLDOWN_S: 0.9,
  PROJECTILE_BASE_SPEED: 9,  // tiles per second
  PROJECTILE_RANGE: 8,       // tiles
  // ── Dash / dodge (stamina-gated) ──
  /** Base stamina pool. One dash costs DASH_STAMINA_COST, so this = 1 dash. */
  BASE_MAX_STAMINA: 100,
  DASH_STAMINA_COST: 100,
  /** Seconds for an empty stamina bar to refill completely. */
  STAMINA_RECOVER_S: 10,
  DASH_SPEED: 10.5,          // tiles per second during the dash burst
  DASH_TICKS: 5,            // dash duration in ticks (0.25s ≈ 2.6 tiles)
  DASH_IFRAME_TICKS: 5,     // invulnerable for the whole dash (scarcity is the cost)
  POTION_HEAL: 50,
  GREATER_POTION_HEAL: 150,
  POTION_COOLDOWN_S: 1.5,
  PICKUP_MAGNET_RADIUS: 1.2, // tiles
  RESPAWN_S: 3,
  LEVEL_CAP: 30,
  HP_PER_LEVEL: 6,
  DAMAGE_PER_LEVEL: 1,
  INVENTORY_SIZE: 24,
  COLLISION_RADIUS: 0.35,    // tiles
} as const;

/** XP needed to go from `level` to `level+1`. */
export function xpForLevel(level: number): number {
  return Math.round(40 * Math.pow(level, 1.6));
}

/**
 * Status-effect & weapon-mechanic tuning. Slows are a move-speed MULTIPLIER
 * (0.5 = half speed); the strongest active slow wins. Per-enemy / per-weapon
 * slow & burn magnitudes live on their own defs (enemy-defs.ts, item-defs.ts) —
 * only these cross-cutting knobs live here.
 */
export const EFFECTS = {
  /** Slow can never drop a mover below this fraction of its base speed. */
  MIN_SLOW_MULT: 0.3,
  /** Splash damage to non-primary targets defaults to this fraction of the hit. */
  DEFAULT_SPLASH_FRAC: 0.6,
  /**
   * Anti-perma-slow, so chill rewards kiting instead of locking you in place:
   * the first chill lands at full strength, but any RE-application within
   * SLOW_DR_WINDOW_S lands weakened (its (1−mul) gap and duration scaled by
   * SLOW_DR_FACTOR), and a weaker slow never prolongs a stronger active one.
   * One deep hit punishes; after it you can pull away.
   */
  SLOW_DR_WINDOW_S: 4,
  SLOW_DR_FACTOR: 0.5,
} as const;

/**
 * Global difficulty ("Dark Souls hard") — the one place to scale the whole
 * game's threat. The per-enemy numbers in enemy-defs.ts set each foe's RELATIVE
 * strength; these knobs set the ABSOLUTE difficulty, applied to every def at
 * load, so the cross-map progression is preserved while the baseline moves.
 *
 * Intent: enemies HIT HARD (you can't face-tank, and a pack will kill you fast)
 * and take a few committed hits to drop — death punishes carelessness, not the
 * clock. Bosses, already huge, scale gentler on HP and harder on damage. Heavy
 * armour caps below full immunity so late-game stays dangerous. Turn ENEMY_*
 * down for an easier run, up for a brutal one.
 */
export const DIFFICULTY = {
  ENEMY_DAMAGE_MULT: 2.8,
  ENEMY_HP_MULT: 1.4,
  BOSS_DAMAGE_MULT: 2.2,
  BOSS_HP_MULT: 1.15,
  /** Max fraction of incoming damage armour can block (was 0.8 — even maxed
   *  plate now leaves 30% getting through). */
  ARMOR_DR_CAP: 0.7,
} as const;

export const ECONOMY = {
  /** Auto-save interval in seconds. */
  AUTOSAVE_S: 30,
  /** Ground loot lifetime in seconds. */
  LOOT_TTL_S: 90,
  /** Sell price = floor(goldCost × this). Drop-only items use a tier-based value. */
  SELL_RATIO: 0.4,
  POTION_COST: 25,
  GREATER_POTION_COST: 90,
} as const;

/**
 * Alchemy tuning shared by every potion. The per-potion magnitudes (heal,
 * buff stats, blast radius/damage) live on each PotionDef in
 * defs/potion-defs.ts — these are the cross-cutting knobs.
 *
 *  - Drinks (heals + buffs) share PLAYER.POTION_COOLDOWN_S so you can't chug
 *    a whole satchel in one tick.
 *  - Thrown flasks have their OWN cooldown so you can drink and throw in the
 *    same heartbeat, but not spam flasks.
 */
export const POTIONS = {
  /** Shared throw cooldown (seconds) across all thrown flasks. */
  THROW_COOLDOWN_S: 1.1,
  /** Flask flight: min/max lob distance (tiles). Aim closer → it lands closer. */
  THROW_MIN_RANGE: 1.5,
  THROW_MAX_RANGE: 9,
  /** Ground-hazard clouds re-apply their effect to enemies every N ticks. */
  HAZARD_TICK_INTERVAL: 5,
  /** Lingering clouds emit a render puff this often (ticks) so they read as alive. */
  HAZARD_FX_INTERVAL: 6,
} as const;
