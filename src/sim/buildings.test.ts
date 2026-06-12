/**
 * sim-economy tests: placement validation, build costs + walkability blocking,
 * keystone chain / era advancement, passive production, rocket stages + launch.
 */

import { describe, expect, it } from 'vitest';
import { secondsToTicks } from '../config';
import {
  applyBuild,
  applyBuildRocketStage,
  applyLaunchRocket,
  canPlaceBuilding,
  hasBuilding,
  productionSystem,
} from './buildings';
import {
  BUILDING_TABLE,
  ERA_PRODUCTION_MULT,
  ROCKET_STAGES,
  canAfford,
} from './defs/building-defs';
import { BUILDING_DEF_COUNT, BuildingDefId, EraId, MapId, ResourceId } from './ids';
import type { SimEvent, SimWorld } from './types';
import { createSimWorld, ensureMap, step } from './world';

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeWorld(seed = 0xfa11): SimWorld {
  const world = createSimWorld(seed);
  world.paused = false;
  world.events.length = 0;
  world.soundCues.length = 0;
  return world;
}

/** First anchor where the footprint fits (scan order is deterministic). */
function findSpot(world: SimWorld, defId: (typeof BuildingDefId)[keyof typeof BuildingDefId]) {
  const map = ensureMap(world, MapId.BASE);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (canPlaceBuilding(world, defId, x, y)) return { x, y };
    }
  }
  throw new Error(`no placement spot found for def ${defId}`);
}

function grantAll(world: SimWorld, amount: number): void {
  for (let i = 0; i < world.bank.length; i++) world.bank[i] = amount;
}

function zeroBank(world: SimWorld): void {
  world.bank.fill(0);
}

function eventsOf<K extends SimEvent['kind']>(world: SimWorld, kind: K) {
  return world.events.filter((e): e is Extract<SimEvent, { kind: K }> => e.kind === kind);
}

function cuesOf(world: SimWorld, kind: string) {
  return world.soundCues.filter((c) => c.kind === kind);
}

function clearFeedback(world: SimWorld): void {
  world.events.length = 0;
  world.soundCues.length = 0;
}

// ── Def table sanity ────────────────────────────────────────────────────────

describe('BUILDING_TABLE', () => {
  it('has all 16 defs with id === index', () => {
    expect(BUILDING_TABLE).toHaveLength(BUILDING_DEF_COUNT);
    BUILDING_TABLE.forEach((def, i) => expect(def.id).toBe(i));
  });

  it('keystones are unique-per-save and form a complete era chain 1..5', () => {
    const keystones = BUILDING_TABLE.filter((d) => d.kind === 'keystone');
    expect(keystones).toHaveLength(5);
    const unlocked = keystones.map((d) => d.unlocksEra).sort();
    expect(unlocked).toEqual([1, 2, 3, 4, 5]);
    for (const k of keystones) {
      expect(k.uniquePerSave).toBe(true);
      // each keystone is reachable in the era unlocked by the previous one
      expect(k.eraRequired).toBe((k.unlocksEra ?? 0) - 1);
    }
  });

  it('production buildings produce, others do not', () => {
    const producers = [
      BuildingDefId.LUMBER_MILL, BuildingDefId.STONE_QUARRY, BuildingDefId.SALVAGE_YARD,
      BuildingDefId.IRON_MINE, BuildingDefId.CRYSTAL_EXTRACTOR, BuildingDefId.SULFUR_STILL,
      BuildingDefId.OBSIDIAN_BORE,
    ];
    for (const def of BUILDING_TABLE) {
      if ((producers as number[]).includes(def.id)) {
        expect(def.kind).toBe('production');
        expect(def.produces?.perMinute ?? 0).toBeGreaterThan(0);
      } else {
        expect(def.produces).toBeUndefined();
      }
    }
    expect(ROCKET_STAGES).toHaveLength(3);
  });
});

// ── Placement ───────────────────────────────────────────────────────────────

