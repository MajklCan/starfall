/**
 * Deterministic map generation: (mapId, seed) → MapData for the 5 maps.
 * Owned by the `sim-mapgen` agent. Contract: docs/CONTRACTS.md §mapgen.
 *
 * Pure sim: every random draw goes through one Rng seeded from (seed, mapId)
 * and the generation order is fixed, so the same inputs always yield a
 * deep-equal MapData. Pipeline per wild biome:
 *   terrain noise → 2-tile border ring → quantized ELEVATION plateaus
 *   (discrete levels 0..2, majority-smoothed) → SEALED plateau stamps
 *   (boss arenas / mesas: level-2 disc + level-0 apron ring) → winding
 *   impassable barriers (river arms / crevasses / lava channels with crossing
 *   gaps; ridge barriers with level-0 aprons) → CLIFF pass (WALL model:
 *   1-step transitions walk freely; ≥2-step boundaries block ONLY the lower
 *   tile — exactly where the rendered cliff face hangs, so every blocker is
 *   visible) → deliberate 3-wide RAMP cuts painted with the biome path tile →
 *   spawn/waystone/arena clearings → region labeling → nodes + spawners
 *   distributed across regions → decoration scatter (solid props block
 *   walkability; woods adds thicket walls) → connectivity carve → elevation
 *   invariant fixpoint (adjacent walkable |Δelev| ≤ 1) → liquids flattened to
 *   level 0 (water finds its level; rivers cut gorges) → (BASE only) the
 *   composed crash-site layout + flat buildable mask.
 */

import { secondsToTicks } from '../config';
import {
  DecorKind,
  EnemyKindId,
  NodeKind,
  TileKind,
  type DecorKindValue,
  type EnemyKindIdValue,
  type MapIdValue,
  type NodeKindValue,
  type TileKindValue,
} from './ids';
import { Rng } from './rng';
import type { Decoration, MapData, MapDef, ResourceNode, SpawnerZone } from './types';
import {
  DECOR_BLOCKS,
  DENSE_DECOR,
  DENSE_SPACING,
  CASTLE_DECOR,
  DESERT_DECOR,
  JUNGLE_DECOR,
  JUNGLE_THICKET_KINDS,
  LAVA_DECOR,
  MAP_TABLE,
  MIRE_DECOR,
  NODE_MAX_HP,
  SNOW_DECOR,
  SOLID_SPACING,
  SUMMIT_DECOR,
  THICKET_KINDS,
  WOODS_DECOR,
} from './defs/map-defs';

export { DECOR_BLOCKS };

// ── Generation context ──────────────────────────────────────────────────────

interface Pt {
  x: number;
  y: number;
}
interface Circle {
  x: number;
  y: number;
  r: number;
}
interface ScatterOpts {
  /** Place inside an annulus around a point instead of map-wide. */
  near?: { x: number; y: number; rMin: number; rMax: number };
  /** Extra predicate on the candidate tile (e.g. forest-density bias). */
  accept?: (tx: number, ty: number) => boolean;
}

interface Ctx {
  def: MapDef;
  rng: Rng;
  w: number;
  h: number;
  tiles: Uint8Array;
  walk: Uint8Array;
  /** Elevation step per cell (0..3). Rendered at ISO.VPER px per step. */
  elev: Uint8Array;
  /** Cells the connectivity carver must never open (border, wreck, river). */
  noCarve: Uint8Array;
  /** Positions of placed props/nodes for min-spacing checks. */
  solid: Pt[];
  decorations: Decoration[];
  nodes: ResourceNode[];
}

function createCtx(def: MapDef, rng: Rng): Ctx {
  const size = def.width * def.height;
  return {
    def,
    rng,
    w: def.width,
    h: def.height,
    tiles: new Uint8Array(size),
    walk: new Uint8Array(size).fill(1),
    elev: new Uint8Array(size),
    noCarve: new Uint8Array(size),
    solid: [],
    decorations: [],
    nodes: [],
  };
}

// ── Noise ───────────────────────────────────────────────────────────────────

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Seeded value noise: lattice of rng values, bilinear + smoothstep. */
function makeNoise(rng: Rng, periodX: number, periodY: number): (x: number, y: number) => number {
  const SIZE = 32;
  const lattice = new Float64Array(SIZE * SIZE);
  for (let i = 0; i < lattice.length; i++) lattice[i] = rng.next();
  const at = (ix: number, iy: number): number =>
    lattice[(((iy % SIZE) + SIZE) % SIZE) * SIZE + (((ix % SIZE) + SIZE) % SIZE)];
  return (x, y) => {
    const fx = x / periodX;
    const fy = y / periodY;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const sx = smooth(fx - x0);
    const sy = smooth(fy - y0);
    const a = at(x0, y0);
    const b = at(x0 + 1, y0);
    const c = at(x0, y0 + 1);
    const d = at(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

/** Two-octave value noise, isotropic. */
function fractalNoise(rng: Rng, p1: number, p2: number): (x: number, y: number) => number {
  const n1 = makeNoise(rng, p1, p1);
  const n2 = makeNoise(rng, p2, p2);
  return (x, y) => n1(x, y) * 0.65 + n2(x, y) * 0.35;
}

// ── Terrain painting helpers ────────────────────────────────────────────────

/** Outer 2-tile ring: themed tile, unwalkable, never carved open. */
function markBorder(ctx: Ctx, tile: TileKindValue): void {
  const { w, h } = ctx;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= 2 && y >= 2 && x < w - 2 && y < h - 2) continue;
      const i = y * w + x;
      ctx.tiles[i] = tile;
      ctx.walk[i] = 0;
      ctx.noCarve[i] = 1;
    }
  }
}

/**
 * Force a walkable disc of ground tile (spawn/waystone/boss clearings).
 * Also flattens elevation in the disc to the level at its center, so
 * clearings never straddle a cliff line.
 */
function clearCircle(ctx: Ctx, cx: number, cy: number, r: number, tile: TileKindValue): void {
  const { w, h } = ctx;
  const lvl = ctx.elev[Math.floor(cy) * w + Math.floor(cx)];
  for (let y = Math.max(2, Math.floor(cy - r)); y <= Math.min(h - 3, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(2, Math.floor(cx - r)); x <= Math.min(w - 3, Math.ceil(cx + r)); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      ctx.tiles[i] = tile;
      ctx.walk[i] = 1;
      ctx.elev[i] = lvl;
    }
  }
}

/** Ragged-edged blob (lakes, pools, ruin floors). */
function paintBlob(ctx: Ctx, cx: number, cy: number, r: number, tile: TileKindValue, walkable: boolean): void {
  const { w, h } = ctx;
  for (let y = Math.max(2, Math.floor(cy - r)); y <= Math.min(h - 3, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(2, Math.floor(cx - r)); x <= Math.min(w - 3, Math.ceil(cx + r)); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r) continue;
      if (d > r - 1 && ctx.rng.next() < 0.45) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      ctx.tiles[i] = tile;
      ctx.walk[i] = walkable ? 1 : 0;
    }
  }
}

/** Cosmetic L-shaped dirt path over already-walkable ground. */
function paintPathL(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, tile: TileKindValue): void {
  const dab = (x: number, y: number): void => {
    if (x < 2 || y < 2 || x >= ctx.w - 2 || y >= ctx.h - 2) return;
    const i = y * ctx.w + x;
    if (ctx.walk[i] === 1) ctx.tiles[i] = tile;
  };
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) dab(x, y0);
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) dab(x1, y);
}

// ── Elevation: plateaus, cliffs, ramps ──────────────────────────────────────

/**
 * Quantize a noise field into discrete plateau levels. `levels` maps each
 * threshold bucket to an elevation value — the game uses BOLD masses
 * [0, 2] (ground / plateau): level 1 exists ONLY on carved ramps, so every
 * elevation change is either a real 2-step wall or a deliberate stair, never
 * an ambiguous 1-step bump.
 */
function quantizeElevation(
  ctx: Ctx,
  noise: (x: number, y: number) => number,
  thresholds: readonly number[],
  levels: readonly number[]
): void {
  const { w, h } = ctx;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = noise(x, y);
      let bucket = 0;
      for (const t of thresholds) if (v > t) bucket++;
      ctx.elev[y * w + x] = levels[bucket];
    }
  }
}

/** 3×3 majority filter: removes speckles so plateaus form coherent regions. */
function majoritySmooth(ctx: Ctx, passes: number): void {
  const { w, h } = ctx;
  for (let p = 0; p < passes; p++) {
    const src = ctx.elev.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const counts = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) counts[src[(y + dy) * w + x + dx]]++;
        }
        let best = src[y * w + x];
        for (let l = 0; l < 8; l++) if (counts[l] > counts[best]) best = l;
        ctx.elev[y * w + x] = best;
      }
    }
  }
}

/** Force a disc to one elevation level (boss plateaus, mesas). */
function stampPlateau(ctx: Ctx, cx: number, cy: number, r: number, level: number): void {
  const { w, h } = ctx;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(h - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(w - 1, Math.ceil(cx + r)); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) ctx.elev[y * w + x] = level;
    }
  }
}

/**
 * Structural plateau: stamp the disc to `level` AND force a 2-tile apron ring
 * around it down to `level - 2`. In the wall model 1-step slopes are freely
 * walkable, so a sealed plateau must present a clean ≥2-step face all the way
 * around — the apron guarantees it regardless of the surrounding noise hills.
 * The only ways up are carved ramps.
 */
function stampSealedPlateau(ctx: Ctx, cx: number, cy: number, r: number, level: number): void {
  const { w, h } = ctx;
  const apron = Math.max(0, level - 2);
  const rOut = r + 2.2;
  for (let y = Math.max(0, Math.floor(cy - rOut)); y <= Math.min(h - 1, Math.ceil(cy + rOut)); y++) {
    for (let x = Math.max(0, Math.floor(cx - rOut)); x <= Math.min(w - 1, Math.ceil(cx + rOut)); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq > rOut * rOut || dSq <= r * r) continue;
      const i = y * w + x;
      const tk = ctx.tiles[i];
      if (tk === TileKind.WATER || tk === TileKind.LAVA) continue;
      ctx.elev[i] = apron;
    }
  }
  stampPlateau(ctx, cx, cy, r, level);
}

/** Liquids find their level: WATER/LAVA tiles always sit at elevation 0, so
 *  rivers cut gorges through plateaus instead of climbing them. */
function flattenLiquids(ctx: Ctx): void {
  for (let i = 0; i < ctx.tiles.length; i++) {
    const t = ctx.tiles[i];
    if (t === TileKind.WATER || t === TileKind.LAVA) ctx.elev[i] = 0;
  }
}

interface CliffPair {
  lo: number;
  hi: number;
}

/**
 * Cliff pass — the WALL model. Gentle 1-step transitions stay freely walkable
 * (rolling hills, natural slopes). Only adjacent pairs differing by ≥ 2 steps
 * are true cliffs, and ONLY the LOWER tile blocks: that strip is exactly
 * where the rendered cliff face hangs, so every collision is a visible wall —
 * never an invisible rim. Diagonal ≥2 corners are sealed the same way so
 * nothing slips through a corner. Returns the cliff pairs for ramp carving.
 */
function cliffPass(ctx: Ctx): CliffPair[] {
  const { w, h } = ctx;

  // Late despeckle: barriers, aprons and clearings carve the authored masses
  // AFTER the early cleanup, leaving level-2 shards that read as random
  // clutter. Dissolve them (level-2 only — ramp stairs are level 1).
  removeSmallPlateaus(ctx, 24, 2);

  // Seal level-2+ regions first: with 1-step slopes freely walkable, any
  // high plateau touching level-1 terrain would leak a stroll-up route.
  // Dropping those level-1 neighbors to level-2-below turns every structural
  // plateau boundary into a true wall; level-1 hills elsewhere stay gentle
  // scenery. Ramps are carved AFTER this pass, so deliberate stairs survive.
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const e = ctx.elev[i];
      if (e < 2) continue;
      for (const n of [i - 1, i + 1, i - w, i + w]) {
        if (ctx.elev[n] === e - 1 && !ctx.noCarve[n]) ctx.elev[n] = e - 2;
      }
    }
  }

  // 4-neighborhood only: circle collision already makes the corner between
  // two diagonal walls physically impassable, so blocking diagonals would
  // only create blocked tiles with NO visible wall on them — invisible
  // blockers, exactly what we are stamping out.
  const pairs: CliffPair[] = [];
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const neighbors = [x < w - 3 ? i + 1 : -1, y < h - 3 ? i + w : -1];
      for (const n of neighbors) {
        if (n < 0) continue;
        const d = ctx.elev[i] - ctx.elev[n];
        if (d > -2 && d < 2) continue;
        // No walkability blocking: the ≥2-step EDGE itself is the wall
        // (world.moveCircle enforces |Δelev| ≤ 1 per step), so movers stop
        // exactly at the cliff face — never one tile early.
        pairs.push(d < 0 ? { lo: i, hi: n } : { lo: n, hi: i });
      }
    }
  }
  return pairs;
}

/**
 * Dissolve elevation speckles: any connected same-level region smaller than
 * minSize merges into its dominant neighboring level. Without this, noise
 * quantization leaves staircase chaos (dozens of tiny terraces) instead of
 * broad readable plateaus — the desert was the worst offender.
 */
