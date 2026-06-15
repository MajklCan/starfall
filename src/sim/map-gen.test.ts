import { describe, expect, it } from 'vitest';
import { secondsToTicks } from '../config';
import {
  ALL_MAP_IDS,
  DecorKind,
  EnemyKindId,
  MapId,
  NodeKind,
  TileKind,
  type MapIdValue,
} from './ids';
import type { MapData } from './types';
import { DECOR_BLOCKS, MAP_TABLE } from './defs/map-defs';
import { generateMap } from './map-gen';

const SEED = 1337;
const EXTRA_SEEDS = [1, 42, 90210];
const WILD_IDS: MapIdValue[] = [MapId.WOODS, MapId.SNOW, MapId.DESERT, MapId.LAVA, MapId.JUNGLE];

const maps = new Map<MapIdValue, MapData>(ALL_MAP_IDS.map((id) => [id, generateMap(id, SEED)]));
const get = (id: MapIdValue): MapData => maps.get(id) as MapData;

function walkableAt(map: MapData, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.walkability[ty * map.width + tx] === 1;
}

/** 4-dir flood fill over walkability from the player spawn. */
/** Movement edge rule (matches world.moveCircle): walkable AND |Δelev| ≤ 1. */
function canStep(map: MapData, from: number, to: number): boolean {
  if (map.walkability[to] !== 1) return false;
  const d = map.elevation[from] - map.elevation[to];
  return d >= -1 && d <= 1;
}

function flood(map: MapData): Uint8Array {
  const { width: w, height: h } = map;
  const reached = new Uint8Array(w * h);
  const start = Math.floor(map.playerSpawn.y) * w + Math.floor(map.playerSpawn.x);
  if (map.walkability[start] !== 1) return reached;
  const queue = [start];
  reached[start] = 1;
  while (queue.length > 0) {
    const i = queue.pop() as number;
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      y > 0 ? i - w : -1,
      y < h - 1 ? i + w : -1,
    ]) {
      if (n >= 0 && reached[n] === 0 && canStep(map, i, n)) {
        reached[n] = 1;
        queue.push(n);
      }
    }
  }
  return reached;
}

/** Edge-rule BFS step-distance from spawn (-1 = unreachable). */
function bfsDistances(map: MapData): Int32Array {
  const { width: w, height: h } = map;
  const dist = new Int32Array(w * h).fill(-1);
  const start = Math.floor(map.playerSpawn.y) * w + Math.floor(map.playerSpawn.x);
  if (map.walkability[start] !== 1) return dist;
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  dist[start] = 0;
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [
      x > 0 ? i - 1 : -1,
      x < w - 1 ? i + 1 : -1,
      y > 0 ? i - w : -1,
      y < h - 1 ? i + w : -1,
    ]) {
      if (n >= 0 && dist[n] === -1 && canStep(map, i, n)) {
        dist[n] = dist[i] + 1;
        queue[tail++] = n;
      }
    }
  }
  return dist;
}

const reachedAt = (map: MapData, r: Uint8Array, x: number, y: number): boolean =>
  r[Math.floor(y) * map.width + Math.floor(x)] === 1;

// ── Determinism ─────────────────────────────────────────────────────────────

describe('determinism', () => {
  it('same (mapId, seed) yields a deep-equal MapData', () => {
    for (const id of ALL_MAP_IDS) {
      const a = generateMap(id, SEED);
      const b = generateMap(id, SEED);
      expect(b.tiles).toEqual(a.tiles);
      expect(b.walkability).toEqual(a.walkability);
      expect(b.elevation).toEqual(a.elevation);
      expect(b.decorations).toEqual(a.decorations);
      expect(b.nodes).toEqual(a.nodes);
      expect(b.spawners).toEqual(a.spawners);
      expect(b).toEqual(a);
    }
  });

  it('different seeds yield different terrain', () => {
    const a = generateMap(MapId.BASE, 1);
    const b = generateMap(MapId.BASE, 2);
    expect(Array.from(a.tiles)).not.toEqual(Array.from(b.tiles));
  });
});

// ── Shared invariants (all 5 maps, several seeds) ───────────────────────────

