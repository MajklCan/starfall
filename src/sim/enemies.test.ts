/**
 * Tests for src/sim/enemies.ts (sim-enemies agent).
 *
 * Isolation notes (parallel-agent build):
 * - combat.ts is owned by sim-combat and may still be a stub here, so
 *   damagePlayer/spawnProjectile are mocked — the contract seam we must hit.
 * - ENEMY_TABLE is owned by sim-enemies-defs and may be the 1-entry stub OR the
 *   full 16-entry table when this runs. Tests PIN the defs they need (restoring
 *   originals after each test) so assertions stay deterministic either way.
 * - map-gen is owned by sim-mapgen; tests inject synthetic flat maps instead of
 *   relying on generated geometry.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { addComponent, addEntity, hasComponent } from 'bitecs';
import { secondsToTicks } from '../config';
import {
  BossTag,
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  ProjectileC,
  enemyQuery,
  projectileQuery,
} from './components';
import {
  EnemyKindId,
  EnemyState,
  MapId,
  ProjectileKind,
  TileKind,
  type MapIdValue,
} from './ids';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { despawnMapEntities, enemySystem, spawnEnemy, spawnerSystem } from './enemies';
import { createSimWorld, distSq, step } from './world';
import type { EnemyDef, MapData, SimWorld, SpawnerZone } from './types';

// ── combat.ts mock (stable signatures; behavior may not be landed yet) ──────

const combatMock = vi.hoisted(() => ({
  damagePlayer: vi.fn((..._args: unknown[]) => undefined),
  spawnProjectile: vi.fn((..._args: unknown[]) => -1),
}));

vi.mock('./combat', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./combat')>();
  return {
    ...actual,
    damagePlayer: combatMock.damagePlayer,
    spawnProjectile: combatMock.spawnProjectile,
  };
});

// ── ENEMY_TABLE pinning ─────────────────────────────────────────────────────

const originalTableLength = ENEMY_TABLE.length;
const replacedDefs = new Map<number, EnemyDef | undefined>();

function makeDef(overrides: Partial<EnemyDef> & { id: EnemyDef['id'] }): EnemyDef {
  return {
    name: 'Test Enemy',
    map: MapId.WOODS,
    boss: false,
    maxHp: 30,
    damage: 6,
    attackKind: 'melee',
    attackRange: 0.9,
    attackCooldownTicks: 20,
    moveSpeed: 3.6,
    aggroRadius: 6,
    leashRadius: 14,
    xp: 12,
    goldMin: 2,
    goldMax: 6,
    dropChance: 0.1,
    dropTiers: [0],
    radius: 0.4,
    scale: 1,
    ...overrides,
  };
}

/** Install a known def at its id, remembering whatever was there before. */
function pinDef(def: EnemyDef): EnemyDef {
  if (!replacedDefs.has(def.id)) {
    replacedDefs.set(def.id, ENEMY_TABLE[def.id] as EnemyDef | undefined);
  }
  ENEMY_TABLE[def.id] = def;
  return def;
}

const WOLF_DEF = makeDef({ id: EnemyKindId.WOLF, name: 'Test Wolf' });
const SHAMAN_DEF = makeDef({
  id: EnemyKindId.GOBLIN_SHAMAN,
  name: 'Test Shaman',
  attackKind: 'ranged',
  attackRange: 4.5,
  attackCooldownTicks: 40,
  damage: 8,
  projectileSpeed: 7,
  projectileKind: ProjectileKind.FIREBALL,
});
const BOSS_DEF = makeDef({
  id: EnemyKindId.TREANT_BOSS,
  name: 'Test Treant',
  boss: true,
  maxHp: 400,
  damage: 20,
  attackRange: 1.2,
  attackCooldownTicks: 30,
  moveSpeed: 2.5,
  aggroRadius: 10,
  leashRadius: 30,
  projectileSpeed: 6,
  projectileKind: ProjectileKind.ROCK,
  scale: 2,
});

afterEach(() => {
  for (const [id, orig] of replacedDefs) {
    if (orig) ENEMY_TABLE[id] = orig;
  }
  // Defs pinned past the original length (stub table) vanish with the truncate.
  ENEMY_TABLE.length = originalTableLength;
  replacedDefs.clear();
  vi.clearAllMocks();
});