function removeSmallPlateaus(ctx: Ctx, minSize: number, onlyLevel?: number): void {
  const { w, h, elev } = ctx;
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < elev.length; start++) {
    if (seen[start]) continue;
    const lvl = elev[start];
    const stack = [start];
    const region: number[] = [];
    seen[start] = 1;
    const counts = new Map<number, number>();
    while (stack.length > 0) {
      const i = stack.pop() as number;
      region.push(i);
      const x = i % w;
      const y = (i / w) | 0;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (elev[n] === lvl) {
          if (!seen[n]) {
            seen[n] = 1;
            stack.push(n);
          }
        } else {
          counts.set(elev[n], (counts.get(elev[n]) ?? 0) + 1);
        }
      }
    }
    if (region.length >= minSize || counts.size === 0) continue;
    if (onlyLevel !== undefined && lvl !== onlyLevel) continue;
    let best = lvl;
    let bestC = -1;
    for (const [l, c] of counts) {
      if (c > bestC) {
        bestC = c;
        best = l;
      }
    }
    for (const i of region) elev[i] = best;
  }
}

/**
 * Cut a 3-wide, 6-long ramp across a cliff boundary: elevation is linearly
 * stair-stepped from the low side to the high side (≤ 1 per tile), walkability
 * restored, and the tiles painted with the biome's path tile so the passage
 * is VISIBLE — ramps must read as carved routes, not lucky gaps.
 */
function carveRampAt(ctx: Ctx, pair: CliffPair, paint?: TileKindValue): void {
  const { w, h } = ctx;
  const lx = pair.lo % w;
  const ly = (pair.lo / w) | 0;
  const dx = (pair.hi % w) - lx;
  const dy = ((pair.hi / w) | 0) - ly;
  const e0 = ctx.elev[pair.lo];
  const e1 = ctx.elev[pair.hi];
  for (let t = -2; t <= 3; t++) {
    const lvl = Math.round(e0 + ((e1 - e0) * (t + 2)) / 5);
    for (let s = -1; s <= 1; s++) {
      const x = lx + t * dx + s * dy;
      const y = ly + t * dy + s * dx;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      const tk = ctx.tiles[i];
      if (tk === TileKind.WATER || tk === TileKind.LAVA) continue;
      ctx.elev[i] = lvl;
      ctx.walk[i] = 1;
      if (paint !== undefined) ctx.tiles[i] = paint;
    }
  }
}

/** Carve up to `count` ramps at rng-picked cliff pairs, spread ≥ 10 apart. */
function carveRamps(
  ctx: Ctx,
  pairs: CliffPair[],
  count: number,
  avoid: readonly Circle[],
  paint?: TileKindValue
): void {
  if (pairs.length === 0) return;
  const placed: Pt[] = [];
  for (let k = 0; k < count; k++) {
    let site: CliffPair | null = null;
    for (let attempt = 0; attempt < 60 && !site; attempt++) {
      const p = pairs[ctx.rng.int(pairs.length)];
      const x = p.lo % ctx.w;
      const y = (p.lo / ctx.w) | 0;
      if (inClear(avoid, x + 0.5, y + 0.5)) continue;
      let spread = true;
      for (const q of placed) {
        if (Math.hypot(q.x - x, q.y - y) < 10) spread = false;
      }
      if (spread) site = p;
    }
    if (!site) continue;
    carveRampAt(ctx, site, paint);
    placed.push({ x: site.lo % ctx.w, y: (site.lo / ctx.w) | 0 });
  }
}

/** Deterministically ramp the cliff pair closest to a ring around (cx, cy). */
function carveRampNear(
  ctx: Ctx,
  pairs: CliffPair[],
  cx: number,
  cy: number,
  ringR: number,
  paint?: TileKindValue
): void {
  let best: CliffPair | null = null;
  let bestScore = Infinity;
  for (const p of pairs) {
    const x = (p.lo % ctx.w) + 0.5;
    const y = ((p.lo / ctx.w) | 0) + 0.5;
    const score = Math.abs(Math.hypot(x - cx, y - cy) - ringR);
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  }
  if (best && bestScore < 4) carveRampAt(ctx, best, paint);
}


// ── Winding impassable barriers (rivers / crevasses / lava channels) ────────

interface BarrierOpts {
  vertical: boolean;
  /** Barrier fill (WATER or LAVA — unwalkable). */
  tile: TileKindValue;
  width: number;
  /** Walkable crossing tile painted in the gaps (ford/ice bridge/basalt). */
  gapTile: TileKindValue;
  /** Crossing windows as fractions along the main axis (~3-4 tiles each). */
  gaps: readonly number[];
  /** Start band on the cross axis, as fractions (default mid-map). */
  band?: readonly [number, number];
}

/** Random-walk barrier spanning the full main axis, with crossing gaps. */
function carveBarrier(ctx: Ctx, o: BarrierOpts): void {
  const { rng, w, h } = ctx;
  const mainMax = o.vertical ? h : w;
  const crossMax = o.vertical ? w : h;
  const [b0, b1] = o.band ?? [0.35, 0.65];
  let cross = Math.floor(crossMax * (b0 + rng.next() * (b1 - b0)));
  for (let m = 2; m < mainMax - 2; m++) {
    cross = Math.max(4, Math.min(crossMax - 5 - o.width, cross + rng.int(3) - 1));
    let inGap = false;
    for (const g of o.gaps) {
      if (Math.abs(m - g * mainMax) < 1.5) inGap = true;
    }
    for (let d = -1; d <= o.width; d++) {
      const x = o.vertical ? cross + d : m;
      const y = o.vertical ? m : cross + d;
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      // Channel + 1-tile shoulders sit at ground level: crossings always
      // land flat instead of dead-ending into a gorge wall.
      ctx.elev[i] = 0;
      if (d < 0 || d >= o.width) continue; // shoulder only
      if (inGap) {
        ctx.tiles[i] = o.gapTile;
        ctx.walk[i] = 1;
      } else {
        ctx.tiles[i] = o.tile;
        ctx.walk[i] = 0;
      }
    }
  }
}

/**
 * Random-walk RIDGE barrier: a 2-wide line raised to `level`, with a 1-tile
 * apron on both sides forced down to `level - 2`. The apron guarantees a
 * clean ≥2-step cliff in the wall model (1-step slopes are walkable, so a
 * ridge meeting level-1 hills would otherwise leak). Gap windows leave the
 * ground untouched, forming natural passes.
 */
function carveRidgeBarrier(
  ctx: Ctx,
  vertical: boolean,
  level: number,
  gaps: readonly number[],
  band: readonly [number, number]
): void {
  const { rng, w, h } = ctx;
  const mainMax = vertical ? h : w;
  const crossMax = vertical ? w : h;
  const apron = Math.max(0, level - 2);
  const ridge = new Set<number>();
  let cross = Math.floor(crossMax * (band[0] + rng.next() * (band[1] - band[0])));
  for (let m = 2; m < mainMax - 2; m++) {
    cross = Math.max(4, Math.min(crossMax - 7, cross + rng.int(3) - 1));
    let inGap = false;
    for (const g of gaps) {
      if (Math.abs(m - g * mainMax) < 2.5) inGap = true;
    }
    if (inGap) continue;
    for (let d = 0; d < 2; d++) {
      const x = vertical ? cross + d : m;
      const y = vertical ? m : cross + d;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      if (ctx.tiles[i] === TileKind.WATER || ctx.tiles[i] === TileKind.LAVA) continue;
      ctx.elev[i] = level;
      ridge.add(i);
    }
  }
  for (const i of ridge) {
    const x = i % w;
    const y = (i / w) | 0;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (ridge.has(n) || ctx.noCarve[n]) continue;
      const tk = ctx.tiles[n];
      if (tk === TileKind.WATER || tk === TileKind.LAVA) continue;
      if (ctx.elev[n] > apron) ctx.elev[n] = apron;
    }
  }
}

// ── Placement helpers ───────────────────────────────────────────────────────

function inClear(clear: readonly Circle[], x: number, y: number): boolean {
  for (const c of clear) {
    const dx = c.x - x;
    const dy = c.y - y;
    if (dx * dx + dy * dy < c.r * c.r) return true;
  }
  return false;
}

function spacingOk(ctx: Ctx, x: number, y: number, spacing: number): boolean {
  const s2 = spacing * spacing;
  for (const p of ctx.solid) {
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx * dx + dy * dy < s2) return false;
  }
  return true;
}

function candidate(ctx: Ctx, opts: ScatterOpts): Pt {
  if (opts.near) {
    const a = ctx.rng.next() * Math.PI * 2;
    const r = opts.near.rMin + ctx.rng.next() * (opts.near.rMax - opts.near.rMin);
    return {
      x: Math.max(2, Math.min(ctx.w - 3, Math.round(opts.near.x + Math.cos(a) * r))),
      y: Math.max(2, Math.min(ctx.h - 3, Math.round(opts.near.y + Math.sin(a) * r))),
    };
  }
  return { x: 2 + ctx.rng.int(ctx.w - 4), y: 2 + ctx.rng.int(ctx.h - 4) };
}

function canPlaceAt(ctx: Ctx, t: Pt, clear: readonly Circle[], spacing: number): boolean {
  if (ctx.walk[t.y * ctx.w + t.x] !== 1) return false;
  if (inClear(clear, t.x + 0.5, t.y + 0.5)) return false;
  return spacingOk(ctx, t.x + 0.5, t.y + 0.5, spacing);
}

/** Deterministic scan fallback so required counts always land. */
function fallbackTile(ctx: Ctx, clear: readonly Circle[], spacing: number): Pt | null {
  for (let y = 2; y < ctx.h - 2; y++) {
    for (let x = 2; x < ctx.w - 2; x++) {
      const t = { x, y };
      if (canPlaceAt(ctx, t, clear, spacing)) return t;
    }
  }
  return null;
}

function addDecor(ctx: Ctx, kind: DecorKindValue, tx: number, ty: number): void {
  ctx.decorations.push({ kind, x: tx + 0.5, y: ty + 0.5 });
  ctx.solid.push({ x: tx + 0.5, y: ty + 0.5 });
  if (DECOR_BLOCKS.has(kind)) ctx.walk[ty * ctx.w + tx] = 0;
}

/** Scatter `count` decorations from a weighted pool; spacing-aware, lossy. */
function scatterDecor(
  ctx: Ctx,
  kinds: readonly DecorKindValue[],
  count: number,
  clear: readonly Circle[],
  opts: ScatterOpts = {}
): void {
  for (let i = 0; i < count; i++) {
    const kind = kinds[ctx.rng.int(kinds.length)];
    const spacing = DENSE_DECOR.has(kind) ? DENSE_SPACING : SOLID_SPACING;
    for (let attempt = 0; attempt < 50; attempt++) {
      const t = candidate(ctx, opts);
      if (!canPlaceAt(ctx, t, clear, spacing)) continue;
      if (opts.accept && !opts.accept(t.x, t.y)) continue;
      addDecor(ctx, kind, t.x, t.y);
      break;
    }
  }
}

/** Place exactly `count` of one decor kind (scan fallback — for crates/chests). */
function placeDecorExact(
  ctx: Ctx,
  kind: DecorKindValue,
  count: number,
  clear: readonly Circle[],
  opts: ScatterOpts = {}
): void {
  for (let i = 0; i < count; i++) {
    let spot: Pt | null = null;
    for (let attempt = 0; attempt < 60 && !spot; attempt++) {
      const t = candidate(ctx, opts);
      if (canPlaceAt(ctx, t, clear, SOLID_SPACING)) spot = t;
    }
    if (!spot) spot = fallbackTile(ctx, clear, 1.0);
    if (spot) addDecor(ctx, kind, spot.x, spot.y);
  }
}

function placeNodes(
  ctx: Ctx,
  kind: NodeKindValue,
  count: number,
  clear: readonly Circle[],
  opts: ScatterOpts = {}
): void {
  const hp = NODE_MAX_HP[kind];
  for (let i = 0; i < count; i++) {
    let spot: Pt | null = null;
    for (let attempt = 0; attempt < 80 && !spot; attempt++) {
      const t = candidate(ctx, opts);
      if (!canPlaceAt(ctx, t, clear, SOLID_SPACING)) continue;
      if (opts.accept && !opts.accept(t.x, t.y)) continue;
      spot = t;
    }
    if (!spot) spot = fallbackTile(ctx, clear, 1.0);
    if (!spot) continue;
    ctx.nodes.push({
      id: ctx.nodes.length,
      kind,
      x: spot.x + 0.5,
      y: spot.y + 0.5,
      hp,
      maxHp: hp,
      respawnTicks: 0,
    });
    ctx.solid.push({ x: spot.x + 0.5, y: spot.y + 0.5 });
  }
}

// ── Regions: label walkable components, distribute content across them ──────

interface Regions {
  labels: Int32Array;
  /** Region ids large enough to host content, biggest first. */
  ids: number[];
}

function labelRegions(ctx: Ctx, minSize = 40): Regions {
  const { w, h, walk } = ctx;
  const labels = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  const sizes: number[] = [];
  for (let start = 0; start < walk.length; start++) {
    if (walk[start] !== 1 || labels[start] !== -1) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = id;
    let size = 0;
    while (head < tail) {
      const i = queue[head++];
      size++;
      const x = i % w;
      const y = (i / w) | 0;
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (n < 0 || walk[n] !== 1 || labels[n] !== -1) continue;
        const d = ctx.elev[i] - ctx.elev[n];
        if (d > 1 || d < -1) continue; // edge rule: cliffs separate regions
        labels[n] = id;
        queue[tail++] = n;
      }
    }
    sizes.push(size);
  }
  const ids = sizes
    .map((s, id) => ({ s, id }))
    .filter((r) => r.s >= minSize)
    .sort((a, b) => b.s - a.s)
    .map((r) => r.id);
  return { labels, ids: ids.length > 0 ? ids : [0] };
}