describe('shared invariants', () => {
  it('dimensions match MAP_TABLE', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      const def = MAP_TABLE[id];
      expect(map.id).toBe(id);
      expect(map.width).toBe(def.width);
      expect(map.height).toBe(def.height);
      expect(map.tiles.length).toBe(def.width * def.height);
      expect(map.walkability.length).toBe(def.width * def.height);
      expect(map.elevation.length).toBe(def.width * def.height);
    }
  });

  it('2-tile border ring is unwalkable', () => {
    for (const seed of EXTRA_SEEDS) {
      for (const id of ALL_MAP_IDS) {
        const map = generateMap(id, seed);
        const { width: w, height: h } = map;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (x >= 2 && y >= 2 && x < w - 2 && y < h - 2) continue;
            expect(map.walkability[y * w + x]).toBe(0);
          }
        }
      }
    }
  });

  it('player spawn and waystone are on walkable ground', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      for (const id of ALL_MAP_IDS) {
        const map = generateMap(id, seed);
        expect(walkableAt(map, map.playerSpawn.x, map.playerSpawn.y)).toBe(true);
        expect(walkableAt(map, map.waystone.x, map.waystone.y)).toBe(true);
      }
    }
  });

  it('WATER and LAVA tiles are never walkable', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      for (let i = 0; i < map.tiles.length; i++) {
        const t = map.tiles[i];
        if (t === TileKind.WATER || t === TileKind.LAVA) {
          expect(map.walkability[i]).toBe(0);
        }
      }
    }
  });

  it('blocking decor blocks its tile; other decor stays on walkable ground', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      for (const d of map.decorations) {
        const w = map.walkability[Math.floor(d.y) * map.width + Math.floor(d.x)];
        expect(w).toBe(DECOR_BLOCKS.has(d.kind) ? 0 : 1);
      }
    }
  });

  it('nodes are stable-id, full-hp, on walkable tiles', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      map.nodes.forEach((n, i) => {
        expect(n.id).toBe(i);
        expect(n.hp).toBe(n.maxHp);
        expect(n.maxHp).toBeGreaterThan(0);
        expect(n.respawnTicks).toBe(0);
        expect(walkableAt(map, n.x, n.y)).toBe(true);
      });
    }
  });

  // Thicket walls intentionally place trees on ADJACENT tiles (contiguous
  // tree-wall barriers), so the old 1.5 spacing no longer holds globally.
  // The real invariant: no two props ever share a tile (no z-fighting).
  it('solid props and nodes never share a tile', () => {
    for (const id of [MapId.WOODS, MapId.DESERT]) {
      const map = get(id);
      const seen = new Set<number>();
      const pts = [
        ...map.decorations.map((d) => ({ x: d.x, y: d.y })),
        ...map.nodes.map((n) => ({ x: n.x, y: n.y })),
      ];
      for (const p of pts) {
        const key = Math.floor(p.y) * map.width + Math.floor(p.x);
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
  });
});

// ── Elevation ───────────────────────────────────────────────────────────────

