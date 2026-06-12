/**
 * Save/load: localStorage JSON round-trip of the full SimWorld (player,
 * inventory/equipment, bank, era, buildings, rocket, bosses killed, per-map
 * node/chest diffs, RNG state). Maps regenerate from seed; diffs re-apply.
 *
 * ⚠ STUB — owned by the `sim-save` agent (phase 1). Replace wholesale.
 * Contract: docs/CONTRACTS.md §save. Render calls these (it owns localStorage
 * access); sim stays storage-free.
 */

import type { SimWorld } from './types';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'starfall.save.v1';

/** Serialize the world to a JSON string. */
export function serializeWorld(world: SimWorld): string {
  void world;
  return JSON.stringify({ version: SAVE_VERSION, todo: true });
}

/** Rebuild a SimWorld from JSON. Null on version mismatch / corruption. */
export function deserializeWorld(json: string): SimWorld | null {
  void json;
  return null;
}
