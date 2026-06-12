/**
 * Temperate / Crash-Site props — decor + resource-node voxel models, plus the
 * shared prop-building helpers used by props-cold / props-arid / props-volcanic.
 *
 * Covers DecorKind: OAK(0) BIRCH(1) STUMP(2) BUSH(3) FLOWERS(4) MUSHROOM(5)
 * ROCK_SMALL(6) ROCK_LARGE(7) FENCE(8) BANNER(9) CAMPFIRE(10) SHIP_DEBRIS_A(11)
 * SHIP_DEBRIS_B(12) SHIP_DEBRIS_C(13) CRATE(28,+open) CHEST(29,+open)
 * DEAD_TREE(30) LOG(31), and NodeKind: TREE(0) STONE_ROCK(1) SCRAP_DEBRIS(7)
 * with depleted variants. All colors from PALETTE; all dither is a deterministic
 * spatial hash so re-bakes are stable (no Math.random anywhere).
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';

// ─── Shared helpers (imported by the other props-* files) ───────────────────

export type ColorPicker = number | ((x: number, y: number, z: number) => number);

/** Deterministic spatial hash 0..996 — stable dither without Math.random. */
export function vhash(x: number, y: number, z: number, salt = 0): number {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (salt * 15485863);
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) % 997;
}

function pick(c: ColorPicker, x: number, y: number, z: number): number {
  return typeof c === 'number' ? c : c(x, y, z);
}

/**
 * Two/three-tone deterministic dither. `darkOdds`/`lightOdds` are tenths
 * (3 → ~30% dark voxels).
 */
export function dapple(
  base: number,
  dark: number,
  opts: { light?: number; lightOdds?: number; darkOdds?: number; salt?: number } = {}
): (x: number, y: number, z: number) => number {
  const { light, lightOdds = 1, darkOdds = 3, salt = 0 } = opts;
  return (x, y, z) => {
    const h = vhash(x, y, z, salt) % 10;
    if (light !== undefined && h >= 10 - lightOdds) return light;
    return h < darkOdds ? dark : base;
  };
}

export interface PropBuilder {
  put(x: number, y: number, z: number, c: ColorPicker): void;
  /** Remove a voxel (carve notches / cracks). */
  clear(x: number, y: number, z: number): void;
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: ColorPicker): void;
  line(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: ColorPicker): void;
  /** Irregular ellipsoid (z clipped at 0). `rough` erodes the shell for organic reads. */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, c: ColorPicker, rough?: boolean): void;
  /** Horizontal disc at height z. rInner > 0 makes it a ring. */
  disc(cx: number, cy: number, z: number, rOuter: number, c: ColorPicker, rInner?: number): void;
  /** Tapering (optionally leaning) spire from (bx,by) base toward (tx,ty) tip. */
  spike(bx: number, by: number, tx: number, ty: number, height: number, baseR: number, c: ColorPicker): void;
  done(): Voxel[];
}

export function propBuilder(): PropBuilder {
  const cells = new Map<string, Voxel>();
  const put = (x: number, y: number, z: number, c: ColorPicker): void => {
    if (z < 0) return;
    const xi = Math.round(x);
    const yi = Math.round(y);
    const zi = Math.round(z);
    cells.set(`${xi},${yi},${zi}`, { x: xi, y: yi, z: zi, color: pick(c, xi, yi, zi) });
  };
  const b: PropBuilder = {
    put,
    clear: (x, y, z) => {
      cells.delete(`${Math.round(x)},${Math.round(y)},${Math.round(z)}`);
    },
    box: (x0, y0, z0, x1, y1, z1, c) => {
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++)
          for (let y = y0; y <= y1; y++) put(x, y, z, c);
    },
    line: (x0, y0, z0, x1, y1, z1, c) => {
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 1);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        put(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, c);
      }
    },
    blob: (cx, cy, cz, rx, ry, rz, c, rough = false) => {
      for (let z = Math.max(0, Math.floor(cz - rz)); z <= Math.ceil(cz + rz); z++)
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++)
          for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
            const dx = (x - cx) / rx;
            const dy = (y - cy) / ry;
            const dz = (z - cz) / rz;
            const d = dx * dx + dy * dy + dz * dz;
            if (d > 1) continue;
            if (rough && d > 0.62 && vhash(x, y, z, 11) % 5 === 0) continue;
            put(x, y, z, c);
          }
    },
    disc: (cx, cy, z, rOuter, c, rInner = 0) => {
      for (let x = Math.floor(cx - rOuter); x <= Math.ceil(cx + rOuter); x++)
        for (let y = Math.floor(cy - rOuter); y <= Math.ceil(cy + rOuter); y++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d <= rOuter + 0.4 && d >= rInner) put(x, y, z, c);
        }
    },
    spike: (bx, by, tx, ty, height, baseR, c) => {
      for (let z = 0; z <= height; z++) {
        const t = z / height;
        const cx = bx + (tx - bx) * t;
        const cy = by + (ty - by) * t;
        const r = baseR * (1 - t * 0.92);
        for (let x = Math.floor(cx - r) - 1; x <= Math.ceil(cx + r) + 1; x++)
          for (let y = Math.floor(cy - r) - 1; y <= Math.ceil(cy + r) + 1; y++) {
            if (Math.hypot(x - cx, y - cy) <= r + 0.35) put(x, y, z, c);
          }
      }
    },
    done: () => Array.from(cells.values()),
  };
  return b;
}

