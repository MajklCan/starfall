import { describe, expect, it } from 'vitest';
import { DecorKind, MapId, NodeKind, type MapIdValue, type NodeKindValue } from '../ids';
import {
  BASE_DECOR,
  DECOR_BLOCKS,
  DESERT_DECOR,
  JUNGLE_DECOR,
  JUNGLE_THICKET_KINDS,
  LAVA_DECOR,
  MAP_TABLE,
  NODE_MAX_HP,
  SNOW_DECOR,
  THICKET_KINDS,
  WOODS_DECOR,
} from './map-defs';

describe('MAP_TABLE', () => {
  it('is indexed by MapIdValue with locked sizes', () => {
    expect(MAP_TABLE.length).toBe(9);
    MAP_TABLE.forEach((def, i) => expect(def.id).toBe(i as MapIdValue));
    expect(MAP_TABLE[MapId.BASE].width).toBe(48);
    expect(MAP_TABLE[MapId.BASE].height).toBe(48);
    for (const id of [MapId.WOODS, MapId.SNOW, MapId.DESERT, MapId.LAVA, MapId.MIRE, MapId.SUMMIT, MapId.CASTLE, MapId.JUNGLE]) {
      expect(MAP_TABLE[id].width).toBe(72);
      expect(MAP_TABLE[id].height).toBe(72);
      expect(MAP_TABLE[id].enemies.length).toBe(3);
      expect(MAP_TABLE[id].boss).toBeDefined();
      expect(MAP_TABLE[id].safe).toBe(false);
    }
    expect(MAP_TABLE[MapId.BASE].safe).toBe(true);
    expect(MAP_TABLE[MapId.BASE].enemies).toEqual([]);
  });
});

describe('DECOR_BLOCKS', () => {
  it('contains solid props and excludes walk-over scatter + loot containers', () => {
    for (const kind of [
      DecorKind.OAK,
      DecorKind.PINE_SNOWY,
      DecorKind.ICE_SPIKE,
      DecorKind.RUIN_WALL,
      DecorKind.VOLCANIC_VENT,
      DecorKind.DEAD_TREE,
    ]) {
      expect(DECOR_BLOCKS.has(kind)).toBe(true);
    }
    for (const kind of [
      DecorKind.FLOWERS,
      DecorKind.MUSHROOM,
      DecorKind.BONES,
      DecorKind.CRATE,
      DecorKind.CHEST,
      DecorKind.CAMPFIRE,
    ]) {
      expect(DECOR_BLOCKS.has(kind)).toBe(false);
    }
  });
});

describe('decor pools', () => {
  it('settlement props (CAMPFIRE/BANNER/FENCE) live only in the BASE pool', () => {
    const settlement = [DecorKind.CAMPFIRE, DecorKind.BANNER, DecorKind.FENCE];
    for (const kind of settlement) expect(BASE_DECOR).toContain(kind);
    for (const pool of [WOODS_DECOR, SNOW_DECOR, DESERT_DECOR, LAVA_DECOR, JUNGLE_DECOR]) {
      for (const kind of settlement) expect(pool).not.toContain(kind);
    }
  });

  it('thicket kinds are all walkability-blocking', () => {
    for (const set of [THICKET_KINDS, JUNGLE_THICKET_KINDS]) {
      expect(set.length).toBeGreaterThan(0);
      for (const kind of set) expect(DECOR_BLOCKS.has(kind)).toBe(true);
    }
  });
});

describe('NODE_MAX_HP', () => {
  it('every node kind has positive max hp', () => {
    const kinds = Object.values(NodeKind) as NodeKindValue[];
    expect(kinds.length).toBe(8);
    for (const kind of kinds) {
      expect(NODE_MAX_HP[kind]).toBeGreaterThan(0);
    }
  });
});
