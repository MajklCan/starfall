/**
 * Tests for travel/spawn placement in src/sim/world.ts.
 *
 * The reported bug: arriving on a new map dropped the player at `playerSpawn`,
 * which on wild maps sits a few tiles off the `waystone` (the teleporter you see)
 * — so you stepped out beside the portal, not onto it. switchMap now lands you
 * ON the destination waystone; death respawn still uses the BASE crash camp.
 */

import { describe, expect, it } from 'vitest';
import { Position, PrevPosition } from './components';
import { ALL_MAP_IDS, MapId } from './ids';
import { createSimWorld, ensureMap, switchMap } from './world';

describe('switchMap — travel arrival', () => {
  it('lands the player exactly on the destination waystone (every map)', () => {
    const world = createSimWorld(0xfa11);
    const eid = world.player.eid;
    for (const mapId of ALL_MAP_IDS) {
      // From BASE out, and BASE→wild→wild so we exercise non-BASE → non-BASE too.
      switchMap(world, mapId);
      const map = ensureMap(world, mapId);
      expect(world.mapId).toBe(mapId);
      expect(Position.x[eid]).toBe(map.waystone.x);
      expect(Position.y[eid]).toBe(map.waystone.y);
      // PrevPosition matches so render interpolation doesn't slide in from the old map.
      expect(PrevPosition.x[eid]).toBe(map.waystone.x);
      expect(PrevPosition.y[eid]).toBe(map.waystone.y);
    }
  });

  it('the arrival waystone is on walkable ground (no trapping the player)', () => {
    const world = createSimWorld(7);
    for (const mapId of ALL_MAP_IDS) {
      switchMap(world, mapId);
      const map = ensureMap(world, mapId);
      const tx = Math.floor(map.waystone.x);
      const ty = Math.floor(map.waystone.y);
      expect(map.walkability[ty * map.width + tx]).toBe(1);
    }
  });

  it('first landing (createSimWorld) still uses the BASE crash-camp playerSpawn', () => {
    const world = createSimWorld(0xfa11);
    const base = ensureMap(world, MapId.BASE);
    expect(world.mapId).toBe(MapId.BASE);
    expect(Position.x[world.player.eid]).toBe(base.playerSpawn.x);
    expect(Position.y[world.player.eid]).toBe(base.playerSpawn.y);
  });
});