/** Stacked-disc cone (vents, fumaroles). */
export function cone(
  b: PropBuilder,
  cx: number,
  cy: number,
  baseR: number,
  topR: number,
  h: number,
  c: ColorPicker
): void {
  for (let z = 0; z <= h; z++) {
    b.disc(cx, cy, z, baseR + (topR - baseR) * (z / h), c);
  }
}

/** Wispy drifting smoke column starting at z0. */
export function smokeColumn(b: PropBuilder, x: number, y: number, z0: number, h: number): void {
  for (let i = 0; i < h; i++) {
    const drift = Math.round(i * 0.5);
    b.put(x + drift, y - (i % 2), z0 + i, P.SMOKE);
    if (i % 2 === 1) b.put(x + drift, y, z0 + i, P.SMOKE);
  }
}

/** 7-long 2×2 fallen log along x with cut ends; shared with FROZEN_LOG. */
export function fallenLog(b: PropBuilder, bark: ColorPicker, cut: number): void {
  b.box(-3, -1, 0, 3, 0, 1, bark);
  b.line(-2, -1, 2, 2, -1, 2, bark); // rounded top strip
  b.line(-2, 0, 2, 2, 0, 2, bark);
  b.box(-3, -1, 0, -3, 0, 1, cut); // sawn ends show pale rings
  b.box(3, -1, 0, 3, 0, 1, cut);
}

export function staticEntry(
  key: string,
  voxelW: number,
  build: () => Voxel[],
  opts: { originY?: number; bounds?: VoxelBounds } = {}
): StaticModelEntry {
  const e: StaticModelEntry = { key, voxelW, originY: opts.originY ?? 0.85, build };
  if (opts.bounds) e.bounds = opts.bounds;
  return e;
}

// ─── Palette mixes used across this file ────────────────────────────────────

const barkOak = dapple(P.TREE_TRUNK_L, P.TREE_TRUNK_D);
const canopyMid = dapple(P.TREE_CANOPY_M, P.TREE_CANOPY_D, { light: P.TREE_CANOPY_L, lightOdds: 1 });
const canopyTop = dapple(P.TREE_CANOPY_M, P.TREE_CANOPY_D, { light: P.TREE_CANOPY_L, lightOdds: 3, salt: 2 });
const stoneGray = dapple(P.STONE_ORE_M, P.STONE_ORE_D, { light: P.STONE_ORE_L, lightOdds: 2 });
const hullScrap = dapple(P.HULL_M, P.HULL_D, { light: P.HULL_L, lightOdds: 1, salt: 4 });

// ─── Decor: trees & greenery ────────────────────────────────────────────────

