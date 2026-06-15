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
  // castle: solid masonry + heavy furniture (banners/braziers stay walk-over)
  DecorKind.CASTLE_WALL,
  DecorKind.CASTLE_TOWER,
  DecorKind.WELL,
  DecorKind.BARREL,
  // Greycairn Keep upgrade: junction turrets + courtyard furniture are solid.
  // GATEHOUSE arch / PORTCULLIS (pass under) / DRAWBRIDGE (walk over) stay
  // walk-through so the gate road stays open.
  DecorKind.CORNER_TURRET,
  DecorKind.KNIGHT_STATUE,
  DecorKind.QUINTAIN,
  DecorKind.SHRINE,
  // Mistmoor war-camp: stake walls, tents and the lookout block; the banner
  // pole and the weapon rack stay walk-over so the arena floor reads open.
  DecorKind.PALISADE,
  DecorKind.WAR_TENT,
  DecorKind.WATCHTOWER,
  // Mawgrove jungle: giant trees, mossy boulders and the carved idols are solid;
  // ferns, vines and toadstool blooms stay walk-over undergrowth.
  DecorKind.KAPOK_TREE,
  DecorKind.MOSS_BOULDER,
  DecorKind.JUNGLE_IDOL,
]);

/**
 * DecorKind ids that are wood and can be chopped with Q for WOOD — every tree,
 * snag, stump and log across the biomes, so anything that LOOKS like a tree
 * harvests like one (not just the dedicated NodeKind.TREE nodes). Combat fells
 * them (sets `opened`), the renderer leaves a stump / clears the small props.
 */