// ── World helpers ───────────────────────────────────────────────────────────

function makeFlatMap(
  id: MapIdValue,
  spawners: SpawnerZone[] = [],
  bossArena?: { x: number; y: number }
): MapData {
  const width = 64;
  const height = 64;
  return {
    id,
    width,
    height,
    tiles: new Uint8Array(width * height).fill(TileKind.GRASS),
    elevation: new Uint8Array(width * height),
    walkability: new Uint8Array(width * height).fill(1),
    decorations: [],
    nodes: [],
    spawners,
    waystone: { x: 4, y: 60 },
    playerSpawn: { x: 32, y: 32 },
    ...(bossArena ? { bossArena } : {}),
  };
}

function setPlayer(world: SimWorld, x: number, y: number): void {
  const eid = world.player.eid;
  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
}

/** Fresh world parked on a synthetic, fully-walkable Greenwood. */
function setupWild(
  spawners: SpawnerZone[] = [],
  bossArena?: { x: number; y: number }
): SimWorld {
  const world = createSimWorld(1234);
  world.paused = false;
  world.maps[MapId.WOODS] = makeFlatMap(MapId.WOODS, spawners, bossArena);
  world.mapId = MapId.WOODS;
  setPlayer(world, 4, 4); // far corner: nothing aggros unless a test moves them
  return world;
}

function makeZone(overrides: Partial<SpawnerZone> = {}): SpawnerZone {
  return {
    x: 20,
    y: 20,
    radius: 4,
    enemyKind: EnemyKindId.WOLF,
    maxAlive: 3,
    respawnTicks: 5,
    cooldown: 0,
    alive: [],
    ...overrides,
  };
}

// ── spawnEnemy ──────────────────────────────────────────────────────────────

describe('spawnEnemy', () => {
  it('creates a queryable enemy with the full component set', () => {
    const def = pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 22, 3);

    expect([...enemyQuery(world.ecs)]).toContain(eid);
    expect(Position.x[eid]).toBe(20);
    expect(Position.y[eid]).toBe(22);
    expect(PrevPosition.x[eid]).toBe(20);
    expect(PrevPosition.y[eid]).toBe(22);
    expect(Health.hp[eid]).toBe(def.maxHp);
    expect(Health.max[eid]).toBe(def.maxHp);
    expect(EnemyC.kind[eid]).toBe(EnemyKindId.WOLF);
    expect(EnemyC.state[eid]).toBe(EnemyState.WANDER);
    expect(EnemyC.anchorX[eid]).toBe(20);
    expect(EnemyC.anchorY[eid]).toBe(22);
    expect(EnemyC.spawnerIdx[eid]).toBe(3);
    expect(EnemyC.enraged[eid]).toBe(0);
    expect(HurtFlash.ticks[eid]).toBe(0);
    expect(hasComponent(world.ecs, BossTag, eid)).toBe(false);
  });

  it('defaults spawnerIdx to 255 and tags bosses with BossTag', () => {
    pinDef(BOSS_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 30, 30);
    expect(EnemyC.spawnerIdx[eid]).toBe(255);
    expect(hasComponent(world.ecs, BossTag, eid)).toBe(true);
  });
});

// ── Aggro / chase / melee ───────────────────────────────────────────────────