/** Round-robin nodes across regions so every separated area pays out. */
function distributeNodes(
  ctx: Ctx,
  kind: NodeKindValue,
  count: number,
  clear: readonly Circle[],
  regions: Regions
): void {
  for (let i = 0; i < count; i++) {
    const r = regions.ids[i % regions.ids.length];
    placeNodes(ctx, kind, 1, clear, {
      accept: (x, y) => regions.labels[y * ctx.w + x] === r,
    });
  }
}

/** [a,a,b,b,c] for 5 zones, [a,a,b,b,c,c] for 6 — mix per MAP_TABLE.enemies. */
function mixKinds(def: MapDef, count: number): EnemyKindIdValue[] {
  const [a, b, c] = def.enemies;
  return [a, a, b, b, c, c].slice(0, count);
}


/** Woods/jungle: contiguous tree-wall lines — soft barriers that dress the map.
 *  `kinds` defaults to the temperate THICKET_KINDS; jungle passes its own. */
function thicketWalls(
  ctx: Ctx,
  walls: number,
  clear: readonly Circle[],
  kinds: readonly DecorKindValue[] = THICKET_KINDS
): void {
  const { rng, w, h } = ctx;
  for (let k = 0; k < walls; k++) {
    const x0 = 6 + rng.int(w - 12);
    const y0 = 6 + rng.int(h - 12);
    const a = rng.next() * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const len = 8 + rng.int(7);
    for (let t = 0; t < len; t++) {
      const tx = Math.round(x0 + dx * t);
      const ty = Math.round(y0 + dy * t);
      if (tx < 3 || ty < 3 || tx >= w - 3 || ty >= h - 3) break;
      if (ctx.walk[ty * w + tx] !== 1) continue;
      if (inClear(clear, tx + 0.5, ty + 0.5)) continue;
      if (!spacingOk(ctx, tx + 0.5, ty + 0.5, 0.95)) continue;
      addDecor(ctx, kinds[rng.int(kinds.length)], tx, ty);
    }
  }
}

// ── Connectivity ────────────────────────────────────────────────────────────

/**
 * Reachability flood under the EDGE-COLLISION rule: a step between adjacent
 * walkable tiles is possible only when |Δelev| ≤ 1 (movement matches
 * world.moveCircle). Cliff edges are walls without any blocked rim tiles.
 */
function floodFrom(ctx: Ctx, sx: number, sy: number): Uint8Array {
  const { w, h, walk, elev } = ctx;
  const reached = new Uint8Array(w * h);
  const start = Math.floor(sy) * w + Math.floor(sx);
  if (walk[start] !== 1) return reached;
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  reached[start] = 1;
  const step = (from: number, to: number): void => {
    if (walk[to] !== 1 || reached[to]) return;
    const d = elev[from] - elev[to];
    if (d > 1 || d < -1) return;
    reached[to] = 1;
    queue[tail++] = to;
  };
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) step(i, i - 1);
    if (x < w - 1) step(i, i + 1);
    if (y > 0) step(i, i - w);
    if (y < h - 1) step(i, i + w);
  }
  return reached;
}

function removeBlockingDecorAt(ctx: Ctx, tx: number, ty: number): void {
  for (let i = ctx.decorations.length - 1; i >= 0; i--) {
    const d = ctx.decorations[i];
    if (!DECOR_BLOCKS.has(d.kind)) continue;
    if (Math.floor(d.x) === tx && Math.floor(d.y) === ty) ctx.decorations.splice(i, 1);
  }
}

/** BFS from an unreached target to the reached region, opening a path. */
function carveTo(ctx: Ctx, tx: number, ty: number, reached: Uint8Array, carveTile: TileKindValue): void {
  const { w, h, walk, noCarve } = ctx;
  const target = ty * w + tx;
  const prev = new Int32Array(w * h).fill(-2);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = target;
  prev[target] = -1;
  let meet = -1;
  while (head < tail && meet === -1) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    const neighbors = [
      y > 0 ? i - w : -1,
      x < w - 1 ? i + 1 : -1,
      y < h - 1 ? i + w : -1,
      x > 0 ? i - 1 : -1,
    ];
    for (const n of neighbors) {
      if (n < 0 || prev[n] !== -2 || noCarve[n] === 1) continue;
      prev[n] = i;
      if (reached[n] === 1) {
        meet = n;
        break;
      }
      queue[tail++] = n;
    }
  }
  if (meet === -1) return; // sealed off by noCarve — cannot happen for placed targets
  // Walk meet → target, opening tiles AND stair-stepping elevation so every
  // consecutive pair differs by ≤ 1 — the carved path is a real ramp under
  // the edge-collision rule, not just repainted ground.
  let cur: number = meet;
  let prevElev = ctx.elev[meet];
  while (cur !== -1) {
    if (walk[cur] !== 1) {
      walk[cur] = 1;
      ctx.tiles[cur] = carveTile;
      removeBlockingDecorAt(ctx, cur % w, (cur / w) | 0);
    }
    const e = ctx.elev[cur];
    if (e - prevElev > 1) {
      ctx.elev[cur] = prevElev + 1;
      ctx.tiles[cur] = carveTile;
    } else if (prevElev - e > 1) {
      ctx.elev[cur] = prevElev - 1;
      ctx.tiles[cur] = carveTile;
    }
    prevElev = ctx.elev[cur];
    cur = prev[cur];
  }
}

/** Guarantee flood-fill from spawn reaches every target, carving paths. */
function ensureConnectivity(
  ctx: Ctx,
  spawn: Pt,
  targets: readonly Pt[],
  carveTile: TileKindValue
): void {
  let reached = floodFrom(ctx, spawn.x, spawn.y);
  for (const t of targets) {
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    if (reached[ty * ctx.w + tx] === 1) continue;
    carveTo(ctx, tx, ty, reached, carveTile);
    reached = floodFrom(ctx, spawn.x, spawn.y);
  }
}

// ── Whole-map traversability (wild maps): no stranded ground ────────────────

/**
 * Label EVERY walkable tile into edge-rule regions (walkable AND |Δelev| ≤ 1
 * between neighbours — identical to floodFrom / world.moveCircle). Because the
 * rule matches the flood, each region IS a reachability component: the region
 * containing the spawn is exactly the reachable set, every other region is
 * stranded ground with no legal route in.
 */
function labelAllRegions(ctx: Ctx): { labels: Int32Array; sizes: number[] } {
  const { w, h, walk, elev } = ctx;
  const labels = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  const sizes: number[] = [];
  for (let start = 0; start < walk.length; start++) {
    if (walk[start] !== 1 || labels[start] !== -1) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    labels[start] = id;
    let size = 0;
    while (head < tail) {
      const i = queue[head++];
      size++;
      const x = i % w;
      const y = (i / w) | 0;
      for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (n < 0 || walk[n] !== 1 || labels[n] !== -1) continue;
        const d = elev[i] - elev[n];
        if (d > 1 || d < -1) continue;
        labels[n] = id;
        queue[tail++] = n;
      }
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

/** Make a tile solid scenery; drop any decoration that was sitting on it. */
function sealTile(ctx: Ctx, i: number): void {
  if (ctx.walk[i] !== 1 || ctx.noCarve[i]) return;
  ctx.walk[i] = 0;
  const x = i % ctx.w;
  const y = (i / ctx.w) | 0;
  for (let k = ctx.decorations.length - 1; k >= 0; k--) {
    const d = ctx.decorations[k];
    if (Math.floor(d.x) === x && Math.floor(d.y) === y) ctx.decorations.splice(k, 1);
  }
}

/**
 * Carve the LEAST-DISTURBING corridor from (tx,ty) back to the reached set: a
 * visible ramp where it climbs a cliff, a bridge where it spans a liquid
 * channel. The route is a carve-minimizing search (Dijkstra) — gliding over
 * already-walkable, legal-step ground is nearly free, while opening a wall or
 * cutting a cliff is expensive — so a stranded region is rejoined through the
 * nearest EXISTING gap/pass and the barrier structure (canyons, rivers, ramps)
 * stays intact instead of getting a fresh hole punched mid-wall. Only the tiles
 * actually cut are widened to 3, so the breach reads as a built pass, not a
 * one-tile gash; the long glide over open ground stays slim. Returns false only
 * if walled off by noCarve (cannot happen for interior tiles).
 */
function carveCorridorTo(
  ctx: Ctx,
  tx: number,
  ty: number,
  reached: Uint8Array,
  groundTile: TileKindValue,
  bridgeTile: TileKindValue
): boolean {
  const { w, h, walk, noCarve, elev } = ctx;
  const N = w * h;
  const target = ty * w + tx;
  if (reached[target] === 1) return true;

  // Cost of entering a tile: 1 to glide a legal step over open ground, +CUT to
  // open a wall/liquid or step across a cliff (which the carve must stair-cut).
  const CUT = 1000;
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-2);

  // Binary min-heap over (cost, tile), tie-broken by tile index for determinism.
  const hCost: number[] = [];
  const hTile: number[] = [];
  const less = (a: number, b: number): boolean =>
    hCost[a] < hCost[b] || (hCost[a] === hCost[b] && hTile[a] < hTile[b]);
  const swap = (a: number, b: number): void => {
    [hCost[a], hCost[b]] = [hCost[b], hCost[a]];
    [hTile[a], hTile[b]] = [hTile[b], hTile[a]];
  };
  const push = (c: number, t: number): void => {
    hCost.push(c);
    hTile.push(t);
    let i = hCost.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(i, p)) {
        swap(i, p);
        i = p;
      } else break;
    }
  };
  const pop = (): number => {
    const top = hTile[0];
    const last = hCost.length - 1;
    swap(0, last);
    hCost.pop();
    hTile.pop();
    let i = 0;
    const n = hCost.length;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < n && less(l, m)) m = l;
      if (r < n && less(r, m)) m = r;
      if (m === i) break;
      swap(i, m);
      i = m;
    }
    return top;
  };

  dist[target] = 0;
  prev[target] = -1;
  push(0, target);
  let meet = -1;
  while (hCost.length > 0) {
    const i = pop();
    const c = dist[i];
    if (reached[i] === 1) {
      meet = i;
      break;
    }
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [y > 0 ? i - w : -1, x < w - 1 ? i + 1 : -1, y < h - 1 ? i + w : -1, x > 0 ? i - 1 : -1]) {
      if (n < 0 || noCarve[n] === 1) continue;
      const tk = ctx.tiles[n];
      const needsCut =
        walk[n] !== 1 || tk === TileKind.WATER || tk === TileKind.LAVA || Math.abs(elev[i] - elev[n]) >= 2;
      const nc = c + 1 + (needsCut ? CUT : 0);
      if (nc < dist[n]) {
        dist[n] = nc;
        prev[n] = i;
        push(nc, n);
      }
    }
  }
  if (meet === -1) return false;

  // Reconstruct the spine meet → target.
  const spine: number[] = [];
  for (let cur = meet; cur !== -1; cur = prev[cur]) spine.push(cur);

  const open = (i: number, lvl: number): void => {
    if (noCarve[i]) return;
    const tk = ctx.tiles[i];
    const liquid = tk === TileKind.WATER || tk === TileKind.LAVA;
    if (walk[i] !== 1 || liquid) {
      ctx.tiles[i] = liquid ? bridgeTile : groundTile;
      removeBlockingDecorAt(ctx, i % w, (i / w) | 0);
    }
    walk[i] = 1;
    ctx.elev[i] = lvl;
  };

  let prevElev = ctx.elev[meet];
  for (let k = 0; k < spine.length; k++) {
    const cur = spine[k];
    let lvl = ctx.elev[cur];
    if (lvl - prevElev > 1) lvl = prevElev + 1;
    else if (prevElev - lvl > 1) lvl = prevElev - 1;
    // Widen ONLY where we actually disturb terrain (opened a wall/liquid or cut
    // a cliff step) — the glide over existing ground stays a slim 1-tile trace,
    // so corridors never erode walls they merely run alongside.
    const tk = ctx.tiles[cur];
    const cut = walk[cur] !== 1 || tk === TileKind.WATER || tk === TileKind.LAVA || lvl !== ctx.elev[cur];
    open(cur, lvl);
    if (cut) {
      const nb = spine[k + 1] ?? spine[k - 1] ?? cur;
      const px = -(((nb / w) | 0) - ((cur / w) | 0)); // = -dy
      const py = (nb % w) - (cur % w); //               = dx
      const cx = cur % w;
      const cy = (cur / w) | 0;
      for (const [ox, oy] of [[px, py], [-px, -py]] as const) {
        const x = cx + ox;
        const y = cy + oy;
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
        open(y * w + x, lvl);
      }
    }
    prevElev = lvl;
  }
  return true;
}

