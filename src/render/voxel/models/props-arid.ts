/**
 * Sunscorch (desert biome) props — decor + resource-node voxel models.
 *
 * Covers DecorKind: CACTUS(18) CACTUS_TALL(19) PALM(20) BONES(21)
 * RUIN_PILLAR(22) RUIN_WALL(23) and NodeKind: SULFUR_VENT(4) GOLD_DEPOSIT(5)
 * with depleted variants. Shared helpers come from props-temperate.ts.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';
import { propBuilder, dapple, vhash, cone, smokeColumn, staticEntry } from './props-temperate';
import type { PropBuilder } from './props-temperate';

// ─── Decor ──────────────────────────────────────────────────────────────────

/** Ribbed cactus flesh: vertical dark stripes + pale spine flecks. */
const cactusSkin = (x: number, y: number, z: number): number => {
  if (vhash(x, y, z, 51) % 9 === 0) return P.SAND_L; // spine clusters
  return (x * 2 + y + 8) % 2 === 0 ? P.TREE_CANOPY_M : P.TREE_CANOPY_D;
};

/** One elbow arm: out one voxel sideways, then up. */
function cactusArm(b: PropBuilder, x: number, y: number, z0: number, h: number): void {
  b.put(x, y, z0, cactusSkin);
  for (let z = z0; z <= z0 + h; z++) b.put(x + Math.sign(x), y, z, cactusSkin);
}

function buildCactus(): Voxel[] {
  const b = propBuilder();
  b.box(-1, -1, 0, 0, 0, 8, cactusSkin);
  cactusArm(b, 1, 0, 4, 3);
  cactusArm(b, -2, -1, 3, 3);
  b.put(0, 0, 9, P.TREE_CANOPY_M); // rounded crown
  return b.done();
}

function buildCactusTall(): Voxel[] {
  const b = propBuilder();
  b.box(-1, -1, 0, 0, 0, 12, cactusSkin);
  cactusArm(b, 1, 0, 6, 4);
  cactusArm(b, -2, -1, 4, 4);
  cactusArm(b, 1, -1, 8, 2);
  // Crown bloom: gold heart ringed by magenta petals.
  b.put(0, 0, 13, P.GOLD);
  b.put(-1, 0, 13, P.BERRY);
  b.put(1, 0, 13, P.BERRY);
  b.put(0, -1, 13, P.BERRY);
  b.put(0, 1, 13, P.BERRY_D);
  b.put(2, 0, 11, P.BERRY); // second bloom on the tall arm
  return b.done();
}

function buildPalm(): Voxel[] {
  const b = propBuilder();
  const trunk = (_x: number, _y: number, z: number): number => (z % 2 === 0 ? P.WOOD_M : P.TREE_TRUNK_D);
  // Arced trunk in three segments with a fattened foot.
  b.box(-3, -1, 0, -2, 0, 0, trunk);
  b.line(-2, 0, 0, -1, 0, 4, trunk);
  b.line(-2, -1, 0, -1, -1, 3, trunk);
  b.line(-1, 0, 4, 1, 0, 8, trunk);
  b.line(1, 0, 8, 2, 0, 10, trunk);
  // Coconut cluster tucked under the crown.
  b.put(2, -1, 10, P.WOOD_D);
  b.put(3, 0, 10, P.WOOD_D);
  b.put(2, 1, 10, P.TREE_TRUNK_D);
  // Six fronds: rise from the apex then droop at the tips.
  const frond = dapple(P.TREE_CANOPY_L, P.TREE_CANOPY_M, { salt: 52 });
  const tips: ReadonlyArray<readonly [number, number, number, number]> = [
    [5, 0, 7, 0], [-1, 0, -3, 0], [2, 3, 2, 5], [2, -3, 2, -5], [4, 2, 6, 4], [0, -2, -2, -4],
  ];
  for (const [mx, my, ex, ey] of tips) {
    b.line(2, 0, 11, mx, my, 12, frond);
    b.line(mx, my, 12, ex, ey, 10, frond);
  }
  return b.done();
}