describe('enemySystem — aggro, chase, melee attack', () => {
  it('aggros a wandering enemy when the player comes close, then chases over ticks', () => {
    const def = pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    // Inside aggro radius, outside attack range.
    const startDist = Math.min(def.aggroRadius - 1.5, def.attackRange + 3);
    setPlayer(world, 20 + startDist, 20);

    step(world);
    expect(EnemyC.state[eid]).toBe(EnemyState.CHASE);

    const distAfter1 = Math.sqrt(distSq(Position.x[eid], Position.y[eid], 20 + startDist, 20));
    expect(distAfter1).toBeLessThan(startDist);

    for (let t = 0; t < 10; t++) step(world);
    const distAfter11 = Math.sqrt(distSq(Position.x[eid], Position.y[eid], 20 + startDist, 20));
    expect(distAfter11).toBeLessThan(distAfter1);
    // Player is due east of the wolf → facing E (dir 0).
    expect(Facing.dir[eid]).toBe(0);
  });

  it('melee-attacks the player on cooldown once in range', () => {
    const def = pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    setPlayer(world, 20 + def.attackRange + 2, 20);

    const callTicks: number[] = [];
    let seen = 0;
    for (let t = 0; t < 200 && callTicks.length < 2; t++) {
      step(world);
      if (combatMock.damagePlayer.mock.calls.length > seen) {
        seen = combatMock.damagePlayer.mock.calls.length;
        callTicks.push(t);
      }
    }

    expect(callTicks.length).toBe(2);
    expect(EnemyC.state[eid]).toBe(EnemyState.ATTACK);
    // Contract: melee calls damagePlayer(def.damage), sourced at the enemy.
    const firstCall = combatMock.damagePlayer.mock.calls[0];
    expect(firstCall[1]).toBe(def.damage);
    expect(firstCall[2]).toBeCloseTo(Position.x[eid], 1);
    expect(firstCall[3]).toBeCloseTo(Position.y[eid], 1);
    // Attacks spaced exactly by the def cooldown.
    expect(callTicks[1] - callTicks[0]).toBe(def.attackCooldownTicks);
  });

  it('does not aggro while the player is respawning, and breaks off an active chase', () => {
    pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    setPlayer(world, 22, 20); // well inside aggro radius
    world.player.respawnTicks = 100;

    enemySystem(world);
    expect(EnemyC.state[eid]).not.toBe(EnemyState.CHASE);
    expect(EnemyC.state[eid]).not.toBe(EnemyState.ATTACK);

    EnemyC.state[eid] = EnemyState.CHASE; // pretend it was mid-chase when the player died
    enemySystem(world);
    expect(EnemyC.state[eid]).toBe(EnemyState.WANDER);
    expect(combatMock.damagePlayer).not.toHaveBeenCalled();
  });
});

// ── Ranged attack ───────────────────────────────────────────────────────────

describe('enemySystem — ranged attack', () => {
  it('spawns an enemy projectile with def stats, source 1 and range attackRange+2', () => {
    const def = pinDef(SHAMAN_DEF);
    const world = setupWild();
    spawnEnemy(world, EnemyKindId.GOBLIN_SHAMAN, 20, 20);
    setPlayer(world, 23, 20); // within attack range 4.5, due east

    enemySystem(world);

    expect(combatMock.spawnProjectile).toHaveBeenCalledTimes(1);
    const call = combatMock.spawnProjectile.mock.calls[0] as unknown[];
    expect(call[1]).toBeCloseTo(20, 5); // fired from the shaman
    expect(call[2]).toBeCloseTo(20, 5);
    expect(call[3]).toBeCloseTo(1, 5); // normalized dir toward player
    expect(call[4]).toBeCloseTo(0, 5);
    expect(call[5]).toEqual({
      speed: def.projectileSpeed,
      damage: def.damage,
      range: def.attackRange + 2,
      source: 1,
      kind: def.projectileKind,
    });
    expect(combatMock.damagePlayer).not.toHaveBeenCalled();
  });
});

// ── Leash ───────────────────────────────────────────────────────────────────

describe('enemySystem — leash', () => {
  it('heals fully, sprints home ignoring the player, and resumes wandering', () => {
    const def = pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 10, 30); // anchor (10,30)
    // Dragged beyond the leash radius mid-chase, hurt.
    const farX = 10 + def.leashRadius + 2;
    Position.x[eid] = farX;
    Position.y[eid] = 30;
    Health.hp[eid] = 5;
    EnemyC.state[eid] = EnemyState.CHASE;
    // Player sits near the homeward path, inside aggro radius of it.
    setPlayer(world, 18, 28);

    enemySystem(world);
    expect(EnemyC.state[eid]).toBe(EnemyState.LEASH);
    expect(Health.hp[eid]).toBe(def.maxHp); // full heal on reset

    const start = Position.x[eid];
    enemySystem(world);
    const homewardStep = start - Position.x[eid];
    // 1.5× sprint: noticeably faster than one chase-speed tick.
    expect(homewardStep).toBeGreaterThan((def.moveSpeed / 20) * 1.2);

    let ticks = 0;
    while (EnemyC.state[eid] === EnemyState.LEASH && ticks < 600) {
      enemySystem(world);
      // Never re-aggros mid-leash even when passing the player.
      expect(EnemyC.state[eid]).not.toBe(EnemyState.CHASE);
      expect(EnemyC.state[eid]).not.toBe(EnemyState.ATTACK);
      ticks++;
    }
    expect(ticks).toBeLessThan(600);
    expect(EnemyC.state[eid]).toBe(EnemyState.WANDER);
    const dHome = Math.sqrt(distSq(Position.x[eid], Position.y[eid], 10, 30));
    expect(dHome).toBeLessThan(1);
    expect(combatMock.damagePlayer).not.toHaveBeenCalled();
  });
});