describe('canPlaceBuilding', () => {
  it('rejects placement when not on the BASE map', () => {
    const world = makeWorld();
    ensureMap(world, MapId.WOODS);
    world.mapId = MapId.WOODS;
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, 5, 5)).toBe(false);

    grantAll(world, 1000);
    applyBuild(world, BuildingDefId.LUMBER_MILL, 5, 5);
    expect(world.buildings).toHaveLength(0);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Crash Site/);
  });

  it('rejects out-of-bounds footprints', () => {
    const world = makeWorld();
    const map = ensureMap(world, MapId.BASE);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, -1, 0)).toBe(false);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, map.width - 1, map.height - 1)).toBe(false);
  });

  it('rejects unwalkable and unbuildable tiles', () => {
    const world = makeWorld();
    const map = ensureMap(world, MapId.BASE);
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);
    const idx = (spot.y + 1) * map.width + (spot.x + 1); // inside the 2×2 footprint

    map.walkability[idx] = 0;
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y)).toBe(false);
    map.walkability[idx] = 1;

    map.buildable![idx] = 0;
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y)).toBe(false);
    map.buildable![idx] = 1;
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y)).toBe(true);
  });

  it('rejects overlap with existing buildings', () => {
    const world = makeWorld();
    grantAll(world, 1000);
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);
    applyBuild(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y);
    expect(world.buildings).toHaveLength(1);

    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y)).toBe(false);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, spot.x + 1, spot.y + 1)).toBe(false);
  });

  it('keeps a 1-tile margin around the waystone and player spawn', () => {
    const world = makeWorld();
    const map = ensureMap(world, MapId.BASE);
    const wx = Math.floor(map.waystone.x);
    const wy = Math.floor(map.waystone.y);
    const sx = Math.floor(map.playerSpawn.x);
    const sy = Math.floor(map.playerSpawn.y);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, wx, wy)).toBe(false);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, wx - 2, wy - 2)).toBe(false);
    expect(canPlaceBuilding(world, BuildingDefId.LUMBER_MILL, sx, sy)).toBe(false);
  });
});

// ── applyBuild ──────────────────────────────────────────────────────────────

describe('applyBuild', () => {
  it('pays the cost, appends the building, and blocks walkability', () => {
    const world = makeWorld();
    world.bank[ResourceId.WOOD] = 20; // exact Lumber Mill cost
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);

    applyBuild(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y);

    expect(eventsOf(world, 'error')).toHaveLength(0);
    expect(world.buildings).toHaveLength(1);
    const built = world.buildings[0];
    expect(built.defId).toBe(BuildingDefId.LUMBER_MILL);
    expect(built.x).toBe(spot.x);
    expect(built.y).toBe(spot.y);
    expect(built.uid).toBeGreaterThan(0);
    expect(world.bank[ResourceId.WOOD]).toBe(0);
    expect(hasBuilding(world, BuildingDefId.LUMBER_MILL)).toBe(true);

    const map = ensureMap(world, MapId.BASE);
    for (let ty = spot.y; ty < spot.y + 2; ty++) {
      for (let tx = spot.x; tx < spot.x + 2; tx++) {
        expect(map.walkability[ty * map.width + tx]).toBe(0);
      }
    }
    expect(cuesOf(world, 'build_place')).toHaveLength(1);
    expect(eventsOf(world, 'toast')[0]?.text).toMatch(/Lumber Mill/);
  });

  it('rejects unaffordable builds without mutating state', () => {
    const world = makeWorld();
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);
    world.bank[ResourceId.WOOD] = 19; // one short

    applyBuild(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y);

    expect(world.buildings).toHaveLength(0);
    expect(world.bank[ResourceId.WOOD]).toBe(19);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Not enough resources/);
    const map = ensureMap(world, MapId.BASE);
    expect(map.walkability[spot.y * map.width + spot.x]).toBe(1);
  });

  it('never builds the wreck', () => {
    const world = makeWorld();
    grantAll(world, 100000);
    applyBuild(world, BuildingDefId.SHIP_WRECK, 2, 2);
    expect(world.buildings).toHaveLength(0);
    expect(eventsOf(world, 'error')).toHaveLength(1);
  });

  it('gates era-locked buildings', () => {
    const world = makeWorld();
    grantAll(world, 100000);
    const spot = findSpot(world, BuildingDefId.IRON_MINE);
    applyBuild(world, BuildingDefId.IRON_MINE, spot.x, spot.y); // requires STEAM
    expect(world.buildings).toHaveLength(0);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Steam Age/);
  });
});

