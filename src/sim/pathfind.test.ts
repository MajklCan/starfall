/**
 * Tests for src/sim/pathfind.ts — the enemy routing that lets chasers find a
 * ford across a river / a ramp up a cliff instead of grinding into the bank.
 *
 * Two layers:
 *  - PURE: drive a circle with pathHeading + world.moveCircle (no ECS/combat)
 *    across a hand-built barrier, and contrast with the old straight-line chase
 *    that provably gets stuck.
 *  - WIRING: a real enemy in CHASE (enemySystem) crosses a barrier to the
 *    player. combat is mocked (same seam as enemies.test.ts) so the assertion is
 *    purely about locomotion.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnemyKindId, EnemyState, MapId, TileKind, type MapIdValue } from './ids';
import type { EnemyDef, MapData, SimWorld } from './types';
import { moveCircle } from './world';
import { lineOfWalk, pathHeading } from './pathfind';

// ── combat mock (locomotion is the unit under test) ─────────────────────────

const combatMock = vi.hoisted(() => ({
  damagePlayer: vi.fn((..._args: unknown[]) => undefined),
  spawnProjectile: vi.fn((..._args: unknown[]) => -1),
}));
vi.mock('./combat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./combat')>();
  return { ...actual, damagePlayer: combatMock.damagePlayer, spawnProjectile: combatMock.spawnProjectile };
});

// ── Synthetic maps ───────────────────────────────────────────────────────────

const W = 40;
const H = 40;
const R = 0.35; // enemy collision radius

function blankMap(id: MapIdValue = MapId.WOODS): MapData {
  return {
    id,
    width: W,
    height: H,
    tiles: new Uint8Array(W * H).fill(TileKind.GRASS),
    walkability: new Uint8Array(W * H).fill(1),
    elevation: new Uint8Array(W * H),
    decorations: [],
    nodes: [],
    spawners: [],
    waystone: { x: 2, y: 2 },
    playerSpawn: { x: 2, y: 2 },
  };
}

/** A river down column x=20, the only ford at rows 2–5 (far off the y=20 line
 *  between mover and goal — so the straight path is fully blocked). */
function riverMap(): MapData {
  const m = blankMap();
  for (let y = 0; y < H; y++) {
    if (y >= 2 && y <= 5) continue; // ford
    const i = y * W + 20;
    m.walkability[i] = 0;
    m.tiles[i] = TileKind.WATER;
  }
  return m;
}

/** A 2-step cliff down column x=20 (level 0 left, level 2 right → an
 *  |Δelev| ≥ 2 wall everywhere), with a 1-step ramp at rows 2–4. */
function cliffMap(): MapData {
  const m = blankMap();
  for (let i = 0; i < m.elevation.length; i++) {
    m.elevation[i] = (i % W) < 20 ? 0 : 2;
  }
  for (const y of [2, 3, 4]) m.elevation[y * W + 20] = 1; // ramp step between 0 and 2
  return m;
}

// ── Movement harnesses ───────────────────────────────────────────────────────

interface Trace {
  x: number;
  y: number;
  reached: boolean;
  crossed: boolean; // ever got past the x=20 barrier
  ticks: number;
}

/** Step a circle toward the goal using pathHeading, like a routed enemy. */
function followRouted(
  map: MapData,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  speed: number,
  maxTicks: number
): Trace {
  let x = sx;
  let y = sy;
  let crossed = false;
  const stepLen = speed / 20;
  for (let t = 0; t < maxTicks; t++) {
    if (Math.hypot(gx - x, gy - y) < 0.6) return { x, y, reached: true, crossed, ticks: t };
    const h = pathHeading(map, x, y, gx, gy, R);
    if (h.x === 0 && h.y === 0) return { x, y, reached: true, crossed, ticks: t };
    const m = moveCircle(map, x, y, h.x * stepLen, h.y * stepLen, R);
    x = m.x;
    y = m.y;
    if (x > 21) crossed = true;
  }
  return { x, y, reached: false, crossed, ticks: maxTicks };
}