// ── Spawners ────────────────────────────────────────────────────────────────

describe('spawnerSystem', () => {
  it('fills a zone up to maxAlive at walkable points inside the radius', () => {
    pinDef(WOLF_DEF);
    const zone = makeZone();
    const world = setupWild([zone]);

    for (let t = 0; t < 40; t++) spawnerSystem(world);

    expect(zone.alive.length).toBe(zone.maxAlive);
    expect([...enemyQuery(world.ecs)].length).toBe(zone.maxAlive);
    for (const eid of zone.alive) {
      const d = Math.sqrt(distSq(Position.x[eid], Position.y[eid], zone.x, zone.y));
      expect(d).toBeLessThanOrEqual(zone.radius + 0.01);
      expect(EnemyC.spawnerIdx[eid]).toBe(0);
    }
  });

  it('prunes dead eids and tops the zone back up after the cooldown', () => {
    pinDef(WOLF_DEF);
    const zone = makeZone();
    const world = setupWild([zone]);
    for (let t = 0; t < 40; t++) spawnerSystem(world);

    const dead = zone.alive[0];
    Health.hp[dead] = 0;
    for (let t = 0; t < zone.respawnTicks + 3; t++) spawnerSystem(world);

    expect(zone.alive.length).toBe(zone.maxAlive);
    expect(zone.alive).not.toContain(dead);
    for (const eid of zone.alive) expect(Health.hp[eid]).toBeGreaterThan(0);
  });

  it('is a no-op on the BASE map', () => {
    pinDef(WOLF_DEF);
    const world = createSimWorld(99);
    world.paused = false;
    const zone = makeZone();
    world.maps[MapId.BASE] = makeFlatMap(MapId.BASE, [zone]);
    world.mapId = MapId.BASE;

    for (let t = 0; t < 30; t++) spawnerSystem(world);
    expect(zone.alive.length).toBe(0);
    expect([...enemyQuery(world.ecs)].length).toBe(0);
  });

  it('spawns the boss once at the arena with event + roar, never duplicating it', () => {
    pinDef(BOSS_DEF);
    const world = setupWild([], { x: 50, y: 50 });

    spawnerSystem(world);
    expect(world.bossEid).not.toBe(-1);
    expect(hasComponent(world.ecs, BossTag, world.bossEid)).toBe(true);
    expect(Position.x[world.bossEid]).toBe(50);
    expect(Position.y[world.bossEid]).toBe(50);
    expect(
      world.events.some(
        (e) => e.kind === 'bossSpawned' && e.eid === world.bossEid && e.enemyKind === EnemyKindId.TREANT_BOSS
      )
    ).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'boss_roar')).toBe(true);

    for (let t = 0; t < 10; t++) spawnerSystem(world);
    expect([...enemyQuery(world.ecs)].length).toBe(1);
  });

  it('never respawns a boss that was already killed this save', () => {
    pinDef(BOSS_DEF);
    const world = setupWild([], { x: 50, y: 50 });
    world.bossesKilled[MapId.WOODS] = true;

    for (let t = 0; t < 10; t++) spawnerSystem(world);
    expect(world.bossEid).toBe(-1);
    expect([...enemyQuery(world.ecs)].length).toBe(0);
  });
});

// ── Boss specials + enrage ──────────────────────────────────────────────────

