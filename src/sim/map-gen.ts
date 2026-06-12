/**
 * Deterministic map generation: (mapId, seed) → MapData for the 5 maps.
 * Owned by the `sim-mapgen` agent. Contract: docs/CONTRACTS.md §mapgen.
 *
 * Pure sim: every random draw goes through one Rng seeded from (seed, mapId)
 * and the generation order is fixed, so the same inputs always yield a
 * deep-equal MapData. Pipeline per biome:
 *   terrain noise → 2-tile border ring → biome features (river / lake / ice /
 *   ruins / lava channels) → boss-arena clearing → waystone+spawn clearing →
 *   resource nodes → spawner zones → decoration scatter (solid props block
 *   walkability) → connectivity carve (flood-fill from spawn; carve paths to
 *   waystone / boss arena / nodes / spawners) → (BASE only) buildable mask.
 */

import { secondsToTicks } from '../config';
import {
  DecorKind,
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
import { DECOR_BLOCKS, MAP_TABLE } from './defs/map-defs';

export { DECOR_BLOCKS };

// ── Tuning tables ───────────────────────────────────────────────────────────

const NODE_MAX_HP: Record<NodeKindValue, number> = {
  [NodeKind.TREE]: 3,
  [NodeKind.STONE_ROCK]: 4,
  [NodeKind.IRON_VEIN]: 4,
  [NodeKind.CRYSTAL_SPIRE]: 4,
  [NodeKind.SULFUR_VENT]: 4,
  [NodeKind.GOLD_DEPOSIT]: 5,
  [NodeKind.OBSIDIAN_SHARD]: 5,
  [NodeKind.SCRAP_DEBRIS]: 3,
};

/** Small ground scatter that may sit closer together than solid props. */
const DENSE_DECOR: Set<number> = new Set([
  DecorKind.FLOWERS,
  DecorKind.MUSHROOM,
  DecorKind.BONES,
]);

const SOLID_SPACING = 1.5;
const DENSE_SPACING = 0.8;

// Weighted kind pools (repetition = weight).
const BASE_DECOR: readonly DecorKindValue[] = [
  DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK,
  DecorKind.BIRCH, DecorKind.BIRCH, DecorKind.BIRCH,
  DecorKind.BUSH, DecorKind.BUSH, DecorKind.BUSH,
  DecorKind.FLOWERS, DecorKind.FLOWERS, DecorKind.FLOWERS, DecorKind.FLOWERS,
  DecorKind.MUSHROOM, DecorKind.MUSHROOM,
  DecorKind.FENCE, DecorKind.BANNER, DecorKind.CAMPFIRE,
];
const WOODS_DECOR: readonly DecorKindValue[] = [
  DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK, DecorKind.OAK,
  DecorKind.BIRCH, DecorKind.BIRCH, DecorKind.BIRCH,
  DecorKind.DEAD_TREE, DecorKind.STUMP, DecorKind.LOG,
  DecorKind.BUSH, DecorKind.BUSH, DecorKind.BUSH,
  DecorKind.MUSHROOM, DecorKind.MUSHROOM,
];
const SNOW_DECOR: readonly DecorKindValue[] = [
  DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY,
  DecorKind.PINE_SNOWY, DecorKind.PINE_SNOWY,
  DecorKind.ICE_SPIKE, DecorKind.ICE_SPIKE,
  DecorKind.SNOWDRIFT, DecorKind.SNOWDRIFT, DecorKind.SNOWDRIFT,
  DecorKind.FROZEN_LOG,
  DecorKind.ROCK_SMALL, DecorKind.ROCK_SMALL,
  DecorKind.ROCK_LARGE,
];
const DESERT_DECOR: readonly DecorKindValue[] = [
  DecorKind.CACTUS, DecorKind.CACTUS, DecorKind.CACTUS, DecorKind.CACTUS,
  DecorKind.CACTUS_TALL, DecorKind.CACTUS_TALL,
  DecorKind.PALM, DecorKind.PALM,
  DecorKind.BONES, DecorKind.BONES, DecorKind.BONES,
];
const LAVA_DECOR: readonly DecorKindValue[] = [
  DecorKind.LAVA_ROCK, DecorKind.LAVA_ROCK, DecorKind.LAVA_ROCK,
  DecorKind.VOLCANIC_VENT, DecorKind.VOLCANIC_VENT,
  DecorKind.CHARRED_TREE, DecorKind.CHARRED_TREE,
  DecorKind.CRATER, DecorKind.CRATER,
];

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

/** Force a walkable disc of ground tile (spawn/waystone/boss clearings). */
function clearCircle(ctx: Ctx, cx: number, cy: number, r: number, tile: TileKindValue): void {
  const { w, h } = ctx;
  for (let y = Math.max(2, Math.floor(cy - r)); y <= Math.min(h - 3, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(2, Math.floor(cx - r)); x <= Math.min(w - 3, Math.ceil(cx + r)); x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = y * w + x;
      if (ctx.noCarve[i]) continue;
      ctx.tiles[i] = tile;
      ctx.walk[i] = 1;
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
      if (canPlaceAt(ctx, t, clear, SOLID_SPACING)) spot = t;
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

/** [a,a,b,b,c] for 5 zones, [a,a,b,b,c,c] for 6 — mix per MAP_TABLE.enemies. */
function mixKinds(def: MapDef, count: number): EnemyKindIdValue[] {
  const [a, b, c] = def.enemies;
  return [a, a, b, b, c, c].slice(0, count);
}

function placeSpawners(ctx: Ctx, kinds: readonly EnemyKindIdValue[], clear: readonly Circle[]): SpawnerZone[] {
  const zones: SpawnerZone[] = [];
  for (const kind of kinds) {
    let spot: Pt | null = null;
    for (const minDist of [16, 11, 7]) {
      for (let attempt = 0; attempt < 80 && !spot; attempt++) {
        const t = candidate(ctx, {});
        if (!canPlaceAt(ctx, t, clear, 1.0)) continue;
        let spread = true;
        for (const z of zones) {
          const dx = z.x - (t.x + 0.5);
          const dy = z.y - (t.y + 0.5);
          if (dx * dx + dy * dy < minDist * minDist) {
            spread = false;
            break;
          }
        }
        if (spread) spot = t;
      }
      if (spot) break;
    }
    if (!spot) spot = fallbackTile(ctx, clear, 1.0);
    if (!spot) continue;
    zones.push({
      x: spot.x + 0.5,
      y: spot.y + 0.5,
      radius: 4 + ctx.rng.next() * 2,
      enemyKind: kind,
      maxAlive: 3 + ctx.rng.int(3),
      respawnTicks: secondsToTicks(8 + ctx.rng.next() * 7),
      cooldown: 0,
      alive: [],
    });
  }
  return zones;
}

/** Wild-map loot containers: 6 crates + 4–6 chests, one chest by the arena. */
function placeContainers(ctx: Ctx, clear: readonly Circle[], bossArena: Pt): void {
  let bossChest = false;
  for (let attempt = 0; attempt < 60 && !bossChest; attempt++) {
    const t = candidate(ctx, { near: { x: bossArena.x, y: bossArena.y, rMin: 2, rMax: 4 } });
    if (!canPlaceAt(ctx, t, clear, SOLID_SPACING)) continue;
    addDecor(ctx, DecorKind.CHEST, t.x, t.y);
    bossChest = true;
  }
  if (!bossChest) {
    const t = fallbackTile(ctx, clear, 1.0);
    if (t) addDecor(ctx, DecorKind.CHEST, t.x, t.y);
  }
  placeDecorExact(ctx, DecorKind.CHEST, 3 + ctx.rng.int(3), clear);
  placeDecorExact(ctx, DecorKind.CRATE, 6, clear);
}

// ── Connectivity ────────────────────────────────────────────────────────────

function floodFrom(ctx: Ctx, sx: number, sy: number): Uint8Array {
  const { w, h, walk } = ctx;
  const reached = new Uint8Array(w * h);
  const start = Math.floor(sy) * w + Math.floor(sx);
  if (walk[start] !== 1) return reached;
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  reached[start] = 1;
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0 && walk[i - 1] === 1 && !reached[i - 1]) { reached[i - 1] = 1; queue[tail++] = i - 1; }
    if (x < w - 1 && walk[i + 1] === 1 && !reached[i + 1]) { reached[i + 1] = 1; queue[tail++] = i + 1; }
    if (y > 0 && walk[i - w] === 1 && !reached[i - w]) { reached[i - w] = 1; queue[tail++] = i - w; }
    if (y < h - 1 && walk[i + w] === 1 && !reached[i + w]) { reached[i + w] = 1; queue[tail++] = i + w; }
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
  let cur: number = meet;
  while (cur !== -1) {
    if (walk[cur] !== 1) {
      walk[cur] = 1;
      ctx.tiles[cur] = carveTile;
      removeBlockingDecorAt(ctx, cur % w, (cur / w) | 0);
    }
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

// ── BASE: Crash Site (48×48 meadow, river, the wrecked Prométheus) ──────────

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
  for (let y = 0; y < h; y++) {
    const bank = w - 7 + Math.round(riverNoise(0, y) * 3);
    for (let x = bank; x < w; x++) {
      const i = y * w + x;
      ctx.tiles[i] = TileKind.WATER;
      ctx.walk[i] = 0;
      ctx.noCarve[i] = 1;
    }
    const bi = y * w + bank - 1;
    if (ctx.walk[bi] === 1) ctx.tiles[bi] = TileKind.DIRT;
  }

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

  // Debris field + impact craters around the wreck, then meadow scatter.
  scatterDecor(
    ctx,
    [DecorKind.SHIP_DEBRIS_A, DecorKind.SHIP_DEBRIS_B, DecorKind.SHIP_DEBRIS_C],
    10,
    nearWreckClear,
    { near: { x: wreckC.x, y: wreckC.y, rMin: 3, rMax: 10 } }
  );
  scatterDecor(ctx, [DecorKind.CRATER], 3, nearWreckClear, {
    near: { x: wreckC.x, y: wreckC.y, rMin: 3.5, rMax: 12 },
  });
  scatterDecor(ctx, BASE_DECOR, 80, clear);

  ensureConnectivity(ctx, playerSpawn, [waystone, ...ctx.nodes], TileKind.DIRT);

  return {
    id: ctx.def.id,
    width: w,
    height: h,
    tiles: ctx.tiles,
    walkability: ctx.walk,
    elevation: new Uint8Array(ctx.w * ctx.h),
    buildable: computeBuildable(ctx, wreck, waystone, playerSpawn),
    decorations: ctx.decorations,
    nodes: ctx.nodes,
    spawners: [],
    waystone,
    playerSpawn,
    wreck,
  };
}

/** Generous meadow, minus river margin / wreck+margin / waystone+spawn / props. */
function computeBuildable(ctx: Ctx, wreck: Pt, waystone: Pt, spawn: Pt): Uint8Array {
  const { w, h } = ctx;
  const b = new Uint8Array(w * h);
  for (let i = 0; i < b.length; i++) b[i] = ctx.walk[i];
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
  spawnerClear: Circle[];
}

/** Waystone + spawn near the SW edge; boss arena in the far NE corner. */
function wildFrame(ctx: Ctx, groundTile: TileKindValue, arenaTile: TileKindValue, arenaR: number): WildFrame {
  const { w, h } = ctx;
  const bossArena = { x: w - 11.5, y: 10.5 };
  clearCircle(ctx, bossArena.x, bossArena.y, arenaR, arenaTile);
  const playerSpawn = { x: 7.5, y: h - 7.5 };
  const waystone = { x: 10.5, y: h - 10.5 };
  clearCircle(ctx, playerSpawn.x, playerSpawn.y, 2.5, groundTile);
  clearCircle(ctx, waystone.x, waystone.y, 2.5, groundTile);
  return {
    playerSpawn,
    waystone,
    bossArena,
    clear: [
      { x: playerSpawn.x, y: playerSpawn.y, r: 3 },
      { x: waystone.x, y: waystone.y, r: 2.5 },
      { x: bossArena.x, y: bossArena.y, r: arenaR + 0.5 },
    ],
    spawnerClear: [
      { x: playerSpawn.x, y: playerSpawn.y, r: 15 },
      { x: waystone.x, y: waystone.y, r: 12 },
      { x: bossArena.x, y: bossArena.y, r: 10 },
    ],
  };
}

function finishWild(ctx: Ctx, frame: WildFrame, spawners: SpawnerZone[], carveTile: TileKindValue): MapData {
  placeContainers(ctx, [frame.clear[0], frame.clear[1]], frame.bossArena);
  ensureConnectivity(
    ctx,
    frame.playerSpawn,
    [frame.waystone, frame.bossArena, ...ctx.nodes, ...spawners],
    carveTile
  );
  return {
    id: ctx.def.id,
    width: ctx.w,
    height: ctx.h,
    tiles: ctx.tiles,
    walkability: ctx.walk,
    elevation: new Uint8Array(ctx.w * ctx.h),
    decorations: ctx.decorations,
    nodes: ctx.nodes,
    spawners,
    waystone: frame.waystone,
    playerSpawn: frame.playerSpawn,
    bossArena: frame.bossArena,
  };
}

// ── WOODS: Greenwood (dense forest, glades, small lake) ─────────────────────

function genWoods(ctx: Ctx): MapData {
  const { rng, w, h } = ctx;
  const forest = fractalNoise(rng, 13, 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      ctx.tiles[y * w + x] = forest(x, y) > 0.52 ? TileKind.FOREST_FLOOR : TileKind.GRASS;
    }
  }
  markBorder(ctx, TileKind.FOREST_FLOOR);

  // Small lake somewhere mid-map.
  paintBlob(ctx, 24 + rng.int(24), 22 + rng.int(20), 4.5 + rng.next() * 2, TileKind.WATER, false);

  const frame = wildFrame(ctx, TileKind.GRASS, TileKind.GRASS, 5);
  placeNodes(ctx, NodeKind.TREE, 25, frame.clear);
  placeNodes(ctx, NodeKind.STONE_ROCK, 10, frame.clear);
  const spawners = placeSpawners(ctx, mixKinds(ctx.def, 5), frame.spawnerClear);
  // Dense scatter biased into the deep-forest noise, leaving glades open.
  scatterDecor(ctx, WOODS_DECOR, 300, frame.clear, {
    accept: (x, y) => forest(x, y) > 0.45 || ctx.rng.next() < 0.25,
  });
  return finishWild(ctx, frame, spawners, TileKind.DIRT);
}

// ── SNOW: Frostpeak (snowfield, walkable ice sheets, water holes) ───────────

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

  const frame = wildFrame(ctx, TileKind.SNOW, TileKind.STONE_GROUND, 5.5); // far-corner plateau
  placeNodes(ctx, NodeKind.IRON_VEIN, 18, frame.clear);
  placeNodes(ctx, NodeKind.CRYSTAL_SPIRE, 10, frame.clear);
  const spawners = placeSpawners(ctx, mixKinds(ctx.def, 5), frame.spawnerClear);
  scatterDecor(ctx, SNOW_DECOR, 250, frame.clear);
  return finishWild(ctx, frame, spawners, TileKind.ICE);
}

// ── DESERT: Sunscorch (dune banding, ruins of an older dynasty) ─────────────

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

  // Ruin clusters: stone-floor blobs; cluster 0 is the far-NE boss ruin.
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
  for (const rc of ruinCenters) {
    paintBlob(ctx, rc.x, rc.y, 4.5 + rng.next() * 1.5, TileKind.STONE_GROUND, true);
  }

  // Boss arena sits inside the far ruin cluster.
  const c0 = ruinCenters[0];
  const frame = wildFrame(ctx, TileKind.SAND, TileKind.STONE_GROUND, 4);
  frame.bossArena = { x: c0.x + 0.5, y: c0.y + 0.5 };
  frame.clear[2] = { x: frame.bossArena.x, y: frame.bossArena.y, r: 4.5 };
  frame.spawnerClear[2] = { x: frame.bossArena.x, y: frame.bossArena.y, r: 10 };
  clearCircle(ctx, frame.bossArena.x, frame.bossArena.y, 4, TileKind.STONE_GROUND);

  placeNodes(ctx, NodeKind.SULFUR_VENT, 16, frame.clear);
  placeNodes(ctx, NodeKind.GOLD_DEPOSIT, 10, frame.clear);
  const spawners = placeSpawners(ctx, mixKinds(ctx.def, 5), frame.spawnerClear);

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
  return finishWild(ctx, frame, spawners, TileKind.STONE_GROUND);
}

// ── LAVA: Cinderdeep (ash waste, lava channels, basalt bridges) ─────────────

function carveLavaChannel(ctx: Ctx, vertical: boolean): Pt[] {
  const { rng, w, h } = ctx;
  const path: Pt[] = [];
  const mainMax = vertical ? h : w;
  const crossMax = vertical ? w : h;
  let cross = Math.floor(crossMax * (0.35 + rng.next() * 0.3));
  for (let m = 2; m < mainMax - 2; m++) {
    cross = Math.max(4, Math.min(crossMax - 5, cross + rng.int(3) - 1));
    const x = vertical ? cross : m;
    const y = vertical ? m : cross;
    path.push({ x, y });
    for (let d = 0; d < 2; d++) {
      const tx = vertical ? x + d : x;
      const ty = vertical ? y : y + d;
      const i = ty * w + tx;
      ctx.tiles[i] = TileKind.LAVA;
      ctx.walk[i] = 0;
    }
  }
  return path;
}

function stampBridge(ctx: Ctx, at: Pt): void {
  for (let dy = -1; dy <= 2; dy++) {
    for (let dx = -1; dx <= 2; dx++) {
      const x = at.x + dx;
      const y = at.y + dy;
      if (x < 2 || y < 2 || x >= ctx.w - 2 || y >= ctx.h - 2) continue;
      const i = y * ctx.w + x;
      if (ctx.tiles[i] === TileKind.LAVA) {
        ctx.tiles[i] = TileKind.BASALT;
        ctx.walk[i] = 1;
      }
    }
  }
}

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

  // Two winding channels (N–S and W–E) crossed by basalt bridges, + pools.
  const chanV = carveLavaChannel(ctx, true);
  const chanH = carveLavaChannel(ctx, false);
  for (const path of [chanV, chanH]) {
    stampBridge(ctx, path[Math.floor(path.length / 3)]);
    stampBridge(ctx, path[Math.floor((2 * path.length) / 3)]);
  }
  for (let p = 0; p < 4; p++) {
    for (let attempt = 0; attempt < 30; attempt++) {
      const cx = 6 + rng.int(w - 12);
      const cy = 6 + rng.int(h - 12);
      if (Math.hypot(cx - 7.5, cy - (h - 7.5)) < 16) continue;
      if (Math.hypot(cx - (w - 11.5), cy - 10.5) < 12) continue;
      paintBlob(ctx, cx, cy, 2 + rng.next() * 1.5, TileKind.LAVA, false);
      break;
    }
  }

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

  placeNodes(ctx, NodeKind.OBSIDIAN_SHARD, 20, frame.clear);
  const spawners = placeSpawners(ctx, mixKinds(ctx.def, 6), frame.spawnerClear);
  scatterDecor(ctx, LAVA_DECOR, 200, frame.clear);
  return finishWild(ctx, frame, spawners, TileKind.BASALT);
}

// ── Entry point ─────────────────────────────────────────────────────────────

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
  }
}