function buildOak(): Voxel[] {
  const b = propBuilder();
  // Root flares + 2×2 trunk.
  for (const [rx, ry] of [[2, 0], [-2, 0], [0, 2], [-1, -2]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  b.box(-1, -1, 0, 0, 0, 8, barkOak);
  // Limbs reaching into the canopy.
  b.line(0, 0, 8, 3, 2, 11, P.TREE_TRUNK_D);
  b.line(0, 0, 8, -3, -1, 11, P.TREE_TRUNK_D);
  b.line(-1, 0, 8, 0, -3, 10, P.TREE_TRUNK_D);
  // Broad two-lobe canopy + a sunlit crown.
  b.blob(0, 0, 12, 5.6, 5.6, 3.3, canopyMid, true);
  b.blob(0, 0, 15, 3.6, 3.6, 2, canopyTop, true);
  // Low tufts dipping under the canopy edge for an uneven skirt.
  b.blob(4, 3, 10, 1.7, 1.7, 1.2, canopyMid, true);
  b.blob(-4, -2, 10, 1.6, 1.6, 1.1, canopyMid, true);
  return b.done();
}

function buildBirch(): Voxel[] {
  const b = propBuilder();
  // Slim pale trunk with dark bark scars, leaning gently.
  const bark = dapple(P.SNOW_L, P.IRON, { darkOdds: 2, salt: 7 });
  b.line(0, 0, 0, 0, 0, 8, bark);
  b.line(0, 0, 8, 1, 0, 14, bark);
  b.box(0, -1, 0, 0, 0, 2, bark); // thicker foot
  // Airy light canopy, deliberately sparse.
  const leaf = dapple(P.TREE_CANOPY_L, P.TREE_CANOPY_M, { salt: 9 });
  b.blob(1, 0, 14, 3.2, 3.2, 2.4, leaf, true);
  b.blob(2, 0, 16, 2.1, 2.1, 1.3, leaf, true);
  b.blob(-1, 1, 12, 1.6, 1.6, 1.1, leaf, true);
  return b.done();
}

function buildStump(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 1.7, dapple(P.TREE_TRUNK_D, P.WOOD_D));
  b.disc(0, 0, 1, 1.6, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 1 }));
  b.disc(0, 0, 2, 1.5, P.WOOD_L); // pale cut face
  b.put(0, 0, 2, P.TREE_TRUNK_D); // growth-ring heart
  for (const [rx, ry] of [[2, 1], [-2, 0], [1, -2]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  return b.done();
}

function buildBush(): Voxel[] {
  const b = propBuilder();
  b.blob(0, 0, 1, 2.7, 2.7, 1.9, canopyMid, true);
  b.blob(2, -1, 0.6, 1.4, 1.4, 1, canopyMid, true);
  b.put(2, 1, 2, P.BERRY);
  b.put(-1, 2, 2, P.BERRY);
  b.put(0, -2, 1, P.BERRY_D);
  return b.done();
}

function buildFlowers(): Voxel[] {
  const b = propBuilder();
  // Grass tufts.
  for (const [x, y] of [[-2, 0], [-1, -2], [0, 1], [1, -1], [2, 2], [2, -2], [-2, 2]] as const) {
    b.put(x, y, 0, vhash(x, y, 0, 3) % 2 === 0 ? P.GRASS_M : P.GRASS_D);
  }
  b.put(0, 1, 1, P.GRASS_L);
  b.put(2, -2, 1, P.GRASS_L);
  // Five blooms on short stems.
  const blooms: ReadonlyArray<readonly [number, number, number, number]> = [
    [-2, -1, 2, P.BERRY],
    [0, -2, 3, P.GOLD],
    [2, 0, 2, P.SNOW_L],
    [-1, 2, 3, P.ROOF_L],
    [1, 1, 2, P.BERRY],
  ];
  for (const [x, y, h, c] of blooms) {
    for (let z = 1; z < h; z++) b.put(x, y, z, P.GRASS_M);
    b.put(x, y, h, c);
  }
  return b.done();
}

function buildMushroom(): Voxel[] {
  const b = propBuilder();
  const cap = dapple(P.ROOF_M, P.ROOF_D, { light: P.SNOW_L, lightOdds: 2, salt: 5 });
  // Big toadstool.
  b.box(0, 0, 0, 0, 0, 2, P.BONE);
  b.disc(0, 0, 3, 1.9, cap);
  b.disc(0, 0, 4, 1.1, cap);
  // Two little siblings.
  b.put(3, 1, 0, P.BONE);
  b.disc(3, 1, 1, 0.8, cap);
  b.put(-2, 2, 0, P.BONE);
  b.put(-2, 2, 1, P.ROOF_D);
  return b.done();
}

// ─── Decor: rocks ───────────────────────────────────────────────────────────

function buildRockSmall(): Voxel[] {
  const b = propBuilder();
  const mossy = (x: number, y: number, z: number): number =>
    z >= 1 && vhash(x, y, z, 6) % 5 === 0 ? P.GRASS_M : stoneGray(x, y, z);
  b.blob(0, 0, 0.6, 1.9, 1.5, 1.2, mossy);
  b.blob(2, 1, 0.3, 1.1, 1, 0.8, stoneGray);
  return b.done();
}

function buildRockLarge(): Voxel[] {
  const b = propBuilder();
  const mossTop = (x: number, y: number, z: number): number =>
    z >= 3 && vhash(x, y, z, 8) % 4 === 0 ? P.GRASS_M : stoneGray(x, y, z);
  b.blob(0, 0, 1.4, 3.2, 2.6, 2.4, mossTop, true);
  b.blob(-2, 2, 0.8, 1.8, 1.6, 1.3, stoneGray, true);
  // Dark crack across the sunlit shoulder.
  b.put(3, 0, 2, P.STONE_ORE_D);
  b.put(2, 0, 3, P.STONE_ORE_D);
  b.put(1, 1, 3, P.STONE_ORE_D);
  return b.done();
}

// ─── Decor: base-camp furniture ─────────────────────────────────────────────

function buildFence(): Voxel[] {
  const b = propBuilder();
  for (const px of [-4, 0, 4]) {
    b.box(px, 0, 0, px, 0, 4, P.WOOD_M);
    b.put(px, 0, 4, P.WOOD_D);
  }
  b.line(-4, 0, 1, 4, 0, 1, P.WOOD_L); // low rail
  b.line(-4, 0, 3, 2, 0, 3, P.WOOD_L); // top rail, snapped short…
  b.put(3, 0, 2, P.WOOD_L); // …with the broken end sagging
  return b.done();
}

function buildBanner(): Voxel[] {
  const b = propBuilder();
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1]] as const) b.put(x, y, 0, P.STONE_ORE_M);
  b.box(0, 0, 0, 0, 0, 13, P.WOOD_D);
  b.put(0, 0, 9, P.IRON); // band
  b.put(0, 0, 4, P.IRON);
  b.put(0, 0, 14, P.GOLD); // finial
  // Survey-team pennant in ECHO cyan, tip rippling out of plane.
  b.line(1, 0, 13, 3, 0, 13, P.SUIT_ACCENT);
  b.put(4, 1, 13, P.SUIT_ACCENT);
  b.line(1, 0, 12, 3, 0, 12, P.SUIT_ACCENT);
  b.line(1, 0, 11, 2, 0, 11, P.VISOR_CYAN);
  b.put(1, 0, 10, P.SUIT_ACCENT);
  return b.done();
}

