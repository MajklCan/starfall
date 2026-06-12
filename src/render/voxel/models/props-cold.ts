/**
 * Frostpeak (snow biome) props — decor + resource-node voxel models.
 *
 * Covers DecorKind: PINE_SNOWY(14) ICE_SPIKE(15) SNOWDRIFT(16) FROZEN_LOG(17)
 * and NodeKind: IRON_VEIN(2) CRYSTAL_SPIRE(3) with depleted variants.
 * Shared helpers come from props-temperate.ts. Scale matches the temperate
 * file: pines overtop the ~15 z player rig, nodes are hip height.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';
import { propBuilder, dapple, vhash, fallenLog, staticEntry } from './props-temperate';

// ─── Decor ──────────────────────────────────────────────────────────────────

const pineSkin = dapple(P.PINE_CANOPY_L, P.PINE_CANOPY_D, { darkOdds: 4, salt: 31 });
const snowCap = dapple(P.SNOW_L, P.SNOW_M, { salt: 32 });

function buildPineSnowy(): Voxel[] {
  const b = propBuilder();
  // 2×2 trunk + snow drifted against the foot.
  b.box(-1, -1, 0, 0, 0, 5, dapple(P.TREE_TRUNK_D, P.TREE_TRUNK_L, { salt: 33 }));
  b.put(1, 0, 0, P.SNOW_M);
  b.put(0, 1, 0, P.SNOW_L);
  b.put(-2, -1, 0, P.SNOW_M);
  b.put(1, 1, 0, P.SNOW_L);
  // Drooping tiers; radius per layer, snow dusted on each tier shelf.
  const layers: ReadonlyArray<readonly [number, number]> = [
    [5, 5.6], [6, 4.8], [7, 4.0],
    [8, 4.6], [9, 3.8], [10, 3.0],
    [11, 3.6], [12, 2.8], [13, 2.2],
    [14, 2.6], [15, 2.0], [16, 1.4],
    [17, 1.7], [18, 1.2], [19, 0.8],
  ];
  for (const [z, r] of layers) b.disc(0, 0, z, r, pineSkin);
  // Snow rings sit on the exposed shelf at the top of each tier.
  b.disc(0, 0, 6, 5.6, snowCap, 4.8);
  b.disc(0, 0, 9, 4.6, snowCap, 3.8);
  b.disc(0, 0, 12, 3.6, snowCap, 2.8);
  b.disc(0, 0, 15, 2.6, snowCap, 1.9);
  b.disc(0, 0, 18, 1.7, snowCap, 1.1);
  b.put(0, 0, 20, P.PINE_CANOPY_D);
  b.put(0, 0, 21, P.SNOW_L); // snowy tip
  return b.done();
}

function buildIceSpike(): Voxel[] {
  const b = propBuilder();
  const ice = (x: number, y: number, z: number): number => {
    const h = vhash(x, y, z, 34) % 10;
    if (z >= 10) return h < 3 ? P.SNOW_L : P.ICE_L;
    if (z >= 5) return h < 3 ? P.ICE_L : P.ICE_M;
    return h < 3 ? P.ICE_M : P.ICE_D;
  };
  // Frozen mound the spikes erupt from.
  b.disc(0, 0, 0, 4, dapple(P.SNOW_M, P.ICE_D, { salt: 35 }));
  b.disc(0, 0, 1, 3, dapple(P.SNOW_L, P.ICE_M, { salt: 36 }));
  b.spike(0, 0, 1.5, 1.5, 14, 2.2, ice); // leaning main shard
  b.spike(2.5, -1.5, 4, -3, 8, 1.5, ice);
  b.spike(-2.5, 1.5, -4, 3, 7, 1.4, ice);
  b.spike(-1.5, -2.5, -2, -4, 5, 1.1, ice);
  b.put(3, 1, 14, P.SNOW_L); // glint floating off the tip
  b.put(-2, 2, 9, P.SNOW_L);
  return b.done();
}

function buildSnowdrift(): Voxel[] {
  const b = propBuilder();
  const drift = (x: number, y: number, z: number): number =>
    z === 0 ? dapple(P.SNOW_M, P.SNOW_SHADOW, { salt: 36 })(x, y, z) : snowCap(x, y, z);
  b.blob(0, 0, 0.6, 5, 3.4, 2.2, drift, true);
  b.blob(-3, 1.5, 0.3, 2.2, 1.6, 1.2, drift, true);
  b.line(5, 0, 0, 7, 1, 0, P.SNOW_M); // wind tail
  b.put(7, 1, 0, P.SNOW_SHADOW);
  b.put(8, 2, 0, P.SNOW_SHADOW);
  return b.done();
}

function buildFrozenLog(): Voxel[] {
  const b = propBuilder();
  fallenLog(b, dapple(P.TREE_TRUNK_D, P.WOOD_D, { light: P.ICE_L, lightOdds: 2, salt: 37 }), P.WOOD_M);
  // Snow piled along the top, ice glaze creeping up one flank.
  b.line(-3, 0, 3, 2, 0, 3, P.SNOW_L);
  b.put(-1, -1, 3, P.SNOW_L);
  b.put(3, 0, 3, P.SNOW_M);
  b.put(1, -1, 2, P.ICE_L);
  b.put(2, -1, 2, P.ICE_L);
  b.put(3, -1, 1, P.ICE_M);
  b.put(2, -2, 0, P.ICE_M);
  for (const [x, y] of [[-5, 1], [0, 2], [4, -2], [-3, -2]] as const) b.put(x, y, 0, P.SNOW_L); // frost specks
  return b.done();
}

// ─── Nodes ──────────────────────────────────────────────────────────────────

const NODE_IRON_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 8 };
const NODE_CRYSTAL_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 18 };

function buildNodeIronVein(): Voxel[] {
  const b = propBuilder();
  // Granite boulder wrapped in thick rust-red ore strata, snow on top.
  const veined = (x: number, y: number, z: number): number => {
    const band = ((x - y + z * 2) % 6 + 6) % 6;
    if (band === 0 || band === 1) return P.IRON_ORE_L; // doubled bright seam
    if (band === 2) return P.IRON_ORE_D;
    if (z >= 5 && vhash(x, y, z, 38) % 3 === 0) return P.SNOW_L;
    return dapple(P.STONE_ORE_M, P.STONE_ORE_D, { salt: 39 })(x, y, z);
  };
  b.blob(0, 0, 2.2, 3.9, 3.3, 3.2, veined, true);
  b.blob(3.8, -1.4, 0.9, 1.8, 1.6, 1.4, veined, true);
  b.blob(-3.4, 1.8, 0.7, 1.5, 1.4, 1.2, veined, true);
  b.put(1, 1, 5, P.SNOW_L);
  b.put(-1, 0, 5, P.SNOW_M);
  b.put(2, -2, 4, P.IRON_ORE_L); // nugget catching the light
  for (const [x, y] of [[5, 0], [-5, 1], [1, -5]] as const) b.put(x, y, 0, P.IRON_ORE_D); // spill
  return b.done();
}

function buildNodeIronVeinDepleted(): Voxel[] {
  const b = propBuilder();
  // Mined out: the boulder is split in two, seams gone, dark fracture faces.
  const spent = dapple(P.STONE_ORE_D, P.STONE_ORE_M, { salt: 40 });
  b.blob(-2.3, 0.8, 1.2, 2.2, 2.4, 1.9, spent, true);
  b.blob(2.3, -0.8, 1, 2, 2.2, 1.7, spent, true);
  b.put(-1, 0, 1, P.IRON); // shadowed fracture gap
  b.put(0, 0, 0, P.IRON);
  b.put(0, 0, 1, P.IRON);
  b.put(1, -1, 1, P.IRON);
  for (const [x, y] of [[4, 2], [-4, -1], [0, 4], [3, -3]] as const) b.put(x, y, 0, P.IRON_ORE_D); // spilled crumbs
  b.put(0, -2, 3, P.SNOW_M);
  b.put(-2, 2, 3, P.SNOW_L);
  return b.done();
}

function buildNodeCrystalSpire(): Voxel[] {
  const b = propBuilder();
  const crystal = (x: number, y: number, z: number): number => {
    const h = vhash(x, y, z, 41) % 10;
    if (z >= 12) return h < 2 ? P.PLASMA_GLOW : P.CRYSTAL_L;
    if (z >= 6) return h < 2 ? P.CRYSTAL_L : P.CRYSTAL_M;
    return h < 2 ? P.CRYSTAL_M : P.CRYSTAL_D;
  };
  b.disc(0, 0, 0, 3.8, dapple(P.SNOW_M, P.ICE_M, { salt: 42 })); // frosted footing
  b.disc(0, 0, 1, 2.6, dapple(P.SNOW_L, P.ICE_L, { salt: 45 }));
  b.spike(0, 0, 1, 0, 17, 2.4, crystal); // main glowing spire
  b.spike(3, 1.5, 4.5, 2.5, 9, 1.5, crystal);
  b.spike(-3, 1, -4.5, 1.5, 6, 1.3, crystal);
  b.spike(-1, -3, -1.5, -4.5, 10, 1.4, crystal);
  b.put(3, 0, 15, P.PLASMA_GLOW); // motes drifting off the resonating tip
  b.put(-1, 2, 11, P.SNOW_L);
  b.put(2, -2, 13, P.PLASMA_GLOW);
  return b.done();
}

function buildNodeCrystalSpireDepleted(): Voxel[] {
  const b = propBuilder();
  const dull = dapple(P.CRYSTAL_D, P.ICE_D, { salt: 43 });
  b.disc(0, 0, 0, 3.8, dapple(P.SNOW_M, P.ICE_D, { salt: 44 }));
  // Fractured stubs where the spires stood — no glow left.
  b.spike(0, 0, 0.5, 0, 4, 2.2, dull);
  b.spike(3, 1.5, 3.5, 2, 3, 1.3, dull);
  b.spike(-1, -3, -1.2, -3.5, 2, 1.2, dull);
  b.put(0, 0, 4, P.ICE_D); // flat fracture tops
  b.put(3, 2, 3, P.ICE_D);
  for (const [x, y] of [[-4, 1], [3, -3], [-1, 4], [5, 0], [-3, -3]] as const) b.put(x, y, 0, P.CRYSTAL_D); // shattered chips
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-14', 4, buildPineSnowy, { originY: 0.88 }),
  staticEntry('vx-decor-15', 4, buildIceSpike),
  staticEntry('vx-decor-16', 4, buildSnowdrift, { originY: 0.8 }),
  staticEntry('vx-decor-17', 4, buildFrozenLog),
  staticEntry('vx-node-2', 5, buildNodeIronVein, { bounds: NODE_IRON_BOUNDS }),
  staticEntry('vx-node-2-depleted', 5, buildNodeIronVeinDepleted, { bounds: NODE_IRON_BOUNDS }),
  staticEntry('vx-node-3', 4, buildNodeCrystalSpire, { bounds: NODE_CRYSTAL_BOUNDS }),
  staticEntry('vx-node-3-depleted', 4, buildNodeCrystalSpireDepleted, { bounds: NODE_CRYSTAL_BOUNDS }),
];