export const WOOD_DECOR: Set<number> = new Set([
  DecorKind.OAK,
  DecorKind.BIRCH,
  DecorKind.STUMP,
  DecorKind.LOG,
  DecorKind.DEAD_TREE,
  DecorKind.PINE_SNOWY,
  DecorKind.FROZEN_LOG,
  DecorKind.PALM,
  DecorKind.CHARRED_TREE,
  DecorKind.KAPOK_TREE,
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
    difficulty: 3,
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
    difficulty: 5,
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
    difficulty: 6,
    safe: false,
    enemies: [EnemyKindId.FIRE_IMP, EnemyKindId.ASH_CULTIST, EnemyKindId.MAGMA_GOLEM],
    boss: EnemyKindId.INFERNAL_DRAKE_BOSS,
    musicTheme: 'lava',
  },
  {
    // Drowned Greenwood: a flooded lowland where winding causeways between black
    // meres are the only paths. The same forest foes, half-sunk and meaner.
    id: MapId.MIRE,
    name: 'Mistmoor',
    biome: 'swamp',
    width: 72,
    height: 72,
    difficulty: 2,
    safe: false,
    enemies: [EnemyKindId.WOLF, EnemyKindId.BANDIT_SPEARMAN, EnemyKindId.GOBLIN_SHAMAN],
    boss: EnemyKindId.MIRE_WARDEN_BOSS,
    musicTheme: 'mire',
  },
  {
    // Stacked basalt mesas split by deep lava chasms, crossed on narrow bridges,
    // under a perpetual electrical storm. The Storm Titan crowns the high central
    // shelf — the map name made literal. Endgame (the lava Drake stays at Cinderdeep).
    id: MapId.SUMMIT,
    name: 'Stormcrown',
    biome: 'summit',
    width: 72,
    height: 72,
    difficulty: 7,
    safe: false,
    enemies: [EnemyKindId.FIRE_IMP, EnemyKindId.ASH_CULTIST, EnemyKindId.MAGMA_GOLEM],
    boss: EnemyKindId.STORM_TITAN_BOSS,
    musicTheme: 'storm',
  },
  {
    // Greycairn Keep: a living medieval fortress — moat, curtain walls and corner
    // towers around a cobbled bailey, the Black Castellan holding the inner keep.
    // A disciplined human garrison: men-at-arms, crossbowmen, and armoured knights.
    id: MapId.CASTLE,
    name: 'Greycairn Keep',
    biome: 'castle',
    width: 72,
    height: 72,
    difficulty: 4,
    safe: false,
    enemies: [EnemyKindId.MAN_AT_ARMS, EnemyKindId.CROSSBOWMAN, EnemyKindId.CASTLE_KNIGHT],
    boss: EnemyKindId.BLACK_CASTELLAN_BOSS,
    musicTheme: 'castle',
  },
  {
    // Mawgrove: a green hell strangling the bones of a lost ziggurat-city. A
    // claustrophobic canopy maze threaded by jade rivers and a ravine, ruled by
    // an apex pack and the silverback warlord Korrgax. Spore clouds choke the
    // hollows. Difficulty 3 — a parallel choice to Frostpeak (snow), totally
    // different feel.
    id: MapId.JUNGLE,
    name: 'Mawgrove',
    biome: 'jungle',
    width: 72,
    height: 72,
    difficulty: 3,
    safe: false,
    enemies: [EnemyKindId.STALKER_PANTHER, EnemyKindId.THORNKIN_DARTER, EnemyKindId.STRANGLER_MAWVINE],
    boss: EnemyKindId.KORRGAX_BOSS,
    musicTheme: 'jungle',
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

/** Mistmoor: drowned, gnarled woodland — dead trees, rot, fungus, mossy stones. */
export const MIRE_DECOR: readonly DecorKindValue[] = [
  DecorKind.DEAD_TREE, DecorKind.DEAD_TREE, DecorKind.DEAD_TREE,
  DecorKind.STUMP, DecorKind.STUMP, DecorKind.LOG, DecorKind.LOG,
  DecorKind.MUSHROOM, DecorKind.MUSHROOM, DecorKind.MUSHROOM,
  DecorKind.BUSH, DecorKind.BUSH,
  DecorKind.ROCK_SMALL,
];

/** Stormcrown: blasted volcanic alpine — charred snags, scattered boulders,
 *  vents, and ice spikes where the storm bites the summit. */
export const SUMMIT_DECOR: readonly DecorKindValue[] = [
  DecorKind.LAVA_ROCK, DecorKind.LAVA_ROCK,
  DecorKind.ROCK_LARGE, DecorKind.ROCK_SMALL, DecorKind.ROCK_SMALL,
  DecorKind.CHARRED_TREE, DecorKind.CHARRED_TREE,
  DecorKind.VOLCANIC_VENT, DecorKind.ICE_SPIKE,
];

/** Greycairn Keep: courtyard dressing — barrels, braziers, banners, a stray
 *  crate, the odd bush in a cracked flagstone. Walls/towers are placed by the
 *  generator as authored masonry, not scattered. */
export const CASTLE_DECOR: readonly DecorKindValue[] = [
  DecorKind.BARREL, DecorKind.BARREL,
  DecorKind.BRAZIER, DecorKind.BRAZIER,
  DecorKind.CASTLE_BANNER,
  DecorKind.CRATE,
  DecorKind.BUSH,
];

/** Mawgrove: rampant jungle — kapok giants, ferns and lianas choking the floor,
 *  toxic blooms, mossy boulders, and overgrown idols of the lost city. */
export const JUNGLE_DECOR: readonly DecorKindValue[] = [
  DecorKind.JUNGLE_FERN, DecorKind.JUNGLE_FERN, DecorKind.JUNGLE_FERN, DecorKind.JUNGLE_FERN,
  DecorKind.HANGING_VINE, DecorKind.HANGING_VINE, DecorKind.HANGING_VINE,
  DecorKind.KAPOK_TREE, DecorKind.KAPOK_TREE, DecorKind.KAPOK_TREE,
  DecorKind.FUNGAL_BLOOM, DecorKind.FUNGAL_BLOOM,
  DecorKind.MOSS_BOULDER, DecorKind.MOSS_BOULDER,
  DecorKind.JUNGLE_IDOL,
  DecorKind.FLOWERS, DecorKind.MUSHROOM,
];

/** Mawgrove thicket walls: dense kapok-and-boulder barriers carving the canopy
 *  maze. All blocking (real soft-walls), like the woods THICKET_KINDS. */
export const JUNGLE_THICKET_KINDS: readonly DecorKindValue[] = [
  DecorKind.KAPOK_TREE, DecorKind.KAPOK_TREE, DecorKind.KAPOK_TREE, DecorKind.MOSS_BOULDER,
];