/**
 * Guarantee the wild map has no illogical terrain: every walkable tile the
 * player can see is actually reachable from spawn, and every crossing is a
 * deliberate ramp or bridge. Two passes:
 *   1. CONNECT — while any stranded region holds content (node/spawner/
 *      waystone/arena) or is big enough to matter, carve a 3-wide ramp/bridge
 *      to it. Content regions win first so loot is never walled off.
 *   2. SEAL — turn whatever tiny empty nooks remain into solid scenery, so no
 *      patch of ground teases a route that doesn't exist.
 * Content tiles are never sealed. Idempotent fixpoint: re-labels after each
 * carve (a carve merges regions + reshapes elevation) until nothing qualifies.
 */
const MIN_CONNECT_REGION = 5; // smaller empty pockets are sealed, not bridged

function makeTraversable(
  ctx: Ctx,
  spawn: Pt,
  content: readonly Pt[],
  groundTile: TileKindValue,
  bridgeTile: TileKindValue
): void {
  const { w, h } = ctx;
  const sx = Math.floor(spawn.x);
  const sy = Math.floor(spawn.y);
  const contentIdx = content.map((p) => Math.floor(p.y) * w + Math.floor(p.x));

  // Heal any content tile a blocking prop landed on (spawner centers aren't in
  // the decor-spacing set, so scatter can bury one): re-open it and clear the
  // prop, so the tile is walkable and the connect pass can reach it.
  for (const i of contentIdx) {
    if (ctx.walk[i] !== 1 && !ctx.noCarve[i]) {
      ctx.walk[i] = 1;
      removeBlockingDecorAt(ctx, i % w, (i / w) | 0);
    }
  }

  for (let guard = 0; guard < 256; guard++) {
    const { labels, sizes } = labelAllRegions(ctx);
    const spawnRegion = labels[sy * w + sx];
    if (spawnRegion < 0) break; // spawn somehow unwalkable — nothing to anchor to

    const contentRegions = new Set<number>();
    for (const i of contentIdx) if (labels[i] >= 0) contentRegions.add(labels[i]);

    // Pick the next stranded region to bridge: content first, then largest.
    let pick = -1;
    let pickPriority = -1;
    let pickSize = -1;
    for (let r = 0; r < sizes.length; r++) {
      if (r === spawnRegion) continue;
      const isContent = contentRegions.has(r);
      if (!isContent && sizes[r] < MIN_CONNECT_REGION) continue;
      const priority = isContent ? 1 : 0;
      if (priority > pickPriority || (priority === pickPriority && sizes[r] > pickSize)) {
        pick = r;
        pickPriority = priority;
        pickSize = sizes[r];
      }
    }
    if (pick === -1) break;

    const reached = new Uint8Array(w * h);
    for (let i = 0; i < reached.length; i++) if (labels[i] === spawnRegion) reached[i] = 1;

    // Prefer a content tile of the region as the carve target; else its tile
    // nearest the spawn (shortest, most natural-looking crossing).
    let targetIdx = contentIdx.find((i) => labels[i] === pick) ?? -1;
    if (targetIdx === -1) {
      let best = Infinity;
      for (let i = 0; i < labels.length; i++) {
        if (labels[i] !== pick) continue;
        const dx = (i % w) - sx;
        const dy = ((i / w) | 0) - sy;
        const d = dx * dx + dy * dy;
        if (d < best) {
          best = d;
          targetIdx = i;
        }
      }
    }
    if (targetIdx === -1) break;

    const carved = carveCorridorTo(ctx, targetIdx % w, (targetIdx / w) | 0, reached, groundTile, bridgeTile);
    if (!carved) {
      // Walled off by noCarve (only the border) — abandon to sealing so the
      // loop can't spin forever re-picking the same region.
      for (let i = 0; i < labels.length; i++) if (labels[i] === pick) sealTile(ctx, i);
    }
  }

  // Seal every remaining stranded tile that holds no content. After the connect
  // pass these are only sub-MIN_CONNECT nooks (or unreachable border-locked
  // scraps), so the walkable map collapses to a single reachable component.
  const { labels } = labelAllRegions(ctx);
  const spawnRegion = labels[sy * w + sx];
  const keep = new Set<number>([spawnRegion]);
  for (const i of contentIdx) if (labels[i] >= 0) keep.add(labels[i]);
  for (let i = 0; i < labels.length; i++) {
    const r = labels[i];
    if (r < 0 || keep.has(r)) continue;
    sealTile(ctx, i);
  }
}

// ── BASE: Crash Site (48×48 valley meadow, river terrace, raised rim) ───────

const BASE_MEADOW_LEVEL = 0;

function genBase(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const meadow = fractalNoise(rng, 11, 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = meadow(x, y) > 0.62 ? TileKind.GRASS_DARK : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.GRASS_DARK);

  // River along the east edge — unwalkable, with a dirt bank path beside it.
  const riverNoise = makeNoise(rng, 9, 9);
  const bankAt: number[] = [];
  for (let y = 0; y < h; y++) {
    const bank = w - 7 + Math.round(riverNoise(0, y) * 3);
    bankAt.push(bank);
    for (let x = bank; x < w; x++) {
      const i = y * w + x;
      ctx.tiles[i] = TileKind.WATER;
      ctx.walk[i] = 0;
      ctx.noCarve[i] = 1;
    }
    const bi = y * w + bank - 1;
    if (ctx.walk[bi] === 1) ctx.tiles[bi] = TileKind.DIRT;
  }

  // Valley profile, BOLD: the whole meadow is flat ground (0) and a raised
  // rim (2) frames the west/north/south edges as a 28px scenic wall — one
  // distinct level change instead of ambiguous 1-step terraces. The rim's
  // foot is blocked by the cliff pass below; the rim top is backdrop.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const bank = bankAt[y];
      let lvl = BASE_MEADOW_LEVEL;
      if ((x <= 5 || y <= 5 || y >= h - 6) && x < bank - 7) lvl = 2;
      ctx.elev[y * w + x] = lvl;
    }
  }
  cliffPass(ctx); // wall model: blocks the strip under the rim face

  // The Prométheus wreck: 6×4 footprint, center-west, hard-blocked.
  const wreck = { x: 10, y: 22 };
  for (let y = wreck.y; y < wreck.y + 4; y++) {
    for (let x = wreck.x; x < wreck.x + 6; x++) {
      const i = y * w + x;
      ctx.tiles[i] = TileKind.DIRT;
      ctx.walk[i] = 0;
      ctx.noCarve[i] = 1;
    }
  }
  const wreckC = { x: wreck.x + 3, y: wreck.y + 2 }; // footprint center

  const playerSpawn = { x: 18.5, y: 24.5 }; // just east of the wreck
  const waystone = { x: 24.5, y: 24.5 }; // ~6 tiles east of spawn
  clearCircle(ctx, playerSpawn.x, playerSpawn.y, 2, TileKind.GRASS);
  clearCircle(ctx, waystone.x, waystone.y, 2, TileKind.GRASS);
  paintPathL(ctx, wreck.x + 6, 24, 24, 24, TileKind.DIRT);
  paintPathL(ctx, 24, 24, 25, 36, TileKind.DIRT);
  paintPathL(ctx, 24, 24, 38, 18, TileKind.DIRT);

  const clear: Circle[] = [
    { x: playerSpawn.x, y: playerSpawn.y, r: 2.5 },
    { x: waystone.x, y: waystone.y, r: 2.5 },
    { x: wreckC.x, y: wreckC.y, r: 6 },
  ];
  const nearWreckClear: Circle[] = [
    { x: playerSpawn.x, y: playerSpawn.y, r: 2.5 },
    { x: waystone.x, y: waystone.y, r: 2.5 },
  ];

  // Nodes: scrap hugs the wreck; trees + rocks across the meadow.
  placeNodes(ctx, NodeKind.SCRAP_DEBRIS, 5, nearWreckClear, {
    near: { x: wreckC.x, y: wreckC.y, rMin: 3.5, rMax: 9 },
  });
  placeNodes(ctx, NodeKind.TREE, 8, clear);
  placeNodes(ctx, NodeKind.STONE_ROCK, 6, clear);

  // ── Composed crash-site layout (deliberate placement, no uniform scatter) ──

  /** Guarded exact placement: bounds, walkable, noCarve, clear, no tile reuse. */
  const placeAt = (kind: DecorKindValue, tx: number, ty: number): boolean => {
    if (tx < 2 || ty < 2 || tx >= w - 2 || ty >= h - 2) return false;
    const i = ty * w + tx;
    if (ctx.walk[i] !== 1 || ctx.noCarve[i]) return false;
    if (inClear(clear, tx + 0.5, ty + 0.5)) return false;
    if (!spacingOk(ctx, tx + 0.5, ty + 0.5, 1.0)) return false;
    addDecor(ctx, kind, tx, ty);
    return true;
  };

  // 1. Crash trail — the Prométheus came in low from the south-east. A
  //    scorched furrow runs from the stern toward the SE rim, dressed with
  //    hull debris and cooling impact craters, densest near the hull.
  const stern = { x: wreck.x + 6, y: wreck.y + 3 };
  const dir = { x: 0.82, y: 0.57 };
  const TRAIL_LEN = 17;
  // Solid scorched SPINE with dirt shoulders, tapering away from the hull —
  // one coherent furrow, not a checkerboard.
  {
    const x0 = Math.max(2, Math.floor(stern.x - 3));
    const y0 = Math.max(2, Math.floor(stern.y - 3));
    const x1 = Math.min(w - 3, Math.ceil(stern.x + dir.x * TRAIL_LEN + 3));
    const y1 = Math.min(h - 3, Math.ceil(stern.y + dir.y * TRAIL_LEN + 3));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (ctx.noCarve[i] || ctx.walk[i] !== 1) continue;
        const rx = x + 0.5 - stern.x;
        const ry = y + 0.5 - stern.y;
        const along = rx * dir.x + ry * dir.y;
        if (along < -1 || along > TRAIL_LEN) continue;
        const perp = Math.abs(-rx * dir.y + ry * dir.x);
        const fade = 1 - Math.max(0, along) / TRAIL_LEN; // 1 at hull → 0 at tail
        if (perp < 0.8 + fade * 0.7) {
          ctx.tiles[i] = TileKind.SCORCHED;
        } else if (perp < 1.8 + fade * 0.9 && rng.next() < 0.85) {
          ctx.tiles[i] = TileKind.DIRT;
        } else if (perp < 2.8 && rng.next() < 0.3 * fade) {
          ctx.tiles[i] = TileKind.DIRT;
        }
      }
    }
  }
  const trailDebris = [
    DecorKind.SHIP_DEBRIS_A,
    DecorKind.SHIP_DEBRIS_B,
    DecorKind.SHIP_DEBRIS_C,
    DecorKind.SHIP_DEBRIS_A,
    DecorKind.SHIP_DEBRIS_C,
  ];
  let dIdx = 0;
  for (let t = 3; t < TRAIL_LEN && dIdx < trailDebris.length; t += 3) {
    const sides = dIdx % 2 === 0 ? ([-1, 1] as const) : ([1, -1] as const);
    let placed = false;
    for (const side of sides) {
      for (const off of [1 + rng.int(2), 1, 2]) {
        const x = Math.round(stern.x + dir.x * t - dir.y * side * off);
        const y = Math.round(stern.y + dir.y * t + dir.x * side * off);
        if (placeAt(trailDebris[dIdx], x, y)) {
          placed = true;
          break;
        }
      }
      if (placed) break;
    }
    if (placed) dIdx++;
  }
  for (const [t, side] of [[5, -2], [11, 2]] as const) {
    const x = Math.round(stern.x + dir.x * t - dir.y * side);
    const y = Math.round(stern.y + dir.y * t + dir.x * side);
    if (placeAt(DecorKind.CRATER, x, y)) {
      // Craters sit IN burnt ground — on grass the rim model reads as a
      // floating ring.
      ctx.tiles[y * w + x] = TileKind.SCORCHED;
    }
  }

  // 2. Kael's camp — one TIGHT cluster NE of the wreck (outside its clear
  //    radius): fire with crates beside it, a contiguous fence row as the
  //    north windbreak, the expedition banner at the row's end.
  const camp = { x: 21, y: 19 };
  placeAt(DecorKind.CAMPFIRE, camp.x, camp.y);
  placeAt(DecorKind.CRATE, camp.x + 1, camp.y);
  placeAt(DecorKind.CRATE, camp.x + 1, camp.y + 1);
  placeAt(DecorKind.FENCE, camp.x - 1, camp.y - 2);
  placeAt(DecorKind.FENCE, camp.x, camp.y - 2);
  placeAt(DecorKind.FENCE, camp.x + 1, camp.y - 2);
  placeAt(DecorKind.BANNER, camp.x - 1, camp.y);
  // (The waystone already gets its own banner from the render layer — adding
  // one here doubled the poles.)

  // 4. Nature in clusters: three groves, one rock outcrop, then only light
  //    flower/bush garnish across the meadow.
  const isClearMeadow = (tx: number, ty: number): boolean => {
    const tk = ctx.tiles[ty * w + tx];
    return tk === TileKind.GRASS || tk === TileKind.GRASS_DARK;
  };
  const anchors: Pt[] = [];
  for (let attempt = 0; attempt < 220 && anchors.length < 4; attempt++) {
    const t = candidate(ctx, {});
    if (!canPlaceAt(ctx, t, clear, 3)) continue;
    if (!isClearMeadow(t.x, t.y)) continue;
    if (Math.hypot(t.x - wreckC.x, t.y - wreckC.y) < 10) continue;
    if (Math.hypot(t.x - camp.x, t.y - camp.y) < 7) continue;
    if (anchors.some((a) => Math.hypot(a.x - t.x, a.y - t.y) < 11)) continue;
    anchors.push(t);
  }
  anchors.forEach((a, gi) => {
    if (gi < 3) {
      // grove: 4-6 trees + mushrooms at the fringe
      const trees = 4 + rng.int(3);
      for (let k = 0; k < trees; k++) {
        const ang = rng.next() * Math.PI * 2;
        const rr = 1 + rng.next() * 2.2;
        placeAt(
          rng.next() < 0.7 ? DecorKind.OAK : DecorKind.BIRCH,
          Math.round(a.x + Math.cos(ang) * rr),
          Math.round(a.y + Math.sin(ang) * rr)
        );
      }
      placeAt(DecorKind.MUSHROOM, Math.round(a.x + 3), Math.round(a.y + 1));
    } else {
      // rock outcrop
      placeAt(DecorKind.ROCK_LARGE, Math.round(a.x), Math.round(a.y));
      placeAt(DecorKind.ROCK_SMALL, Math.round(a.x + 1), Math.round(a.y + 1));
      placeAt(DecorKind.ROCK_SMALL, Math.round(a.x - 1), Math.round(a.y + 1));
    }
  });
  scatterDecor(ctx, [DecorKind.FLOWERS, DecorKind.BUSH], 22, clear);

  ensureConnectivity(ctx, playerSpawn, [waystone, ...ctx.nodes], TileKind.DIRT);
  flattenLiquids(ctx);

  return {
    id: ctx.def.id,
    width: w,
    height: h,
    tiles: ctx.tiles,
    walkability: ctx.walk,
    elevation: ctx.elev,
    buildable: computeBuildable(ctx, wreck, waystone, playerSpawn),
    decorations: ctx.decorations,
    nodes: ctx.nodes,
    spawners: [],
    waystone,
    playerSpawn,
    wreck,
  };
}

