/**
 * The 5 map defs. Owned by the `sim-mapgen` agent (phase 1) — tune freely,
 * but ids/biomes/enemy assignments are locked by the GDD.
 * Index == MapIdValue.
 */

import { DecorKind, EnemyKindId, MapId } from '../ids';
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
