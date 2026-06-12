/**
 * Cinderdeep (volcanic biome) props — decor + resource-node voxel models.
 *
 * Covers DecorKind: LAVA_ROCK(24) VOLCANIC_VENT(25) CHARRED_TREE(26) CRATER(27)
 * and NodeKind: OBSIDIAN_SHARD(6) with depleted variant.
 * Shared helpers come from props-temperate.ts. Scale matches the temperate
 * file: charred trees overtop the player rig, rocks/nodes hip height.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';
import { propBuilder, dapple, vhash, cone, smokeColumn, staticEntry } from './props-temperate';

// ─── Decor ──────────────────────────────────────────────────────────────────

const basalt = dapple(P.BASALT_M, P.BASALT_D, { light: P.BASALT_L, lightOdds: 2, salt: 71 });

function buildLavaRock(): Voxel[] {
  const b = propBuilder();
  // Angular stacked slabs — basalt fractures in steps, not curves.
  b.box(-3, -3, 0, 3, 2, 2, basalt);
  b.box(-2, -3, 3, 2, 1, 3, basalt);
  b.box(-1, -2, 4, 2, 0, 4, basalt);
  b.box(0, -1, 5, 1, 0, 5, basalt);
  b.box(-4, 0, 0, -3, 2, 1, basalt); // shoulder slab
  b.box(3, -3, 0, 4, -2, 0, basalt); // toe slab
  // Molten seam glowing through the fracture line.
  b.put(3, -1, 2, P.LAVA_M);
  b.put(2, -2, 3, P.EMBER);
  b.put(2, -1, 4, P.LAVA_M);
  b.put(1, 0, 5, P.LAVA_D);
  b.put(3, 0, 1, P.LAVA_D);
  b.put(-3, 1, 2, P.EMBER); // ember on the shoulder crack
  return b.done();
}

function buildVolcanicVent(): Voxel[] {
  const b = propBuilder();
  cone(b, 0, 0, 4.6, 1.9, 7, basalt);
  // White-hot throat with a molten rim.
  b.disc(0, 0, 7, 2.3, dapple(P.LAVA_L, P.LAVA_M, { salt: 72 }), 1.2);
  b.disc(0, 0, 7, 1.1, P.LAVA_BRIGHT);
  // A dribble escaping down one flank, pooling at the foot.
  b.put(3, 0, 6, P.LAVA_L);
  b.put(3, 1, 5, P.LAVA_M);
  b.put(4, 1, 3, P.LAVA_M);
  b.put(4, 1, 2, P.LAVA_D);
  b.put(5, 1, 1, P.LAVA_D);
  b.put(5, 2, 0, P.LAVA_D);
  b.put(4, 2, 0, P.LAVA_M);
  b.put(5, 3, 0, P.EMBER);
  smokeColumn(b, 0, 0, 8, 5);
  b.put(-1, 1, 9, P.EMBER); // spark riding the updraft
  b.put(1, -2, 10, P.EMBER);
  return b.done();
}

function buildCharredTree(): Voxel[] {
  const b = propBuilder();
  const char = dapple(P.ASH_D, P.IRON, { salt: 73 });
  b.box(-1, -1, 0, 0, 0, 2, char); // flared burnt foot
  b.line(0, 0, 0, 1, 0, 11, char); // trunk
  b.line(0, 0, 1, 0, 0, 8, char);
  b.line(-1, 0, 0, -1, 0, 4, char);
  // Ember seam where the bark split open.
  b.put(1, 0, 4, P.EMBER);
  b.put(1, 0, 5, P.LAVA_M);
  b.put(0, 0, 6, P.LAVA_D);
  // Skeletal limbs ending in glowing tips — top z ≈ 17.
  b.line(1, 0, 11, 5, 3, 16, char);
  b.line(5, 3, 16, 6, 3, 17, P.BASALT_D);
  b.put(6, 3, 17, P.EMBER);
  b.line(0, 0, 10, -4, 0, 15, char);
  b.line(-4, 0, 15, -5, -1, 16, P.BASALT_D);
  b.put(-5, -1, 16, P.EMBER);
  b.line(1, 0, 11, 0, -3, 16, char);
  b.line(0, -3, 16, 0, -3, 17, P.BASALT_D);
  b.put(0, -3, 17, P.EMBER);
  b.line(0, 0, 8, 3, -2, 12, char); // low snapped limb
  return b.done();
}

function buildCrater(): Voxel[] {
  const b = propBuilder();
  const rim = dapple(P.BASALT_M, P.ASH_M, { light: P.ASH_L, lightOdds: 2, salt: 74 });
  // Raised double rim ring around a glowing impact floor.
  b.disc(0, 0, 0, 5.4, rim, 3.2);
  b.disc(0, 0, 1, 5, rim, 3.6);
  b.disc(0, 0, 2, 4.6, rim, 4); // rim crest
  b.disc(0, 0, 0, 3.2, dapple(P.ASH_D, P.BASALT_D, { salt: 75 }), 2);
  b.disc(0, 0, 0, 2, dapple(P.EMBER, P.LAVA_M, { darkOdds: 4, salt: 76 }));
  b.put(0, 0, 0, P.LAVA_BRIGHT); // molten heart
  b.put(1, -1, 0, P.LAVA_BRIGHT);
  b.put(2, 0, 1, P.EMBER); // hot clinker on the inner rim
  b.put(-1, -2, 1, P.EMBER);
  b.put(-2, 2, 2, P.EMBER);
  return b.done();
}

// ─── Nodes ──────────────────────────────────────────────────────────────────

const NODE_OBSIDIAN_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 15 };

function buildNodeObsidianShard(): Voxel[] {
  const b = propBuilder();
  const obsidian = (x: number, y: number, z: number): number => {
    const h = vhash(x, y, z, 77) % 10;
    if (h >= 8) return P.OBSIDIAN_SHEEN; // glassy edge highlights
    if (z >= 9) return h < 3 ? P.OBSIDIAN_M : P.OBSIDIAN_L;
    return h < 3 ? P.OBSIDIAN_D : P.OBSIDIAN_M;
  };
  b.disc(0, 0, 0, 3.8, dapple(P.BASALT_D, P.ASH_D, { salt: 78 })); // basalt footing
  b.disc(0, 0, 1, 2.6, basalt);
  b.spike(0, 0, 1.8, 0.6, 14, 2.2, obsidian); // leaning master shard
  b.spike(3, -2, 4.5, -2.5, 8, 1.5, obsidian);
  b.spike(-2.5, 2.5, -4, 3.5, 9, 1.6, obsidian);
  b.spike(-2, -2.5, -2.5, -4, 5, 1.2, obsidian);
  b.put(2, 1, 14, P.OBSIDIAN_SHEEN); // glint flying off the tip
  b.put(-3, 3, 10, P.OBSIDIAN_SHEEN);
  for (const [x, y] of [[4, 2], [-4, -1], [1, -4], [-2, 4]] as const) b.put(x, y, 0, P.OBSIDIAN_D); // chips
  return b.done();
}

function buildNodeObsidianShardDepleted(): Voxel[] {
  const b = propBuilder();
  // Quarried flat: dull fractured stubs, glass scattered everywhere.
  const dull = dapple(P.OBSIDIAN_D, P.OBSIDIAN_M, { salt: 79 });
  b.disc(0, 0, 0, 3.8, dapple(P.BASALT_D, P.ASH_D, { salt: 80 }));
  b.spike(0, 0, 0.6, 0.2, 3, 2, dull);
  b.spike(-2.5, 2.5, -2.8, 2.8, 2, 1.4, dull);
  b.spike(3, -2, 3.2, -2.2, 1, 1.3, dull);
  b.put(0, 0, 3, P.OBSIDIAN_D); // flat fracture tops
  b.put(-2, 2, 2, P.OBSIDIAN_D);
  for (const [x, y] of [[4, 1], [-4, -2], [1, 4], [-1, -4], [5, -1], [3, 3]] as const) {
    b.put(x, y, 0, vhash(x, y, 0, 81) % 2 === 0 ? P.OBSIDIAN_D : P.OBSIDIAN_M);
  }
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-24', 5, buildLavaRock),
  staticEntry('vx-decor-25', 5, buildVolcanicVent),
  staticEntry('vx-decor-26', 4, buildCharredTree, { originY: 0.87 }),
  staticEntry('vx-decor-27', 5, buildCrater, { originY: 0.8 }),
  staticEntry('vx-node-6', 4, buildNodeObsidianShard, { bounds: NODE_OBSIDIAN_BOUNDS }),
  staticEntry('vx-node-6-depleted', 4, buildNodeObsidianShardDepleted, { bounds: NODE_OBSIDIAN_BOUNDS }),
];
