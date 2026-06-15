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
  StatusEffect,
  enemyQuery,
  projectileQuery,
} from './components';
import {
  BossPattern,
  EnemyKindId,
  EnemyState,
  MapId,
  ProjectileKind,
  TileKind,
  type BossPatternValue,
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
    stocked: false,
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

  it('does NOT refill mid-visit: a killed enemy is not replaced until re-entry', () => {
    pinDef(WOLF_DEF);
    const zone = makeZone();
    const world = setupWild([zone]);
    for (let t = 0; t < 40; t++) spawnerSystem(world);
    expect(zone.alive.length).toBe(zone.maxAlive);

    // Kill one. No amount of ticking should bring it back while we stay here.
    const dead = zone.alive[0];
    Health.hp[dead] = 0;
    for (let t = 0; t < zone.respawnTicks + 50; t++) spawnerSystem(world);

    expect(zone.alive.length).toBe(zone.maxAlive - 1);
    expect(zone.alive).not.toContain(dead);
  });

  it('restocks to maxAlive after leaving and re-entering the map', () => {
    pinDef(WOLF_DEF);
    const zone = makeZone();
    const world = setupWild([zone]);
    for (let t = 0; t < 40; t++) spawnerSystem(world);
    Health.hp[zone.alive[0]] = 0;
    spawnerSystem(world);
    expect(zone.alive.length).toBe(zone.maxAlive - 1);

    // Leaving the map clears the zone + its stocked flag…
    despawnMapEntities(world);
    expect(zone.alive.length).toBe(0);
    expect(zone.stocked).toBe(false);

    // …and re-entry (next tick on the map) fills it right back up.
    for (let t = 0; t < 40; t++) spawnerSystem(world);
    expect(zone.alive.length).toBe(zone.maxAlive);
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

// ── Soldier-boss (Mire Warden): sword + shield + charge + a lone arrow ───────

describe('soldier boss', () => {
  const SOLDIER_DEF = makeDef({
    id: EnemyKindId.MIRE_WARDEN_BOSS,
    name: 'Test Warden',
    boss: true,
    maxHp: 600,
    damage: 22,
    attackKind: 'melee',
    attackRange: 1.6,
    attackCooldownTicks: 24,
    projectileSpeed: 7,
    projectileKind: ProjectileKind.ARROW,
    moveSpeed: 2.4,
    aggroRadius: 10,
    leashRadius: 30,
    radius: 0.62,
    scale: 1.5,
    guard: { arcDeg: 140, blockMul: 0.4 },
    lunge: { standoff: 2.4, dashSpeed: 9, windupTicks: 11, dashTicks: 6, dashRange: 3.4, recoverTicks: 16, cooldownS: 3.2, melee: true },
    soldier: { arrowCooldownS: 4, arrowMinRange: 3, arrowMaxRange: 9 },
  });

  function setupWarden(px: number, py: number): { world: SimWorld; eid: number } {
    pinDef(SOLDIER_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.MIRE_WARDEN_BOSS, 20, 20);
    setPlayer(world, px, py);
    return { world, eid };
  }

  it('looses exactly ONE aimed arrow at mid range (no radial burst), shield up', () => {
    const { world, eid } = setupWarden(25, 20); // d = 5 ∈ [3, 9]
    EnemyC.special1Cd[eid] = 0; // no charge underway
    EnemyC.special2Cd[eid] = 500; // charge NOT ready (so it shoots, not charges)
    EnemyC.special3Cd[eid] = 0; // arrow ready

    enemySystem(world);

    // One shaft — not the 8-projectile caster burst.
    expect(combatMock.spawnProjectile).toHaveBeenCalledTimes(1);
    const opts = combatMock.spawnProjectile.mock.calls[0][5] as Record<string, unknown>;
    expect(opts['source']).toBe(1);
    expect(opts['kind']).toBe(ProjectileKind.ARROW);
    expect(EnemyC.special3Cd[eid]).toBe(secondsToTicks(4)); // arrow on cooldown
    expect(EnemyC.enraged[eid]).toBe(1); // shield stays raised while shooting
  });

  it('commits a telegraphed charge that DROPS the shield (exposed)', () => {
    const { world, eid } = setupWarden(22.5, 20); // d = 2.5 (charge band, < arrowMinRange)
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 0; // charge ready
    EnemyC.special3Cd[eid] = 0;

    enemySystem(world);

    expect(world.events.some((e) => e.kind === 'telegraph' && e.variant === 'charge')).toBe(true);
    expect(EnemyC.special1Cd[eid]).toBe(11 + 6 + 16); // full windup+dash+recover queued
    expect(EnemyC.special2Cd[eid]).toBe(secondsToTicks(3.2)); // re-arm
    expect(EnemyC.enraged[eid]).toBe(0); // SHIELD DOWN — open to frontal hits
    expect(combatMock.spawnProjectile).not.toHaveBeenCalled(); // a charge, not an arrow
  });

  it('never summons and never fires a radial burst, even enraged at point-blank', () => {
    const { world, eid } = setupWarden(21.5, 20); // d = 1.5, slam range for a caster
    Health.hp[eid] = Health.max[eid] * 0.3; // would-be enrage / specials window
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 0;
    EnemyC.special3Cd[eid] = 0;

    for (let t = 0; t < 30; t++) enemySystem(world);

    // No caster specials: no summon event ever, roster stays at the lone boss.
    expect(world.events.some((e) => e.kind === 'summon')).toBe(false);
    expect([...enemyQuery(world.ecs)].length).toBe(1);
    // In-tick enrage still roars once (latched on patternIdx, not `enraged`).
    expect(world.soundCues.some((c) => c.kind === 'boss_roar')).toBe(true);
    expect(EnemyC.patternIdx[eid]).toBe(1);
  });
});

// ── Bruiser boss (Korrgax): relentless long lunges, no summon, no projectiles ─

describe('bruiser boss', () => {
  const BRUISER_DEF = makeDef({
    id: EnemyKindId.KORRGAX_BOSS,
    name: 'Test Bruiser',
    boss: true,
    maxHp: 900,
    damage: 30,
    attackKind: 'melee',
    attackRange: 1.7,
    attackCooldownTicks: 22,
    moveSpeed: 4.8,
    aggroRadius: 10,
    leashRadius: 30,
    radius: 1.0,
    scale: 2,
    lunge: { standoff: 2.2, dashSpeed: 16, windupTicks: 6, dashTicks: 8, dashRange: 6.5, recoverTicks: 9, cooldownS: 2.2, relentless: true },
  });

  function setupBruiser(px: number, py: number): { world: SimWorld; eid: number } {
    pinDef(BRUISER_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.KORRGAX_BOSS, 20, 20);
    setPlayer(world, px, py);
    return { world, eid };
  }

  it('commits a relentless leaping lunge and NEVER fires a projectile burst', () => {
    const { world, eid } = setupBruiser(25, 20); // d = 5 ∈ the pounce band
    EnemyC.state[eid] = EnemyState.CHASE;
    let telegraphed = false;
    for (let i = 0; i < 10 && !telegraphed; i++) {
      enemySystem(world);
      telegraphed = world.events.some((e) => e.kind === 'telegraph' && e.variant === 'lunge');
    }
    expect(telegraphed).toBe(true); // a leaping pounce, not a radial burst
    expect(combatMock.spawnProjectile).not.toHaveBeenCalled(); // pure melee — no projectiles
  });

  it('a summon-LESS bruiser never fires any caster special, and still enrages below 35% hp', () => {
    const { world, eid } = setupBruiser(21, 20); // d = 1 (slam range for a caster)
    Health.hp[eid] = Health.max[eid] * 0.3;
    for (let t = 0; t < 30; t++) enemySystem(world);
    expect(world.events.some((e) => e.kind === 'summon')).toBe(false); // no adds (no summon cfg)
    expect([...enemyQuery(world.ecs)].length).toBe(1); // roster stays the lone boss
    expect(EnemyC.enraged[eid]).toBe(1); // standard boss enrage still applies
    expect(world.soundCues.some((c) => c.kind === 'boss_roar')).toBe(true);
  });

  it('a bruiser WITH a summon calls its troop (summon special fires) but still no projectiles', () => {
    pinDef(makeDef({
      ...BRUISER_DEF,
      summon: { kinds: [EnemyKindId.MAWKIN_HOWLER], count: 2, cooldownS: 7, max: 4 },
    }));
    pinDef(makeDef({ id: EnemyKindId.MAWKIN_HOWLER, name: 'Test Monkey', maxHp: 30, radius: 0.35, moveSpeed: 4.5 }));
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.KORRGAX_BOSS, 20, 20);
    setPlayer(world, 22, 20);
    EnemyC.state[eid] = EnemyState.CHASE;
    EnemyC.special3Cd[eid] = 0; // summon ready
    let summoned = false;
    for (let i = 0; i < 10 && !summoned; i++) {
      enemySystem(world);
      summoned = world.events.some((e) => e.kind === 'summon' && e.enemyKind === EnemyKindId.MAWKIN_HOWLER);
    }
    expect(summoned).toBe(true); // the monkey troop answers the call
    expect(combatMock.spawnProjectile).not.toHaveBeenCalled(); // still no projectile bursts
  });
});

// ── Effects: chill, burn, summons, patterns ─────────────────────────────────

describe('enemy on-hit effects', () => {
  it('a chilling melee enemy slows the player on a connecting hit', () => {
    const def = pinDef(
      makeDef({ id: EnemyKindId.WOLF, name: 'Frost Test', onHitSlow: { mul: 0.5, durationS: 2 } })
    );
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    setPlayer(world, 20 + def.attackRange, 20);
    EnemyC.atkCd[eid] = 0;

    enemySystem(world);

    expect(combatMock.damagePlayer).toHaveBeenCalled();
    expect(StatusEffect.slowTicks[world.player.eid]).toBeGreaterThan(0);
    expect(StatusEffect.slowMul[world.player.eid]).toBeCloseTo(0.5, 5);
  });

  it('a chilled enemy chases more slowly than an unchilled one', () => {
    pinDef(WOLF_DEF);
    const world = setupWild();
    const fast = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    const slow = spawnEnemy(world, EnemyKindId.WOLF, 20, 24);
    EnemyC.state[fast] = EnemyState.CHASE;
    EnemyC.state[slow] = EnemyState.CHASE;
    StatusEffect.slowTicks[slow] = 100;
    StatusEffect.slowMul[slow] = 0.5;
    setPlayer(world, 30, 22); // east of both, inside aggro, outside attack range

    const fx0 = Position.x[fast];
    const sx0 = Position.x[slow];
    enemySystem(world);
    const fastStep = Position.x[fast] - fx0;
    const slowStep = Position.x[slow] - sx0;

    expect(fastStep).toBeGreaterThan(0);
    expect(slowStep).toBeGreaterThan(0);
    expect(slowStep).toBeLessThan(fastStep);
  });
});

describe('boss variety', () => {
  const SUMMONER = makeDef({
    id: EnemyKindId.TREANT_BOSS,
    name: 'Test Summoner',
    boss: true,
    maxHp: 400,
    moveSpeed: 2.5,
    aggroRadius: 10,
    leashRadius: 30,
    projectileSpeed: 6,
    projectileKind: ProjectileKind.ROCK,
    scale: 2,
    onHitSlow: { mul: 0.5, durationS: 2 },
    summon: { kinds: [EnemyKindId.WOLF], count: 2, cooldownS: 10, max: 2 },
  });

  it('summons helper units on special3 while engaged, capped at max', () => {
    pinDef(SUMMONER);
    pinDef(WOLF_DEF);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 22, 20); // engaged
    EnemyC.special1Cd[eid] = 500;
    EnemyC.special2Cd[eid] = 500;
    EnemyC.special3Cd[eid] = 0;

    const before = [...enemyQuery(world.ecs)].length;
    enemySystem(world);
    expect([...enemyQuery(world.ecs)].length).toBe(before + 2);
    expect(world.events.some((e) => e.kind === 'summon')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'boss_summon')).toBe(true);

    // Already at cap (max 2): a second wave adds nothing.
    EnemyC.special3Cd[eid] = 0;
    const mid = [...enemyQuery(world.ecs)].length;
    enemySystem(world);
    expect([...enemyQuery(world.ecs)].length).toBe(mid);
  });

  it('attaches the boss on-hit slow to every pattern projectile', () => {
    pinDef(SUMMONER);
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 22, 20);
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 500;
    EnemyC.special3Cd[eid] = 500;

    enemySystem(world);
    expect(combatMock.spawnProjectile).toHaveBeenCalledTimes(8); // default RADIAL
    const opts = combatMock.spawnProjectile.mock.calls[0][5] as Record<string, unknown>;
    expect(opts['slowMul']).toBe(0.5);
    expect(opts['slowTicks']).toBe(secondsToTicks(2));
  });
});

