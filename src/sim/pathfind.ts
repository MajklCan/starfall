/**
 * Tile-grid pathfinding for enemy locomotion. Pure sim (deterministic, no
 * Math.random / Date / async — same purity contract as the rest of src/sim).
 *
 * WHY: enemies used to chase the player in a straight line and lean on a
 * 1.2-tile "wall steering" nudge (enemies.ts moveToward). That nudge is a
 * purely LOCAL heuristic and cannot escape a concave barrier — a river whose
 * ford is 15 tiles away, a plateau whose only ramp is round the corner — so the
 * mover oscillated against the bank/cliff face and never arrived. This module
 * gives it real routing.
 *
 * HOW: a breadth-first DISTANCE FIELD flooded outward from the goal tile over
 * the SAME passability graph the map generator and world.moveCircle enforce —
 * two 4-adjacent tiles are connected iff BOTH are walkable AND |Δelevation| ≤ 1
 * (see `canStep`, identical to map-gen's floodFrom / the connectivity tests). So
 * cliffs of ≥2 steps are walls crossed only at carved ramps, and water/lava are
 * walls crossed only at fords/bridges — and map-gen guarantees such a crossing
 * always exists between any two walkable regions. `pathHeading` reads the field
 * at the mover's tile and steers down the gradient toward the goal, following
 * the real shortest route around the barrier.
 *
 * COST: one field serves every mover hunting the SAME target (all chasers share
 * the player's tile), so a tick is a single O(W·H) flood (~5k tiles on a 72²
 * map) shared across the swarm — and even that is skipped while the goal stays
 * in the same tile (cache hit). The cache is pure memoization keyed by the
 * (immutable, on wild maps) MapData object and the goal tile: it changes how
 * FAST step() runs, never WHAT it computes, so determinism is untouched.
 *
 * OPEN GROUND stays cheap and straight: pathHeading first tries a direct
 * line-of-walk to the goal and, when clear, returns the plain straight heading.
 * On flat / open maps this module is therefore a no-op and the long-standing
 * straight-line chase/leash behaviour (and its pinned tests) is unchanged.
 */

import { circleFree, elevAtPos } from './world';
import type { MapData } from './types';

/** Sentinel distance for a tile with no legal route to the goal. */
const UNREACHABLE = 0xffff;
/** Gradient waypoints gathered ahead of the mover for path smoothing. */
const LOOKAHEAD = 12;
/** Sample spacing (tiles) for the line-of-walk traversability probe. */
const LOS_STEP = 0.25;

/** Movement edge rule — matches world.moveCircle and map-gen's canStep exactly:
 *  a step into `to` is legal iff `to` is walkable and the elevation change is at
 *  most one level (≥2-step cliffs are walls; ramps are 1-step transitions). */
function canStep(map: MapData, from: number, to: number): boolean {
  if (map.walkability[to] !== 1) return false;
  const d = map.elevation[from] - map.elevation[to];
  return d >= -1 && d <= 1;
}

// ── Distance field + per-map memo ────────────────────────────────────────────

interface FieldCache {
  fields: Map<number, Uint16Array>;
  /** Goal tiles in insertion order, for bounded FIFO eviction. */
  order: number[];
}
/** Pure memo: MapData identity → its computed fields. Transient (GC'd with the
 *  map; never serialized). Wild-map walkability/elevation is immutable after
 *  generation, so a cached field never goes stale for the enemies that use it. */
const caches = new WeakMap<MapData, FieldCache>();
/** Retain a handful of fields per map: the shared player goal plus a few leash
 *  anchors in flight. Recompute on a miss is a cheap O(W·H) flood. */
const MAX_FIELDS_PER_MAP = 12;

/**
 * BFS step-distance from `goalTile` to every tile reachable under `canStep`.
 * Flooding OUTWARD from the goal is correct because the elevation half of the
 * rule is symmetric: admitting neighbour `n` of an in-field tile `i` on
 * `canStep(i, n)` is equivalent to "a mover at `n` may step to `i` toward the
 * goal". Unreachable tiles keep UNREACHABLE.
 */
function computeField(map: MapData, goalTile: number): Uint16Array {
  const w = map.width;
  const h = map.height;
  const dist = new Uint16Array(w * h).fill(UNREACHABLE);
  if (goalTile < 0 || goalTile >= dist.length || map.walkability[goalTile] !== 1) {
    return dist; // goal not standable → nothing reachable
  }
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = goalTile;
  dist[goalTile] = 0;
  while (head < tail) {
    const i = queue[head++];
    const nd = dist[i] + 1;
    const x = i % w;
    const y = (i / w) | 0;
    if (x > 0) {
      const n = i - 1;
      if (dist[n] === UNREACHABLE && canStep(map, i, n)) { dist[n] = nd; queue[tail++] = n; }
    }
    if (x < w - 1) {
      const n = i + 1;
      if (dist[n] === UNREACHABLE && canStep(map, i, n)) { dist[n] = nd; queue[tail++] = n; }
    }
    if (y > 0) {
      const n = i - w;
      if (dist[n] === UNREACHABLE && canStep(map, i, n)) { dist[n] = nd; queue[tail++] = n; }
    }
    if (y < h - 1) {
      const n = i + w;
      if (dist[n] === UNREACHABLE && canStep(map, i, n)) { dist[n] = nd; queue[tail++] = n; }
    }
  }
  return dist;
}

