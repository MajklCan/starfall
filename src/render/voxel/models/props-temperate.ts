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
 *
 * Scale calibration (player rig is ~15 z tall at voxelW 4 ≈ 50 px on screen):
 * trees overtop the player clearly (canopy tops z 22–26), fence is chest
 * height (z 8), rocks/crates hip height (z 5–7). Bases sit at z=0.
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

/** 9-long 3×2 fallen log along x with pale cut ends; shared with FROZEN_LOG. */
export function fallenLog(b: PropBuilder, bark: ColorPicker, cut: number): void {
  b.box(-4, -1, 0, 4, 1, 1, bark);
  b.box(-3, -1, 2, 3, 0, 2, bark); // rounded top strip
  b.box(-4, -1, 0, -4, 1, 1, cut); // sawn ends show pale rings
  b.box(4, -1, 0, 4, 1, 1, cut);
  b.put(-4, 0, 1, bark); // ring bark rim
  b.put(4, -1, 1, bark);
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
  // Root flares + 2×2 trunk, tall enough to clearly overtop the player rig.
  for (const [rx, ry] of [[2, 0], [-2, 0], [0, 2], [-1, -2], [2, 1]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  b.box(-1, -1, 0, 0, 0, 12, barkOak);
  b.box(-2, -1, 0, 1, 0, 1, barkOak); // thicker butt
  b.box(-1, -2, 0, 0, 1, 1, barkOak);
  // Limbs reaching into the canopy.
  b.line(0, 0, 12, 4, 3, 16, P.TREE_TRUNK_D);
  b.line(0, 0, 12, -4, -2, 16, P.TREE_TRUNK_D);
  b.line(-1, 0, 12, 0, -4, 15, P.TREE_TRUNK_D);
  b.line(0, -1, 12, 3, -3, 15, P.TREE_TRUNK_D);
  // Broad layered canopy with a sunlit crown — top z ≈ 24.
  b.blob(0, 0, 16, 6.8, 6.8, 3.8, canopyMid, true);
  b.blob(0, 0, 20, 5.2, 5.2, 3, canopyMid, true);
  b.blob(0, 0, 23, 3.2, 3.2, 1.9, canopyTop, true);
  // Low tufts dipping under the canopy edge for an uneven skirt.
  b.blob(5, 4, 14, 2.2, 2.2, 1.6, canopyMid, true);
  b.blob(-5, -3, 14, 2, 2, 1.4, canopyMid, true);
  b.blob(-3, 5, 15, 1.8, 1.8, 1.3, canopyTop, true);
  return b.done();
}

function buildBirch(): Voxel[] {
  const b = propBuilder();
  // Slim pale trunk with dark bark scars, leaning gently.
  const bark = dapple(P.SNOW_L, P.IRON, { darkOdds: 2, salt: 7 });
  b.line(0, 0, 0, 0, 0, 10, bark);
  b.line(0, -1, 0, 0, -1, 6, bark); // doubled lower trunk
  b.line(0, 0, 10, 1, 0, 18, bark);
  b.box(-1, -1, 0, 0, 0, 1, bark); // thicker foot
  b.line(0, 0, 9, -2, 1, 14, bark); // low branch
  // Airy light canopy, deliberately sparse — top z ≈ 22.
  const leaf = dapple(P.TREE_CANOPY_L, P.TREE_CANOPY_M, { salt: 9 });
  b.blob(1, 0, 18, 4.2, 4.2, 2.8, leaf, true);
  b.blob(2, 0, 21, 2.8, 2.8, 1.6, leaf, true);
  b.blob(-2, 1, 15, 2.2, 2.2, 1.5, leaf, true);
  b.blob(3, -2, 16, 1.8, 1.8, 1.2, leaf, true);
  return b.done();
}

function buildStump(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 2.3, dapple(P.TREE_TRUNK_D, P.WOOD_D));
  b.disc(0, 0, 1, 2.2, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 1 }));
  b.disc(0, 0, 2, 2.1, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 2 }));
  b.disc(0, 0, 3, 2, P.WOOD_L); // pale cut face
  b.disc(0, 0, 3, 0.9, P.WOOD_M); // growth rings
  b.put(0, 0, 3, P.TREE_TRUNK_D); // heart
  for (const [rx, ry] of [[3, 1], [-3, 0], [1, -3], [-2, 2]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  b.put(2, -2, 1, P.GRASS_M); // moss tuft on the flank
  return b.done();
}

function buildBush(): Voxel[] {
  const b = propBuilder();
  b.blob(0, 0, 1.6, 3.6, 3.6, 2.4, canopyMid, true);
  b.blob(3, -1, 0.8, 1.8, 1.8, 1.3, canopyMid, true);
  b.blob(-2, 2, 1, 1.6, 1.6, 1.1, canopyTop, true);
  b.put(2, 1, 3, P.BERRY);
  b.put(-1, 2, 3, P.BERRY);
  b.put(0, -3, 2, P.BERRY);
  b.put(3, -2, 2, P.BERRY_D);
  b.put(-3, 0, 2, P.BERRY_D);
  return b.done();
}

function buildFlowers(): Voxel[] {
  const b = propBuilder();
  // Grass tufts.
  for (const [x, y] of [[-3, 0], [-1, -3], [0, 1], [1, -1], [3, 2], [2, -3], [-3, 3], [0, 3], [-2, -2]] as const) {
    b.put(x, y, 0, vhash(x, y, 0, 3) % 2 === 0 ? P.GRASS_M : P.GRASS_D);
  }
  b.put(0, 1, 1, P.GRASS_L);
  b.put(3, 2, 1, P.GRASS_L);
  b.put(-3, 0, 1, P.GRASS_L);
  // Seven blooms on short stems.
  const blooms: ReadonlyArray<readonly [number, number, number, number]> = [
    [-3, -1, 2, P.BERRY],
    [0, -3, 3, P.GOLD],
    [3, 0, 2, P.SNOW_L],
    [-1, 3, 3, P.ROOF_L],
    [1, 1, 2, P.BERRY],
    [-2, 1, 3, P.GOLD],
    [2, -2, 2, P.SNOW_L],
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
  b.box(0, 0, 0, 1, 1, 3, P.BONE);
  b.disc(0.5, 0.5, 4, 2.6, cap);
  b.disc(0.5, 0.5, 5, 1.9, cap);
  b.put(0, 0, 6, cap);
  b.put(1, 1, 6, P.SNOW_L); // spot on the crown
  // Two little siblings.
  b.put(4, 1, 0, P.BONE);
  b.disc(4, 1, 1, 1, cap);
  b.put(4, 1, 2, P.ROOF_D);
  b.put(-3, 3, 0, P.BONE);
  b.put(-3, 3, 1, P.ROOF_D);
  return b.done();
}

// ─── Decor: rocks ───────────────────────────────────────────────────────────

function buildRockSmall(): Voxel[] {
  const b = propBuilder();
  const mossy = (x: number, y: number, z: number): number =>
    z >= 2 && vhash(x, y, z, 6) % 5 === 0 ? P.GRASS_M : stoneGray(x, y, z);
  // Knee-to-hip height boulder pair, firmly planted.
  b.blob(0, 0, 1.2, 2.7, 2.2, 2.2, mossy, true);
  b.blob(2.6, 1.4, 0.6, 1.5, 1.3, 1.2, stoneGray, true);
  b.put(1, -1, 3, P.STONE_ORE_L); // sunlit facet
  b.put(-2, 1, 2, P.STONE_ORE_D); // shadow crease
  return b.done();
}

function buildRockLarge(): Voxel[] {
  const b = propBuilder();
  const mossTop = (x: number, y: number, z: number): number =>
    z >= 4 && vhash(x, y, z, 8) % 4 === 0 ? P.GRASS_M : stoneGray(x, y, z);
  // Hip-height monolith with a satellite boulder and a hard crack.
  b.blob(0, 0, 2.4, 4.2, 3.4, 3.4, mossTop, true);
  b.blob(0.5, -0.5, 5, 2.4, 2, 1.6, mossTop, true); // crown lobe
  b.blob(-3, 2.5, 1, 2.2, 1.9, 1.6, stoneGray, true);
  // Dark crack across the sunlit shoulder.
  b.line(4, 0, 2, 2, 1, 5, P.STONE_ORE_D);
  b.put(1, 1, 6, P.STONE_ORE_D);
  b.put(3, -2, 3, P.STONE_ORE_L); // fresh chip facets
  b.put(2, -2, 4, P.STONE_ORE_L);
  for (const [x, y] of [[4, 2], [-4, -1], [1, -4]] as const) b.put(x, y, 0, P.STONE_ORE_M); // footing scatter
  return b.done();
}

// ─── Decor: base-camp furniture ─────────────────────────────────────────────

function buildFence(): Voxel[] {
  const b = propBuilder();
  const post = dapple(P.WOOD_M, P.WOOD_D, { salt: 12 });
  // Three chest-height posts with carved caps.
  for (const px of [-5, 0, 5]) {
    b.box(px, -1, 0, px, 0, 7, post);
    b.put(px, -1, 8, P.WOOD_D);
    b.put(px, 0, 8, P.WOOD_D);
  }
  // Two full rails, doubled thickness so they read at distance.
  for (const rz of [3, 6]) {
    b.line(-5, 0, rz, 5, 0, rz, P.WOOD_L);
    b.line(-5, -1, rz, 5, -1, rz, P.WOOD_M);
  }
  // One snapped plank sagging off the top rail — salvage-camp character.
  b.line(2, -1, 6, 4, -1, 4, P.WOOD_L);
  b.put(3, 0, 0, P.GRASS_M); // grass against the foot
  b.put(-4, -1, 0, P.GRASS_D);
  return b.done();
}

function buildBanner(): Voxel[] {
  const b = propBuilder();
  // Stone footing + tall pole with iron bands and a gold finial.
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) b.put(x, y, 0, P.STONE_ORE_M);
  b.box(0, 0, 0, 0, 0, 18, dapple(P.WOOD_D, P.WOOD_M, { salt: 13 }));
  b.put(0, 0, 6, P.IRON);
  b.put(0, 0, 12, P.IRON);
  b.put(0, 0, 19, P.GOLD); // finial
  b.line(1, 0, 18, 2, 0, 18, P.WOOD_D); // crossarm
  // Survey-team pennant in ECHO cyan: full hanging cloth, tip rippling.
  const cloth = dapple(P.SUIT_ACCENT, P.VISOR_CYAN, { darkOdds: 2, salt: 14 });
  const cols: ReadonlyArray<readonly [number, number, number, number]> = [
    // [x, yOffset, topZ, length]
    [1, 0, 17, 6],
    [2, 0, 17, 6],
    [3, 0, 17, 5],
    [4, 0, 17, 4],
    [5, 1, 16, 3],
    [6, 1, 16, 2],
  ];
  for (const [cx, cy, top, len] of cols)
    for (let i = 0; i < len; i++) b.put(cx, cy, top - i, cloth);
  // Emblem stripe across the cloth.
  b.put(2, 0, 15, P.SNOW_L);
  b.put(3, 0, 15, P.SNOW_L);
  return b.done();
}

function buildCampfire(): Voxel[] {
  const b = propBuilder();
  // Ring of eight discrete stones.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sx = Math.round(Math.cos(a) * 3.2);
    const sy = Math.round(Math.sin(a) * 3.2);
    b.put(sx, sy, 0, stoneGray);
    if (i % 2 === 0) b.put(sx, sy, 1, P.STONE_ORE_D);
  }
  // Four logs radiating from the ember bed.
  const logC = dapple(P.WOOD_D, P.TREE_TRUNK_D, { salt: 15 });
  b.line(-2, -2, 1, 2, 2, 1, logC);
  b.line(-2, 2, 1, 2, -2, 1, logC);
  b.put(2, 2, 1, P.EMBER); // glowing log tips
  b.put(-2, 2, 1, P.EMBER);
  // Ember bed.
  b.put(0, 1, 0, P.LAVA_D);
  b.put(-1, 0, 0, P.EMBER);
  b.put(1, 0, 0, P.LAVA_M);
  // Layered flame: wide molten base narrowing to a bright licking tip.
  b.box(-1, -1, 1, 1, 1, 1, dapple(P.LAVA_M, P.LAVA_D, { salt: 16 }));
  b.box(-1, 0, 2, 1, 1, 2, P.LAVA_M);
  b.put(0, -1, 2, P.LAVA_L);
  b.put(0, 0, 3, P.LAVA_L);
  b.put(1, 0, 3, P.LAVA_L);
  b.put(0, 1, 3, P.LAVA_M);
  b.put(0, 0, 4, P.LAVA_BRIGHT);
  b.put(1, 0, 4, P.LAVA_L);
  b.put(0, 0, 5, P.LAVA_BRIGHT);
  b.put(0, 1, 5, P.LAVA_BRIGHT);
  b.put(0, 0, 6, P.LAVA_BRIGHT);
  smokeColumn(b, 0, 0, 7, 3);
  return b.done();
}