function buildCampfire(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 2.4, stoneGray, 1.8); // stone ring
  b.line(-2, -2, 1, 2, 2, 1, P.WOOD_D); // crossed logs
  b.line(-2, 2, 1, 2, -2, 1, P.TREE_TRUNK_D);
  b.put(2, 2, 1, P.EMBER); // glowing log tip
  // Flame core.
  b.box(0, 0, 1, 1, 1, 1, P.LAVA_M);
  b.put(0, 0, 2, P.LAVA_L);
  b.put(1, 0, 2, P.LAVA_L);
  b.put(0, 1, 2, P.LAVA_M);
  b.put(0, 0, 3, P.LAVA_BRIGHT);
  b.put(0, 0, 4, P.LAVA_BRIGHT);
  smokeColumn(b, 0, 0, 5, 3);
  return b.done();
}

// ─── Decor: Prométheus wreckage ─────────────────────────────────────────────

function buildShipDebrisA(): Voxel[] {
  const b = propBuilder();
  // Hull plate rammed into the dirt at ~45°, torn top edge, scorched re-entry side.
  for (let i = 0; i <= 5; i++) {
    for (let y = -2; y <= 2; y++) {
      if (i === 5 && vhash(i, y, 0, 13) % 3 === 0) continue; // torn edge
      const c = i >= 4 ? P.HULL_BURNT : hullScrap(i, y, i);
      b.put(i - 3, y, i, c);
      b.put(i - 3, y, i + 1, i >= 4 ? P.HULL_BURNT : hullScrap(i, y, i + 1));
    }
  }
  b.line(-3, 0, 1, 1, 0, 5, P.HULL_D); // rivet seam
  b.put(-2, -2, 2, P.WARNING_ORANGE); // hazard stripe fragment
  b.put(-1, -2, 3, P.WARNING_ORANGE);
  for (const [x, y] of [[-3, 2], [-2, -3], [-4, 0]] as const) b.put(x, y, 0, P.DIRT_M); // impact dirt
  return b.done();
}