// ── Keystone chain ──────────────────────────────────────────────────────────

describe('keystone chain', () => {
  it('requires the previous keystone even if the era was force-set', () => {
    const world = makeWorld();
    grantAll(world, 100000);
    world.era = EraId.STEAM; // cheat past the era gate; Steam Engine NOT built
    const spot = findSpot(world, BuildingDefId.FACTORY);
    applyBuild(world, BuildingDefId.FACTORY, spot.x, spot.y);
    expect(world.buildings).toHaveLength(0);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Steam Engine/);
  });

  it('builds keystones in order, advancing the era each time', () => {
    const world = makeWorld();
    grantAll(world, 100000);
    const chain = [
      { defId: BuildingDefId.STEAM_ENGINE, era: EraId.STEAM },
      { defId: BuildingDefId.FACTORY, era: EraId.INDUSTRIAL },
      { defId: BuildingDefId.POWER_PLANT, era: EraId.ELECTRIC },
      { defId: BuildingDefId.DATACENTER, era: EraId.INFORMATION },
      { defId: BuildingDefId.ROCKET_ASSEMBLY, era: EraId.SPACE },
    ] as const;

    // Skipping ahead fails before the chain starts.
    applyBuild(world, BuildingDefId.FACTORY, 2, 2);
    expect(world.era).toBe(EraId.MEDIEVAL);
    expect(world.buildings).toHaveLength(0);
    clearFeedback(world);

    for (const { defId, era } of chain) {
      const spot = findSpot(world, defId);
      applyBuild(world, defId, spot.x, spot.y);
      expect(eventsOf(world, 'error')).toHaveLength(0);
      expect(hasBuilding(world, defId)).toBe(true);
      expect(world.era).toBe(era);
      const advanced = eventsOf(world, 'eraAdvanced');
      expect(advanced[advanced.length - 1]?.era).toBe(era);
    }
    expect(cuesOf(world, 'era_advance')).toHaveLength(5);
    expect(eventsOf(world, 'echo')).toHaveLength(5); // one ECHO line per era
    clearFeedback(world);

    // Unique per save: a second Steam Engine is refused.
    const spot = findSpot(world, BuildingDefId.STEAM_ENGINE);
    applyBuild(world, BuildingDefId.STEAM_ENGINE, spot.x, spot.y);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/already/);
    expect(world.buildings.filter((b) => b.defId === BuildingDefId.STEAM_ENGINE)).toHaveLength(1);
    expect(world.era).toBe(EraId.SPACE);
  });
});

// ── Production ──────────────────────────────────────────────────────────────

describe('productionSystem', () => {
  it('accrues perMinute over a simulated minute, scaled by the era multiplier', () => {
    const world = makeWorld();
    world.bank[ResourceId.WOOD] = 20;
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);
    applyBuild(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y);
    expect(world.buildings).toHaveLength(1);

    zeroBank(world);
    const minute = secondsToTicks(60);
    for (let i = 0; i < minute; i++) productionSystem(world);
    expect(world.bank[ResourceId.WOOD]).toBeCloseTo(6, 5); // 6/min × mult 1

    // Era multiplier: INDUSTRIAL doubles output.
    world.era = EraId.INDUSTRIAL;
    zeroBank(world);
    for (let i = 0; i < minute; i++) productionSystem(world);
    expect(world.bank[ResourceId.WOOD]).toBeCloseTo(6 * ERA_PRODUCTION_MULT[EraId.INDUSTRIAL], 5);

    // Runs on any map.
    ensureMap(world, MapId.WOODS);
    world.mapId = MapId.WOODS;
    zeroBank(world);
    productionSystem(world);
    expect(world.bank[ResourceId.WOOD]).toBeGreaterThan(0);
  });

  it('is wired into step()', () => {
    const world = makeWorld();
    world.bank[ResourceId.WOOD] = 20;
    const spot = findSpot(world, BuildingDefId.LUMBER_MILL);
    applyBuild(world, BuildingDefId.LUMBER_MILL, spot.x, spot.y);
    zeroBank(world);
    const minute = secondsToTicks(60);
    for (let i = 0; i < minute; i++) step(world);
    expect(world.bank[ResourceId.WOOD]).toBeCloseTo(6, 5);
  });
});