// ─── Decor: Prométheus wreckage ─────────────────────────────────────────────

function buildShipDebrisA(): Voxel[] {
  const b = propBuilder();
  // Heavy hull section flat on the turf, one end bent sharply skyward by the
  // impact. Riveted plating, scorched bend, torn crest — unmistakably hull.
  const plate = dapple(P.HULL_M, P.HULL_L, { darkOdds: 3, salt: 41 });
  for (let i = -5; i <= 5; i++) {
    const lift = i <= 1 ? 0 : Math.round((i - 1) * 1.5); // the bend
    for (let y = -4; y <= 4; y++) {
      if (i === 5 && vhash(i, y, 0, 13) % 3 !== 0) continue; // torn crest
      if (i === 4 && vhash(i, y, 1, 13) % 5 === 0) continue;
      const scorch = vhash(i, y, 2, 17) % 9 === 0 || (i === 2 && y % 3 === 0);
      b.put(i, y, lift, scorch ? P.HULL_BURNT : plate(i, y, lift));
      b.put(i, y, lift + 1, scorch ? P.HULL_BURNT : plate(i, y, lift + 1));
    }
  }
  // Torn crest edge catches the light.
  for (let y = -4; y <= 4; y++)
    if (vhash(5, y, 0, 13) % 3 === 0) b.put(5, y, 8, P.HULL_L);
  // Rivet seams across the top face + a darker stiffener rib.
  for (const ry of [-3, 0, 3])
    for (let i = -4; i <= 1; i += 2) b.put(i, ry, 2, P.HULL_D);
  for (let y = -4; y <= 4; y++) b.put(-2, y, 2, P.HULL_D); // rib seam
  // Hazard chevron near the bend.
  b.put(1, -2, 2, P.WARNING_ORANGE);
  b.put(1, -1, 2, P.WARNING_ORANGE);
  b.put(2, -2, 3, P.WARNING_ORANGE);
  // Impact dirt shoved up over the buried edge + scorched sod streak.
  for (const [x, y] of [[-6, 2], [-6, -1], [-5, -4], [-4, 5], [-7, 0], [-6, -3]] as const)
    b.put(x, y, 0, dapple(P.DIRT_M, P.DIRT_D, { salt: 18 })(x, y, 0));
  b.put(-6, 1, 1, P.DIRT_M);
  b.put(-5, -2, 2, P.DIRT_D); // dirt resting on the plate
  b.put(4, 4, 0, P.ASH_D);
  b.put(5, 3, 0, P.ASH_M);
  return b.done();
}