/** The OLD behaviour: always head straight at the goal (no routing). */
function followStraight(
  map: MapData,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  speed: number,
  maxTicks: number
): Trace {
  let x = sx;
  let y = sy;
  let crossed = false;
  const stepLen = speed / 20;
  for (let t = 0; t < maxTicks; t++) {
    const dx = gx - x;
    const dy = gy - y;
    const d = Math.hypot(dx, dy);
    if (d < 0.6) return { x, y, reached: true, crossed, ticks: t };
    const m = moveCircle(map, x, y, (dx / d) * stepLen, (dy / d) * stepLen, R);
    x = m.x;
    y = m.y;
    if (x > 21) crossed = true;
  }
  return { x, y, reached: false, crossed, ticks: maxTicks };
}

// ── lineOfWalk ───────────────────────────────────────────────────────────────

describe('lineOfWalk', () => {
  it('is clear across open ground and blocked across a wall', () => {
    const open = blankMap();
    expect(lineOfWalk(open, 4, 4, 34, 34, R)).toBe(true);

    const river = riverMap();
    // (10,20)→(30,20) crosses the river off the ford.
    expect(lineOfWalk(river, 10, 20, 30, 20, R)).toBe(false);
    // A segment entirely on the left bank stays clear.
    expect(lineOfWalk(river, 6, 10, 6, 30, R)).toBe(true);
  });

  it('is blocked across a 2-step cliff but clear along a ramp row', () => {
    const cliff = cliffMap();
    expect(lineOfWalk(cliff, 10, 20, 30, 20, R)).toBe(false); // 0→2 wall
    expect(lineOfWalk(cliff, 18, 3, 22, 3, R)).toBe(true); // along the ramp
  });
});

// ── pathHeading ──────────────────────────────────────────────────────────────

describe('pathHeading', () => {
  it('returns the straight unit heading on open ground (a flat-map no-op)', () => {
    const open = blankMap();
    const h = pathHeading(open, 10, 10, 16, 18, R);
    const d = Math.hypot(6, 8);
    expect(h.x).toBeCloseTo(6 / d, 6);
    expect(h.y).toBeCloseTo(8 / d, 6);
  });

  it('steers off the direct line toward the ford when a river blocks it', () => {
    const river = riverMap();
    // Mover on the left bank at y=20; ford is up at rows 2–5 → heading must
    // carry a strong upward (−y) component, not point straight east into water.
    const h = pathHeading(river, 18, 20, 30, 20, R);
    expect(h.y).toBeLessThan(-0.2);
  });

  it('is deterministic: identical inputs give an identical heading', () => {
    const a = pathHeading(riverMap(), 18, 20, 30, 20, R);
    const b = pathHeading(riverMap(), 18, 20, 30, 20, R);
    expect(b).toEqual(a);
  });
});

// ── Routing across barriers (pure) ───────────────────────────────────────────

describe('routing across a river', () => {
  it('a routed mover finds the ford and reaches the far bank', () => {
    const river = riverMap();
    const trace = followRouted(river, 10, 20, 30, 20, 4.2, 1500);
    expect(trace.crossed).toBe(true);
    expect(trace.reached).toBe(true);
  });

  it('the old straight-line chase gets stuck on the near bank', () => {
    const river = riverMap();
    const trace = followStraight(river, 10, 20, 30, 20, 4.2, 1500);
    expect(trace.reached).toBe(false);
    expect(trace.crossed).toBe(false);
    expect(trace.x).toBeLessThan(20); // pinned against the water
  });
});

describe('routing up a cliff', () => {
  it('a routed mover finds the ramp and reaches the high plateau', () => {
    const cliff = cliffMap();
    const trace = followRouted(cliff, 10, 20, 30, 20, 4.2, 1500);
    expect(trace.crossed).toBe(true);
    expect(trace.reached).toBe(true);
  });

  it('the old straight-line chase cannot climb the 2-step face', () => {
    const cliff = cliffMap();
    const trace = followStraight(cliff, 10, 20, 30, 20, 4.2, 1500);
    expect(trace.reached).toBe(false);
    expect(trace.x).toBeLessThan(20);
  });
});

// ── Wiring: a chasing enemy crosses a barrier ────────────────────────────────