describe('elevation', () => {
  // Edge-collision model: walkable tiles CAN sit 2 levels apart — that shared
  // edge IS the cliff wall (movement enforces |Δelev| ≤ 1 per step). The
  // invariants that matter now: walls exist on wild maps, and every REACHABLE
  // tile was reached through legal ≤1 steps (flood/bfs helpers encode this;
  // the connectivity suite asserts the gameplay targets).
  it('wild maps have real cliff walls (≥2-step walkable edges exist)', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      for (const id of WILD_IDS) {
        const map = generateMap(id, seed);
        const { width: w, height: h, walkability: walk, elevation: elev } = map;
        let walls = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (walk[i] !== 1) continue;
            for (const n of [x < w - 1 ? i + 1 : -1, y < h - 1 ? i + w : -1]) {
              if (n < 0 || walk[n] !== 1) continue;
              if (Math.abs(elev[i] - elev[n]) >= 2) walls++;
            }
          }
        }
        expect(walls).toBeGreaterThan(30);
      }
    }
  });

  it('elevation levels stay within 0..3', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      for (let i = 0; i < map.elevation.length; i++) {
        expect(map.elevation[i]).toBeLessThanOrEqual(3);
      }
    }
  });

  it('wild maps have real relief: raised ground exists but the map is not all cliffline', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      let raised = 0;
      for (let i = 0; i < map.elevation.length; i++) if (map.elevation[i] >= 1) raised++;
      const frac = raised / map.elevation.length;
      expect(frac).toBeGreaterThan(0.08);
      expect(frac).toBeLessThan(0.85);
    }
  });

  it('boss arena sits raised (elevation >= 1) on at least 3 of 4 wild maps', () => {
    let raised = 0;
    for (const id of WILD_IDS) {
      const map = get(id);
      const arena = map.bossArena as { x: number; y: number };
      const e = map.elevation[Math.floor(arena.y) * map.width + Math.floor(arena.x)];
      if (e >= 1) raised++;
    }
    expect(raised).toBeGreaterThanOrEqual(3);
  });

  it('BASE buildable area is flat (single elevation level)', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      const map = generateMap(MapId.BASE, seed);
      const b = map.buildable as Uint8Array;
      const levels = new Set<number>();
      for (let i = 0; i < b.length; i++) {
        if (b[i] === 1) levels.add(map.elevation[i]);
      }
      expect(levels.size).toBe(1);
    }
  });
});

// ── Connectivity & structure ────────────────────────────────────────────────

describe('connectivity', () => {
  it('flood fill from spawn reaches waystone, boss arena, spawners, >=90% of nodes', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      for (const id of ALL_MAP_IDS) {
        const map = generateMap(id, seed);
        const r = flood(map);
        expect(reachedAt(map, r, map.waystone.x, map.waystone.y)).toBe(true);
        if (map.bossArena) {
          expect(reachedAt(map, r, map.bossArena.x, map.bossArena.y)).toBe(true);
        }
        for (const z of map.spawners) {
          expect(reachedAt(map, r, z.x, z.y)).toBe(true);
        }
        const ok = map.nodes.filter((n) => reachedAt(map, r, n.x, n.y)).length;
        expect(ok / map.nodes.length).toBeGreaterThanOrEqual(0.9);
      }
    }
  });

  it('wild maps force detours (barriers still wind the route, never wide-open)', () => {
    for (const id of WILD_IDS) {
      const fractions: number[] = [];
      for (const seed of [SEED, ...EXTRA_SEEDS]) {
        const map = generateMap(id, seed);
        const dist = bfsDistances(map);
        const sx = map.playerSpawn.x;
        const sy = map.playerSpawn.y;
        let walkable = 0;
        let detoured = 0;
        for (let y = 0; y < map.height; y++) {
          for (let x = 0; x < map.width; x++) {
            const i = y * map.width + x;
            if (map.walkability[i] !== 1) continue;
            walkable++;
            const d = dist[i];
            if (d < 0) continue; // (none now: makeTraversable guarantees full reach)
            const straight = Math.hypot(x + 0.5 - sx, y + 0.5 - sy);
            if (straight >= 1 && d > 1.8 * straight) detoured++;
          }
        }
        fractions.push(detoured / walkable);
      }
      // The terrain still winds the route (rivers, plateaus, cliffs). Encounter
      // placement no longer drives connectivity carving, so the measured detour
      // settles a touch lower than before; the test's job is unchanged — catch a
      // regression to a fully-open field (~0). Means run ~0.09 (desert) … ~0.4
      // (lava); thresholds sit below that with margin.
      const mean = fractions.reduce((a, b) => a + b, 0) / fractions.length;
      expect(mean).toBeGreaterThan(0.06);
      for (const f of fractions) expect(f).toBeGreaterThan(0.03);
    }
  });
});

// ── Nodes & spawners per spec ───────────────────────────────────────────────