function buildShipDebrisB(): Voxel[] {
  const b = propBuilder();
  // Thruster cone on its side, wide mouth at +x. Rings in the y/z plane.
  for (let i = 0; i <= 5; i++) {
    const r = 1 + i * 0.34;
    const cz = 2.6;
    for (let y = -3; y <= 3; y++)
      for (let z = 0; z <= 6; z++) {
        const d = Math.hypot(y, z - cz);
        if (d <= r + 0.35 && d >= r - 0.9) {
          const c = i === 5 ? P.COPPER : dapple(P.IRON, P.HULL_BURNT, { light: P.STEEL, lightOdds: 2, salt: 14 })(i, y, z);
          b.put(i - 3, y, z, c);
        }
      }
  }
  // Dark interior baffle one slice behind the copper mouth.
  for (let y = -2; y <= 2; y++)
    for (let z = 1; z <= 4; z++) {
      if (Math.hypot(y, z - 2.6) <= 2.2) b.put(1, y, z, P.HULL_BURNT);
    }
  b.put(4, 2, 0, P.COPPER); // sheared-off ring shard
  b.put(4, 1, 0, P.COPPER);
  return b.done();
}

function buildShipDebrisC(): Voxel[] {
  const b = propBuilder();
  const hull = dapple(P.HULL_L, P.HULL_M, { salt: 15 });
  b.box(-2, -2, 0, 2, 1, 2, hull); // pod body
  b.box(-1, -2, 3, 1, 1, 3, hull); // rounded lid
  // Panel seams.
  b.line(-2, -2, 1, -2, 1, 1, P.HULL_D);
  b.line(2, -2, 1, 2, 1, 1, P.HULL_D);
  // Lightning crack down the visible face with ECHO-blue light leaking out.
  b.put(0, -2, 0, P.HULL_BURNT);
  b.put(0, -2, 1, P.ECHO_CYAN);
  b.put(1, -2, 2, P.HULL_BURNT);
  b.put(1, -2, 3, P.HULL_BURNT);
  b.put(2, 1, 3, P.NAV_LIGHT_RED); // intact corner beacon
  b.put(-2, -2, 2, P.WARNING_ORANGE); // cargo stencil
  return b.done();
}

// ─── Decor: loot containers (closed + opened variants share bounds) ────────

const CRATE_BOUNDS: VoxelBounds = { minX: -4, maxX: 4, minY: -4, maxY: 4, minZ: 0, maxZ: 4 };
const CHEST_BOUNDS: VoxelBounds = { minX: -3, maxX: 3, minY: -3, maxY: 4, minZ: 0, maxZ: 6 };

const cratePlanks = (x: number, y: number, z: number): number => {
  if (z === 3) return (x + 9) % 2 === 0 ? P.WOOD_L : P.WOOD_M; // top planks
  return (z + (Math.abs(x) === 2 ? y : x) + 9) % 2 === 0 ? P.WOOD_M : dapple(P.WOOD_M, P.WOOD_D, { salt: 16 })(x, y, z);
};

function buildCrate(): Voxel[] {
  const b = propBuilder();
  b.box(-2, -2, 0, 2, 2, 3, cratePlanks);
  // Iron edge bands + center straps.
  for (const [x, y] of [[-2, -2], [-2, 2], [2, -2], [2, 2]] as const) b.box(x, y, 0, x, y, 3, P.IRON);
  for (let z = 0; z <= 3; z++) {
    b.put(2, 0, z, P.IRON);
    b.put(0, 2, z, P.IRON);
    b.put(-2, 0, z, P.IRON);
    b.put(0, -2, z, P.IRON);
  }
  b.put(2, -1, 2, P.WARNING_ORANGE); // salvage stencil
  b.put(2, 1, 2, P.WARNING_ORANGE);
  return b.done();
}

