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
  SHOOT_COOLDOWN_S: 0.9,
  PROJECTILE_BASE_SPEED: 9,  // tiles per second
  PROJECTILE_RANGE: 8,       // tiles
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