function buildShipDebrisB(): Voxel[] {
  const b = propBuilder();
  // Thruster cone torn off the Prométheus, lying tilted with its copper
  // mouth gaping at +x. Rings step up in radius along the axis.
  const body = dapple(P.IRON, P.HULL_BURNT, { light: P.STEEL, lightOdds: 2, salt: 14 });
  for (let i = 0; i <= 9; i++) {
    const r = 1.6 + i * 0.4;
    const cz = 2.6 + i * 0.26; // tilted axis
    const copper = i >= 8; // bright copper lip rings at the mouth
    const midRing = i === 4 || i === 5;
    for (let y = -6; y <= 6; y++)
      for (let z = 0; z <= 9; z++) {
        const d = Math.hypot(y, z - cz);
        if (d <= r + 0.35 && d >= r - 0.95) {
          b.put(i - 5, y, z, copper ? P.COPPER : midRing ? P.BRASS : body(i, y, z));
        }
      }
  }
  // Dark interior baffle behind the mouth with one dying ember deep inside.
  for (let y = -4; y <= 4; y++)
    for (let z = 0; z <= 8; z++) {
      if (Math.hypot(y, z - 4.4) <= 3.9) b.put(2, y, z, P.HULL_BURNT);
    }
  b.put(2, 0, 4, P.EMBER);
  b.put(2, -1, 3, P.LAVA_D);
  // Sheared mounting bracket at the throat end + ring shard on the ground.
  b.box(-6, -1, 2, -6, 1, 5, P.IRON);
  b.put(-6, 0, 6, P.STEEL);
  b.put(5, 4, 0, P.COPPER);
  b.put(6, 3, 0, P.COPPER);
  b.put(-6, -3, 0, P.HULL_BURNT); // scorched sod
  return b.done();
}

