/**
 * Combat: player slash (Q) + shoot (E), projectile flight/impact, damage,
 * deaths, XP/levels, loot drops.
 *
 * ⚠ STUB — owned by the `sim-combat` agent (phase 1). Replace wholesale.
 * The export signatures below are the contract (docs/CONTRACTS.md §combat);
 * world.ts and enemies.ts already call them.
 */

import type { ProjectileKindValue } from './ids';
import type { SimWorld } from './types';

export interface SpawnProjectileOpts {
  speed: number;
  damage: number;
  /** Max range in tiles (converted to ticksLeft internally). */
  range: number;
  /** 0 = player-owned, 1 = enemy-owned. */
  source: 0 | 1;
  kind: ProjectileKindValue;
  crit?: boolean;
}

/** Q pressed: melee arc toward cursor tile. Hits enemies, nodes, crates/chests. */
export function applySlash(world: SimWorld, tx: number, ty: number): void {
  void world; void tx; void ty;
}

/** E pressed: spawn a player projectile toward the cursor tile. */
export function applyShoot(world: SimWorld, tx: number, ty: number): void {
  void world; void tx; void ty;
}

/** Spawn any projectile (player or enemy). Returns the eid. */
export function spawnProjectile(
  world: SimWorld,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  opts: SpawnProjectileOpts
): number {
  void world; void x; void y; void dirX; void dirY; void opts;
  return -1;
}

/** Advance projectiles, resolve first impact (player↔enemy by source). */
export function projectileSystem(world: SimWorld): void {
  void world;
}

/** Apply damage to an enemy (armor not applicable). Pushes events/cues/flash. */
export function damageEnemy(world: SimWorld, eid: number, amount: number, crit: boolean): void {
  void world; void eid; void amount; void crit;
}

/** Apply damage to the player (after damageReduction). Pushes events/cues. */
export function damagePlayer(world: SimWorld, amount: number, srcX: number, srcY: number): void {
  void world; void amount; void srcX; void srcY;
}

/**
 * Reap dead entities: enemies → XP/level-ups, gold + item drops (rarity by map
 * difficulty), boss flags + unique legendary; player → respawn timer + deaths.
 */
export function deathSystem(world: SimWorld): void {
  void world;
}