/**
 * Generous meadow, minus river margin / wreck+margin / waystone+spawn /
 * props. Restricted to the flat meadow elevation so buildings never straddle
 * a terrace step.
 */
function computeBuildable(ctx: Ctx, wreck: Pt, waystone: Pt, spawn: Pt): Uint8Array {
  const { w, h } = ctx;
  const b = new Uint8Array(w * h);
  for (let i = 0; i < b.length; i++) {
    b[i] = ctx.walk[i] === 1 && ctx.elev[i] === BASE_MEADOW_LEVEL ? 1 : 0;
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (ctx.tiles[y * w + x] !== TileKind.WATER) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) b[(y + dy) * w + x + dx] = 0;
      }
    }
  }
  for (let y = wreck.y - 1; y <= wreck.y + 4; y++) {
    for (let x = wreck.x - 1; x <= wreck.x + 6; x++) {
      if (x >= 0 && y >= 0 && x < w && y < h) b[y * w + x] = 0;
    }
  }
  const zeroCircle = (c: Pt, r: number): void => {
    for (let y = Math.max(0, Math.floor(c.y - r)); y <= Math.min(h - 1, Math.ceil(c.y + r)); y++) {
      for (let x = Math.max(0, Math.floor(c.x - r)); x <= Math.min(w - 1, Math.ceil(c.x + r)); x++) {
        const dx = x + 0.5 - c.x;
        const dy = y + 0.5 - c.y;
        if (dx * dx + dy * dy <= r * r) b[y * w + x] = 0;
      }
    }
  };
  zeroCircle(waystone, 3);
  zeroCircle(spawn, 2);
  for (const n of ctx.nodes) b[Math.floor(n.y) * w + Math.floor(n.x)] = 0;
  for (const d of ctx.decorations) b[Math.floor(d.y) * w + Math.floor(d.x)] = 0;
  return b;
}

// ── Wild-map shared frame ───────────────────────────────────────────────────

interface WildFrame {
  playerSpawn: Pt;
  waystone: Pt;
  bossArena: Pt;
  clear: Circle[];
  /** Min distance any enemy spawner zone must keep from the player spawn — a
   *  calm landing radius. Bigger for maps with fast/relentless foes (Mawgrove's
   *  pouncing panthers would otherwise be on you the instant you arrive). */
  spawnSafe: number;
}

/** Default boss-arena anchor: far NE corner (spawn is SW). */
function arenaAnchor(ctx: Ctx): Pt {
  return { x: ctx.w - 11.5, y: 10.5 };
}

/** Waystone + spawn near the SW edge; boss arena in the far NE corner. */
function wildFrame(
  ctx: Ctx,
  groundTile: TileKindValue,
  arenaTile: TileKindValue,
  arenaR: number,
  arena?: Pt,
  spawnSafe = 12
): WildFrame {
  const { h } = ctx;
  const bossArena = arena ?? arenaAnchor(ctx);
  clearCircle(ctx, bossArena.x, bossArena.y, arenaR, arenaTile);
  const playerSpawn = { x: 7.5, y: h - 7.5 };
  const waystone = { x: 10.5, y: h - 10.5 };
  clearCircle(ctx, playerSpawn.x, playerSpawn.y, 2.5, groundTile);
  clearCircle(ctx, waystone.x, waystone.y, 2.5, groundTile);
  return {
    playerSpawn,
    waystone,
    bossArena,
    spawnSafe,
    clear: [
      { x: playerSpawn.x, y: playerSpawn.y, r: 3 },
      { x: waystone.x, y: waystone.y, r: 2.5 },
      { x: bossArena.x, y: bossArena.y, r: arenaR + 0.5 },
    ],
  };
}

// ── Path-gated encounters: groups at terrain chokepoints, loot off-route ─────

/** Shortest walkable path (tile indices, spawn→goal) under the edge rule. */
function bfsPathTiles(ctx: Ctx, from: Pt, to: Pt): number[] {
  const { w, h, walk, elev } = ctx;
  const start = Math.floor(from.y) * w + Math.floor(from.x);
  const goal = Math.floor(to.y) * w + Math.floor(to.x);
  if (walk[start] !== 1 || walk[goal] !== 1) return [];
  const prev = new Int32Array(w * h).fill(-2);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  prev[start] = -1;
  while (head < tail) {
    const i = queue[head++];
    if (i === goal) break;
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (n < 0 || prev[n] !== -2 || walk[n] !== 1) continue;
      if (Math.abs(elev[i] - elev[n]) >= 2) continue;
      prev[n] = i;
      queue[tail++] = n;
    }
  }
  if (prev[goal] === -2) return [];
  const path: number[] = [];
  for (let i = goal; i !== -1; i = prev[i]) path.push(i);
  return path.reverse();
}

/** Count of same-tier walkable tiles within `r` — low = a narrow choke. */
function localWidth(ctx: Ctx, i: number, r: number): number {
  const { w, h, walk, elev } = ctx;
  const cx = i % w;
  const cy = (i / w) | 0;
  const e0 = elev[i];
  let count = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const j = y * w + x;
      if (walk[j] === 1 && Math.abs(elev[j] - e0) <= 1) count++;
    }
  }
  return count;
}

/** Steps from the nearest path tile for every walkable tile (-1 = off-grid). */
function distFromPath(ctx: Ctx, path: readonly number[]): Int32Array {
  const { w, h, walk, elev } = ctx;
  const dist = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (const i of path) {
    if (dist[i] === -1) {
      dist[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (n < 0 || dist[n] !== -1 || walk[n] !== 1) continue;
      if (Math.abs(elev[i] - elev[n]) >= 2) continue;
      dist[n] = dist[i] + 1;
      queue[tail++] = n;
    }
  }
  return dist;
}

/**
 * Choose up to `n` chokepoints along the spawn→boss path: the NARROWEST tiles
 * (fords, passes, ramp mouths — where terrain pinches the route), spread out and
 * clear of the spawn/boss ends. A group dropped here can't be skirted, so the
 * player must fight through it to advance.
 */
function pickChokepoints(ctx: Ctx, frame: WildFrame, path: readonly number[], n: number): Pt[] {
  const chokes: Pt[] = [];
  if (path.length === 0 || n <= 0) return chokes;
  // Split the route (minus the spawn approach and boss arena) into n segments
  // and take the NARROWEST tile in each — gates become an early→mid→late
  // gauntlet rather than bunching at the single tightest pinch.
  const lo = 0.15;
  const hi = 0.88;
  for (let seg = 0; seg < n; seg++) {
    const a = Math.floor(path.length * (lo + ((hi - lo) * seg) / n));
    const b = Math.floor(path.length * (lo + ((hi - lo) * (seg + 1)) / n));
    let best: Pt | null = null;
    let bestW = Infinity;
    for (let k = a; k < b; k++) {
      const i = path[k];
      const x = (i % ctx.w) + 0.5;
      const y = ((i / ctx.w) | 0) + 0.5;
      if (Math.hypot(x - frame.playerSpawn.x, y - frame.playerSpawn.y) < Math.max(13, frame.spawnSafe)) continue;
      if (Math.hypot(x - frame.bossArena.x, y - frame.bossArena.y) < 8) continue;
      const wdt = localWidth(ctx, i, 2);
      if (wdt < bestW) {
        bestW = wdt;
        best = { x, y };
      }
    }
    if (best) chokes.push(best);
  }
  return chokes;
}

/** Reachable spots deep OFF the main route — guarded reward pockets. */
function pickRewardPockets(ctx: Ctx, frame: WildFrame, path: readonly number[], n: number): Pt[] {
  const spots: Pt[] = [];
  if (n <= 0) return spots;
  const { w, h } = ctx;
  const dist = distFromPath(ctx, path);
  const cand: { x: number; y: number; d: number }[] = [];
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] < 8) continue; // genuinely OFF the critical route
    const tx = i % w;
    const ty = (i / w) | 0;
    if (tx < 7 || ty < 7 || tx >= w - 7 || ty >= h - 7) continue; // not jammed at the border
    if (localWidth(ctx, i, 2) < 12) continue; // an open pocket, not a dead nook
    cand.push({ x: tx + 0.5, y: ty + 0.5, d: dist[i] });
  }
  cand.sort((a, b) => b.d - a.d); // deepest off-route first
  for (const c of cand) {
    if (spots.length >= n) break;
    if (Math.hypot(c.x - frame.playerSpawn.x, c.y - frame.playerSpawn.y) < Math.max(14, frame.spawnSafe)) continue;
    if (Math.hypot(c.x - frame.bossArena.x, c.y - frame.bossArena.y) < 10) continue;
    if (spots.some((s) => Math.hypot(s.x - c.x, s.y - c.y) < 14)) continue;
    spots.push({ x: c.x, y: c.y });
  }
  return spots;
}

/** A spawner zone tuned within spec, anchored on a chosen (walkable) site. */
function makeWildZone(ctx: Ctx, kind: EnemyKindIdValue, c: Pt): SpawnerZone {
  return {
    x: c.x,
    y: c.y,
    radius: 4 + ctx.rng.next() * 1.6,
    enemyKind: kind,
    maxAlive: 3 + ctx.rng.int(3),
    respawnTicks: secondsToTicks(8 + ctx.rng.next() * 7),
    cooldown: 0,
    alive: [],
    stocked: false,
  };
}

/**
 * Place the map's enemy groups with intent: the first few gate the spawn→boss
 * route at its tightest terrain pinches; the rest guard off-route reward
 * pockets. Returns the zones and the pocket centres (so loot lands behind them).
 */
function placeGatedSpawners(
  ctx: Ctx,
  frame: WildFrame,
  kinds: readonly EnemyKindIdValue[]
): { spawners: SpawnerZone[]; gates: Pt[]; pockets: Pt[] } {
  const path = bfsPathTiles(ctx, frame.playerSpawn, frame.bossArena);
  const nGates = Math.min(3, kinds.length);
  const gates = pickChokepoints(ctx, frame, path, nGates);
  const pockets = pickRewardPockets(ctx, frame, path, kinds.length - gates.length);
  const sites = [...gates, ...pockets];
  const spawners: SpawnerZone[] = [];
  for (let i = 0; i < kinds.length; i++) {
    let site: Pt | null = sites[i] ?? null;
    if (!site) {
      const t = fallbackTile(ctx, frame.clear, 1.0);
      site = t ? { x: t.x + 0.5, y: t.y + 0.5 } : null;
    }
    if (!site) continue;
    spawners.push(makeWildZone(ctx, kinds[i], site));
  }
  return { spawners, gates, pockets };
}

/** Drop one chest on free floor near a point; true if placed. */
function placeChestNear(ctx: Ctx, p: Pt, clear: readonly Circle[]): boolean {
  for (let attempt = 0; attempt < 60; attempt++) {
    const t = candidate(ctx, { near: { x: p.x, y: p.y, rMin: 1, rMax: 4 } });
    if (!canPlaceAt(ctx, t, clear, SOLID_SPACING)) continue;
    addDecor(ctx, DecorKind.CHEST, t.x, t.y);
    return true;
  }
  return false;
}

/**
 * Loot follows the fights: a chest in the boss arena, one behind each reward
 * pocket's guards, and one behind the deeper gate groups — 4–5 chests total,
 * plus crates scattered through the sections.
 */