function buildCrateOpen(): Voxel[] {
  const b = propBuilder();
  // Smashed: floor intact, walls reduced to broken stubs.
  b.box(-2, -2, 0, 2, 2, 0, cratePlanks);
  for (const [x, y, h] of [[-2, -2, 2], [2, 2, 2], [2, -2, 1], [-2, 2, 1]] as const) b.box(x, y, 0, x, y, h, P.IRON);
  for (const [x, y] of [[-1, -2], [-2, 0], [1, 2], [2, 1]] as const) b.put(x, y, 1, cratePlanks(x, y, 1));
  b.put(0, 0, 0, P.THATCH_L); // packing straw
  b.put(1, 0, 0, P.THATCH_M);
  // Splinters thrown clear.
  b.put(3, 1, 0, P.WOOD_L);
  b.put(-3, -1, 0, P.WOOD_L);
  b.put(2, -3, 0, P.WOOD_M);
  b.line(3, 3, 0, 2, 2, 1, P.WOOD_M); // plank blown off, leaning on the rim
  return b.done();
}

const chestSkin = (x: number, y: number, z: number): number =>
  x === -1 || x === 1 ? P.IRON : dapple(P.WOOD_D, P.WOOD_M, { salt: 17 })(x, y, z);

function buildChest(): Voxel[] {
  const b = propBuilder();
  b.box(-2, -1, 0, 2, 1, 2, chestSkin); // body
  b.box(-2, -1, 3, 2, 1, 3, chestSkin); // lid base
  b.box(-2, 0, 4, 2, 0, 4, chestSkin); // arched lid ridge
  b.put(0, -1, 2, P.GOLD); // hasp + lock
  b.put(0, -1, 3, P.GOLD);
  return b.done();
}

function buildChestOpen(): Voxel[] {
  const b = propBuilder();
  b.box(-2, -1, 0, 2, 1, 2, chestSkin);
  // Lid thrown back past the hinge, standing nearly upright.
  b.box(-2, 2, 2, 2, 2, 4, chestSkin);
  b.box(-2, 3, 5, 2, 3, 5, chestSkin);
  b.put(0, 2, 3, P.GOLD); // lock plate on the flipped lid
  // Heaped gold spilling over the rim + glints.
  const goldPile = dapple(P.GOLD_ORE, P.GOLD_ORE_D, { light: P.GOLD, lightOdds: 3, salt: 18 });
  b.box(-1, -1, 2, 1, 1, 2, goldPile);
  b.put(0, 0, 3, P.GOLD_ORE);
  b.put(1, -1, 3, P.GOLD_ORE);
  b.put(0, 0, 4, P.SNOW_L); // sparkle
  b.put(-1, 1, 5, P.GOLD); // sparkle
  return b.done();
}

// ─── Decor: dead wood ───────────────────────────────────────────────────────

function buildDeadTree(): Voxel[] {
  const b = propBuilder();
  const bark = dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 19 });
  b.box(-1, -1, 0, 0, 0, 1, bark); // flared foot
  b.line(0, 0, 0, 1, 0, 7, bark); // bent trunk
  b.line(0, 0, 1, 0, 0, 5, bark);
  b.line(0, 0, 4, 2, -1, 5, bark); // snapped low stub
  // Three clawing limbs, each forking into talon twigs.
  b.line(1, 0, 7, 4, 1, 11, bark);
  b.line(4, 1, 11, 5, 1, 13, P.WOOD_D);
  b.line(4, 1, 11, 4, 2, 12, P.WOOD_D);
  b.line(0, 0, 6, -3, -1, 10, bark);
  b.line(-3, -1, 10, -4, -1, 12, P.WOOD_D);
  b.line(-3, -1, 10, -3, -2, 11, P.WOOD_D);
  b.line(1, 0, 7, 0, 2, 12, bark);
  b.line(0, 2, 12, -1, 3, 13, P.WOOD_D);
  b.line(0, 2, 12, 1, 2, 14, P.WOOD_D);
  return b.done();
}

