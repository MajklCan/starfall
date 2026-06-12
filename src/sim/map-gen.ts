/**
 * Deterministic map generation for the 5 maps (seed + mapId → MapData).
 *
 * ⚠ STUB — owned by the `sim-mapgen` agent (phase 1). Replace wholesale.
 * Contract: docs/CONTRACTS.md §mapgen. The stub returns a flat walkable
 * meadow so the world boots before the real generators land.
 */

import { TileKind, type MapIdValue } from './ids';
import { Rng } from './rng';
import type { MapData } from './types';

export function generateMap(mapId: MapIdValue, seed: number): MapData {
  const rng = new Rng(seed * 31 + mapId * 7 + 1);
  void rng;
  const width = 48;
  const height = 48;
  const tiles = new Uint8Array(width * height).fill(TileKind.GRASS);
  const walkability = new Uint8Array(width * height).fill(1);
  const buildable = new Uint8Array(width * height).fill(1);
  return {
    id: mapId,
    width,
    height,
    tiles,
    walkability,
    buildable,
    decorations: [],
    nodes: [],
    spawners: [],
    waystone: { x: width / 2 + 6, y: height / 2 },
    playerSpawn: { x: width / 2, y: height / 2 },
    wreck: { x: width / 2 - 8, y: height / 2 - 6 },
  };
}