/** Memoized distance field for (map, goalTile). */
function getField(map: MapData, goalTile: number): Uint16Array {
  let c = caches.get(map);
  if (!c) {
    c = { fields: new Map(), order: [] };
    caches.set(map, c);
  }
  const cached = c.fields.get(goalTile);
  if (cached) return cached;
  const field = computeField(map, goalTile);
  c.fields.set(goalTile, field);
  c.order.push(goalTile);
  if (c.order.length > MAX_FIELDS_PER_MAP) {
    const evicted = c.order.shift();
    if (evicted !== undefined) c.fields.delete(evicted);
  }
  return field;
}

// ── Line of walk ─────────────────────────────────────────────────────────────

/**
 * True if a circle of radius `r` can travel the straight segment a→b without
 * hitting a wall or crossing a ≥2-step cliff. Sampled finely (LOS_STEP) with a
 * rolling reference elevation so it mirrors the per-tile elevation gate
 * world.moveCircle integrates — conservative (a false "blocked" only costs a
 * grid detour), never optimistic past a wall.
 */
export function lineOfWalk(
  map: MapData,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return true;
  const steps = Math.ceil(len / LOS_STEP);
  const ux = dx / steps;
  const uy = dy / steps;
  let refElev = elevAtPos(map, ax, ay);
  let px = ax;
  let py = ay;
  for (let s = 1; s <= steps; s++) {
    const nx = px + ux;
    const ny = py + uy;
    if (!circleFree(map, nx, ny, r, refElev)) return false;
    refElev = elevAtPos(map, nx, ny);
    px = nx;
    py = ny;
  }
  return true;
}

// ── Heading ──────────────────────────────────────────────────────────────────

const STRAIGHT = { x: 0, y: 0 };

/**
 * Desired unit movement heading for a mover at (x,y) trying to reach (gx,gy),
 * routing around rivers/cliffs via the goal's distance field. Returns a unit
 * vector, or {0,0} when already on the goal (caller should then stop / let its
 * straight fallback take over). When the goal is in line-of-walk, or the mover
 * is off-route / in a different region, it returns the plain straight heading —
 * so open and flat terrain incur no behavioural change.
 */
export function pathHeading(
  map: MapData,
  x: number,
  y: number,
  gx: number,
  gy: number,
  r: number
): { x: number; y: number } {
  const toGx = gx - x;
  const toGy = gy - y;
  const goalDist = Math.hypot(toGx, toGy);
  if (goalDist < 1e-4) return STRAIGHT;
  const straight = { x: toGx / goalDist, y: toGy / goalDist };

  // Open-ground shortcut: a clear straight line needs no routing (flat-map no-op).
  if (lineOfWalk(map, x, y, gx, gy, r)) return straight;

  const w = map.width;
  const h = map.height;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= w || ty >= h) return straight;
  const startTile = ty * w + tx;
  const goalTile = Math.floor(gy) * w + Math.floor(gx);
  const field = getField(map, goalTile);
  if (field[startTile] === UNREACHABLE) return straight; // no legal route — defer to caller

  // Gradient descent toward the goal, gathering up to LOOKAHEAD tile centres.
  // A true distance field has no local minimum but the goal itself, so a
  // strictly-decreasing neighbour always exists until we arrive.
  const path: number[] = [];
  let cur = startTile;
  for (let k = 0; k < LOOKAHEAD && field[cur] > 0; k++) {
    const cx = cur % w;
    const cy = (cur / w) | 0;
    let best = -1;
    let bestD = field[cur];
    // Deterministic neighbour order N, E, S, W.
    const ns = [
      cy > 0 ? cur - w : -1,
      cx < w - 1 ? cur + 1 : -1,
      cy < h - 1 ? cur + w : -1,
      cx > 0 ? cur - 1 : -1,
    ];
    for (const n of ns) {
      if (n < 0) continue;
      if (field[n] < bestD && canStep(map, cur, n)) {
        bestD = field[n];
        best = n;
      }
    }
    if (best < 0) break;
    path.push(best);
    cur = best;
  }
  if (path.length === 0) return straight;

  // String-pull: steer toward the FARTHEST gathered waypoint still in
  // line-of-walk, collapsing the grid staircase into a smooth hug of the
  // barrier. Falls back to the first (always an adjacent legal step) if none of
  // the smoothed waypoints clear the mover's radius.
  let target = path[0];
  for (let k = path.length - 1; k >= 0; k--) {
    const wx = (path[k] % w) + 0.5;
    const wy = ((path[k] / w) | 0) + 0.5;
    if (lineOfWalk(map, x, y, wx, wy, r)) {
      target = path[k];
      break;
    }
  }
  const wx = (target % w) + 0.5;
  const wy = ((target / w) | 0) + 0.5;
  const hx = wx - x;
  const hy = wy - y;
  const hd = Math.hypot(hx, hy) || 1;
  return { x: hx / hd, y: hy / hd };
}
