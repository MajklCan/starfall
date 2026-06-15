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
  MIRE: 5, // Mistmoor — drowned woods (water-maze)
  SUMMIT: 6, // Stormcrown — volcanic summit (vertical, lava chasms)
  CASTLE: 7, // Greycairn Keep — medieval fortress (curtain walls, courtyard, keep)
  JUNGLE: 8, // Mawgrove — overgrown jungle ruins (canopy maze, spore hazards)
} as const;
export type MapIdValue = (typeof MapId)[keyof typeof MapId];
export const ALL_MAP_IDS: readonly MapIdValue[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];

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
  // Greycairn Keep (medieval garrison)
  MAN_AT_ARMS: 16,
  CROSSBOWMAN: 17,
  CASTLE_KNIGHT: 18,
  BLACK_CASTELLAN_BOSS: 19,
  // Mistmoor (its own boss — a soldier warlord, not the reused Treant)
  MIRE_WARDEN_BOSS: 20,
  // Mawgrove (jungle — diff 3, parallel to Frostpeak)
  STALKER_PANTHER: 21,
  THORNKIN_DARTER: 22,
  STRANGLER_MAWVINE: 23,
  KORRGAX_BOSS: 24,
  // Korrgax's troop — a tiny, weak swarm monkey (summoned + camp-spawned)
  MAWKIN_HOWLER: 25,
  // Stormcrown — the storm-wracked summit's OWN boss (replaces the reused drake)
  STORM_TITAN_BOSS: 26,
} as const;
export type EnemyKindIdValue = (typeof EnemyKindId)[keyof typeof EnemyKindId];
export const ENEMY_KIND_COUNT = 27;

/**
 * Boss ranged-attack patterns (EnemyDef.patterns; cycled on special1). Drive
 * the "learn the pattern, kite, time your hits" loop. Default when a boss
 * declares no patterns: a single even RADIAL ring (legacy behavior).
 */
export const BossPattern = {
  /** Even ring of projectiles in all directions. */
  RADIAL: 0,
  /** Rotating arms whose angle advances each cast — spiraling streams. */
  SPIRAL: 1,
  /** Tight cluster fired straight at the player — dodge sideways. */
  AIMED_VOLLEY: 2,
  /** Fan/cone of projectiles centered on the player — weave the gaps. */
  ARC_SPREAD: 3,
} as const;
export type BossPatternValue = (typeof BossPattern)[keyof typeof BossPattern];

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
  COBBLE: 15,     // castle courtyard cobblestone
  FLAGSTONE: 16,  // castle keep / hall flagstone floor
  JUNGLE_FLOOR: 17, // Mawgrove lush canopy ground
} as const;
export type TileKindValue = (typeof TileKind)[keyof typeof TileKind];
export const TILE_KIND_COUNT = 18;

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
  // castle (Greycairn Keep)
  CASTLE_WALL: 32,   // battlemented curtain-wall segment (solid)
  CASTLE_TOWER: 33,  // round crenellated tower (solid)
  CASTLE_BANNER: 34, // tall heraldic banner on a pole
  BRAZIER: 35,       // iron fire-brazier on a tripod
  WELL: 36,          // stone courtyard well (solid)
  BARREL: 37,        // wooden supply barrel (solid)
  // Mistmoor bandit war-camp (the Mire Warden's lair dressing)
  WAR_TENT: 38,      // hide-and-pole raider tent (solid)
  PALISADE: 39,      // lashed-log stake wall segment (solid)
  WAR_BANNER: 40,    // ragged bandit war-banner on a tall pole
  WEAPON_RACK: 41,   // rack of looted spears & blades
  WATCHTOWER: 42,    // crude log lookout tower (solid)
  // Mawgrove (jungle)
  KAPOK_TREE: 43,    // giant buttressed jungle tree (solid, choppable wood)
  JUNGLE_FERN: 44,   // broad fern frond cluster (walkable scatter)
  HANGING_VINE: 45,  // draped liana curtain (walkable scatter)
  FUNGAL_BLOOM: 46,  // toxic toadstool cluster (walkable; marks spore zones)
  MOSS_BOULDER: 47,  // moss-furred boulder (solid)
  JUNGLE_IDOL: 48,   // carved overgrown stone idol (solid, ruin flavor)
  // Greycairn Keep upgrade — gatehouse works + courtyard detail
  GATEHOUSE: 49,     // twin-tower battlemented gate arch (solid jambs, walk-through centre)
  PORTCULLIS: 50,    // raised iron grille in the gate arch (walk-through)
  DRAWBRIDGE: 51,    // timber span across the moat (walkable)
  CORNER_TURRET: 52, // slim square crenellated pier capping a wall junction (solid)
  KNIGHT_STATUE: 53, // heraldic stone knight on a plinth (solid courtyard centerpiece)
  QUINTAIN: 54,      // training pell / rotating-arm dummy (solid)
  SHRINE: 55,        // small stone wayshrine with a votive candle (solid)
} as const;
export type DecorKindValue = (typeof DecorKind)[keyof typeof DecorKind];
export const DECOR_KIND_COUNT = 56;

// ── Projectile visual kinds ─────────────────────────────────────────────────
export const ProjectileKind = {
  ARROW: 0,        // player bow (low tiers) + scatter bows
  PLASMA_BOLT: 1,  // player bow (plasma tier)
  FIREBALL: 2,     // shaman / cultist / drake
  ICE_SHARD: 3,    // ice wraith / frost giant
  AXE: 4,          // northman raider thrown axe
  ROCK: 5,         // treant / colossus / golem
  // ── advanced player-bow projectiles (distinct look per bow archetype) ──
  FROST_ARROW: 6,  // chill bows (Rimewood)
  EMBER_ARROW: 7,  // fire bows (Pyroclast)
  BOMB: 8,         // lobbed splash bows (Bombard)
  SPEAR_BOLT: 9,   // piercing rail bows (Railstring)
  // ── thrown alchemy flasks (player-lobbed potions, burst into AoE) ──
  FLASK_FIRE: 10,  // Firebomb — fiery burst + lingering wildfire
  FLASK_FROST: 11, // Cryo Flask — frost burst + lingering rime field
  FLASK_TOXIC: 12, // Plague Vial — lingering poison cloud
  FLASK_SHOCK: 13, // Thunderclap Vial — concussive burst + knockback
  FLASK_VOID: 14,  // Singularity Vial — gravity tar well (slow + drain)
  // ── boss elemental ──
  LIGHTNING: 15,   // Storm Titan forked lightning bolt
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
  | 'ui_click' | 'ui_open' | 'ui_close' | 'echo_blip'
  // status effects & advanced-weapon mechanics
  | 'effect_slow' | 'effect_burn' | 'explosion' | 'boss_summon'
  // advanced-weapon attack sounds (per melee swing style + per bow projectile)
  | 'slash_heavy' | 'slash_thrust' | 'slash_spin'
  | 'bow_plasma' | 'bow_frost' | 'bow_fire' | 'bow_bomb' | 'bow_rail'
  // enemy behavior tells (dodge/flank/interrupt telegraphs)
  | 'enemy_lunge' | 'spear_thrust' | 'shield_block'
  | 'cast_channel' | 'cast_interrupt' | 'enemy_burrow' | 'curse_apply'
  // player dash / dodge
  | 'dodge';