function placeRewardLoot(ctx: Ctx, frame: WildFrame, gates: readonly Pt[], pockets: readonly Pt[]): void {
  const clear = [frame.clear[0], frame.clear[1]];
  const targets = [frame.bossArena, ...pockets, ...gates.slice(1)];
  let placed = 0;
  for (const t of targets) {
    if (placed >= 5) break;
    if (placeChestNear(ctx, t, clear)) placed++;
  }
  if (placed < 4) placeDecorExact(ctx, DecorKind.CHEST, 4 - placed, clear);
  placeDecorExact(ctx, DecorKind.CRATE, 6, clear);
}

/**
 * Cut the boss arena's entrance on the side FACING the spawn, so you climb in
 * from your line of approach instead of having to circle the whole plateau. A
 * 3-wide ramp stepped from the rim (its level) down to ground, painted walkable.
 * Runs before makeTraversable so this deliberate mouth becomes the connection.
 */
function carveBossApproach(ctx: Ctx, frame: WildFrame, paint: TileKindValue): void {
  const { w, h } = ctx;
  const arena = frame.bossArena;
  const arenaR = (frame.clear[2]?.r ?? 5) - 0.5;
  const dx = frame.playerSpawn.x - arena.x;
  const dy = frame.playerSpawn.y - arena.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = dx / d;
  const ny = dy / d;
  const px = -ny; // perpendicular, for the 3-wide span
  const py = nx;
  const rim = ctx.elev[Math.floor(arena.y) * w + Math.floor(arena.x)];
  if (rim < 2) return; // flat arena (e.g. the castle throne hall) — no ramp needed
  for (let t = -1; t <= rim + 3; t++) {
    const dist = arenaR - 1 + t;
    const cx = arena.x + nx * dist;
    const cy = arena.y + ny * dist;
    const lvl = Math.max(0, rim - Math.max(0, t)); // step down 1 level/tile
    for (let s = -1; s <= 1; s++) {
      const x = Math.round(cx + px * s);
      const y = Math.round(cy + py * s);
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      const tk = ctx.tiles[i];
      if (tk === TileKind.WATER || tk === TileKind.LAVA) continue; // never bridge a chasm
      if (ctx.walk[i] !== 1) removeBlockingDecorAt(ctx, x, y); // opening it: clear any solid prop
      ctx.elev[i] = lvl;
      ctx.walk[i] = 1;
      ctx.tiles[i] = paint;
    }
  }
}

/**
 * Fill the wilderness so no stretch of the map is empty: roaming camps placed by
 * farthest-point sampling — each lands on the reachable tile furthest from every
 * existing zone (and the spawn) — until the map is well covered or the cap is
 * hit. Kinds cycle through the roster. Appends to `existing` in place.
 */
function placeAmbientCamps(
  ctx: Ctx,
  frame: WildFrame,
  kinds: readonly EnemyKindIdValue[],
  existing: SpawnerZone[]
): void {
  const { w, h, walk } = ctx;
  const sx = frame.playerSpawn.x;
  const sy = frame.playerSpawn.y;
  const seeds: Pt[] = [frame.playerSpawn, frame.bossArena, ...existing.map((z) => ({ x: z.x, y: z.y }))];
  const TARGET = 12; // total zones across the map (gates + pockets + camps)
  const MIN_COVER = 9; // stop once the emptiest reachable spot is within this
  let kindIdx = 0;
  while (existing.length < TARGET) {
    let best = -1;
    let bestD = -1;
    for (let y = 3; y < h - 3; y++) {
      for (let x = 3; x < w - 3; x++) {
        const i = y * w + x;
        if (walk[i] !== 1) continue;
        const cx = x + 0.5;
        const cy = y + 0.5;
        if (Math.hypot(cx - sx, cy - sy) < Math.max(12, frame.spawnSafe)) continue; // keep the spawn room calm
        let dmin = Infinity;
        for (const s of seeds) {
          const dd = (s.x - cx) ** 2 + (s.y - cy) ** 2;
          if (dd < dmin) dmin = dd;
        }
        if (dmin > bestD) {
          bestD = dmin;
          best = i;
        }
      }
    }
    if (best < 0 || Math.sqrt(bestD) < MIN_COVER) break;
    const c = { x: (best % w) + 0.5, y: ((best / w) | 0) + 0.5 };
    existing.push(makeWildZone(ctx, kinds[kindIdx % kinds.length], c));
    seeds.push(c);
    kindIdx++;
  }
}

function finishWild(
  ctx: Ctx,
  frame: WildFrame,
  kinds: readonly EnemyKindIdValue[],
  carveTile: TileKindValue
): MapData {
  // A deliberate boss entrance on the approach side, THEN whole-map
  // traversability (no spawners yet): bridge every stranded region that matters
  // with a 3-wide ramp/ford, seal the leftover nooks.
  carveBossApproach(ctx, frame, carveTile);
  makeTraversable(
    ctx,
    frame.playerSpawn,
    [frame.waystone, frame.bossArena, ...ctx.nodes],
    carveTile,
    carveTile
  );
  // Encounters on the FINAL terrain: gates at the route's pinches, guards on the
  // reward pockets, then roaming camps so the wilderness is never empty.
  const { spawners, gates, pockets } = placeGatedSpawners(ctx, frame, kinds);
  placeAmbientCamps(ctx, frame, kinds, spawners);
  placeRewardLoot(ctx, frame, gates, pockets);
  flattenLiquids(ctx);
  return {
    id: ctx.def.id,
    width: ctx.w,
    height: ctx.h,
    tiles: ctx.tiles,
    walkability: ctx.walk,
    elevation: ctx.elev,
    decorations: ctx.decorations,
    nodes: ctx.nodes,
    spawners,
    waystone: frame.waystone,
    playerSpawn: frame.playerSpawn,
    bossArena: frame.bossArena,
  };
}

/**
 * The Mire Warden's bandit war-camp: a ring of lashed-log palisade stakes around
 * the boss clearing, OPEN on the side you approach from, with hide tents, a
 * lookout tower, the warlord's banner, weapon racks and a cookfire dressing the
 * back. The flat replacement for the old elevated root-mound — you fight INTO
 * the camp rather than climbing a plateau. Props sit inside the arena clear
 * circle (which scatter/nodes already avoid); solids zero walkability via
 * addDecor, leaving the entrance mouth as the only way in.
 */
function placeWarCamp(ctx: Ctx, frame: WildFrame): void {
  const { w, h } = ctx;
  const cx = frame.bossArena.x;
  const cy = frame.bossArena.y;
  // The entrance faces the way the player comes in (toward the spawn corner).
  const toSpawn = Math.atan2(frame.playerSpawn.y - cy, frame.playerSpawn.x - cx);
  const used = new Set<number>();
  const angDiff = (a: number): number => {
    let d = a - toSpawn;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  const put = (kind: DecorKindValue, fx: number, fy: number): void => {
    const ix = Math.round(fx);
    const iy = Math.round(fy);
    if (ix < 2 || iy < 2 || ix >= w - 2 || iy >= h - 2) return;
    const i = iy * w + ix;
    if (used.has(i)) return;
    const tk = ctx.tiles[i];
    if (tk === TileKind.WATER || tk === TileKind.LAVA) return; // never on a mere
    used.add(i);
    addDecor(ctx, kind, ix, iy);
  };
  const at = (ang: number, r: number, kind: DecorKindValue): void =>
    put(kind, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
  const back = toSpawn + Math.PI; // the camp's depth, away from the gate

  // ── Interior structures FIRST so they always claim their ground — the
  // palisade ring (placed LAST) yields to anything already standing here, so a
  // stake can never knock out the tower or a banner on a shared tile ─────────
  at(back, 3.6, DecorKind.WATCHTOWER); // a lookout over the stakes
  at(back + 0.85, 4.0, DecorKind.WAR_TENT); // hide tents flanking the tower
  at(back - 0.85, 4.0, DecorKind.WAR_TENT);
  at(toSpawn - 2.1, 3.2, DecorKind.WAR_TENT); // one more tent by the wall
  at(back + 0.25, 2.3, DecorKind.WAR_BANNER); // the warlord's standard, dead centre
  at(back + 1.7, 3.5, DecorKind.WEAPON_RACK); // looted arms racked to the sides
  at(back - 1.7, 3.5, DecorKind.WEAPON_RACK);
  at(toSpawn + 1.9, 3.2, DecorKind.CAMPFIRE); // a cookfire off one flank
  at(back + 2.4, 2.5, DecorKind.CRATE); // supply crates to crack before the fight
  at(back - 2.5, 2.6, DecorKind.CRATE);

  // Banner gateposts set just inside the open mouth, framing the entrance.
  at(toSpawn + (52 * Math.PI) / 180, 4.6, DecorKind.WAR_BANNER);
  at(toSpawn - (52 * Math.PI) / 180, 4.6, DecorKind.WAR_BANNER);

  // ── Palisade ring LAST (~5 tiles out), broken open ~120° toward the gate ──
  const R = 5;
  const gapHalf = (60 * Math.PI) / 180;
  const STAKES = 30;
  for (let k = 0; k < STAKES; k++) {
    const a = (k / STAKES) * Math.PI * 2;
    if (Math.abs(angDiff(a)) < gapHalf) continue; // leave the gateway open
    at(a, R, DecorKind.PALISADE);
  }
}

// ── WOODS: Greenwood (river arms, heartwood plateau, thicket walls) ─────────

function genWoods(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const forest = fractalNoise(rng, 13, 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = forest(x, y) > 0.52 ? TileKind.FOREST_FLOOR : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.FOREST_FLOOR);

  // Plateaus: quantized hills + the raised heartwood plateau + boss plateau.
  const arena = arenaAnchor(ctx);
  quantizeElevation(ctx, fractalNoise(rng, 24, 9), [0.68], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 40);
  const heart = { x: w / 2 - 2 + rng.int(5), y: Math.floor(h * 0.4) + rng.int(5) };
  stampSealedPlateau(ctx, heart.x, heart.y, 9 + rng.next() * 2, 2);
  stampSealedPlateau(ctx, arena.x, arena.y, 7.5, 2);

  // River arms split the map; fords are the only natural crossings.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.55], band: [0.4, 0.55],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.42], band: [0.62, 0.72],
  });

  // Small lake somewhere mid-map.
  paintBlob(ctx, 24 + rng.int(24), 22 + rng.int(20), 4.5 + rng.next() * 2, TileKind.WATER, false);

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 5, [{ x: arena.x, y: arena.y, r: 12 }], TileKind.DIRT);
  carveRampNear(ctx, pairs, heart.x, heart.y, 10, TileKind.DIRT);

  const frame = wildFrame(ctx, TileKind.GRASS, TileKind.GRASS, 5);
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.TREE, 25, frame.clear, regions);
  distributeNodes(ctx, NodeKind.STONE_ROCK, 10, frame.clear, regions);
  // Tree-wall thickets double as soft barriers, then dense biased scatter.
  thicketWalls(ctx, 6, frame.clear);
  scatterDecor(ctx, WOODS_DECOR, 270, frame.clear, {
    accept: (x, y) => forest(x, y) > 0.45 || ctx.rng.next() < 0.25,
  });
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.DIRT);
}

// ── SNOW: Frostpeak (ridge plateaus, icefall cliffs, crevasse lines) ────────

function genSnow(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const ground = fractalNoise(rng, 12, 5);
  const ice = fractalNoise(rng, 11, 6);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const iv = ice(x, y);
      if (iv > 0.82) {
        ctx.tiles[i] = TileKind.WATER; // melt holes in the ice sheets
        ctx.walk[i] = 0;
      } else if (iv > 0.66) {
        ctx.tiles[i] = TileKind.ICE; // walkable frozen lake
      } else {
        ctx.tiles[i] = ground(x, y) > 0.6 ? TileKind.SNOW_DARK : TileKind.SNOW;
      }
    }
  }
  markBorder(ctx, TileKind.SNOW_DARK);

  // Ridge plateaus + an icefall ridge wall + the boss glacier shelf.
  const arena = arenaAnchor(ctx);
  quantizeElevation(ctx, fractalNoise(rng, 24, 9), [0.66], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 40);
  carveRidgeBarrier(ctx, false, 2, [0.65], [0.3, 0.48]);
  carveRidgeBarrier(ctx, true, 2, [0.5], [0.55, 0.7]);
  stampSealedPlateau(ctx, arena.x, arena.y, 8, 2);

  // Crevasse lines: open water cracks in the ice, bridged by ice spans.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.WATER, width: 2, gapTile: TileKind.ICE,
    gaps: [0.72], band: [0.38, 0.52],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.WATER, width: 2, gapTile: TileKind.ICE,
    gaps: [0.3], band: [0.52, 0.68],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.WATER, width: 2, gapTile: TileKind.ICE,
    gaps: [0.65], band: [0.25, 0.35],
  });

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 5, [{ x: arena.x, y: arena.y, r: 12 }], TileKind.ICE);

  const frame = wildFrame(ctx, TileKind.SNOW, TileKind.STONE_GROUND, 5.5); // far-corner plateau
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.IRON_VEIN, 18, frame.clear, regions);
  distributeNodes(ctx, NodeKind.CRYSTAL_SPIRE, 10, frame.clear, regions);
  scatterDecor(ctx, SNOW_DECOR, 250, frame.clear);
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.ICE);
}

// ── DESERT: Sunscorch (rolling dunes, ruined mesas of an older dynasty) ──────