// ── Rocket ──────────────────────────────────────────────────────────────────

describe('rocket', () => {
  function worldWithAssembly(): SimWorld {
    const world = makeWorld();
    grantAll(world, 100000);
    // Simulate a save that already reached the Information age.
    world.era = EraId.INFORMATION;
    world.buildings.push({ uid: world.nextUid++, defId: BuildingDefId.DATACENTER, x: 1, y: 1 });
    const spot = findSpot(world, BuildingDefId.ROCKET_ASSEMBLY);
    applyBuild(world, BuildingDefId.ROCKET_ASSEMBLY, spot.x, spot.y);
    expect(hasBuilding(world, BuildingDefId.ROCKET_ASSEMBLY)).toBe(true);
    expect(world.era).toBe(EraId.SPACE);
    clearFeedback(world);
    return world;
  }

  it('requires the Rocket Assembly before any stage', () => {
    const world = makeWorld();
    grantAll(world, 100000);
    applyBuildRocketStage(world);
    expect(world.rocket.stage).toBe(0);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Rocket Assembly/);
  });

  it('refuses to launch before stage 3', () => {
    const world = worldWithAssembly();
    applyLaunchRocket(world);
    expect(world.victory).toBe(false);
    expect(eventsOf(world, 'error')).toHaveLength(1);
  });

  it('builds three stages (paying each), then launches to victory', () => {
    const world = worldWithAssembly();
    for (let s = 0; s < 3; s++) {
      const ironBefore = world.bank[ResourceId.IRON];
      const stageCost = ROCKET_STAGES[s].cost;
      expect(canAfford(world, stageCost)).toBe(true);
      applyBuildRocketStage(world);
      expect(world.rocket.stage).toBe(s + 1);
      expect(world.bank[ResourceId.IRON]).toBe(ironBefore - (stageCost[ResourceId.IRON] ?? 0));
      const stageEvents = eventsOf(world, 'rocketStage');
      expect(stageEvents[stageEvents.length - 1]?.stage).toBe(s + 1);
    }
    expect(cuesOf(world, 'rocket_stage')).toHaveLength(3);
    expect(eventsOf(world, 'echo')).toHaveLength(3);

    // No fourth stage.
    clearFeedback(world);
    applyBuildRocketStage(world);
    expect(world.rocket.stage).toBe(3);
    expect(eventsOf(world, 'error')).toHaveLength(1);

    // Launch.
    clearFeedback(world);
    applyLaunchRocket(world);
    expect(world.victory).toBe(true);
    expect(world.rocket.launched).toBe(true);
    expect(eventsOf(world, 'victory')).toHaveLength(1);
    expect(cuesOf(world, 'rocket_launch')).toHaveLength(1);
    expect(eventsOf(world, 'echo')).toHaveLength(1);

    // Re-launch is rejected.
    clearFeedback(world);
    applyLaunchRocket(world);
    expect(eventsOf(world, 'victory')).toHaveLength(0);
    expect(eventsOf(world, 'error')).toHaveLength(1);
  });

  it('rejects an unaffordable stage', () => {
    const world = worldWithAssembly();
    zeroBank(world);
    applyBuildRocketStage(world);
    expect(world.rocket.stage).toBe(0);
    expect(eventsOf(world, 'error')[0]?.text).toMatch(/Not enough resources/);
  });
});