const NODE_SPEC: Record<MapIdValue, [number, number][]> = {
  [MapId.BASE]: [
    [NodeKind.TREE, 8],
    [NodeKind.STONE_ROCK, 6],
    [NodeKind.SCRAP_DEBRIS, 5],
  ],
  [MapId.WOODS]: [
    [NodeKind.TREE, 25],
    [NodeKind.STONE_ROCK, 10],
  ],
  [MapId.SNOW]: [
    [NodeKind.IRON_VEIN, 18],
    [NodeKind.CRYSTAL_SPIRE, 10],
  ],
  [MapId.DESERT]: [
    [NodeKind.SULFUR_VENT, 16],
    [NodeKind.GOLD_DEPOSIT, 10],
  ],
  [MapId.LAVA]: [[NodeKind.OBSIDIAN_SHARD, 20]],
  [MapId.MIRE]: [
    [NodeKind.TREE, 22],
    [NodeKind.STONE_ROCK, 10],
  ],
  [MapId.SUMMIT]: [
    [NodeKind.OBSIDIAN_SHARD, 20],
    [NodeKind.SULFUR_VENT, 8],
  ],
  [MapId.CASTLE]: [
    [NodeKind.STONE_ROCK, 14],
    [NodeKind.IRON_VEIN, 8],
  ],
  [MapId.JUNGLE]: [
    [NodeKind.TREE, 22],
    [NodeKind.STONE_ROCK, 10],
  ],
};

describe('nodes', () => {
  it('node kind counts match the spec on every map', () => {
    for (const id of ALL_MAP_IDS) {
      const map = get(id);
      const spec = NODE_SPEC[id];
      const total = spec.reduce((s, [, n]) => s + n, 0);
      expect(map.nodes.length).toBe(total);
      for (const [kind, count] of spec) {
        expect(map.nodes.filter((n) => n.kind === kind).length).toBe(count);
      }
    }
  });

  it('nodes spread across the map, not one corner (spatial spread sanity)', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      const xs = map.nodes.map((n) => n.x);
      const ys = map.nodes.map((n) => n.y);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(map.width * 0.45);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(map.height * 0.45);
    }
  });
});

describe('spawners', () => {
  it('BASE has none; wild maps are well-populated (gates + reward guards + camps)', () => {
    expect(get(MapId.BASE).spawners.length).toBe(0);
    for (const id of WILD_IDS) {
      // gated encounters + reward-pocket guards + roaming ambient camps
      expect(get(id).spawners.length).toBeGreaterThanOrEqual(9);
      expect(get(id).spawners.length).toBeLessThanOrEqual(12);
    }
  });

  it('woods uses only its roster, with every kind represented', () => {
    const kinds = get(MapId.WOODS).spawners.map((z) => z.enemyKind);
    for (const k of [EnemyKindId.WOLF, EnemyKindId.BANDIT_SPEARMAN, EnemyKindId.GOBLIN_SHAMAN]) {
      expect(kinds.filter((x) => x === k).length).toBeGreaterThanOrEqual(2);
    }
    for (const k of kinds) {
      expect(MAP_TABLE[MapId.WOODS].enemies).toContain(k);
    }
  });

  it('zones are tuned within spec and start empty', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      // Mawgrove's monkey troops are a deliberate swarm: the Mawkin Howler is a
      // valid jungle spawner kind, and its camps hold MORE bodies than the cap.
      const allowed =
        id === MapId.JUNGLE
          ? [...MAP_TABLE[id].enemies, EnemyKindId.MAWKIN_HOWLER]
          : MAP_TABLE[id].enemies;
      for (const z of map.spawners) {
        expect(allowed).toContain(z.enemyKind);
        expect(z.radius).toBeGreaterThanOrEqual(4);
        expect(z.radius).toBeLessThanOrEqual(6);
        const maxAliveCap = z.enemyKind === EnemyKindId.MAWKIN_HOWLER ? 8 : 5; // monkeys swarm
        expect(z.maxAlive).toBeGreaterThanOrEqual(3);
        expect(z.maxAlive).toBeLessThanOrEqual(maxAliveCap);
        expect(z.respawnTicks).toBeGreaterThanOrEqual(secondsToTicks(8));
        expect(z.respawnTicks).toBeLessThanOrEqual(secondsToTicks(15));
        expect(z.cooldown).toBe(0);
        expect(z.alive).toEqual([]);
        expect(walkableAt(map, z.x, z.y)).toBe(true);
      }
    }
  });
});

// ── Decor sanity (playtest feedback) ────────────────────────────────────────