function buildLog(): Voxel[] {
  const b = propBuilder();
  fallenLog(b, dapple(P.TREE_TRUNK_L, P.TREE_TRUNK_D, { salt: 20 }), P.WOOD_L);
  b.put(1, -2, 1, P.ROOF_M); // shelf fungus
  b.put(0, -2, 1, P.ROOF_D);
  for (const [x, y] of [[-2, 0], [0, -1], [2, 0]] as const) b.put(x, y, 2, P.GRASS_M); // moss caps
  return b.done();
}

// ─── Nodes: TREE / STONE_ROCK / SCRAP_DEBRIS (+ depleted) ───────────────────

const NODE_TREE_BOUNDS: VoxelBounds = { minX: -7, maxX: 7, minY: -7, maxY: 7, minZ: 0, maxZ: 18 };
const NODE_STONE_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 6 };
const NODE_SCRAP_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 8 };

/** Axe-notch carved into the +x face of a 2×2 trunk, plus chips on the ground. */
function carveAxeNotch(b: PropBuilder): void {
  for (const y of [-1, 0]) {
    b.clear(0, y, 2);
    b.clear(0, y, 3);
    b.put(-1, y, 2, P.WOOD_L); // bright exposed heartwood
    b.put(-1, y, 3, P.WOOD_L);
  }
  for (const [x, y] of [[2, 0], [2, -2], [3, 1]] as const) b.put(x, y, 0, P.WOOD_L); // chips
}

function buildNodeTree(): Voxel[] {
  const b = propBuilder();
  const dense = dapple(P.TREE_CANOPY_M, P.TREE_CANOPY_D, { darkOdds: 4, light: P.TREE_CANOPY_L, lightOdds: 1, salt: 21 });
  for (const [rx, ry] of [[2, 0], [-2, 1], [0, 2], [0, -2]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  b.box(-1, -1, 0, 0, 0, 7, barkOak);
  carveAxeNotch(b);
  // Fuller, rounder canopy than the decor oak — clearly "the wood source".
  b.blob(0, 0, 11, 6, 6, 3.4, dense, true);
  b.blob(0, 0, 14.5, 4.4, 4.4, 2.4, canopyTop, true);
  b.blob(0, 0, 17, 2.2, 2.2, 1.2, canopyTop, true);
  b.blob(5, -2, 9.5, 1.7, 1.7, 1.2, dense, true);
  b.blob(-4, 4, 9.5, 1.6, 1.6, 1.1, dense, true);
  return b.done();
}

function buildNodeTreeDepleted(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 1.8, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 22 }));
  b.disc(0, 0, 1, 1.7, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 23 }));
  b.disc(0, 0, 2, 1.6, P.WOOD_L);
  b.put(0, 0, 2, P.TREE_TRUNK_D); // ring heart
  b.clear(1, 0, 2); // the felling notch bit into the rim
  b.put(1, 0, 1, P.WOOD_L);
  for (const [x, y] of [[2, 1], [3, -1], [-2, 2], [-3, 0], [1, -3]] as const) b.put(x, y, 0, P.WOOD_L); // chips
  b.line(1, 1, 2, 2, 2, 4, P.TREE_TRUNK_D); // one sad surviving twig
  return b.done();
}

function buildNodeStone(): Voxel[] {
  const b = propBuilder();
  b.blob(0, 0, 1.6, 3, 2.6, 2.6, stoneGray, true);
  b.blob(3, 2, 0.8, 1.6, 1.4, 1.2, stoneGray, true);
  b.blob(-3, 1, 0.6, 1.3, 1.2, 1, stoneGray, true);
  b.put(2, -1, 3, P.STONE_ORE_L); // fresh chisel facets catch the light
  b.put(1, 0, 4, P.STONE_ORE_L);
  b.put(-1, -2, 3, P.STONE_ORE_L);
  return b.done();
}

function buildNodeStoneDepleted(): Voxel[] {
  const b = propBuilder();
  const rubble = dapple(P.STONE_ORE_D, P.STONE_ORE_M, { salt: 24 });
  // Central heap of fragments with scatter rolling outward.
  b.blob(0, 0, 0.4, 2.2, 1.8, 1, rubble, true);
  b.blob(2, 1, 0.2, 1.2, 1, 0.7, rubble, true);
  for (const [x, y] of [[3, 1], [-3, -1], [1, -3], [-1, 3], [-3, 2], [4, -1]] as const) {
    b.put(x, y, 0, rubble);
  }
  b.put(0, 0, 1, rubble);
  b.put(1, 1, 1, rubble);
  b.put(-2, 1, 1, P.STONE_ORE_L); // one freshly fractured face
  return b.done();
}

