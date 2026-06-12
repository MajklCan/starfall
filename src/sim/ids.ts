/**
 * All shared enums / id spaces. Every module (sim defs, map-gen, voxel models, audio,
 * UI) keys off these. Append new ids at the END of each space — saves persist ids.
 */

// ── Maps ────────────────────────────────────────────────────────────────────
export const MapId = {
  BASE: 0,
  WOODS: 1,
  SNOW: 2,
  DESERT: 3,
  LAVA: 4,
} as const;
export type MapIdValue = (typeof MapId)[keyof typeof MapId];
export const ALL_MAP_IDS: readonly MapIdValue[] = [0, 1, 2, 3, 4];

// ── Resources ───────────────────────────────────────────────────────────────
export const ResourceId = {
  GOLD: 0,
  WOOD: 1,
  STONE: 2,
  IRON: 3,
  CRYSTAL: 4,
  SULFUR: 5,
  OBSIDIAN: 6,
  SCRAP: 7,
} as const;
export type ResourceIdValue = (typeof ResourceId)[keyof typeof ResourceId];
export const RESOURCE_COUNT = 8;
export const RESOURCE_NAMES: Record<ResourceIdValue, string> = {
  0: 'Gold', 1: 'Wood', 2: 'Stone', 3: 'Iron',
  4: 'Crystal', 5: 'Sulfur', 6: 'Obsidian', 7: 'Scrap',
};

// ── Eras (the human tech tree) ──────────────────────────────────────────────
export const EraId = {
  MEDIEVAL: 0,
  STEAM: 1,
  INDUSTRIAL: 2,
  ELECTRIC: 3,
  INFORMATION: 4,
  SPACE: 5,
} as const;
export type EraIdValue = (typeof EraId)[keyof typeof EraId];
export const ERA_NAMES: Record<EraIdValue, string> = {
  0: 'Medieval Exile', 1: 'Steam Age', 2: 'Industrial Age',
  3: 'Electric Age', 4: 'Information Age', 5: 'Space Age',
};

// ── Equipment ───────────────────────────────────────────────────────────────
export const SlotId = {
  WEAPON: 0,
  BOW: 1,
  HELMET: 2,
  ARMOR: 3,
  BOOTS: 4,
  RING: 5,
  AMULET: 6,
} as const;
export type SlotIdValue = (typeof SlotId)[keyof typeof SlotId];
export const SLOT_COUNT = 7;
export const SLOT_NAMES: Record<SlotIdValue, string> = {
  0: 'Weapon', 1: 'Bow', 2: 'Helmet', 3: 'Armor', 4: 'Boots', 5: 'Ring', 6: 'Amulet',
};

export const TierId = {
  CRUDE: 0,
  IRON: 1,
  STEEL: 2,
  CRYSTAL: 3,
  OBSIDIAN: 4,
  PLASMA: 5,
} as const;
export type TierIdValue = (typeof TierId)[keyof typeof TierId];
export const TIER_NAMES: Record<TierIdValue, string> = {
  0: 'Crude', 1: 'Iron', 2: 'Steel', 3: 'Crystal', 4: 'Obsidian', 5: 'Plasma',
};

export const Rarity = {
  COMMON: 0,
  RARE: 1,
  EPIC: 2,
  LEGENDARY: 3,
} as const;
export type RarityValue = (typeof Rarity)[keyof typeof Rarity];
export const RARITY_NAMES: Record<RarityValue, string> = {
  0: 'Common', 1: 'Rare', 2: 'Epic', 3: 'Legendary',
};
export const RARITY_MULT: Record<RarityValue, number> = {
  0: 1.0, 1: 1.25, 2: 1.55, 3: 2.0,
};

// ── Enemies (4 per wild map: 3 regular + 1 boss) ───────────────────────────
export const EnemyKindId = {
  // Greenwood
  WOLF: 0,
  BANDIT_SPEARMAN: 1,
  GOBLIN_SHAMAN: 2,
  TREANT_BOSS: 3,
  // Frostpeak
  FROST_WOLF: 4,
  NORTHMAN_RAIDER: 5,
  ICE_WRAITH: 6,
  FROST_GIANT_BOSS: 7,
  // Sunscorch
  DUNE_MARAUDER: 8,
  GIANT_SCARAB: 9,
  MUMMY_GUARDIAN: 10,
  TOMB_COLOSSUS_BOSS: 11,
  // Cinderdeep
  FIRE_IMP: 12,
  ASH_CULTIST: 13,
  MAGMA_GOLEM: 14,
  INFERNAL_DRAKE_BOSS: 15,
} as const;
export type EnemyKindIdValue = (typeof EnemyKindId)[keyof typeof EnemyKindId];
export const ENEMY_KIND_COUNT = 16;

/** Enemy AI states (EnemyC.state). */
export const EnemyState = {
  IDLE: 0,
  WANDER: 1,
  CHASE: 2,
  ATTACK: 3,
  LEASH: 4,
} as const;
export type EnemyStateValue = (typeof EnemyState)[keyof typeof EnemyState];