describe('decor sanity', () => {
  it('CAMPFIRE and BANNER appear ONLY at BASE', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      for (const id of WILD_IDS) {
        const map = generateMap(id, seed);
        for (const d of map.decorations) {
          expect(d.kind).not.toBe(DecorKind.CAMPFIRE);
          expect(d.kind).not.toBe(DecorKind.BANNER);
          expect(d.kind).not.toBe(DecorKind.FENCE);
        }
      }
    }
  });

  it('flowers/mushrooms stay a light garnish on wild maps', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      const garnish = map.decorations.filter(
        (d) => d.kind === DecorKind.FLOWERS || d.kind === DecorKind.MUSHROOM
      );
      expect(garnish.length).toBeLessThan(map.decorations.length * 0.25);
    }
  });
});

// ── BASE specifics ──────────────────────────────────────────────────────────

describe('BASE — Crash Site', () => {
  const map = get(MapId.BASE);

  it('has wreck + buildable, no boss arena', () => {
    expect(map.wreck).toBeDefined();
    expect(map.buildable).toBeDefined();
    expect(map.bossArena).toBeUndefined();
  });

  it('wreck 6x4 footprint is unwalkable and unbuildable', () => {
    const wreck = map.wreck as { x: number; y: number };
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 6; dx++) {
        const i = (wreck.y + dy) * map.width + (wreck.x + dx);
        expect(map.walkability[i]).toBe(0);
        expect((map.buildable as Uint8Array)[i]).toBe(0);
      }
    }
  });

  it('buildable meadow is generous (> 400 tiles) and only on walkable ground', () => {
    const b = map.buildable as Uint8Array;
    let count = 0;
    for (let i = 0; i < b.length; i++) {
      if (b[i] === 1) {
        count++;
        expect(map.walkability[i]).toBe(1);
      }
    }
    expect(count).toBeGreaterThan(400);
  });

  it('reads like a valley: raised rim and a low river terrace exist', () => {
    let rim = 0;
    let terrace = 0;
    for (let i = 0; i < map.elevation.length; i++) {
      if (map.elevation[i] === 2) rim++;
      if (map.elevation[i] === 0) terrace++;
    }
    expect(rim).toBeGreaterThan(100);
    expect(terrace).toBeGreaterThan(100);
  });

  it('spawn sits just east of the wreck; waystone ~6 tiles east of spawn', () => {
    const wreck = map.wreck as { x: number; y: number };
    expect(map.playerSpawn.x).toBeGreaterThan(wreck.x + 5);
    expect(map.playerSpawn.x - (wreck.x + 6)).toBeLessThan(6);
    expect(Math.abs(map.playerSpawn.y - (wreck.y + 2))).toBeLessThanOrEqual(2);
    expect(map.waystone.x - map.playerSpawn.x).toBeGreaterThanOrEqual(5);
    expect(map.waystone.x - map.playerSpawn.x).toBeLessThanOrEqual(7);
    expect(Math.abs(map.waystone.y - map.playerSpawn.y)).toBeLessThan(1);
  });

  it('a river runs along the east edge', () => {
    let water = 0;
    for (let y = 2; y < map.height - 2; y++) {
      for (let x = map.width - 7; x < map.width; x++) {
        if (map.tiles[y * map.width + x] === TileKind.WATER) water++;
      }
    }
    expect(water).toBeGreaterThan(80);
  });

  it('scrap debris nodes cluster near the wreck', () => {
    const wreck = map.wreck as { x: number; y: number };
    const cx = wreck.x + 3;
    const cy = wreck.y + 2;
    for (const n of map.nodes.filter((n) => n.kind === NodeKind.SCRAP_DEBRIS)) {
      expect(Math.hypot(n.x - cx, n.y - cy)).toBeLessThanOrEqual(14);
    }
  });

  // The crash site is COMPOSED, not scattered: debris hugs the crash trail,
  // the camp is one cluster, banners mark camp + waystone only.
  it('ship debris + craters lie along the SE crash trail', () => {
    const wreck = map.wreck as { x: number; y: number };
    const stern = { x: wreck.x + 6, y: wreck.y + 3 };
    const dir = { x: 0.82, y: 0.57 };
    const distToTrail = (px: number, py: number): number => {
      const t = Math.max(0, Math.min(17, (px - stern.x) * dir.x + (py - stern.y) * dir.y));
      return Math.hypot(px - (stern.x + dir.x * t), py - (stern.y + dir.y * t));
    };
    const debris = map.decorations.filter(
      (d) =>
        d.kind === DecorKind.SHIP_DEBRIS_A ||
        d.kind === DecorKind.SHIP_DEBRIS_B ||
        d.kind === DecorKind.SHIP_DEBRIS_C
    );
    expect(debris.length).toBeGreaterThanOrEqual(4);
    expect(debris.length).toBeLessThanOrEqual(7);
    for (const d of debris) expect(distToTrail(d.x, d.y)).toBeLessThanOrEqual(4.5);
    const craters = map.decorations.filter((d) => d.kind === DecorKind.CRATER);
    expect(craters.length).toBeLessThanOrEqual(2);
    for (const c of craters) expect(distToTrail(c.x, c.y)).toBeLessThanOrEqual(4.5);
    // scorched furrow tiles exist along the trail
    let scorched = 0;
    for (let i = 0; i < map.tiles.length; i++) {
      if (map.tiles[i] === TileKind.SCORCHED) scorched++;
    }
    expect(scorched).toBeGreaterThan(8);
  });

  it('camp is one composed cluster; banners only at camp + waystone', () => {
    const fires = map.decorations.filter((d) => d.kind === DecorKind.CAMPFIRE);
    expect(fires.length).toBe(1);
    const fire = fires[0];
    const near = (kind: number, r: number): number =>
      map.decorations.filter(
        (d) => d.kind === kind && Math.hypot(d.x - fire.x, d.y - fire.y) <= r
      ).length;
    expect(near(DecorKind.CRATE, 3.5)).toBeGreaterThanOrEqual(1);
    expect(near(DecorKind.FENCE, 3.5)).toBeGreaterThanOrEqual(2);
    const banners = map.decorations.filter((d) => d.kind === DecorKind.BANNER);
    expect(banners.length).toBeLessThanOrEqual(2);
    expect(banners.length).toBeGreaterThanOrEqual(1);
    for (const b of banners) {
      const nearCamp = Math.hypot(b.x - fire.x, b.y - fire.y) <= 5;
      const nearWaystone = Math.hypot(b.x - map.waystone.x, b.y - map.waystone.y) <= 4;
      expect(nearCamp || nearWaystone).toBe(true);
    }
  });

  it('nature comes in clusters with light garnish, composed-scale density', () => {
    const trees = map.decorations.filter(
      (d) => d.kind === DecorKind.OAK || d.kind === DecorKind.BIRCH
    );
    expect(trees.length).toBeGreaterThanOrEqual(8);
    const garnish = map.decorations.filter(
      (d) => d.kind === DecorKind.FLOWERS || d.kind === DecorKind.BUSH
    );
    expect(garnish.length).toBeLessThanOrEqual(26);
    expect(map.decorations.length).toBeGreaterThanOrEqual(35);
    expect(map.decorations.length).toBeLessThanOrEqual(100);
  });
});