function buildBones(): Voxel[] {
  const b = propBuilder();
  const bone = dapple(P.BONE, P.BONE_D, { salt: 53 });
  // Spine half-buried in the sand, ribs arcing up from both flanks.
  b.line(-3, 0, 2, 3, 0, 3, bone);
  for (const rx of [-2, 0, 2]) {
    for (const s of [-1, 1] as const) {
      b.line(rx, 3 * s, 0, rx, 2 * s, 2, bone);
      // The far rib is snapped — it never reaches the spine.
      if (!(rx === 2 && s === 1)) b.line(rx, 2 * s, 2, rx, s, 3, bone);
    }
  }
  // Skull at the +x end: cranium, snout, dark socket.
  b.box(4, -1, 0, 5, 0, 1, bone);
  b.put(4, -1, 2, P.BONE);
  b.put(4, 0, 2, P.BONE);
  b.put(6, 0, 0, P.BONE_D); // snout tip
  b.put(5, -1, 1, P.IRON); // eye socket
  for (const [x, y] of [[-3, 2], [1, -3], [3, 2]] as const) b.put(x, y, 0, P.SAND_D); // drifted sand
  return b.done();
}

const ruinStone = (x: number, y: number, z: number): number => {
  if (vhash(x, y, z, 54) % 8 === 0) return P.STONE_D;
  return (x + (z >> 1) + 8) % 2 === 0 ? P.STONE_L : P.STONE_M;
};

function buildRuinPillar(): Voxel[] {
  const b = propBuilder();
  b.box(-2, -2, 0, 1, 1, 0, dapple(P.SAND_D, P.STONE_D, { salt: 55 })); // buried plinth
  b.box(-1, -1, 1, 0, 0, 8, ruinStone); // column drums
  // Sheared break: only a diagonal sliver survives above z8.
  b.put(-1, -1, 9, ruinStone);
  b.put(0, -1, 9, ruinStone);
  b.put(-1, -1, 10, P.STONE_M);
  // Gold-leaf hieroglyphs on the sunlit faces.
  b.put(0, 0, 4, P.GOLD);
  b.put(0, 0, 6, P.GOLD);
  // Fallen capital fragment sinking into the dune.
  b.box(2, 1, 0, 3, 2, 0, P.STONE_M);
  b.put(2, 1, 1, P.STONE_L);
  b.put(3, -1, 0, P.SAND_M);
  return b.done();
}

function buildRuinWall(): Voxel[] {
  const b = propBuilder();
  // Stepped, crumbling wall running along x, two blocks thick.
  const heights: ReadonlyArray<readonly [number, number]> = [
    [-4, 6], [-3, 6], [-2, 5], [-1, 4], [0, 4], [1, 3], [2, 2], [3, 1], [4, 1],
  ];
  for (const [x, h] of heights) {
    for (let z = 0; z <= h; z++) {
      for (const y of [0, 1]) {
        if (z === h && vhash(x, y, z, 56) % 3 === 0) continue; // ragged top course
        b.put(x, y, z, ruinStone);
      }
    }
  }
  b.put(-3, 1, 3, P.GOLD); // surviving hieroglyph band
  b.put(-1, 1, 2, P.GOLD);
  // Sand drifted against the base + rubble at the collapsed end.
  for (const [x, y] of [[-2, 2], [0, 2], [2, 2], [3, -1]] as const) b.put(x, y, 0, P.SAND_M);
  b.put(4, 2, 0, P.STONE_M);
  b.put(5, 1, 0, P.STONE_L);
  return b.done();
}

// ─── Nodes ──────────────────────────────────────────────────────────────────

const NODE_SULFUR_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 9 };
const NODE_GOLD_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 6 };

const fumaroleRock = dapple(P.STONE_D, P.SAND_D, { light: P.STONE_M, lightOdds: 2, salt: 57 });