// ── Buildings ───────────────────────────────────────────────────────────────
export const BuildingDefId = {
  SHIP_WRECK: 0, // pre-placed, not buildable
  LUMBER_MILL: 1,
  STONE_QUARRY: 2,
  SALVAGE_YARD: 3,
  IRON_MINE: 4,
  CRYSTAL_EXTRACTOR: 5,
  SULFUR_STILL: 6,
  OBSIDIAN_BORE: 7,
  BLACKSMITH: 8,
  MARKET: 9,
  APOTHECARY: 10,
  STEAM_ENGINE: 11,
  FACTORY: 12,
  POWER_PLANT: 13,
  DATACENTER: 14,
  ROCKET_ASSEMBLY: 15,
} as const;
export type BuildingDefIdValue = (typeof BuildingDefId)[keyof typeof BuildingDefId];
export const BUILDING_DEF_COUNT = 16;

// ── Resource nodes (harvest with Q) ────────────────────────────────────────
export const NodeKind = {
  TREE: 0,          // wood — base + woods
  STONE_ROCK: 1,    // stone — base + woods
  IRON_VEIN: 2,     // iron — snow
  CRYSTAL_SPIRE: 3, // crystal — snow
  SULFUR_VENT: 4,   // sulfur — desert
  GOLD_DEPOSIT: 5,  // gold — desert
  OBSIDIAN_SHARD: 6, // obsidian — lava
  SCRAP_DEBRIS: 7,  // scrap — base
} as const;
export type NodeKindValue = (typeof NodeKind)[keyof typeof NodeKind];
export const NODE_RESOURCE: Record<NodeKindValue, ResourceIdValue> = {
  0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 0, 6: 6, 7: 7,
};

// ── Terrain tiles (MapData.tiles values) ───────────────────────────────────
export const TileKind = {
  GRASS: 0,
  GRASS_DARK: 1,
  DIRT: 2,
  FOREST_FLOOR: 3,
  SAND: 4,
  SAND_DARK: 5,
  SNOW: 6,
  SNOW_DARK: 7,
  ICE: 8,
  STONE_GROUND: 9,
  ASH: 10,
  BASALT: 11,
  LAVA: 12,   // unwalkable
  WATER: 13,  // unwalkable
  SCORCHED: 14,
} as const;
export type TileKindValue = (typeof TileKind)[keyof typeof TileKind];
export const TILE_KIND_COUNT = 15;

// ── Decorations (non-interactive scenery; every kind gets a voxel model) ───
export const DecorKind = {
  // temperate / base
  OAK: 0,
  BIRCH: 1,
  STUMP: 2,
  BUSH: 3,
  FLOWERS: 4,
  MUSHROOM: 5,
  ROCK_SMALL: 6,
  ROCK_LARGE: 7,
  FENCE: 8,
  BANNER: 9,
  CAMPFIRE: 10,
  SHIP_DEBRIS_A: 11,
  SHIP_DEBRIS_B: 12,
  SHIP_DEBRIS_C: 13,
  // snow
  PINE_SNOWY: 14,
  ICE_SPIKE: 15,
  SNOWDRIFT: 16,
  FROZEN_LOG: 17,
  // desert
  CACTUS: 18,
  CACTUS_TALL: 19,
  PALM: 20,
  BONES: 21,
  RUIN_PILLAR: 22,
  RUIN_WALL: 23,
  // volcanic
  LAVA_ROCK: 24,
  VOLCANIC_VENT: 25,
  CHARRED_TREE: 26,
  CRATER: 27,
  // loot containers (interactive: Q-smash to open)
  CRATE: 28,
  CHEST: 29,
  // woods extras
  DEAD_TREE: 30,
  LOG: 31,
} as const;
export type DecorKindValue = (typeof DecorKind)[keyof typeof DecorKind];
export const DECOR_KIND_COUNT = 32;

// ── Projectile visual kinds ─────────────────────────────────────────────────
export const ProjectileKind = {
  ARROW: 0,        // player bow (low tiers)
  PLASMA_BOLT: 1,  // player bow (plasma tier)
  FIREBALL: 2,     // shaman / cultist / drake
  ICE_SHARD: 3,    // ice wraith / frost giant
  AXE: 4,          // northman raider thrown axe
  ROCK: 5,         // treant / colossus / golem
} as const;
export type ProjectileKindValue = (typeof ProjectileKind)[keyof typeof ProjectileKind];

// ── Sound cues (sim → audio). Audio maps each to a synth preset. ───────────
export type SoundCueKind =
  | 'slash' | 'slash_hit' | 'bow_shoot' | 'arrow_hit'
  | 'enemy_hit' | 'enemy_die' | 'player_hurt' | 'player_die'
  | 'boss_roar' | 'boss_die'
  | 'pickup_gold' | 'pickup_item' | 'potion' | 'level_up'
  | 'harvest_wood' | 'harvest_stone' | 'node_break' | 'chest_open'
  | 'build_place' | 'era_advance' | 'travel' | 'respawn'
  | 'buy' | 'sell' | 'equip' | 'error'
  | 'rocket_stage' | 'rocket_launch'
  | 'ui_click' | 'ui_open' | 'ui_close' | 'echo_blip';