describe('enemySystem chase routing', () => {
  // Lazy imports so the combat mock is installed before the sim graph loads.
  interface Sim {
    createSimWorld: typeof import('./world').createSimWorld;
    enemySystem: typeof import('./enemies').enemySystem;
    spawnEnemy: typeof import('./enemies').spawnEnemy;
    ENEMY_TABLE: EnemyDef[];
    Position: typeof import('./components').Position;
    EnemyC: typeof import('./components').EnemyC;
  }
  let sim: Sim | null = null;
  async function loadSim(): Promise<Sim> {
    const [world, enemies, defs, components] = await Promise.all([
      import('./world'),
      import('./enemies'),
      import('./defs/enemy-defs'),
      import('./components'),
    ]);
    sim = {
      createSimWorld: world.createSimWorld,
      enemySystem: enemies.enemySystem,
      spawnEnemy: enemies.spawnEnemy,
      ENEMY_TABLE: defs.ENEMY_TABLE as EnemyDef[],
      Position: components.Position,
      EnemyC: components.EnemyC,
    };
    return sim;
  }

  const WOLF = EnemyKindId.WOLF;
  let original: EnemyDef | undefined;

  function baseDef(over: Partial<EnemyDef>): EnemyDef {
    return {
      id: WOLF,
      name: 'Router Wolf',
      map: MapId.WOODS,
      boss: false,
      maxHp: 30,
      damage: 5,
      attackKind: 'melee',
      attackRange: 0.9,
      attackCooldownTicks: 20,
      moveSpeed: 4.2,
      aggroRadius: 100, // aggro across the barrier (distance-based)
      leashRadius: 100, // never leash during the long detour
      xp: 1,
      goldMin: 0,
      goldMax: 0,
      dropChance: 0,
      dropTiers: [0],
      radius: R,
      scale: 1,
      ...over,
    };
  }

  /** Build a river world with `def` pinned at WOLF and a chaser across it. */
  function chaseAcrossRiver(def: EnemyDef): { s: Sim; world: SimWorld; eid: number } {
    const s = sim as Sim;
    original = s.ENEMY_TABLE[WOLF] as EnemyDef | undefined;
    s.ENEMY_TABLE[WOLF] = def;
    const world = s.createSimWorld(7);
    world.maps[MapId.WOODS] = riverMap();
    world.mapId = MapId.WOODS;
    s.Position.x[world.player.eid] = 30; // player on the far bank
    s.Position.y[world.player.eid] = 20;
    const eid = s.spawnEnemy(world, WOLF, 10, 20); // chaser on the near bank
    return { s, world, eid };
  }

  afterEach(() => {
    if (sim && original) sim.ENEMY_TABLE[WOLF] = original;
    vi.clearAllMocks();
  });

  it('a generic chaser pursues the player across a river instead of stalling', async () => {
    await loadSim();
    const { s, world, eid } = chaseAcrossRiver(baseDef({ name: 'Generic Wolf' }));
    for (let t = 0; t < 1500; t++) s.enemySystem(world);

    expect(s.Position.x[eid]).toBeGreaterThan(22); // crossed the river
    expect(Math.hypot(30 - s.Position.x[eid], 20 - s.Position.y[eid])).toBeLessThan(2);
    expect(s.EnemyC.state[eid]).toBe(EnemyState.ATTACK);
  });

  it('a pack-lunge enemy routes around the river before trying to orbit', async () => {
    await loadSim();
    // requireAllies → a LONE wolf never commits a lunge; it orbits a standoff
    // point near the player. Across a river that point is unreachable, so the
    // pre-fix behavior milled against the near bank. It must route around first.
    const { s, world, eid } = chaseAcrossRiver(
      baseDef({
        name: 'Pack Wolf',
        lunge: {
          standoff: 1.6,
          dashSpeed: 9,
          windupTicks: 6,
          dashTicks: 7,
          dashRange: 2.8,
          recoverTicks: 10,
          cooldownS: 2.5,
          packRadius: 4,
          requireAllies: true,
        },
      })
    );
    for (let t = 0; t < 1500; t++) s.enemySystem(world);

    expect(s.Position.x[eid]).toBeGreaterThan(22); // crossed, not stuck on the bank
    expect(Math.hypot(30 - s.Position.x[eid], 20 - s.Position.y[eid])).toBeLessThan(3);
  });
});
