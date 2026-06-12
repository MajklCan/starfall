/**
 * Cinderdeep (volcanic biome) props — decor + resource-node voxel models.
 *
 * Covers DecorKind: LAVA_ROCK(24) VOLCANIC_VENT(25) CHARRED_TREE(26) CRATER(27)
 * and NodeKind: OBSIDIAN_SHARD(6) with depleted variant.
 * Shared helpers come from props-temperate.ts.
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
  b.box(-2, -2, 0, 2, 1, 1, basalt);
  b.box(-1, -2, 2, 1, 0, 2, basalt);
  b.box(0, -1, 3, 1, 0, 3, basalt);
  b.box(-3, 0, 0, -2, 1, 0, basalt); // shoulder slab
  // Molten seam glowing through the fracture line.
  b.put(2, -1, 1, P.LAVA_M);
  b.put(1, -1, 2, P.EMBER);
  b.put(1, 0, 3, P.LAVA_M);
  b.put(2, 0, 0, P.LAVA_D);
  return b.done();
}

function buildVolcanicVent(): Voxel[] {
  const b = propBuilder();
  cone(b, 0, 0, 3.6, 1.5, 5, basalt);
  // White-hot throat with a molten rim.
  b.disc(0, 0, 5, 1.8, dapple(P.LAVA_L, P.LAVA_M, { salt: 72 }), 1.0);
  b.disc(0, 0, 5, 0.9, P.LAVA_BRIGHT);
  // A dribble escaping down one flank, pooling at the foot.
  b.put(2, 0, 4, P.LAVA_L);
  b.put(2, 1, 3, P.LAVA_M);
  b.put(3, 1, 2, P.LAVA_M);
  b.put(3, 1, 1, P.LAVA_D);
  b.put(4, 1, 0, P.LAVA_D);
  b.put(3, 2, 0, P.LAVA_D);
  b.put(4, 2, 0, P.EMBER);
  smokeColumn(b, 0, 0, 6, 4);
  b.put(-1, 1, 7, P.EMBER); // spark riding the updraft
  return b.done();
}

function buildCharredTree(): Voxel[] {
  const b = propBuilder();
  const char = dapple(P.ASH_D, P.IRON, { salt: 73 });
  b.box(-1, -1, 0, 0, 0, 1, char); // flared burnt foot
  b.line(0, 0, 0, 1, 0, 8, char); // trunk
  b.line(0, 0, 1, 0, 0, 5, char);
  // Ember seam where the bark split open.
  b.put(1, 0, 3, P.EMBER);
  b.put(1, 0, 4, P.LAVA_M);
  // Skeletal limbs ending in glowing tips.
  b.line(1, 0, 8, 4, 2, 12, char);
  b.line(4, 2, 12, 5, 2, 13, P.BASALT_D);
  b.put(5, 2, 13, P.EMBER);
  b.line(0, 0, 7, -3, 0, 11, char);
  b.line(-3, 0, 11, -4, -1, 12, P.BASALT_D);
  b.put(-4, -1, 12, P.EMBER);
  b.line(1, 0, 8, 0, -2, 12, char);
  b.line(0, -2, 12, 0, -2, 13, P.BASALT_D);
  b.put(0, -2, 13, P.EMBER);
  return b.done();
}

function buildCrater(): Voxel[] {
  const b = propBuilder();
  const rim = dapple(P.BASALT_M, P.ASH_M, { light: P.ASH_L, lightOdds: 2, salt: 74 });
  // Raised double rim ring around a glowing impact floor.
  b.disc(0, 0, 0, 4.4, rim, 2.6);
  b.disc(0, 0, 1, 4, rim, 3);
  b.disc(0, 0, 0, 2.6, dapple(P.ASH_D, P.BASALT_D, { salt: 75 }), 1.6);
  b.disc(0, 0, 0, 1.6, dapple(P.EMBER, P.LAVA_M, { darkOdds: 4, salt: 76 }));
  b.put(0, 0, 0, P.LAVA_BRIGHT); // molten heart
  b.put(2, 0, 1, P.EMBER); // hot clinker on the inner rim
  b.put(-1, -2, 1, P.EMBER);
  return b.done();
}

// ─── Nodes ──────────────────────────────────────────────────────────────────

const NODE_OBSIDIAN_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 12 };

function buildNodeObsidianShard(): Voxel[] {
  const b = propBuilder();
  const obsidian = (x: number, y: number, z: number): number => {
    const h = vhash(x, y, z, 77) % 10;
    if (h >= 8) return P.OBSIDIAN_SHEEN; // glassy edge highlights
    if (z >= 8) return h < 3 ? P.OBSIDIAN_M : P.OBSIDIAN_L;
    return h < 3 ? P.OBSIDIAN_D : P.OBSIDIAN_M;
  };
  b.disc(0, 0, 0, 3, dapple(P.BASALT_D, P.ASH_D, { salt: 78 })); // basalt footing
  b.spike(0, 0, 1.5, 0.5, 11, 1.9, obsidian); // leaning master shard
  b.spike(2.5, -1.5, 3.5, -2, 6, 1.3, obsidian);
  b.spike(-2, 2, -3, 3, 7, 1.4, obsidian);
  b.spike(-1.5, -2, -2, -3, 4, 1, obsidian);
  b.put(2, 1, 12, P.OBSIDIAN_SHEEN); // glint flying off the tip
  for (const [x, y] of [[3, 2], [-3, -1], [1, -3]] as const) b.put(x, y, 0, P.OBSIDIAN_D); // chips
  return b.done();
}

function buildNodeObsidianShardDepleted(): Voxel[] {
  const b = propBuilder();
  // Quarried flat: dull fractured stubs, glass scattered everywhere.
  const dull = dapple(P.OBSIDIAN_D, P.OBSIDIAN_M, { salt: 79 });
  b.disc(0, 0, 0, 3, dapple(P.BASALT_D, P.ASH_D, { salt: 80 }));
  b.spike(0, 0, 0.5, 0.2, 2, 1.7, dull);
  b.spike(-2, 2, -2.3, 2.3, 2, 1.2, dull);
  b.spike(2.5, -1.5, 2.7, -1.7, 1, 1.1, dull);
  b.put(0, 0, 2, P.OBSIDIAN_D); // flat fracture tops
  b.put(-2, 2, 2, P.OBSIDIAN_D);
  for (const [x, y] of [[3, 1], [-3, -2], [1, 3], [-1, -3], [4, -1]] as const) {
    b.put(x, y, 0, vhash(x, y, 0, 81) % 2 === 0 ? P.OBSIDIAN_D : P.OBSIDIAN_M);
  }
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-24', 5, buildLavaRock),
  staticEntry('vx-decor-25', 5, buildVolcanicVent),
  staticEntry('vx-decor-26', 4, buildCharredTree),
  staticEntry('vx-decor-27', 5, buildCrater),
  staticEntry('vx-node-6', 4, buildNodeObsidianShard, { bounds: NODE_OBSIDIAN_BOUNDS }),
  staticEntry('vx-node-6-depleted', 4, buildNodeObsidianShardDepleted, { bounds: NODE_OBSIDIAN_BOUNDS }),
];