describe('boss behavior', () => {
  function setupBossFight(): { world: SimWorld; eid: number } {
    pinDef(BOSS_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    // Engaged (inside aggro), outside melee reach, inside slam radius.
    setPlayer(world, 22, 20);
    return { world, eid };
  }

  it('fires a radial burst of 8 projectiles (10 when enraged) on special1Cd', () => {
    const { world, eid } = setupBossFight();
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 500;

    enemySystem(world);
    expect(combatMock.spawnProjectile).toHaveBeenCalledTimes(8);
    const opts = combatMock.spawnProjectile.mock.calls[0][5] as Record<string, unknown>;
    expect(opts['source']).toBe(1);
    expect(opts['kind']).toBe(BOSS_DEF.projectileKind);
    expect(EnemyC.special1Cd[eid]).toBe(secondsToTicks(6));

    // Enrage, then burst again: 10 projectiles.
    Health.hp[eid] = Health.max[eid] * 0.3;
    combatMock.spawnProjectile.mockClear();
    EnemyC.special1Cd[eid] = 0;
    enemySystem(world);
    expect(EnemyC.enraged[eid]).toBe(1);
    expect(combatMock.spawnProjectile).toHaveBeenCalledTimes(10);
  });

  it('slams for def.damage*1.8 when the player is within 2.6 tiles, else whiffs', () => {
    const { world, eid } = setupBossFight();
    EnemyC.special1Cd[eid] = 500;
    EnemyC.special2Cd[eid] = 0;

    enemySystem(world); // player at distance ~2 ≤ 2.6
    expect(combatMock.damagePlayer).toHaveBeenCalledTimes(1);
    expect(combatMock.damagePlayer.mock.calls[0][1]).toBeCloseTo(BOSS_DEF.damage * 1.8, 5);
    expect(EnemyC.special2Cd[eid]).toBe(secondsToTicks(9));

    // Out of slam range (still engaged): cooldown consumed, no damage.
    setPlayer(world, Position.x[eid] + 5, Position.y[eid]);
    combatMock.damagePlayer.mockClear();
    EnemyC.special2Cd[eid] = 0;
    enemySystem(world);
    expect(combatMock.damagePlayer).not.toHaveBeenCalled();
    expect(EnemyC.special2Cd[eid]).toBe(secondsToTicks(9));
  });

  it('enrages once below 35% hp with a boss_roar cue and +40% damage', () => {
    const { world, eid } = setupBossFight();
    EnemyC.special1Cd[eid] = 500;
    EnemyC.special2Cd[eid] = 500;
    Health.hp[eid] = Health.max[eid] * 0.34;

    enemySystem(world);
    expect(EnemyC.enraged[eid]).toBe(1);
    expect(world.soundCues.some((c) => c.kind === 'boss_roar')).toBe(true);

    // Enraged slam: ×1.8 slam multiplier × 1.4 enrage multiplier.
    EnemyC.special2Cd[eid] = 0;
    setPlayer(world, Position.x[eid] + 2, Position.y[eid]);
    combatMock.damagePlayer.mockClear();
    enemySystem(world);
    expect(combatMock.damagePlayer.mock.calls[0][1]).toBeCloseTo(BOSS_DEF.damage * 1.8 * 1.4, 5);
  });
});

// ── despawnMapEntities ──────────────────────────────────────────────────────

describe('despawnMapEntities', () => {
  it('removes every enemy and projectile and clears spawner alive lists', () => {
    pinDef(WOLF_DEF);
    const zone = makeZone();
    const world = setupWild([zone]);
    zone.alive.push(spawnEnemy(world, EnemyKindId.WOLF, 20, 20, 0));
    zone.alive.push(spawnEnemy(world, EnemyKindId.WOLF, 21, 21, 0));

    // Hand-rolled enemy projectile (spawnProjectile is mocked).
    const proj = addEntity(world.ecs);
    addComponent(world.ecs, ProjectileC, proj);
    addComponent(world.ecs, Position, proj);
    Position.x[proj] = 22;
    Position.y[proj] = 22;

    expect([...enemyQuery(world.ecs)].length).toBe(2);
    expect([...projectileQuery(world.ecs)].length).toBe(1);

    despawnMapEntities(world);

    expect([...enemyQuery(world.ecs)].length).toBe(0);
    expect([...projectileQuery(world.ecs)].length).toBe(0);
    expect(zone.alive.length).toBe(0);
    // The player survives the purge.
    expect(hasComponent(world.ecs, Position, world.player.eid)).toBe(true);
  });
});
