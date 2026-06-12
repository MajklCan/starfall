/**
 * Base building: placement validation, passive production, era keystones,
 * rocket stages + launch (victory).
 *
 * ⚠ STUB — owned by the `sim-economy` agent (phase 1). Replace wholesale.
 * Export signatures are the contract (docs/CONTRACTS.md §economy);
 * world.ts already calls them.
 */

import type { BuildingDefIdValue } from './ids';
import type { SimWorld } from './types';

/**
 * Footprint fits on BASE map buildable+walkable ground, no overlap with
 * buildings/wreck/nodes/waystone. Pure check (no mutation) — UI uses it for
 * placement preview.
 */
export function canPlaceBuilding(
  world: SimWorld,
  defId: BuildingDefIdValue,
  x: number,
  y: number
): boolean {
  void world; void defId; void x; void y;
  return false;
}

/**
 * Validate (era, cost, placement, uniqueness) → spend, append building, block
 * walkability, advance era for keystones (events + cues + ECHO lines).
 */
export function applyBuild(world: SimWorld, defId: BuildingDefIdValue, x: number, y: number): void {
  void world; void defId; void x; void y;
}

/** Passive production trickle × era multiplier. Runs every tick, any map. */
export function productionSystem(world: SimWorld): void {
  void world;
}

/** Pay the next rocket stage at the Rocket Assembly. */
export function applyBuildRocketStage(world: SimWorld): void {
  void world;
}

/** Stage 3 complete → launch → world.victory = true + victory event. */
export function applyLaunchRocket(world: SimWorld): void {
  void world;
}