function buildShipDebrisC(): Voxel[] {
  const b = propBuilder();
  const hull = dapple(P.HULL_L, P.HULL_M, { salt: 15 });
  // Cargo pod cracked open: body + domed lid pried up at one corner.
  b.box(-4, -3, 0, 4, 3, 4, hull);
  b.box(-3, -3, 5, 3, 3, 5, hull); // shoulder
  b.box(-2, -2, 6, 2, 2, 6, hull); // dome
  b.box(3, -2, 6, 5, 2, 7, dapple(P.HULL_M, P.HULL_D, { salt: 19 })); // sprung-open lid corner
  // Panel seams + rivets.
  b.line(-4, -3, 2, -4, 3, 2, P.HULL_D);
  b.line(4, -3, 2, 4, 3, 2, P.HULL_D);
  b.line(-4, -3, 0, 4, -3, 0, P.HULL_D);
  for (const sx of [-2, 0, 2]) b.put(sx, -3, 4, P.HULL_D); // rivet dots
  // The crack: dark gash down the visible face, ECHO-cyan light leaking out.
  b.put(0, -3, 1, P.HULL_BURNT);
  b.put(0, -3, 2, P.ECHO_CYAN);
  b.put(1, -3, 3, P.ECHO_CYAN);
  b.put(1, -3, 4, P.HULL_BURNT);
  b.put(2, -2, 5, P.HULL_BURNT);
  b.put(3, -2, 6, P.ECHO_CYAN); // glow spilling from under the sprung lid
  b.put(4, -1, 5, P.VISOR_CYAN);
  b.put(4, 0, 6, P.ECHO_CYAN);
  b.put(-4, 3, 5, P.NAV_LIGHT_RED); // intact corner beacon
  b.put(-3, -3, 3, P.WARNING_ORANGE); // cargo stencil
  b.put(-2, -3, 3, P.WARNING_ORANGE);
  b.put(-3, -3, 4, P.WARNING_ORANGE);
  // Spilled contents at the cracked corner.
  b.put(5, -4, 0, P.STEEL);
  b.put(6, -3, 0, P.HULL_M);
  b.put(5, -3, 1, P.COPPER);
  b.put(6, -2, 0, P.ECHO_CYAN); // a live cell rolled into the grass
  return b.done();
}

