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
const WILD_IDS: MapIdValue[] = [MapId.WOODS, MapId.SNOW, MapId.DESERT, MapId.LAVA];

const maps = new Map<MapIdValue, MapData>(ALL_MAP_IDS.map((id) => [id, generateMap(id, SEED)]));
const get = (id: MapIdValue): MapData => maps.get(id) as MapData;

function walkableAt(map: MapData, x: number, y: number): boolean {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.walkability[ty * map.width + tx] === 1;
}

/** 4-dir flood fill over walkability from the player spawn. */
function flood(map: MapData): Uint8Array {
  const { width: w, height: h, walkability: walk } = map;
  const reached = new Uint8Array(w * h);
  const start = Math.floor(map.playerSpawn.y) * w + Math.floor(map.playerSpawn.x);
  if (walk[start] !== 1) return reached;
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
      if (n >= 0 && walk[n] === 1 && reached[n] === 0) {
        reached[n] = 1;
        queue.push(n);
      }
    }
  }
  return reached;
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

  it('solid props and nodes keep min spacing 1.5', () => {
    const map = get(MapId.WOODS);
    const pts = [
      ...map.decorations.filter((d) => DECOR_BLOCKS.has(d.kind)).map((d) => ({ x: d.x, y: d.y })),
      ...map.nodes.map((n) => ({ x: n.x, y: n.y })),
    ];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
        expect(d).toBeGreaterThanOrEqual(1.49);
      }
    }
  });
});

// ── Connectivity ────────────────────────────────────────────────────────────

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
});

describe('spawners', () => {
  it('counts: BASE 0, woods/snow/desert 5, lava 6', () => {
    expect(get(MapId.BASE).spawners.length).toBe(0);
    expect(get(MapId.WOODS).spawners.length).toBe(5);
    expect(get(MapId.SNOW).spawners.length).toBe(5);
    expect(get(MapId.DESERT).spawners.length).toBe(5);
    expect(get(MapId.LAVA).spawners.length).toBe(6);
  });

  it('woods mix is 2 wolf + 2 bandit + 1 shaman', () => {
    const kinds = get(MapId.WOODS).spawners.map((z) => z.enemyKind);
    expect(kinds.filter((k) => k === EnemyKindId.WOLF).length).toBe(2);
    expect(kinds.filter((k) => k === EnemyKindId.BANDIT_SPEARMAN).length).toBe(2);
    expect(kinds.filter((k) => k === EnemyKindId.GOBLIN_SHAMAN).length).toBe(1);
  });

  it('zones are tuned within spec and start empty', () => {
    for (const id of WILD_IDS) {
      const map = get(id);
      const allowed = MAP_TABLE[id].enemies;
      for (const z of map.spawners) {
        expect(allowed).toContain(z.enemyKind);
        expect(z.radius).toBeGreaterThanOrEqual(4);
        expect(z.radius).toBeLessThanOrEqual(6);
        expect(z.maxAlive).toBeGreaterThanOrEqual(3);
        expect(z.maxAlive).toBeLessThanOrEqual(5);
        expect(z.respawnTicks).toBeGreaterThanOrEqual(secondsToTicks(8));
        expect(z.respawnTicks).toBeLessThanOrEqual(secondsToTicks(15));
        expect(z.cooldown).toBe(0);
        expect(z.alive).toEqual([]);
        expect(walkableAt(map, z.x, z.y)).toBe(true);
      }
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

  it('scrap debris nodes cluster near the wreck; ship debris decor exists', () => {
    const wreck = map.wreck as { x: number; y: number };
    const cx = wreck.x + 3;
    const cy = wreck.y + 2;
    for (const n of map.nodes.filter((n) => n.kind === NodeKind.SCRAP_DEBRIS)) {
      expect(Math.hypot(n.x - cx, n.y - cy)).toBeLessThanOrEqual(14);
    }
    const debris = map.decorations.filter(
      (d) =>
        d.kind === DecorKind.SHIP_DEBRIS_A ||
        d.kind === DecorKind.SHIP_DEBRIS_B ||
        d.kind === DecorKind.SHIP_DEBRIS_C
    );
    expect(debris.length).toBeGreaterThanOrEqual(6);
  });

  it('decor density is meadow-scale', () => {
    expect(map.decorations.length).toBeGreaterThanOrEqual(70);
    expect(map.decorations.length).toBeLessThanOrEqual(120);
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
      [MapId.WOODS]: [240, 330],
      [MapId.SNOW]: [200, 280],
      [MapId.DESERT]: [170, 250],
      [MapId.LAVA]: [160, 235],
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
  });
});