describe('boss patterns (special1)', () => {
  const patternBoss = (patterns: BossPatternValue[]): EnemyDef =>
    makeDef({
      id: EnemyKindId.TREANT_BOSS,
      name: 'Pattern Boss',
      boss: true,
      maxHp: 400,
      moveSpeed: 2.5,
      aggroRadius: 10,
      leashRadius: 30,
      projectileSpeed: 6,
      projectileKind: ProjectileKind.ROCK,
      scale: 2,
      patterns,
    });

  /** Fire one special1 cast in isolation; return the projectile count. */
  function fireSpecial1(world: SimWorld, eid: number): number {
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 500;
    EnemyC.special3Cd[eid] = 500;
    combatMock.spawnProjectile.mockClear();
    enemySystem(world);
    return combatMock.spawnProjectile.mock.calls.length;
  }

  it('SPIRAL fires 3 arms and advances patternPhase', () => {
    pinDef(patternBoss([BossPattern.SPIRAL]));
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 24, 20);
    const phase0 = EnemyC.patternPhase[eid];
    expect(fireSpecial1(world, eid)).toBe(3);
    expect(EnemyC.patternPhase[eid]).toBeGreaterThan(phase0);
  });

  it('AIMED_VOLLEY fires a tight 5-shot cluster', () => {
    pinDef(patternBoss([BossPattern.AIMED_VOLLEY]));
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 25, 20);
    expect(fireSpecial1(world, eid)).toBe(5);
  });

  it('ARC_SPREAD fires a 7-shot fan', () => {
    pinDef(patternBoss([BossPattern.ARC_SPREAD]));
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 25, 20);
    expect(fireSpecial1(world, eid)).toBe(7);
  });

  it('cycles patternIdx through a multi-pattern list (RADIAL → ARC_SPREAD)', () => {
    pinDef(patternBoss([BossPattern.RADIAL, BossPattern.ARC_SPREAD]));
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 22, 20);
    expect(fireSpecial1(world, eid)).toBe(8); // RADIAL first
    expect(fireSpecial1(world, eid)).toBe(7); // then ARC_SPREAD
  });
});

