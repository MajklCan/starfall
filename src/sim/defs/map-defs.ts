/**
 * The 5 map defs + shared map-gen data tables (decor pools, node HP, spacing).
 * Owned by the `sim-mapgen` agent (phase 1) — tune freely, but ids/biomes/
 * enemy assignments are locked by the GDD. Index == MapIdValue.
 */

import { DecorKind, EnemyKindId, MapId, NodeKind, type DecorKindValue, type NodeKindValue } from '../ids';
import type { MapDef } from '../types';

/**
 * DecorKind ids that block walkability at their tile (solid props: trees, big
 * rocks, pillars, spikes, ruin walls, vents, hull debris). map-gen zeroes
 * walkability under these; render/QA reuse this set for collision-aware
 * placement and debug overlays. Small scatter (flowers, bones, snowdrifts,
 * crates/chests…) stays walkable.
 */
export const DECOR_BLOCKS: Set<number> = new Set([
  DecorKind.OAK,
  DecorKind.BIRCH,
  DecorKind.ROCK_LARGE,
  DecorKind.SHIP_DEBRIS_A,
  DecorKind.SHIP_DEBRIS_B,
  DecorKind.SHIP_DEBRIS_C,
  DecorKind.PINE_SNOWY,
  DecorKind.ICE_SPIKE,
  DecorKind.CACTUS,
  DecorKind.CACTUS_TALL,
  DecorKind.PALM,
  DecorKind.RUIN_PILLAR,
  DecorKind.RUIN_WALL,
  DecorKind.LAVA_ROCK,
  DecorKind.VOLCANIC_VENT,
  DecorKind.CHARRED_TREE,
  DecorKind.DEAD_TREE,
]);

export const MAP_TABLE: MapDef[] = [
  {
    id: MapId.BASE,
    name: 'Crash Site',
    biome: 'meadow',
    width: 48,
    height: 48,
    difficulty: 0,
    safe: true,
    enemies: [],
    musicTheme: 'base',
  },
  {
    id: MapId.WOODS,
    name: 'Greenwood',
    biome: 'forest',
    width: 72,
    height: 72,
    difficulty: 1,
    safe: false,
    enemies: [EnemyKindId.WOLF, EnemyKindId.BANDIT_SPEARMAN, EnemyKindId.GOBLIN_SHAMAN],
    boss: EnemyKindId.TREANT_BOSS,
    musicTheme: 'woods',
  },
  {
    id: MapId.SNOW,
    name: 'Frostpeak',
    biome: 'snow',
    width: 72,
    height: 72,
    difficulty: 2,
    safe: false,
    enemies: [EnemyKindId.FROST_WOLF, EnemyKindId.NORTHMAN_RAIDER, EnemyKindId.ICE_WRAITH],
    boss: EnemyKindId.FROST_GIANT_BOSS,
    musicTheme: 'snow',
  },
  {
    id: MapId.DESERT,
    name: 'Sunscorch',
    biome: 'desert',
    width: 72,
    height: 72,
    difficulty: 3,
    safe: false,
    enemies: [EnemyKindId.DUNE_MARAUDER, EnemyKindId.GIANT_SCARAB, EnemyKindId.MUMMY_GUARDIAN],
    boss: EnemyKindId.TOMB_COLOSSUS_BOSS,
    musicTheme: 'desert',
  },
  {
    id: MapId.LAVA,
    name: 'Cinderdeep',
    biome: 'volcanic',
    width: 72,
    height: 72,
    difficulty: 4,
    safe: false,
    enemies: [EnemyKindId.FIRE_IMP, EnemyKindId.ASH_CULTIST, EnemyKindId.MAGMA_GOLEM],
    boss: EnemyKindId.INFERNAL_DRAKE_BOSS,
    musicTheme: 'lava',
  },
];

// ── Map-gen tuning tables (consumed by map-gen.ts) ─────────────────────────

