/**
 * Manifest contract between voxel model families and the render layer.
 * Every model family file exports ENTITY_MODELS and/or STATIC_MODELS arrays;
 * GameScene aggregates and bakes them all at boot via bakeVoxelTexture.
 *
 * Texture key conventions (see docs/CONTRACTS.md §Models):
 *   animated entity pose : `${keyPrefix}-${facing}-${anim}-${frame}`
 *   static model         : entry.key (e.g. 'vx-decor-oak', 'vx-bld-11',
 *                          'vx-node-2', 'vx-node-2-depleted', 'vx-item-sword-3',
 *                          'vx-proj-0')
 */

import type { Voxel, VoxelBakeOptions } from './voxel-render';

export type VoxelBounds = NonNullable<VoxelBakeOptions['bounds']>;

/** Canonical 8-way facing order. Index matches Facing.dir (0=E … 7=NE). */
export const FACINGS_8 = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;
export type Facing8 = (typeof FACINGS_8)[number];

/** Canonical entity anims. Enemies use idle/move/attack; the player also has slash/shoot. */
export const ENTITY_ANIMS = {
  idle: 1,
  move: 2,
  attack: 2,
} as const;

export interface EntityModelEntry {
  /** e.g. 'vx-wolf'. Pose key = `${keyPrefix}-${facing}-${anim}-${frame}`. */
  keyPrefix: string;
  /** EnemyKindIdValue for enemy rigs; omitted for the player. */
  enemyKind?: number;
  /** anim name -> frame count (use ENTITY_ANIMS for enemies). */
  anims: Record<string, number>;
  /** Voxel pixel width at bake (regular ≈ 4, bosses ≈ 5–6). */
  voxelW: number;
  /** Fixed bounds so frames don't slide. */
  bounds: VoxelBounds;
  /** Sprite origin Y (feet anchor), typically 0.82–0.88. */
  originY: number;
  build: (facing: Facing8, anim: string, frame: number) => Voxel[];
}

export interface StaticModelEntry {
  /** Full texture key. */
  key: string;
  voxelW: number;
  /** Sprite origin Y; ground props ≈ 0.85, flat items/icons 0.5. */
  originY: number;
  build: () => Voxel[];
  bounds?: VoxelBounds;
}

export function entityPoseKey(keyPrefix: string, facing: Facing8, anim: string, frame: number): string {
  return `${keyPrefix}-${facing}-${anim}-${frame}`;
}