// ─── Decor: loot containers (closed + opened variants share bounds) ────────

const CRATE_BOUNDS: VoxelBounds = { minX: -5, maxX: 5, minY: -5, maxY: 5, minZ: 0, maxZ: 7 };
const CHEST_BOUNDS: VoxelBounds = { minX: -4, maxX: 4, minY: -3, maxY: 4, minZ: 0, maxZ: 8 };

const cratePlanks = (x: number, y: number, z: number): number => {
  if (z === 5) return (x + 9) % 2 === 0 ? P.WOOD_L : P.WOOD_M; // top planks
  return (z + (Math.abs(x) === 3 ? y : x) + 9) % 2 === 0 ? P.WOOD_M : dapple(P.WOOD_M, P.WOOD_D, { salt: 16 })(x, y, z);
};

function buildCrate(): Voxel[] {
  const b = propBuilder();
  // Hip-height salvage crate with iron edge bands and center straps.
  b.box(-3, -3, 0, 3, 3, 5, cratePlanks);
  for (const [x, y] of [[-3, -3], [-3, 3], [3, -3], [3, 3]] as const) b.box(x, y, 0, x, y, 5, P.IRON);
  for (let z = 0; z <= 5; z++) {
    b.put(3, 0, z, P.IRON);
    b.put(0, 3, z, P.IRON);
    b.put(-3, 0, z, P.IRON);
    b.put(0, -3, z, P.IRON);
  }
  // Top cross strap + lid seam.
  for (let x = -3; x <= 3; x++) b.put(x, 0, 5, P.IRON);
  for (let y = -3; y <= 3; y++) b.put(0, y, 5, P.IRON);
  b.put(3, -2, 3, P.WARNING_ORANGE); // salvage stencil
  b.put(3, -1, 3, P.WARNING_ORANGE);
  b.put(2, 3, 2, P.WARNING_ORANGE);
  return b.done();
}

function buildCrateOpen(): Voxel[] {
  const b = propBuilder();
  // Smashed: floor intact, walls reduced to broken stubs.
  b.box(-3, -3, 0, 3, 3, 0, cratePlanks);
  for (const [x, y, h] of [[-3, -3, 3], [3, 3, 3], [3, -3, 2], [-3, 3, 1]] as const) b.box(x, y, 0, x, y, h, P.IRON);
  for (const [x, y, h] of [[-1, -3, 2], [-3, 0, 1], [1, 3, 2], [3, 1, 1], [2, -3, 1], [-3, -2, 2]] as const)
    for (let z = 1; z <= h; z++) b.put(x, y, z, cratePlanks(x, y, z));
  b.put(0, 0, 1, P.THATCH_L); // packing straw
  b.put(1, 0, 1, P.THATCH_M);
  b.put(-1, 1, 1, P.THATCH_L);
  // Splinters thrown clear.
  b.put(4, 1, 0, P.WOOD_L);
  b.put(-4, -1, 0, P.WOOD_L);
  b.put(2, -4, 0, P.WOOD_M);
  b.put(-2, 4, 0, P.WOOD_M);
  b.line(4, 4, 0, 3, 3, 2, P.WOOD_M); // plank blown off, leaning on the rim
  return b.done();
}

const chestSkin = (x: number, y: number, z: number): number =>
  x === -2 || x === 2 ? P.IRON : dapple(P.WOOD_D, P.WOOD_M, { salt: 17 })(x, y, z);

