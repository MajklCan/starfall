import { describe, expect, it } from 'vitest';
import { DecorKind, MapId, type MapIdValue } from '../ids';
import { DECOR_BLOCKS, MAP_TABLE } from './map-defs';

describe('MAP_TABLE', () => {
  it('is indexed by MapIdValue with locked sizes', () => {
    expect(MAP_TABLE.length).toBe(5);
    MAP_TABLE.forEach((def, i) => expect(def.id).toBe(i as MapIdValue));
    expect(MAP_TABLE[MapId.BASE].width).toBe(48);
    expect(MAP_TABLE[MapId.BASE].height).toBe(48);
    for (const id of [MapId.WOODS, MapId.SNOW, MapId.DESERT, MapId.LAVA]) {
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