// ── Wild map specifics ──────────────────────────────────────────────────────

describe('wild maps', () => {
  it('waystone + spawn together near the SW edge; boss arena far away', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      expect(map.playerSpawn.x).toBeLessThan(14);
      expect(map.playerSpawn.y).toBeGreaterThan(map.height - 14);
      const d = Math.hypot(map.waystone.x - map.playerSpawn.x, map.waystone.y - map.playerSpawn.y);
      expect(d).toBeLessThan(8);
      const arena = map.bossArena as { x: number; y: number };
      const far = Math.hypot(arena.x - map.playerSpawn.x, arena.y - map.playerSpawn.y);
      expect(far).toBeGreaterThan(50);
      expect(map.wreck).toBeUndefined();
      expect(map.buildable).toBeUndefined();
    }
  });

  it('boss arena is a cleared, walkable area', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      const arena = map.bossArena as { x: number; y: number };
      let open = 0;
      for (let y = Math.floor(arena.y - 3.5); y <= Math.floor(arena.y + 3.5); y++) {
        for (let x = Math.floor(arena.x - 3.5); x <= Math.floor(arena.x + 3.5); x++) {
          if (Math.hypot(x + 0.5 - arena.x, y + 0.5 - arena.y) > 3.5) continue;
          if (map.walkability[y * map.width + x] === 1) open++;
        }
      }
      expect(open).toBeGreaterThanOrEqual(30);
    }
  });

  it('has 6 crates and 4-6 chests, one chest near the boss arena', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      const crates = map.decorations.filter((d) => d.kind === DecorKind.CRATE);
      const chests = map.decorations.filter((d) => d.kind === DecorKind.CHEST);
      expect(crates.length).toBe(6);
      expect(chests.length).toBeGreaterThanOrEqual(4);
      expect(chests.length).toBeLessThanOrEqual(6);
      const arena = map.bossArena as { x: number; y: number };
      const near = chests.some((c) => Math.hypot(c.x - arena.x, c.y - arena.y) <= 8);
      expect(near).toBe(true);
    }
  });

  it('decor density per biome is within spec', () => {
    const ranges: Partial<Record<MapIdValue, [number, number]>> = {
      [MapId.WOODS]: [260, 400],
      [MapId.SNOW]: [190, 280],
      [MapId.DESERT]: [160, 250],
      [MapId.LAVA]: [150, 235],
      [MapId.JUNGLE]: [200, 380],
    };
    for (const id of WILD_IDS) {
      const [lo, hi] = ranges[id] as [number, number];
      const n = get(id).decorations.length;
      expect(n).toBeGreaterThanOrEqual(lo);
      expect(n).toBeLessThanOrEqual(hi);
    }
  });

  it('biome signature tiles are present', () => {
    const count = (id: MapIdValue, kind: number): number => {
      const map = get(id);
      let n = 0;
      for (let i = 0; i < map.tiles.length; i++) if (map.tiles[i] === kind) n++;
      return n;
    };
    expect(count(MapId.WOODS, TileKind.FOREST_FLOOR)).toBeGreaterThan(500);
    expect(count(MapId.WOODS, TileKind.WATER)).toBeGreaterThan(10);
    expect(count(MapId.SNOW, TileKind.ICE)).toBeGreaterThan(30);
    expect(count(MapId.SNOW, TileKind.SNOW)).toBeGreaterThan(800);
    expect(count(MapId.DESERT, TileKind.SAND)).toBeGreaterThan(800);
    expect(count(MapId.DESERT, TileKind.STONE_GROUND)).toBeGreaterThan(60);
    expect(count(MapId.LAVA, TileKind.LAVA)).toBeGreaterThan(100);
    expect(count(MapId.LAVA, TileKind.ASH)).toBeGreaterThan(500);
    expect(count(MapId.JUNGLE, TileKind.JUNGLE_FLOOR)).toBeGreaterThan(500);
    expect(count(MapId.JUNGLE, TileKind.WATER)).toBeGreaterThan(10);
  });
});

describe('Mawgrove jungle', () => {
  it('places spore-cloud hazard zones away from spawn + boss arena', () => {
    const map = get(MapId.JUNGLE);
    const zones = map.hazardZones ?? [];
    expect(zones.length).toBeGreaterThanOrEqual(1);
    const spawn = map.playerSpawn;
    const arena = map.bossArena as { x: number; y: number };
    for (const z of zones) {
      expect(Math.hypot(z.x - spawn.x, z.y - spawn.y)).toBeGreaterThan(10);
      expect(Math.hypot(z.x - arena.x, z.y - arena.y)).toBeGreaterThan(10);
      expect(z.radius).toBeGreaterThan(0);
    }
  });

  it('keeps enemy spawners well clear of the spawn (fast panthers need a run-up)', () => {
    for (const seed of [SEED, ...EXTRA_SEEDS]) {
      const map = generateMap(MapId.JUNGLE, seed);
      const s = map.playerSpawn;
      for (const z of map.spawners) {
        // zone centre ≥ ~16 out (spawnSafe 18 minus the zone radius slack)
        expect(Math.hypot(z.x - s.x, z.y - s.y)).toBeGreaterThan(16);
      }
    }
  });
});