function buildChest(): Voxel[] {
  const b = propBuilder();
  b.box(-3, -2, 0, 3, 2, 3, chestSkin); // body with iron straps
  b.box(-3, -2, 4, 3, 2, 4, chestSkin); // lid base
  b.box(-3, -1, 5, 3, 1, 5, chestSkin); // arched lid
  b.box(-3, 0, 6, 3, 0, 6, chestSkin); // ridge
  b.put(0, -2, 2, P.GOLD); // hasp + lock plate
  b.put(0, -2, 3, P.GOLD);
  b.put(0, -2, 4, P.GOLD);
  b.put(-3, -2, 0, P.IRON); // iron feet corners
  b.put(3, -2, 0, P.IRON);
  b.put(-3, 2, 0, P.IRON);
  b.put(3, 2, 0, P.IRON);
  return b.done();
}

function buildChestOpen(): Voxel[] {
  const b = propBuilder();
  b.box(-3, -2, 0, 3, 2, 3, chestSkin);
  // Lid thrown back past the hinge, standing nearly upright.
  b.box(-3, 3, 3, 3, 3, 6, chestSkin);
  b.box(-3, 4, 7, 3, 4, 7, chestSkin);
  b.put(0, 3, 4, P.GOLD); // lock plate on the flipped lid
  // Heaped gold spilling over the rim + glints.
  const goldPile = dapple(P.GOLD_ORE, P.GOLD_ORE_D, { light: P.GOLD, lightOdds: 3, salt: 18 });
  b.box(-2, -1, 3, 2, 1, 3, goldPile);
  b.box(-1, 0, 4, 1, 1, 4, goldPile);
  b.put(0, 0, 5, P.GOLD_ORE);
  b.put(2, -2, 4, P.GOLD_ORE); // coin tumbling over the front
  b.put(3, -3, 0, P.GOLD_ORE); // coins on the grass
  b.put(-3, -3, 0, P.GOLD);
  b.put(0, 0, 6, P.SNOW_L); // sparkle
  b.put(-2, 1, 5, P.GOLD); // sparkle
  return b.done();
}

// ─── Decor: dead wood ───────────────────────────────────────────────────────

function buildDeadTree(): Voxel[] {
  const b = propBuilder();
  const bark = dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 19 });
  b.box(-1, -1, 0, 0, 0, 2, bark); // flared foot
  b.line(0, 0, 0, 1, 0, 10, bark); // bent trunk
  b.line(0, 0, 1, 0, 0, 8, bark);
  b.line(-1, 0, 0, -1, 0, 4, bark);
  b.line(0, 0, 6, 3, -1, 7, bark); // snapped low stub
  // Three clawing limbs, each forking into talon twigs — top z ≈ 18.
  b.line(1, 0, 10, 5, 2, 15, bark);
  b.line(5, 2, 15, 6, 2, 17, P.WOOD_D);
  b.line(5, 2, 15, 5, 3, 16, P.WOOD_D);
  b.line(0, 0, 9, -4, -2, 14, bark);
  b.line(-4, -2, 14, -5, -2, 16, P.WOOD_D);
  b.line(-4, -2, 14, -4, -3, 15, P.WOOD_D);
  b.line(1, 0, 10, 0, 3, 16, bark);
  b.line(0, 3, 16, -1, 4, 17, P.WOOD_D);
  b.line(0, 3, 16, 1, 3, 18, P.WOOD_D);
  return b.done();
}

function buildLog(): Voxel[] {
  const b = propBuilder();
  fallenLog(b, dapple(P.TREE_TRUNK_L, P.TREE_TRUNK_D, { salt: 20 }), P.WOOD_L);
  b.put(1, -2, 1, P.ROOF_M); // shelf fungus
  b.put(0, -2, 1, P.ROOF_D);
  b.put(2, -2, 2, P.ROOF_M);
  for (const [x, y] of [[-3, 0], [0, -1], [2, 0], [-1, 1]] as const) b.put(x, y, 3, P.GRASS_M); // moss caps
  b.put(-4, 2, 0, P.GRASS_D); // grass at the foot
  return b.done();
}

// ─── Nodes: TREE / STONE_ROCK / SCRAP_DEBRIS (+ depleted) ───────────────────

const NODE_TREE_BOUNDS: VoxelBounds = { minX: -9, maxX: 9, minY: -9, maxY: 9, minZ: 0, maxZ: 26 };
const NODE_STONE_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 8 };
const NODE_SCRAP_BOUNDS: VoxelBounds = { minX: -6, maxX: 6, minY: -6, maxY: 6, minZ: 0, maxZ: 10 };

