/**
 * The 5 map defs. Owned by the `sim-mapgen` agent (phase 1) — tune freely,
 * but ids/biomes/enemy assignments are locked by the GDD.
 * Index == MapIdValue.
 */

import { EnemyKindId, MapId } from '../ids';
import type { MapDef } from '../types';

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