describe('combined slow + burn enemies', () => {
  it('arms a slow+burn boss projectile with all four effect keys', () => {
    pinDef(
      makeDef({
        id: EnemyKindId.TREANT_BOSS,
        name: 'Hellfire Boss',
        boss: true,
        maxHp: 400,
        moveSpeed: 2.5,
        aggroRadius: 10,
        leashRadius: 30,
        projectileSpeed: 6,
        projectileKind: ProjectileKind.FIREBALL,
        scale: 2,
        onHitSlow: { mul: 0.6, durationS: 1.2 },
        onHitBurn: { dps: 20, durationS: 3 },
      })
    );
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.TREANT_BOSS, 20, 20);
    setPlayer(world, 22, 20);
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 500;
    EnemyC.special3Cd[eid] = 500;

    enemySystem(world);
    const opts = combatMock.spawnProjectile.mock.calls[0][5] as Record<string, unknown>;
    expect(opts['slowMul']).toBe(0.6);
    expect(opts['slowTicks']).toBe(secondsToTicks(1.2));
    expect(opts['burnDps']).toBe(20);
    expect(opts['burnTicks']).toBe(secondsToTicks(3));
  });

  it('applies BOTH slow and burn to the player on a melee connect', () => {
    const def = pinDef(
      makeDef({
        id: EnemyKindId.WOLF,
        name: 'Ember-Frost',
        onHitSlow: { mul: 0.5, durationS: 2 },
        onHitBurn: { dps: 10, durationS: 2 },
      })
    );
    const world = setupWild();
    const eid = spawnEnemy(world, EnemyKindId.WOLF, 20, 20);
    setPlayer(world, 20 + def.attackRange, 20);
    EnemyC.atkCd[eid] = 0;

    enemySystem(world);
    expect(StatusEffect.slowTicks[world.player.eid]).toBeGreaterThan(0);
    expect(StatusEffect.burnTicks[world.player.eid]).toBeGreaterThan(0);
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

// ── Non-boss behavior archetypes ─────────────────────────────────────────────

describe('behavior archetypes', () => {
  it('KITER backpedals when the player closes inside fleeInside', () => {
    pinDef(makeDef({
      id: EnemyKindId.ICE_WRAITH,
      name: 'Test Kiter',
      attackKind: 'ranged',
      attackRange: 5,
      projectileKind: ProjectileKind.ICE_SHARD,
      aggroRadius: 8,
      kite: { keepDist: 5, fleeInside: 3.2, fleeMul: 1.0 },
    }));
    const world = setupWild();
    setPlayer(world, 30, 30);
    const e = spawnEnemy(world, EnemyKindId.ICE_WRAITH, 31.5, 30, 255); // 1.5 tiles away (inside fleeInside)
    EnemyC.state[e] = EnemyState.ATTACK;
    const d0 = distSq(Position.x[e], Position.y[e], 30, 30);
    for (let i = 0; i < 6; i++) enemySystem(world);
    const d1 = distSq(Position.x[e], Position.y[e], 30, 30);
    expect(d1).toBeGreaterThan(d0); // it retreated from the player
  });

  it('PACK_LUNGE: a lone wolf never commits a lunge, but a pair does', () => {
    pinDef(makeDef({
      id: EnemyKindId.WOLF,
      name: 'Pack Wolf',
      aggroRadius: 8,
      lunge: { standoff: 2.0, dashSpeed: 9, windupTicks: 6, dashTicks: 7, dashRange: 2.8, recoverTicks: 10, cooldownS: 2.5, packRadius: 4, requireAllies: true },
    }));

    // Lone wolf — orbits, never telegraphs a lunge.
    const lone = setupWild();
    setPlayer(lone, 30, 30);
    const w1 = spawnEnemy(lone, EnemyKindId.WOLF, 32, 30, 255);
    EnemyC.state[w1] = EnemyState.CHASE;
    EnemyC.special2Cd[w1] = 0; // lunge armed
    for (let i = 0; i < 20; i++) enemySystem(lone);
    expect(lone.events.some((ev) => ev.kind === 'telegraph')).toBe(false);

    // A pair — one commits a telegraphed lunge.
    const pack = setupWild();
    setPlayer(pack, 30, 30);
    const a = spawnEnemy(pack, EnemyKindId.WOLF, 32, 30, 255);
    const b = spawnEnemy(pack, EnemyKindId.WOLF, 30, 32, 255);
    EnemyC.state[a] = EnemyState.CHASE;
    EnemyC.state[b] = EnemyState.CHASE;
    EnemyC.special2Cd[a] = 0;
    EnemyC.special2Cd[b] = 0;
    let telegraphed = false;
    for (let i = 0; i < 20 && !telegraphed; i++) {
      enemySystem(pack);
      telegraphed = pack.events.some((ev) => ev.kind === 'telegraph');
    }
    expect(telegraphed).toBe(true);
  });

  it('PHASE_SWITCH ranged phase never crashes when the def omits `kite`', () => {
    // Regression: a phaseSwitch enemy (e.g. the Northman Raider) routes its
    // ranged phase through tickKite. A def that declares phaseSwitch but NO
    // `kite` must fall back to DEFAULT_KITE rather than throw
    // `undefined.fleeInside` and freeze the whole game (the Frostpeak hang).
    pinDef(makeDef({
      id: EnemyKindId.NORTHMAN_RAIDER,
      name: 'Kiteless Phaser',
      attackKind: 'ranged',
      attackRange: 4,
      projectileKind: ProjectileKind.AXE,
      projectileSpeed: 7,
      aggroRadius: 8,
      phaseSwitch: { meleeEnter: 2.0, meleeExit: 4.0 },
      lunge: { standoff: 1.8, dashSpeed: 9, windupTicks: 8, dashTicks: 6, dashRange: 2.8, recoverTicks: 12, cooldownS: 3, melee: true },
      // deliberately NO `kite` field — the bug that hung the sim
    }));
    const world = setupWild();
    setPlayer(world, 30, 30);
    const e = spawnEnemy(world, EnemyKindId.NORTHMAN_RAIDER, 33, 30, 255); // 3 tiles → ranged phase
    EnemyC.state[e] = EnemyState.ATTACK;
    EnemyC.atkCd[e] = 0;
    expect(() => {
      for (let i = 0; i < 5; i++) enemySystem(world);
    }).not.toThrow();
    expect(combatMock.spawnProjectile).toHaveBeenCalled(); // still throws axes at range
  });
});

// ── Lunge enemies always draw blood (lone-wolf circle-no-bite fix) ────────────

describe('lunge enemies bite reliably', () => {
  const lungeDef = (requireAllies: boolean): EnemyDef =>
    makeDef({
      id: EnemyKindId.WOLF,
      name: 'Bite Wolf',
      attackRange: 0.9,
      aggroRadius: 12,
      leashRadius: 40,
      lunge: { standoff: 1.5, dashSpeed: 9, windupTicks: 6, dashTicks: 7, dashRange: 2.8, recoverTicks: 10, cooldownS: 2.2, packRadius: 4, requireAllies },
    });

  it('a LONE wolf commits lunges and damages the player (no allies needed)', () => {
    pinDef(lungeDef(false));
    const world = setupWild();
    setPlayer(world, 30, 30);
    const e = spawnEnemy(world, EnemyKindId.WOLF, 32, 30, 255); // alone, just out of reach
    EnemyC.state[e] = EnemyState.CHASE;

    let bit = false;
    for (let i = 0; i < 160 && !bit; i++) {
      enemySystem(world);
      bit = combatMock.damagePlayer.mock.calls.length > 0;
    }
    expect(bit).toBe(true); // before the fix it would circle forever, never biting
  });

  it('opportunistic-bites when in reach even while the lunge is gated', () => {
    pinDef(lungeDef(true)); // requireAllies → a lone wolf can never commit a lunge
    const world = setupWild();
    setPlayer(world, 30, 30);
    const e = spawnEnemy(world, EnemyKindId.WOLF, 30.7, 30, 255); // inside attackRange, alone
    EnemyC.state[e] = EnemyState.CHASE;

    enemySystem(world); // first engaged tick: in reach + off cooldown → snap
    expect(combatMock.damagePlayer).toHaveBeenCalled();
  });

  it('a RELENTLESS wolf runs the player down and bites — no standoff orbit', () => {
    pinDef(makeDef({
      id: EnemyKindId.WOLF,
      name: 'Relentless Wolf',
      attackRange: 0.9,
      aggroRadius: 12,
      leashRadius: 40,
      moveSpeed: 5.4,
      lunge: { standoff: 1.5, dashSpeed: 11, windupTicks: 6, dashTicks: 7, dashRange: 3.0, recoverTicks: 8, cooldownS: 2.5, relentless: true },
    }));
    const world = setupWild();
    setPlayer(world, 30, 30);
    const e = spawnEnemy(world, EnemyKindId.WOLF, 36, 30, 255); // 6 tiles out, lone
    EnemyC.state[e] = EnemyState.CHASE;

    let bit = false;
    for (let i = 0; i < 120 && !bit; i++) {
      enemySystem(world);
      bit = combatMock.damagePlayer.mock.calls.length > 0;
    }
    expect(bit).toBe(true);
    // It closed into melee and stayed there — an orbiter would park at the
    // standoff band (~1.9 tiles), never this close.
    expect(Math.sqrt(distSq(Position.x[e], Position.y[e], 30, 30))).toBeLessThan(1.3);
  });
});
