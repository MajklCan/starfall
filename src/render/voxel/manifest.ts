/**
 * Bake manifest — aggregates every voxel model family (player, 4 enemy biomes,
 * buildings, props, items/projectiles) and bakes all textures at scene boot.
 * Owned by render-scene (phase 2). See docs/CONTRACTS.md §render.
 */

import { bakeVoxelTexture } from './voxel-render';
import {
  FACINGS_8,
  entityPoseKey,
  type EntityModelEntry,
  type StaticModelEntry,
} from './model-types';
import { ENTITY_MODELS as PLAYER_MODELS } from './models/player';
import { ENTITY_MODELS as WOODS_MODELS } from './models/woods-enemies';
import { ENTITY_MODELS as SNOW_MODELS } from './models/snow-enemies';
import { ENTITY_MODELS as DESERT_MODELS } from './models/desert-enemies';
import { ENTITY_MODELS as LAVA_MODELS } from './models/lava-enemies';
import { ENTITY_MODELS as CASTLE_MODELS } from './models/castle-enemies';
import { ENTITY_MODELS as MIRE_MODELS } from './models/mire-enemies';
import { ENTITY_MODELS as JUNGLE_MODELS } from './models/jungle-enemies';
import { ENTITY_MODELS as STORM_MODELS } from './models/storm-titan';
import { STATIC_MODELS as BUILDING_MODELS } from './models/buildings';
import { STATIC_MODELS as BUILDING_HIGHTECH_MODELS } from './models/buildings-hightech';
import { STATIC_MODELS as PROPS_TEMPERATE } from './models/props-temperate';
import { STATIC_MODELS as PROPS_COLD } from './models/props-cold';
import { STATIC_MODELS as PROPS_ARID } from './models/props-arid';
import { STATIC_MODELS as PROPS_VOLCANIC } from './models/props-volcanic';
import { STATIC_MODELS as PROPS_CASTLE } from './models/props-castle';
import { STATIC_MODELS as PROPS_MIRE } from './models/props-mire';
import { STATIC_MODELS as PROPS_JUNGLE } from './models/props-jungle';
import { STATIC_MODELS as ITEM_MODELS } from './models/items';

/** Every animated entity rig (player first, then every enemy kind). */
export const ENTITY_ENTRIES: EntityModelEntry[] = [
  ...PLAYER_MODELS,
  ...WOODS_MODELS,
  ...SNOW_MODELS,
  ...DESERT_MODELS,
  ...LAVA_MODELS,
  ...CASTLE_MODELS,
  ...MIRE_MODELS,
  ...JUNGLE_MODELS,
  ...STORM_MODELS,
];

/** Every static model (buildings, decor, nodes, item icons, projectiles). */
export const STATIC_ENTRIES: StaticModelEntry[] = [
  ...BUILDING_MODELS,
  ...BUILDING_HIGHTECH_MODELS,
  ...PROPS_TEMPERATE,
  ...PROPS_COLD,
  ...PROPS_ARID,
  ...PROPS_VOLCANIC,
  ...PROPS_CASTLE,
  ...PROPS_MIRE,
  ...PROPS_JUNGLE,
  ...ITEM_MODELS,
];

const staticByKey = new Map<string, StaticModelEntry>(STATIC_ENTRIES.map((e) => [e.key, e]));
const entityByKind = new Map<number, EntityModelEntry>();
for (const e of ENTITY_ENTRIES) {
  if (e.enemyKind !== undefined) entityByKind.set(e.enemyKind, e);
}

/** The player rig entry (vx-player). */
export const playerEntry: EntityModelEntry = ENTITY_ENTRIES[0];

/** Texture-key prefix for an enemy kind, e.g. 0 → 'vx-wolf'. */
export function enemyKeyPrefix(kind: number): string {
  return entityByKind.get(kind)?.keyPrefix ?? playerEntry.keyPrefix;
}

/** Full rig entry for an enemy kind (frame counts, originY). */
export function enemyEntry(kind: number): EntityModelEntry | undefined {
  return entityByKind.get(kind);
}

/** Static model entry lookup by full texture key. */
export function staticModel(key: string): StaticModelEntry | undefined {
  return staticByKey.get(key);
}

/** Sprite originY for a static key (feet anchor), with fallback. */
export function staticOriginY(key: string, fallback = 0.85): number {
  return staticByKey.get(key)?.originY ?? fallback;
}

function bakeIfMissing(
  scene: Phaser.Scene,
  key: string,
  build: () => Parameters<typeof bakeVoxelTexture>[1],
  opts: { voxelW: number; bounds?: StaticModelEntry['bounds'] }
): number {
  if (scene.textures.exists(key)) return 0;
  bakeVoxelTexture(scene, build(), {
    textureKey: key,
    voxelW: opts.voxelW,
    ...(opts.bounds ? { bounds: opts.bounds } : {}),
  });
  return 1;
}

/**
 * Bake every registered texture (skips ones that already exist). Called once
 * in GameScene.create(). Logs count + duration.
 */
export function bakeAll(scene: Phaser.Scene): { count: number; ms: number } {
  const t0 = performance.now();
  let count = 0;

  for (const entry of ENTITY_ENTRIES) {
    for (const facing of FACINGS_8) {
      for (const [anim, frames] of Object.entries(entry.anims)) {
        for (let frame = 0; frame < frames; frame++) {
          count += bakeIfMissing(
            scene,
            entityPoseKey(entry.keyPrefix, facing, anim, frame),
            () => entry.build(facing, anim, frame),
            { voxelW: entry.voxelW, bounds: entry.bounds }
          );
        }
      }
    }
  }

  for (const entry of STATIC_ENTRIES) {
    // NOTE: entry.bounds must pass through (rocket pad stages share PAD_BOUNDS
    // so the building doesn't jump between stage swaps).
    count += bakeIfMissing(scene, entry.key, entry.build, {
      voxelW: entry.voxelW,
      bounds: entry.bounds,
    });
  }

  const ms = Math.round(performance.now() - t0);
  console.info(`[starfall] baked ${count} voxel textures in ${ms}ms`);
  return { count, ms };
}