export const NODE_MAX_HP: Record<NodeKindValue, number> = {
  [NodeKind.TREE]: 3,
  [NodeKind.STONE_ROCK]: 4,
  [NodeKind.IRON_VEIN]: 4,
  [NodeKind.CRYSTAL_SPIRE]: 4,
  [NodeKind.SULFUR_VENT]: 4,
  [NodeKind.GOLD_DEPOSIT]: 5,
  [NodeKind.OBSIDIAN_SHARD]: 5,
  [NodeKind.SCRAP_DEBRIS]: 3,
};

/** Small ground scatter that may sit closer together than solid props. */
export const DENSE_DECOR: Set<number> = new Set([
  DecorKind.FLOWERS,
  DecorKind.MUSHROOM,
  DecorKind.BONES,
]);

export const SOLID_SPACING = 1.5;
export const DENSE_SPACING = 0.8;

/**
 * Weighted decor pools (repetition = weight). CAMPFIRE / BANNER / FENCE are
 * settlement props and live ONLY in the BASE pool — wild maps must never
 * scatter them (playtest feedback: they read as misplaced on wild maps).
 * Flowers/mushrooms stay a light garnish in every pool that has them.
 */
export const BASE_DECOR: readonly DecorKindValue[] = [
  DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK,
  DecorKind.BIRCH, DecorKind.BIRCH, DecorKind.BIRCH,
  DecorKind.BUSH, DecorKind.BUSH, DecorKind.BUSH,
  DecorKind.FLOWERS, DecorKind.FLOWERS, DecorKind.FLOWERS, DecorKind.FLOWERS,
  DecorKind.MUSHROOM, DecorKind.MUSHROOM,
  DecorKind.FENCE, DecorKind.BANNER, DecorKind.CAMPFIRE,
];
export const WOODS_DECOR: readonly DecorKindValue[] = [
  DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK,
  DecorKind.BIRCH, DecorKind.BIRCH, DecorKind.BIRCH,
  DecorKind.DEAD_TREE, DecorKind.STUMP, DecorKind.LOG,
  DecorKind.BUSH, DecorKind.BUSH, DecorKind.BUSH,
  DecorKind.FLOWERS,
  DecorKind.MUSHROOM, DecorKind.MUSHROOM,
];
export const SNOW_DECOR: readonly DecorKindValue[] = [
  DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY,
  DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY,
  DecorKind.ICE_SPIKE, DecorKind.ICE_SPIKE,
  DecorKind.SNOWDRIFT, DecorKind.SNOWDRIFT, DecorKind.SNOWDRIFT,
  DecorKind.FROZEN_LOG,
  DecorKind.ROCK_SMALL, DecorKind.ROCK_SMALL,
  DecorKind.ROCK_LARGE,
];
export const DESERT_DECOR: readonly DecorKindValue[] = [
  DecorKind.CACTUS, DecorKind.CACTUS, DecorKind.CACTUS, DecorKind.CACTUS,
  DecorKind.CACTUS_TALL, DecorKind.CACTUS_TALL,
  DecorKind.PALM, DecorKind.PALM,
  DecorKind.BONES, DecorKind.BONES, DecorKind.BONES,
];
export const LAVA_DECOR: readonly DecorKindValue[] = [
  DecorKind.LAVA_ROCK, DecorKind.LAVA_ROCK, DecorKind.LAVA_ROCK,
  DecorKind.VOLCANIC_VENT, DecorKind.VOLCANIC_VENT,
  DecorKind.CHARRED_TREE, DecorKind.CHARRED_TREE,
  DecorKind.CRATER, DecorKind.CRATER,
];

/** Tree kinds used for woods thicket walls (contiguous tree-wall barriers). */
export const THICKET_KINDS: readonly DecorKindValue[] = [
  DecorKind.OAK, DecorKind.OAK, DecorKind.DEAD_TREE, DecorKind.BIRCH,
];