/** Axe-notch carved into the +x face of a 2×2 trunk, plus chips on the ground. */
function carveAxeNotch(b: PropBuilder): void {
  for (const y of [-1, 0]) {
    b.clear(0, y, 3);
    b.clear(0, y, 4);
    b.put(-1, y, 3, P.WOOD_L); // bright exposed heartwood
    b.put(-1, y, 4, P.WOOD_L);
  }
  b.put(0, -1, 5, P.WOOD_L); // notch lip
  for (const [x, y] of [[2, 0], [2, -2], [3, 1], [1, 2]] as const) b.put(x, y, 0, P.WOOD_L); // chips
}

function buildNodeTree(): Voxel[] {
  const b = propBuilder();
  const dense = dapple(P.TREE_CANOPY_M, P.TREE_CANOPY_D, { darkOdds: 4, light: P.TREE_CANOPY_L, lightOdds: 1, salt: 21 });
  // Heavy root flares + thick trunk — unmistakably "the wood source".
  for (const [rx, ry] of [[2, 0], [-2, 1], [0, 2], [0, -2], [2, 2], [-2, -1]] as const) b.put(rx, ry, 0, P.TREE_TRUNK_D);
  b.box(-1, -1, 0, 0, 0, 10, barkOak);
  b.box(-2, -1, 0, 1, 0, 1, barkOak);
  b.box(-1, -2, 0, 0, 1, 1, barkOak);
  carveAxeNotch(b);
  // Massive rounded triple-deck canopy, fuller than the decor oak — top z ≈ 25.
  b.blob(0, 0, 15, 7.6, 7.6, 4.2, dense, true);
  b.blob(0, 0, 20, 5.6, 5.6, 3, dense, true);
  b.blob(0, 0, 23.5, 3.2, 3.2, 1.9, canopyTop, true);
  b.blob(6, -3, 13, 2.2, 2.2, 1.5, dense, true);
  b.blob(-5, 5, 13, 2, 2, 1.4, dense, true);
  b.blob(-6, -3, 14, 1.8, 1.8, 1.3, canopyTop, true);
  return b.done();
}

function buildNodeTreeDepleted(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 2.3, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 22 }));
  b.disc(0, 0, 1, 2.2, dapple(P.TREE_TRUNK_D, P.WOOD_D, { salt: 23 }));
  b.disc(0, 0, 2, 2.1, P.WOOD_L);
  b.disc(0, 0, 2, 0.9, P.WOOD_M); // growth rings
  b.put(0, 0, 2, P.TREE_TRUNK_D); // ring heart
  b.clear(1, 0, 2); // the felling notch bit into the rim
  b.put(1, 0, 1, P.WOOD_L);
  for (const [x, y] of [[3, 1], [4, -1], [-3, 2], [-4, 0], [1, -4], [-2, -3]] as const) b.put(x, y, 0, P.WOOD_L); // chips
  b.line(1, 1, 2, 3, 3, 5, P.TREE_TRUNK_D); // one sad surviving twig
  b.put(3, 3, 6, P.TREE_CANOPY_M); // single leaf
  return b.done();
}

function buildNodeStone(): Voxel[] {
  const b = propBuilder();
  // Hip-height quarry boulder cluster with bright chisel facets.
  b.blob(0, 0, 2.2, 3.8, 3.2, 3.2, stoneGray, true);
  b.blob(3.6, 2.4, 1, 2, 1.7, 1.5, stoneGray, true);
  b.blob(-3.6, 1.5, 0.8, 1.7, 1.5, 1.3, stoneGray, true);
  b.put(2, -2, 4, P.STONE_ORE_L); // fresh chisel facets catch the light
  b.put(1, -1, 5, P.STONE_ORE_L);
  b.put(-1, -3, 3, P.STONE_ORE_L);
  b.put(3, 0, 3, P.STONE_ORE_L);
  b.line(0, 2, 5, -2, 3, 3, P.STONE_ORE_D); // split seam
  for (const [x, y] of [[5, 0], [-5, -1], [2, -5]] as const) b.put(x, y, 0, P.STONE_ORE_M); // chips
  return b.done();
}

function buildNodeStoneDepleted(): Voxel[] {
  const b = propBuilder();
  const rubble = dapple(P.STONE_ORE_D, P.STONE_ORE_M, { salt: 24 });
  // Central heap of fragments with scatter rolling outward.
  b.blob(0, 0, 0.6, 2.8, 2.3, 1.3, rubble, true);
  b.blob(2.6, 1.4, 0.3, 1.5, 1.2, 0.8, rubble, true);
  for (const [x, y] of [[4, 1], [-4, -1], [1, -4], [-1, 4], [-4, 2], [5, -1], [3, 3]] as const) {
    b.put(x, y, 0, rubble);
  }
  b.put(0, 0, 1, rubble);
  b.put(1, 1, 1, rubble);
  b.put(-1, 0, 2, rubble);
  b.put(-2, 1, 1, P.STONE_ORE_L); // one freshly fractured face
  return b.done();
}