function buildNodeScrap(): Voxel[] {
  const b = propBuilder();
  // Crisscrossed hull plates in a dense heap.
  b.box(-3, -2, 0, 0, 2, 1, hullScrap);
  b.box(-1, -3, 1, 2, 0, 2, dapple(P.HULL_M, P.HULL_BURNT, { salt: 25 }));
  b.box(0, 1, 2, 2, 3, 3, hullScrap); // plate wedged on top
  b.box(-2, 1, 2, -1, 2, 2, P.HULL_BURNT); // charred chunk
  b.line(-3, 2, 1, -1, 3, 0, P.COPPER); // torn cable
  b.line(-4, 1, 0, -3, 2, 1, P.COPPER);
  b.put(0, -2, 3, P.WARNING_ORANGE); // hazard-striped fragment
  b.put(1, -2, 3, P.WARNING_ORANGE);
  b.line(2, -1, 2, 3, -2, 6, P.IRON); // bent strut poking out
  b.put(3, -2, 7, P.NAV_LIGHT_RED); // still-blinking beacon
  return b.done();
}

function buildNodeScrapDepleted(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 3, dapple(P.ASH_D, P.HULL_BURNT, { salt: 26 }), 1.2); // scorch ring
  b.box(-2, -1, 0, 0, 1, 0, dapple(P.HULL_D, P.HULL_BURNT, { salt: 27 })); // last flat plates
  b.box(1, -2, 0, 2, -1, 0, P.HULL_D);
  b.line(2, -1, 0, 3, -2, 2, P.IRON); // strut, snapped short, light dead
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-0', 4, buildOak),
  staticEntry('vx-decor-1', 4, buildBirch),
  staticEntry('vx-decor-2', 4, buildStump),
  staticEntry('vx-decor-3', 4, buildBush),
  staticEntry('vx-decor-4', 4, buildFlowers),
  staticEntry('vx-decor-5', 4, buildMushroom),
  staticEntry('vx-decor-6', 4, buildRockSmall),
  staticEntry('vx-decor-7', 5, buildRockLarge),
  staticEntry('vx-decor-8', 4, buildFence),
  staticEntry('vx-decor-9', 4, buildBanner),
  staticEntry('vx-decor-10', 4, buildCampfire),
  staticEntry('vx-decor-11', 4, buildShipDebrisA),
  staticEntry('vx-decor-12', 4, buildShipDebrisB),
  staticEntry('vx-decor-13', 4, buildShipDebrisC),
  staticEntry('vx-decor-28', 4, buildCrate, { bounds: CRATE_BOUNDS }),
  staticEntry('vx-decor-28-open', 4, buildCrateOpen, { bounds: CRATE_BOUNDS }),
  staticEntry('vx-decor-29', 4, buildChest, { bounds: CHEST_BOUNDS }),
  staticEntry('vx-decor-29-open', 4, buildChestOpen, { bounds: CHEST_BOUNDS }),
  staticEntry('vx-decor-30', 4, buildDeadTree),
  staticEntry('vx-decor-31', 4, buildLog),
  staticEntry('vx-node-0', 4, buildNodeTree, { bounds: NODE_TREE_BOUNDS }),
  staticEntry('vx-node-0-depleted', 4, buildNodeTreeDepleted, { bounds: NODE_TREE_BOUNDS }),
  staticEntry('vx-node-1', 5, buildNodeStone, { bounds: NODE_STONE_BOUNDS }),
  staticEntry('vx-node-1-depleted', 5, buildNodeStoneDepleted, { bounds: NODE_STONE_BOUNDS }),
  staticEntry('vx-node-7', 4, buildNodeScrap, { bounds: NODE_SCRAP_BOUNDS }),
  staticEntry('vx-node-7-depleted', 4, buildNodeScrapDepleted, { bounds: NODE_SCRAP_BOUNDS }),
];