function buildNodeSulfurVent(): Voxel[] {
  const b = propBuilder();
  cone(b, 0, 0, 3.4, 1.4, 4, fumaroleRock);
  // Yellow crust caked around the mouth, dark throat in the middle.
  b.disc(0, 0, 4, 1.9, dapple(P.SULFUR_L, P.SULFUR_M, { salt: 58 }), 0.9);
  b.disc(0, 0, 4, 0.6, P.IRON);
  // Crust streaks dribbling down the flanks.
  b.put(2, 0, 3, P.SULFUR_M);
  b.put(2, 1, 2, P.SULFUR_M);
  b.put(3, 1, 1, P.SULFUR_D);
  b.put(-1, 2, 3, P.SULFUR_L);
  b.put(-2, 2, 2, P.SULFUR_M);
  b.put(-2, 3, 1, P.SULFUR_D);
  // Loose chunks at the base + a lazy plume.
  for (const [x, y, c] of [[3, 2, P.SULFUR_M], [-3, 1, P.SULFUR_L], [1, -3, P.SULFUR_M]] as const) b.put(x, y, 0, c);
  smokeColumn(b, 0, 0, 5, 3);
  return b.done();
}

function buildNodeSulfurVentDepleted(): Voxel[] {
  const b = propBuilder();
  // Collapsed, cold fumarole: shorter cone, cracked open, crust spent.
  cone(b, 0, 0, 3.2, 1.3, 3, dapple(P.STONE_D, P.SAND_D, { salt: 59 }));
  b.clear(1, 1, 3);
  b.clear(2, 0, 3);
  b.clear(1, 0, 3);
  b.disc(0, 0, 3, 0.8, P.IRON); // dead throat
  b.put(-1, 1, 3, P.SULFUR_D); // last dull flecks
  b.put(0, -2, 2, P.SULFUR_D);
  b.put(2, 1, 0, P.SULFUR_D);
  return b.done();
}

function buildNodeGoldDeposit(): Voxel[] {
  const b = propBuilder();
  // Warm sandstone boulder shot through with nuggety gold seams.
  const veined = (x: number, y: number, z: number): number => {
    const band = ((x + y * 2 + z) % 6 + 6) % 6;
    if (band === 0) return P.GOLD_ORE;
    if (band === 1) return P.GOLD_ORE_D;
    return dapple(P.STONE_M, P.STONE_D, { light: P.STONE_L, lightOdds: 2, salt: 60 })(x, y, z);
  };
  b.blob(0, 0, 1.6, 3, 2.6, 2.5, veined, true);
  b.blob(2.8, 1.6, 0.7, 1.4, 1.3, 1.1, veined, true);
  b.put(1, -1, 4, P.GOLD_ORE); // nugget catching the sun
  b.put(1, -1, 5, P.SNOW_L); // glint
  return b.done();
}

function buildNodeGoldDepositDepleted(): Voxel[] {
  const b = propBuilder();
  // Picked clean: same hull of rock, pocked with dark mining holes, no gold.
  const spent = dapple(P.STONE_D, P.SAND_D, { salt: 61 });
  b.blob(0, 0, 1.5, 2.9, 2.5, 2.3, spent, true);
  for (const [x, y, z] of [[2, 0, 2], [0, -2, 2], [1, 1, 3], [-2, -1, 1], [0, 0, 3]] as const) {
    b.put(x, y, z, P.IRON); // gouged-out pockets
  }
  for (const [x, y] of [[3, 1], [-3, 0], [1, -3]] as const) b.put(x, y, 0, P.SAND_D); // tailings
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-18', 4, buildCactus),
  staticEntry('vx-decor-19', 4, buildCactusTall),
  staticEntry('vx-decor-20', 4, buildPalm),
  staticEntry('vx-decor-21', 4, buildBones),
  staticEntry('vx-decor-22', 4, buildRuinPillar),
  staticEntry('vx-decor-23', 5, buildRuinWall),
  staticEntry('vx-node-4', 5, buildNodeSulfurVent, { bounds: NODE_SULFUR_BOUNDS }),
  staticEntry('vx-node-4-depleted', 5, buildNodeSulfurVentDepleted, { bounds: NODE_SULFUR_BOUNDS }),
  staticEntry('vx-node-5', 5, buildNodeGoldDeposit, { bounds: NODE_GOLD_BOUNDS }),
  staticEntry('vx-node-5-depleted', 5, buildNodeGoldDepositDepleted, { bounds: NODE_GOLD_BOUNDS }),
];
