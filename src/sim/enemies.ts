/**
 * Enemy AI (wander/aggro/chase/attack/leash), spawner zones, boss behavior
 * (specials, enrage, once-per-save spawn gating).
 *
 * ⚠ STUB — owned by the `sim-enemies` agent (phase 1). Replace wholesale.
 * Export signatures are the contract (docs/CONTRACTS.md §enemies);
 * world.ts already calls them. Use combat.ts spawnProjectile/damagePlayer
 * for attacks and world.ts moveCircle/circleFree for movement.
 */

import type { EnemyKindIdValue } from './ids';
import type { SimWorld } from './types';

/** Per-tick AI: state machine + attacks for every alive enemy on the map. */
export function enemySystem(world: SimWorld): void {
  void world;
}

/**
 * Keep spawner zones topped up; spawn the map boss at bossArena when the map
 * has one, it hasn't been killed this save, and none is alive (world.bossEid).
 */
export function spawnerSystem(world: SimWorld): void {
  void world;
}

/** Spawn one enemy. spawnerIdx 255 = unmanaged (boss/scripted). Returns eid. */
export function spawnEnemy(
  world: SimWorld,
  kind: EnemyKindIdValue,
  x: number,
  y: number,
  spawnerIdx = 255
): number {
  void world; void kind; void x; void y; void spawnerIdx;
  return -1;
}

/** Remove ALL enemies + projectiles (map switch). Resets spawner alive lists. */
export function despawnMapEntities(world: SimWorld): void {
  void world;
}
