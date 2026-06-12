/**
 * Sunscorch (desert biome) props — decor + resource-node voxel models.
 *
 * Covers DecorKind: CACTUS(18) CACTUS_TALL(19) PALM(20) BONES(21)
 * RUIN_PILLAR(22) RUIN_WALL(23) and NodeKind: SULFUR_VENT(4) GOLD_DEPOSIT(5)
 * with depleted variants. Shared helpers come from props-temperate.ts.
 * Scale matches the temperate file: palms/pillars overtop the player rig,
 * nodes are hip height with bright mineral seams.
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
  b.box(-1, -1, 0, 0, 0, 11, cactusSkin);
  cactusArm(b, 1, 0, 5, 4);
  cactusArm(b, -2, -1, 4, 4);
  b.put(0, 0, 12, P.TREE_CANOPY_M); // rounded crown
  b.put(-1, 0, 12, P.TREE_CANOPY_D);
  b.put(1, 0, 10, P.BERRY); // crown bud on the arm
  return b.done();
}

function buildCactusTall(): Voxel[] {
  const b = propBuilder();
  b.box(-1, -1, 0, 0, 0, 16, cactusSkin);
  cactusArm(b, 1, 0, 8, 5);
  cactusArm(b, -2, -1, 5, 6);
  cactusArm(b, 1, -1, 11, 3);
  // Crown bloom: gold heart ringed by magenta petals.
  b.put(0, 0, 17, P.GOLD);
  b.put(-1, 0, 17, P.BERRY);
  b.put(1, 0, 17, P.BERRY);
  b.put(0, -1, 17, P.BERRY);
  b.put(0, 1, 17, P.BERRY_D);
  b.put(2, 0, 14, P.BERRY); // second bloom on the tall arm
  return b.done();
}

function buildPalm(): Voxel[] {
  const b = propBuilder();
  const trunk = (_x: number, _y: number, z: number): number => (z % 2 === 0 ? P.WOOD_M : P.TREE_TRUNK_D);
  // Arced trunk in segments with a fattened foot.
  b.box(-4, -1, 0, -3, 0, 0, trunk);
  b.line(-3, 0, 0, -2, 0, 5, trunk);
  b.line(-3, -1, 0, -2, -1, 4, trunk);
  b.line(-2, 0, 5, 0, 0, 10, trunk);
  b.line(0, 0, 10, 2, 0, 14, trunk);
  // Coconut cluster tucked under the crown.
  b.put(2, -1, 14, P.WOOD_D);
  b.put(3, 0, 14, P.WOOD_D);
  b.put(2, 1, 14, P.TREE_TRUNK_D);
  // Seven fronds: rise from the apex then droop at the tips.
  const frond = dapple(P.TREE_CANOPY_L, P.TREE_CANOPY_M, { salt: 52 });
  const tips: ReadonlyArray<readonly [number, number, number, number]> = [
    [7, 0, 10, 0], [-2, 0, -5, 0], [3, 4, 3, 7], [3, -4, 3, -7], [6, 3, 9, 5], [0, -3, -3, -6], [-1, 3, -3, 5],
  ];
  for (const [mx, my, ex, ey] of tips) {
    b.line(2, 0, 15, mx, my, 17, frond);
    b.line(mx, my, 17, ex, ey, 14, frond);
  }
  return b.done();
}

function buildBones(): Voxel[] {
  const b = propBuilder();
  const bone = dapple(P.BONE, P.BONE_D, { salt: 53 });
  // Spine half-buried in the sand, ribs arcing up from both flanks.
  b.line(-4, 0, 2, 4, 0, 3, bone);
  for (const rx of [-3, -1, 1, 3]) {
    for (const s of [-1, 1] as const) {
      b.line(rx, 4 * s, 0, rx, 3 * s, 2, bone);
      // The far rib is snapped — it never reaches the spine.
      if (!(rx === 3 && s === 1)) b.line(rx, 3 * s, 2, rx, s, 4, bone);
    }
  }
  // Skull at the +x end: cranium, snout, dark socket.
  b.box(5, -1, 0, 7, 1, 2, bone);
  b.put(5, -1, 3, P.BONE);
  b.put(5, 0, 3, P.BONE);
  b.put(6, 0, 3, P.BONE);
  b.box(8, 0, 0, 9, 0, 0, P.BONE_D); // snout tip
  b.put(6, -1, 2, P.IRON); // eye socket
  b.put(7, 1, 1, P.IRON); // far socket shadow
  for (const [x, y] of [[-4, 3], [1, -4], [4, 3], [-2, -4]] as const) b.put(x, y, 0, P.SAND_D); // drifted sand
  return b.done();
}

const ruinStone = (x: number, y: number, z: number): number => {
  if (vhash(x, y, z, 54) % 8 === 0) return P.STONE_D;
  return (x + (z >> 1) + 8) % 2 === 0 ? P.STONE_L : P.STONE_M;
};

function buildRuinPillar(): Voxel[] {
  const b = propBuilder();
  b.box(-3, -3, 0, 2, 2, 0, dapple(P.SAND_D, P.STONE_D, { salt: 55 })); // buried plinth
  b.box(-2, -2, 1, 1, 1, 1, ruinStone); // base course
  b.box(-1, -1, 1, 0, 0, 12, ruinStone); // column drums
  // Sheared break: only a diagonal sliver survives above z12.
  b.put(-1, -1, 13, ruinStone);
  b.put(0, -1, 13, ruinStone);
  b.put(-1, 0, 13, P.STONE_M);
  b.put(-1, -1, 14, P.STONE_M);
  // Gold-leaf hieroglyphs on the sunlit faces.
  b.put(0, 0, 5, P.GOLD);
  b.put(0, 0, 8, P.GOLD);
  b.put(0, -1, 10, P.GOLD);
  // Fallen capital fragment sinking into the dune.
  b.box(3, 1, 0, 4, 3, 1, P.STONE_M);
  b.put(3, 2, 2, P.STONE_L);
  b.put(4, -1, 0, P.SAND_M);
  b.put(2, 3, 0, P.SAND_M);
  return b.done();
}

function buildRuinWall(): Voxel[] {
  const b = propBuilder();
  // Stepped, crumbling wall running along x, two blocks thick.
  const heights: ReadonlyArray<readonly [number, number]> = [
    [-5, 9], [-4, 9], [-3, 8], [-2, 7], [-1, 6], [0, 6], [1, 4], [2, 3], [3, 2], [4, 1], [5, 1],
  ];
  for (const [x, h] of heights) {
    for (let z = 0; z <= h; z++) {
      for (const y of [0, 1]) {
        if (z === h && vhash(x, y, z, 56) % 3 === 0) continue; // ragged top course
        b.put(x, y, z, ruinStone);
      }
    }
  }
  // Surviving hieroglyph band.
  b.put(-4, 1, 4, P.GOLD);
  b.put(-3, 1, 4, P.GOLD);
  b.put(-1, 1, 3, P.GOLD);
  // Arrow-slit window through the tall end.
  b.put(-3, 0, 6, P.IRON);
  b.put(-3, 1, 6, P.IRON);
  // Sand drifted against the base + rubble at the collapsed end.
  for (const [x, y] of [[-3, 2], [0, 2], [3, 2], [4, -1], [-5, -1]] as const) b.put(x, y, 0, P.SAND_M);
  b.put(5, 2, 0, P.STONE_M);
  b.put(6, 1, 0, P.STONE_L);
  b.put(6, 0, 1, P.STONE_M);
  return b.done();
}

// ─── Nodes ──────────────────────────────────────────────────────────────────

const NODE_SULFUR_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 12 };
const NODE_GOLD_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 8 };

const fumaroleRock = dapple(P.STONE_D, P.SAND_D, { light: P.STONE_M, lightOdds: 2, salt: 57 });

function buildNodeSulfurVent(): Voxel[] {
  const b = propBuilder();
  cone(b, 0, 0, 4.4, 1.8, 6, fumaroleRock);
  // Yellow crust caked around the mouth, dark throat in the middle.
  b.disc(0, 0, 6, 2.4, dapple(P.SULFUR_L, P.SULFUR_M, { salt: 58 }), 1.1);
  b.disc(0, 0, 6, 0.8, P.IRON);
  // Crust streaks dribbling down the flanks.
  b.put(3, 0, 5, P.SULFUR_M);
  b.put(3, 1, 4, P.SULFUR_M);
  b.put(4, 1, 2, P.SULFUR_D);
  b.put(4, 2, 1, P.SULFUR_D);
  b.put(-1, 3, 5, P.SULFUR_L);
  b.put(-2, 3, 3, P.SULFUR_M);
  b.put(-3, 4, 1, P.SULFUR_D);
  b.put(0, -3, 4, P.SULFUR_L);
  b.put(1, -4, 2, P.SULFUR_M);
  // Loose chunks at the base + a lazy plume.
  for (const [x, y, c] of [[4, 3, P.SULFUR_M], [-4, 2, P.SULFUR_L], [2, -4, P.SULFUR_M], [-3, -3, P.SULFUR_D]] as const)
    b.put(x, y, 0, c);
  smokeColumn(b, 0, 0, 7, 4);
  return b.done();
}

function buildNodeSulfurVentDepleted(): Voxel[] {
  const b = propBuilder();
  // Collapsed, cold fumarole: shorter cone, cracked open, crust spent.
  cone(b, 0, 0, 4.2, 1.7, 4, dapple(P.STONE_D, P.SAND_D, { salt: 59 }));
  b.clear(1, 1, 4);
  b.clear(2, 0, 4);
  b.clear(1, 0, 4);
  b.clear(2, 1, 3);
  b.disc(0, 0, 4, 1, P.IRON); // dead throat
  b.put(-1, 1, 4, P.SULFUR_D); // last dull flecks
  b.put(0, -2, 3, P.SULFUR_D);
  b.put(3, 1, 0, P.SULFUR_D);
  b.put(-3, 2, 0, P.SULFUR_D);
  return b.done();
}

function buildNodeGoldDeposit(): Voxel[] {
  const b = propBuilder();
  // Warm sandstone boulder shot through with thick nuggety gold seams.
  const veined = (x: number, y: number, z: number): number => {
    const band = ((x + y * 2 + z) % 6 + 6) % 6;
    if (band === 0 || band === 1) return P.GOLD_ORE; // doubled bright seam
    if (band === 2) return P.GOLD_ORE_D;
    return dapple(P.STONE_M, P.STONE_D, { light: P.STONE_L, lightOdds: 2, salt: 60 })(x, y, z);
  };
  b.blob(0, 0, 2.2, 3.8, 3.2, 3.1, veined, true);
  b.blob(3.6, 2, 0.9, 1.8, 1.6, 1.4, veined, true);
  b.blob(-3.2, -1.6, 0.7, 1.5, 1.3, 1.1, veined, true);
  b.put(1, -2, 5, P.GOLD_ORE); // nugget catching the sun
  b.put(1, -2, 6, P.SNOW_L); // glint
  b.put(-2, 2, 5, P.GOLD);
  for (const [x, y] of [[5, 1], [-5, 0], [2, -5]] as const) b.put(x, y, 0, P.GOLD_ORE_D); // spill
  return b.done();
}

function buildNodeGoldDepositDepleted(): Voxel[] {
  const b = propBuilder();
  // Picked clean: same hull of rock, pocked with dark mining holes, no gold.
  const spent = dapple(P.STONE_D, P.SAND_D, { salt: 61 });
  b.blob(0, 0, 2, 3.6, 3, 2.8, spent, true);
  for (const [x, y, z] of [[3, 0, 3], [0, -3, 3], [1, 1, 4], [-3, -1, 2], [0, 0, 4], [2, -2, 2]] as const) {
    b.put(x, y, z, P.IRON); // gouged-out pockets
  }
  for (const [x, y] of [[4, 1], [-4, 0], [1, -4], [-2, 4]] as const) b.put(x, y, 0, P.SAND_D); // tailings
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-18', 4, buildCactus),
  staticEntry('vx-decor-19', 4, buildCactusTall, { originY: 0.88 }),
  staticEntry('vx-decor-20', 4, buildPalm, { originY: 0.88 }),
  staticEntry('vx-decor-21', 4, buildBones, { originY: 0.8 }),
  staticEntry('vx-decor-22', 4, buildRuinPillar, { originY: 0.87 }),
  staticEntry('vx-decor-23', 5, buildRuinWall),
  staticEntry('vx-node-4', 5, buildNodeSulfurVent, { bounds: NODE_SULFUR_BOUNDS }),
  staticEntry('vx-node-4-depleted', 5, buildNodeSulfurVentDepleted, { bounds: NODE_SULFUR_BOUNDS }),
  staticEntry('vx-node-5', 5, buildNodeGoldDeposit, { bounds: NODE_GOLD_BOUNDS }),
  staticEntry('vx-node-5-depleted', 5, buildNodeGoldDepositDepleted, { bounds: NODE_GOLD_BOUNDS }),
];