function genDesert(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const dune = makeNoise(rng, 26, 9); // stretched → banded dunes
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const band = (dune(x, y) * 5) % 1;
      ctx.tiles[y * w + x] = band < 0.35 ? TileKind.SAND_DARK : TileKind.SAND;
    }
  }
  markBorder(ctx, TileKind.SAND_DARK);

  // Dune relief as broad ROUNDED rises (noise → level-2 masses, smoothed and
  // despeckled), the same readable, navigable-around shapes the other biomes
  // use — NOT the old three snaking ridge-walls that made the basin an
  // impassable maze. You weave between rises or take a carved ramp over them.
  quantizeElevation(ctx, fractalNoise(rng, 22, 9), [0.62], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 40);

  // Ruined mesas of the dead dynasty: stone-floor islands raised to level 2 with
  // a clean apron, each reachable by a ramp. Cluster 0 is the far-NE boss ruin.
  const ruinCenters: Pt[] = [{ x: w - 14 + rng.int(5), y: 10 + rng.int(5) }];
  for (let c = 1; c < 4; c++) {
    let center: Pt = { x: 8 + rng.int(w - 16), y: 8 + rng.int(h - 16) };
    for (let attempt = 0; attempt < 40; attempt++) {
      let ok = Math.hypot(center.x - 7.5, center.y - (h - 7.5)) >= 16;
      for (const rc of ruinCenters) {
        if (Math.hypot(center.x - rc.x, center.y - rc.y) < 18) ok = false;
      }
      if (ok) break;
      center = { x: 8 + rng.int(w - 16), y: 8 + rng.int(h - 16) };
    }
    ruinCenters.push(center);
  }
  for (let c = 0; c < ruinCenters.length; c++) {
    const rc = ruinCenters[c];
    paintBlob(ctx, rc.x, rc.y, 4.5 + rng.next() * 1.5, TileKind.STONE_GROUND, true);
    stampSealedPlateau(ctx, rc.x, rc.y, c === 0 ? 6.5 : 5.5, 2);
  }

  const c0 = ruinCenters[0];
  const arenaPos = { x: c0.x + 0.5, y: c0.y + 0.5 };

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 5, [{ x: arenaPos.x, y: arenaPos.y, r: 10 }], TileKind.STONE_GROUND);
  // Every outlying mesa gets one deliberate ramp onto its top.
  for (let c = 1; c < ruinCenters.length; c++) {
    carveRampNear(ctx, pairs, ruinCenters[c].x, ruinCenters[c].y, 5.5, TileKind.STONE_GROUND);
  }

  const frame = wildFrame(ctx, TileKind.SAND, TileKind.STONE_GROUND, 4, arenaPos);
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.SULFUR_VENT, 16, frame.clear, regions);
  distributeNodes(ctx, NodeKind.GOLD_DEPOSIT, 10, frame.clear, regions);

  // Clustered ruins decor: pillars + walls around each cluster center; the
  // boss cluster gets its ring outside the cleared arena.
  for (let c = 0; c < ruinCenters.length; c++) {
    const rc = ruinCenters[c];
    const rMin = c === 0 ? 4.5 : 1;
    const rMax = c === 0 ? 6.5 : 5;
    scatterDecor(ctx, [DecorKind.RUIN_PILLAR], 5, frame.clear, {
      near: { x: rc.x, y: rc.y, rMin, rMax },
    });
    scatterDecor(ctx, [DecorKind.RUIN_WALL], 4, frame.clear, {
      near: { x: rc.x, y: rc.y, rMin, rMax },
    });
  }
  scatterDecor(ctx, DESERT_DECOR, 184, frame.clear);
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.STONE_GROUND);
}

// ── LAVA: Cinderdeep (wide lava channels, basalt terraces, drake roost) ─────

function genLava(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const ground = fractalNoise(rng, 12, 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = ground(x, y);
      ctx.tiles[y * w + x] =
        v > 0.74 ? TileKind.SCORCHED : v > 0.5 ? TileKind.BASALT : TileKind.ASH;
    }
  }
  markBorder(ctx, TileKind.LAVA); // lava moat

  // Basalt terraces + the drake's scorched roost plateau.
  const arena = arenaAnchor(ctx);
  quantizeElevation(ctx, fractalNoise(rng, 23, 9), [0.67], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 40);
  stampSealedPlateau(ctx, arena.x, arena.y, 7.5, 2);

  // Two wide lava channels (real barriers) crossed only at basalt bridges.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.6], band: [0.38, 0.58],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.35], band: [0.42, 0.62],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.6], band: [0.22, 0.32],
  });

  // Scattered lava pools away from the spawn corner and the roost.
  for (let p = 0; p < 4; p++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = 6 + rng.int(w - 12);
      const cy = 6 + rng.int(h - 12);
      if (Math.hypot(cx - 7.5, cy - (h - 7.5)) < 16) continue;
      if (Math.hypot(cx - arena.x, cy - arena.y) < 12) continue;
      paintBlob(ctx, cx, cy, 2 + rng.next() * 1.5, TileKind.LAVA, false);
      break;
    }
  }

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 5, [{ x: arena.x, y: arena.y, r: 12 }], TileKind.BASALT);

  const frame = wildFrame(ctx, TileKind.ASH, TileKind.SCORCHED, 5);

  // Obsidian ring around the arena, with a gap facing the SW approach.
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    if (k === 3) continue; // 135° — gap toward the spawn corner
    const tx = Math.round(frame.bossArena.x + Math.cos(a) * 5);
    const ty = Math.round(frame.bossArena.y + Math.sin(a) * 5);
    if (tx < 2 || ty < 2 || tx >= w - 2 || ty >= h - 2) continue;
    if (ctx.walk[ty * w + tx] !== 1) continue;
    addDecor(ctx, DecorKind.LAVA_ROCK, tx, ty);
  }

  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.OBSIDIAN_SHARD, 20, frame.clear, regions);
  scatterDecor(ctx, LAVA_DECOR, 200, frame.clear);
  return finishWild(ctx, frame, mixKinds(ctx.def, 6), TileKind.BASALT);
}

// ── MIRE: Mistmoor (drowned woods — broad meres, winding causeways) ─────────

function genMire(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const forest = fractalNoise(rng, 14, 6);
  // Boggy ground: dark forest-floor muck in the thick, grass on the drier rises.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = forest(x, y) > 0.46 ? TileKind.FOREST_FLOOR : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.WATER); // the march drowns at its edges

  // The bog is dead flat — WATER, not cliffs, channels you here. No root-mound:
  // the Mire Warden holds a stake-walled bandit war-camp on solid ground in the
  // far corner (placeWarCamp), so his arena is a clearing you fight INTO, not a
  // plateau you climb. Everything else is lowland threaded by causeways.
  const arena = arenaAnchor(ctx);

  // Black meres: broad lakes scattered clear of the spawn corner and the camp.
  for (let p = 0; p < 7; p++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = 8 + rng.int(w - 16);
      const cy = 8 + rng.int(h - 16);
      if (Math.hypot(cx - 7.5, cy - (h - 7.5)) < 14) continue;
      if (Math.hypot(cx - arena.x, cy - arena.y) < 11) continue;
      paintBlob(ctx, cx, cy, 4 + rng.next() * 3.5, TileKind.WATER, false);
      break;
    }
  }
  // Meandering channels link the meres — winding water leaving narrow land
  // causeways as the routes. Several fords keep the maze navigable.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.32, 0.7], band: [0.34, 0.6],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.4, 0.78], band: [0.4, 0.66],
  });

  const frame = wildFrame(ctx, TileKind.GRASS, TileKind.DIRT, 5);
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.TREE, 22, frame.clear, regions);
  distributeNodes(ctx, NodeKind.STONE_ROCK, 10, frame.clear, regions);
  scatterDecor(ctx, MIRE_DECOR, 210, frame.clear, {
    accept: (x, y) => forest(x, y) > 0.4 || ctx.rng.next() < 0.3,
  });
  placeWarCamp(ctx, frame); // stake-walled bandit camp ringing the boss clearing
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.DIRT);
}

// ── SUMMIT: Stormcrown (stacked basalt mesas split by deep lava chasms) ─────

function genSummit(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const ground = fractalNoise(rng, 13, 6);
  // Black basalt, ash hollows, wind-bared dark snow on the high shoulders.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = ground(x, y);
      ctx.tiles[y * w + x] =
        v > 0.7 ? TileKind.SNOW_DARK : v > 0.46 ? TileKind.BASALT : TileKind.ASH;
    }
  }
  markBorder(ctx, TileKind.LAVA); // the mountain falls away into fire

  // Bold stacked mesas — strong level-0/level-2 contrast smoothed into broad
  // shelves. The Storm Titan crowns the high central shelf.
  const arena = { x: w / 2 - 1 + rng.int(3), y: 12 + rng.int(4) };
  quantizeElevation(ctx, fractalNoise(rng, 22, 9), [0.5], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 36);
  stampSealedPlateau(ctx, arena.x, arena.y, 7, 2);

  // Deep lava chasms cleave the summit into shelves; cross only at the narrow
  // basalt bridges spanning the gaps.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.45], band: [0.3, 0.5],
  });
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.6], band: [0.6, 0.78],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.LAVA, width: 3, gapTile: TileKind.BASALT,
    gaps: [0.5], band: [0.4, 0.6],
  });

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 7, [{ x: arena.x, y: arena.y, r: 11 }], TileKind.BASALT);
  carveRampNear(ctx, pairs, arena.x, arena.y, 8, TileKind.BASALT);

  const frame = wildFrame(ctx, TileKind.BASALT, TileKind.SCORCHED, 5.5, arena);
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.OBSIDIAN_SHARD, 20, frame.clear, regions);
  distributeNodes(ctx, NodeKind.SULFUR_VENT, 8, frame.clear, regions);
  scatterDecor(ctx, SUMMIT_DECOR, 180, frame.clear);
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.BASALT);
}

// ── CASTLE: Greycairn Keep (curtain walls, gated rooms, throne-hall boss) ───