function buildNodeScrap(): Voxel[] {
  const b = propBuilder();
  // Crisscrossed hull plates in a dense salvageable heap.
  b.box(-4, -3, 0, 0, 3, 1, hullScrap);
  b.box(-1, -4, 1, 3, 0, 2, dapple(P.HULL_M, P.HULL_BURNT, { salt: 25 }));
  b.box(0, 1, 2, 3, 4, 3, hullScrap); // plate wedged on top
  b.box(-3, 1, 2, -1, 3, 3, P.HULL_BURNT); // charred chunk
  b.box(-1, -2, 3, 1, 0, 4, hullScrap); // crown plate
  b.line(-4, 3, 1, -1, 4, 0, P.COPPER); // torn cable
  b.line(-5, 2, 0, -4, 3, 1, P.COPPER);
  b.put(0, -3, 3, P.WARNING_ORANGE); // hazard-striped fragment
  b.put(1, -3, 3, P.WARNING_ORANGE);
  b.put(2, -3, 3, P.HULL_D);
  b.put(-2, 0, 4, P.ECHO_CYAN); // live component glinting in the heap
  b.line(3, -1, 3, 4, -3, 8, P.IRON); // bent strut poking out
  b.put(4, -3, 9, P.NAV_LIGHT_RED); // still-blinking beacon
  for (const [x, y] of [[5, 1], [-5, -2], [2, 5]] as const) b.put(x, y, 0, P.HULL_D); // outlying shards
  return b.done();
}

function buildNodeScrapDepleted(): Voxel[] {
  const b = propBuilder();
  b.disc(0, 0, 0, 3.6, dapple(P.ASH_D, P.HULL_BURNT, { salt: 26 }), 1.4); // scorch ring
  b.box(-2, -1, 0, 0, 1, 0, dapple(P.HULL_D, P.HULL_BURNT, { salt: 27 })); // last flat plates
  b.box(1, -3, 0, 3, -1, 0, P.HULL_D);
  b.put(-1, 2, 1, P.HULL_BURNT);
  b.line(3, -1, 0, 4, -3, 3, P.IRON); // strut, snapped short, light dead
  b.put(-4, 1, 0, P.HULL_D); // stray shard
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry('vx-decor-0', 4, buildOak, { originY: 0.88 }),
  staticEntry('vx-decor-1', 4, buildBirch, { originY: 0.88 }),
  staticEntry('vx-decor-2', 4, buildStump),
  staticEntry('vx-decor-3', 4, buildBush),
  staticEntry('vx-decor-4', 4, buildFlowers, { originY: 0.8 }),
  staticEntry('vx-decor-5', 4, buildMushroom),
  staticEntry('vx-decor-6', 4, buildRockSmall),
  staticEntry('vx-decor-7', 5, buildRockLarge),
  staticEntry('vx-decor-8', 4, buildFence),
  staticEntry('vx-decor-9', 4, buildBanner, { originY: 0.9 }),
  staticEntry('vx-decor-10', 4, buildCampfire),
  staticEntry('vx-decor-11', 5, buildShipDebrisA),
  staticEntry('vx-decor-12', 5, buildShipDebrisB),
  staticEntry('vx-decor-13', 5, buildShipDebrisC),
  staticEntry('vx-decor-28', 4, buildCrate, { bounds: CRATE_BOUNDS }),
  staticEntry('vx-decor-28-open', 4, buildCrateOpen, { bounds: CRATE_BOUNDS }),
  staticEntry('vx-decor-29', 4, buildChest, { bounds: CHEST_BOUNDS }),
  staticEntry('vx-decor-29-open', 4, buildChestOpen, { bounds: CHEST_BOUNDS }),
  staticEntry('vx-decor-30', 4, buildDeadTree, { originY: 0.87 }),
  staticEntry('vx-decor-31', 4, buildLog),
  staticEntry('vx-node-0', 4, buildNodeTree, { bounds: NODE_TREE_BOUNDS, originY: 0.88 }),
  staticEntry('vx-node-0-depleted', 4, buildNodeTreeDepleted, { bounds: NODE_TREE_BOUNDS, originY: 0.88 }),
  staticEntry('vx-node-1', 5, buildNodeStone, { bounds: NODE_STONE_BOUNDS }),
  staticEntry('vx-node-1-depleted', 5, buildNodeStoneDepleted, { bounds: NODE_STONE_BOUNDS }),
  staticEntry('vx-node-7', 4, buildNodeScrap, { bounds: NODE_SCRAP_BOUNDS }),
  staticEntry('vx-node-7-depleted', 4, buildNodeScrapDepleted, { bounds: NODE_SCRAP_BOUNDS }),
];