function genCastle(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  // Grassy approach with packed-earth patches.
  const field = fractalNoise(rng, 12, 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = field(x, y) > 0.58 ? TileKind.GRASS_DARK : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.GRASS_DARK);

  // A CENTRED fortress (not shoved into a corner): a tight rectangular curtain
  // near the map middle, ringed by a water moat crossed only at the south
  // gatehouse, with a short dressed approach from the SW spawn. Inside, internal
  // walls split the keep into a south→north run of gated chambers ending in the
  // sealed throne hall.
  const wx0 = 15, wy0 = 14, wx1 = 56, wy1 = 53;
  const gateX = wx0 + 7; // south gatehouse column, set toward the SW approach

  // Cobble the whole interior first (the great hall is re-floored in flagstone).
  for (let y = wy0 + 1; y < wy1; y++) {
    for (let x = wx0 + 1; x < wx1; x++) {
      const i = y * w + x;
      ctx.tiles[i] = TileKind.COBBLE;
      ctx.walk[i] = 1;
      ctx.elev[i] = 0;
    }
  }

  // Masonry (solid, noCarve) + doorway (a 3-wide walkable gap in a wall).
  const place = (x: number, y: number, kind: DecorKindValue): void => {
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return;
    const i = y * w + x;
    ctx.tiles[i] = TileKind.STONE_GROUND;
    ctx.elev[i] = 0;
    addDecor(ctx, kind, x, y); // CASTLE_WALL/TOWER ∈ DECOR_BLOCKS → walk 0
    ctx.noCarve[i] = 1;
  };
  const door = (x: number, y: number): void => {
    if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return;
    const i = y * w + x;
    ctx.tiles[i] = TileKind.COBBLE;
    ctx.walk[i] = 1;
    ctx.elev[i] = 0;
    ctx.noCarve[i] = 0;
    removeBlockingDecorAt(ctx, x, y);
  };
  /** Internal wall run with a 3-wide doorway centred on doorAt. */
  const wallH = (y: number, x0: number, x1: number, doorAt: number): void => {
    for (let x = x0; x <= x1; x++) {
      if (Math.abs(x - doorAt) <= 1) door(x, y);
      else place(x, y, DecorKind.CASTLE_WALL);
    }
  };
  const wallV = (x: number, y0: number, y1: number, doorAt: number): void => {
    for (let y = y0; y <= y1; y++) {
      if (Math.abs(y - doorAt) <= 1) door(x, y);
      else place(x, y, DecorKind.CASTLE_WALL);
    }
  };

  // Curtain wall + four corner towers + a SINGLE-tile south gatehouse. A 1-wide
  // opening matters: the gatehouse model's jambs overlap the immediately-adjacent
  // wall tiles, so the arch reads as built INTO the curtain (a wider gap would
  // leave the walls too far off, floating the arch and sprouting end-turrets).
  for (let x = wx0; x <= wx1; x++) {
    place(x, wy0, DecorKind.CASTLE_WALL);
    if (x !== gateX) place(x, wy1, DecorKind.CASTLE_WALL);
  }
  for (let y = wy0 + 1; y < wy1; y++) {
    place(wx0, y, DecorKind.CASTLE_WALL);
    place(wx1, y, DecorKind.CASTLE_WALL);
  }
  for (const [tx, ty] of [[wx0, wy0], [wx1, wy0], [wx0, wy1], [wx1, wy1]] as const) {
    place(tx, ty, DecorKind.CASTLE_TOWER);
  }
  door(gateX, wy1); // single-tile gate passage
  addDecor(ctx, DecorKind.GATEHOUSE, gateX, wy1); // arch + battlemented walk, jambs into the curtain
  addDecor(ctx, DecorKind.PORTCULLIS, gateX, wy1); // raised iron grille in the arch

  // ── Moat: a 2-wide water ring hugging the curtain (the gate the one crossing),
  // an earthen rampart berm framing it. Water + berm are noCarve so the
  // connectivity carve can only enter through the gate drawbridge.
  const mInner = 1;
  const mOuter = 2;
  for (let y = wy0 - mOuter - 1; y <= wy1 + mOuter + 1; y++) {
    for (let x = wx0 - mOuter - 1; x <= wx1 + mOuter + 1; x++) {
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      const d = Math.max(wx0 - x, x - wx1, wy0 - y, y - wy1, 0); // L∞ dist outside the rect
      const i = y * w + x;
      const onCrossing = x === gateX && y > wy1; // single-column south gate crossing
      if (d >= mInner && d <= mOuter) {
        if (onCrossing) {
          ctx.tiles[i] = TileKind.COBBLE; // walkable drawbridge deck over the moat
          ctx.walk[i] = 1;
          ctx.elev[i] = 0;
          ctx.noCarve[i] = 1;
          addDecor(ctx, DecorKind.DRAWBRIDGE, x, y);
        } else {
          ctx.tiles[i] = TileKind.WATER;
          ctx.walk[i] = 0;
          ctx.elev[i] = 0;
          ctx.noCarve[i] = 1;
        }
      } else if (d === mOuter + 1 && ctx.tiles[i] !== TileKind.WATER) {
        ctx.tiles[i] = onCrossing ? TileKind.COBBLE : TileKind.DIRT; // rampart berm / road
      }
    }
  }

  // ── Gate plaza: a short cobbled apron south of the drawbridge — the dressed
  // approach the SW spawn road feeds into (makeTraversable links spawn→plaza).
  const plazaY0 = wy1 + 3;
  const plazaY1 = wy1 + 6;
  for (let y = plazaY0; y <= plazaY1; y++) {
    for (let x = gateX - 3; x <= gateX + 3; x++) {
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      const i = y * w + x;
      if (ctx.tiles[i] === TileKind.WATER) continue;
      ctx.tiles[i] = TileKind.COBBLE;
      ctx.walk[i] = 1;
      ctx.elev[i] = 0;
    }
  }

  // ── Internal rooms (south→north progression of gated chambers) ──
  //   Outer bailey (entry) → inner ward (hub w/ armory + barracks) → great hall.
  const yWardS = wy1 - 13; // wall between outer bailey and inner ward
  const yWardN = wy0 + 15; // wall between inner ward and great hall
  const xWardW = wx0 + 13; // armory | inner ward
  const xWardE = wx1 - 13; // inner ward | barracks
  wallH(yWardS, wx0 + 1, wx1 - 1, wx1 - 18); // door toward the east
  wallH(yWardN, wx0 + 1, wx1 - 1, wx0 + 19); // door toward the centre
  wallV(xWardW, yWardN + 1, yWardS - 1, wy0 + 23); // armory door
  wallV(xWardE, yWardN + 1, yWardS - 1, wy0 + 23); // barracks door

  // The great hall (north room) is re-floored in dressed flagstone — the
  // throne room. Walled on three sides by the curtain and sealed to the south by
  // wallN's single doorway: a room, not a circular pit.
  for (let y = wy0 + 1; y < yWardN; y++) {
    for (let x = wx0 + 1; x < wx1; x++) {
      const i = y * w + x;
      if (ctx.walk[i] === 1) ctx.tiles[i] = TileKind.FLAGSTONE;
    }
  }
  const boss = { x: Math.round((wx0 + wx1) / 2) + 0.5, y: wy0 + 7.5 }; // throne, hall centre

  // ── Dressing ── well + training quintain in the ward, an honour-guard of
  // stone knights + a shrine-altar flanking the throne, heraldry + braziers, and
  // side-room loot.
  const dec = (kind: DecorKindValue, x: number, y: number): void => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix > wx0 && ix < wx1 && iy > wy0 && iy < wy1 && ctx.walk[iy * w + ix] === 1) addDecor(ctx, kind, ix, iy);
  };
  dec(DecorKind.WELL, (wx0 + wx1) / 2, (yWardN + yWardS) / 2); // ward-centre well
  dec(DecorKind.QUINTAIN, wx0 + 4, wy1 - 4); // training corner in the bailey
  dec(DecorKind.SHRINE, boss.x, wy0 + 2); // altar behind the throne
  for (const [sx, sy] of [[boss.x - 6, yWardN - 3], [boss.x + 6, yWardN - 3]] as const) dec(DecorKind.KNIGHT_STATUE, sx, sy);
  for (const [bx, by] of [[boss.x - 4, wy0 + 2], [boss.x + 4, wy0 + 2], [gateX - 3, wy1 - 3], [gateX + 3, wy1 - 3]] as const) {
    dec(DecorKind.BRAZIER, bx, by);
  }
  for (const [bx, by] of [[boss.x - 2, wy0 + 1], [boss.x + 2, wy0 + 1], [wx0 + 19 - 2, yWardN + 1], [wx0 + 19 + 2, yWardN + 1]] as const) {
    dec(DecorKind.CASTLE_BANNER, bx, by);
  }
  dec(DecorKind.CHEST, wx0 + 6, (yWardN + yWardS) / 2); // armory loot
  dec(DecorKind.CHEST, wx1 - 6, (yWardN + yWardS) / 2); // barracks loot
  for (const [bx, by] of [[wx1 - 4, yWardN + 3], [wx1 - 7, yWardN + 4]] as const) dec(DecorKind.BARREL, bx, by);

  // Approach dressing (outside the keep): stone-knight gate guardians, a
  // wayshrine and braziers + heraldry lining the plaza so the road never reads
  // as empty grass.
  const outProp = (kind: DecorKindValue, x: number, y: number): void => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 2 || iy < 2 || ix >= w - 2 || iy >= h - 2) return;
    const i = iy * w + ix;
    if (ctx.walk[i] === 1 && ctx.tiles[i] !== TileKind.WATER) addDecor(ctx, kind, ix, iy);
  };
  outProp(DecorKind.KNIGHT_STATUE, gateX - 3, plazaY0 + 1);
  outProp(DecorKind.KNIGHT_STATUE, gateX + 3, plazaY0 + 1);
  outProp(DecorKind.BRAZIER, gateX - 3, plazaY1);
  outProp(DecorKind.BRAZIER, gateX + 3, plazaY1);
  outProp(DecorKind.SHRINE, gateX + 5, plazaY1 + 1);
  outProp(DecorKind.CASTLE_BANNER, gateX - 2, plazaY0);
  outProp(DecorKind.CASTLE_BANNER, gateX + 2, plazaY0);

  // Spawn SW field, waystone, boss = the flat flagstone throne hall.
  const frame = wildFrame(ctx, TileKind.GRASS, TileKind.FLAGSTONE, 3, boss);
  frame.clear.push({ x: gateX + 0.5, y: wy1 + 4, r: 5 }); // keep the gate road open
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.STONE_ROCK, 14, frame.clear, regions);
  distributeNodes(ctx, NodeKind.IRON_VEIN, 8, frame.clear, regions);
  scatterDecor(ctx, CASTLE_DECOR, 42, frame.clear);
  return finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.COBBLE);
}

// ── Entry point ─────────────────────────────────────────────────────────────

// ── JUNGLE: Mawgrove (canopy maze, jade rivers, ziggurat temple, spore clouds) ─
function genJungle(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  // Dense canopy noise (like the mire): lush JUNGLE_FLOOR muck in the thick,
  // grassy light-gaps on the rises.
  const canopy = fractalNoise(rng, 14, 6);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = canopy(x, y) > 0.48 ? TileKind.JUNGLE_FLOOR : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.JUNGLE_FLOOR); // impassable wall of jungle at the edges

  // Plateaus: rolling quantized ground + a central overgrown ZIGGURAT temple and
  // the boss court, both raised level-2 with carved ramps the only way up.
  const arena = arenaAnchor(ctx);
  quantizeElevation(ctx, fractalNoise(rng, 24, 9), [0.68], [0, 2]);
  majoritySmooth(ctx, 2);
  removeSmallPlateaus(ctx, 40);
  const temple = { x: w / 2 - 2 + rng.int(5), y: Math.floor(h * 0.4) + rng.int(5) };
  stampSealedPlateau(ctx, temple.x, temple.y, 8 + rng.next() * 2, 2);
  stampSealedPlateau(ctx, arena.x, arena.y, 7.5, 2);

  // Jade rivers split the canopy; fords are the only natural crossings.
  carveBarrier(ctx, {
    vertical: true, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.55], band: [0.4, 0.55],
  });
  carveBarrier(ctx, {
    vertical: false, tile: TileKind.WATER, width: 2, gapTile: TileKind.DIRT,
    gaps: [0.38, 0.74], band: [0.6, 0.72],
  });
  // A couple of still pools off the spawn corner and the arena.
  for (let p = 0; p < 2; p++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = 12 + rng.int(w - 24);
      const cy = 12 + rng.int(h - 24);
      if (Math.hypot(cx - 7.5, cy - (h - 7.5)) < 14) continue;
      if (Math.hypot(cx - arena.x, cy - arena.y) < 11) continue;
      paintBlob(ctx, cx, cy, 4 + rng.next() * 2, TileKind.WATER, false);
      break;
    }
  }

  const pairs = cliffPass(ctx);
  carveRamps(ctx, pairs, 5, [{ x: arena.x, y: arena.y, r: 12 }], TileKind.DIRT);
  carveRampNear(ctx, pairs, temple.x, temple.y, 10, TileKind.DIRT);

  // Wider spawn-safe radius (18 vs the default 12): the panthers are fast +
  // relentless, so they need a real run-up before they reach a fresh arrival.
  const frame = wildFrame(ctx, TileKind.GRASS, TileKind.GRASS, 5, arena, 18);
  const regions = labelRegions(ctx);
  distributeNodes(ctx, NodeKind.TREE, 22, frame.clear, regions);
  distributeNodes(ctx, NodeKind.STONE_ROCK, 10, frame.clear, regions);
  // Kapok-and-vine thicket walls carve the ambush maze, then dense canopy scatter.
  thicketWalls(ctx, 6, frame.clear, JUNGLE_THICKET_KINDS);
  scatterDecor(ctx, JUNGLE_DECOR, 300, frame.clear, {
    accept: (x, y) => canopy(x, y) > 0.44 || ctx.rng.next() < 0.25,
  });

  // Poison-spore miasma: a few standing hazard zones in the hollows, away from
  // the spawn corner and the boss court, each anchored by a toadstool bloom.
  const hazardZones: { x: number; y: number; radius: number }[] = [];
  for (let p = 0; p < 4; p++) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const cx = 10 + rng.int(w - 20);
      const cy = 10 + rng.int(h - 20);
      if (Math.hypot(cx - 7.5, cy - (h - 7.5)) < 16) continue; // spawn corner
      if (Math.hypot(cx - arena.x, cy - arena.y) < 13) continue; // boss court
      if (ctx.walk[cy * w + cx] !== 1) continue; // standable center
      hazardZones.push({ x: cx + 0.5, y: cy + 0.5, radius: 2.6 });
      addDecor(ctx, DecorKind.FUNGAL_BLOOM, cx, cy); // visual anchor
      break;
    }
  }

  const map = finishWild(ctx, frame, mixKinds(ctx.def, 5), TileKind.DIRT);
  map.hazardZones = hazardZones;
  placeMonkeyTroops(ctx, map);
  return map;
}

/**
 * Korrgax's troop holds several of the Mawgrove camps. The FIRST camp (the
 * spawn-side gate) stays the signature panther ambush; a deterministic subset of
 * the later camps is converted into bigger MAWKIN monkey swarms (more bodies,
 * wider zone) — weak alone, a nuisance in numbers. Deterministic via ctx.rng.
 */
function placeMonkeyTroops(ctx: Ctx, map: MapData): void {
  const zones = map.spawners;
  if (zones.length === 0) return;
  zones[0].enemyKind = EnemyKindId.STALKER_PANTHER; // first camp = panthers, always
  for (let i = 2; i < zones.length; i += 2) {
    const z = zones[i];
    z.enemyKind = EnemyKindId.MAWKIN_HOWLER;
    z.maxAlive = 5 + ctx.rng.int(3); // 5–7 monkeys per troop — they swarm
    z.radius = Math.max(z.radius, 4.5);
  }
}

export function generateMap(mapId: MapIdValue, seed: number): MapData {
  const def = MAP_TABLE[mapId];
  const rng = new Rng(seed * 31 + mapId * 7 + 1);
  const ctx = createCtx(def, rng);
  switch (def.biome) {
    case 'meadow':
      return genBase(ctx);
    case 'forest':
      return genWoods(ctx);
    case 'snow':
      return genSnow(ctx);
    case 'desert':
      return genDesert(ctx);
    case 'volcanic':
      return genLava(ctx);
    case 'swamp':
      return genMire(ctx);
    case 'summit':
      return genSummit(ctx);
    case 'castle':
      return genCastle(ctx);
    case 'jungle':
      return genJungle(ctx);
  }
}
