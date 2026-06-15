/**
 * Save/load round-trip tests (sim-save). map-gen is mocked with a small
 * deterministic map that always has nodes + containers so per-map diffs are
 * exercised independently of the real generator.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MapData } from './types';
import type { MapIdValue } from './ids';

vi.mock('./map-gen', async () => {
  const { DecorKind, NodeKind, TileKind } = await import('./ids');
  return {
    generateMap(mapId: MapIdValue, _seed: number): MapData {
      const width = 32;
      const height = 32;
      return {
        id: mapId,
        width,
        height,
        tiles: new Uint8Array(width * height).fill(TileKind.GRASS),
        walkability: new Uint8Array(width * height).fill(1),
        elevation: new Uint8Array(width * height),
        buildable: new Uint8Array(width * height).fill(1),
        decorations: [
          { kind: DecorKind.BUSH, x: 4, y: 5 },
          { kind: DecorKind.CRATE, x: 5, y: 5 },
          { kind: DecorKind.CHEST, x: 6, y: 5 },
        ],
        nodes: [
          { id: 0, kind: NodeKind.TREE, x: 8, y: 8, hp: 5, maxHp: 5, respawnTicks: 0 },
          { id: 1, kind: NodeKind.STONE_ROCK, x: 10, y: 8, hp: 4, maxHp: 4, respawnTicks: 0 },
        ],
        spawners: [],
        waystone: { x: 20, y: 16 },
        playerSpawn: { x: 16, y: 16 },
        bossArena: { x: 28, y: 28 },
        wreck: { x: 3, y: 3 },
      };
    },
  };
});

import { Health, Position, PrevPosition } from './components';
import { BUILDING_TABLE } from './defs/building-defs';
import { BuildingDefId, EraId, MapId, Rarity, ResourceId, SlotId } from './ids';
import { computeDerivedStats } from './inventory';
import {
  deserializeWorld,
  loadFromLocalStorage,
  SAVE_KEY,
  SAVE_VERSION,
  saveToLocalStorage,
  serializeWorld,
} from './save-load';
import type { SimWorld } from './types';
import { createSimWorld, ensureMap, step, switchMap } from './world';

const SEED = 1337;
const BUILD_X = 10;
const BUILD_Y = 12;

/** Create a world and mutate every persisted field meaningfully. */
function buildMutatedWorld(): SimWorld {
  const world = createSimWorld(SEED);

  // Resources.
  world.bank[ResourceId.GOLD] = 555;
  world.bank[ResourceId.WOOD] = 123.5;
  world.bank[ResourceId.IRON] = 42;
  world.bank[ResourceId.SCRAP] = 7;

  // Player progress.
  world.player.level = 5;
  world.player.xp = 220;
  world.player.potions = 3;
  world.player.greaterPotions = 2;
  world.player.potionCounts = { 2: 4, 7: 1, 9: 2 }; // Rage, Firebomb, Plague vials
  world.player.kills = 17;
  world.player.deaths = 2;

  // Equipment + inventory instances with rolled stat objects.
  world.player.equipment[SlotId.WEAPON] = {
    uid: world.nextUid++,
    defId: 0,
    rarity: Rarity.EPIC,
    stats: { damage: 14.3, critChance: 0.08, attackSpeed: 0.1 },
  };
  world.player.equipment[SlotId.RING] = {
    uid: world.nextUid++,
    defId: 2,
    rarity: Rarity.LEGENDARY,
    stats: { maxHp: 25, hpRegen: 0.7 },
  };
  world.player.inventory[0] = {
    uid: world.nextUid++,
    defId: 1,
    rarity: Rarity.RARE,
    stats: { armor: 9, moveSpeed: 0.3 },
  };
  world.player.inventory[7] = {
    uid: world.nextUid++,
    defId: 3,
    rarity: Rarity.COMMON,
    stats: { projectileSpeed: 11 },
  };
  world.stats = computeDerivedStats(world);

  // A building with its footprint blocked in walkability (emulates applyBuild,
  // which is owned by sim-economy and may still be a stub).
  const base = ensureMap(world, MapId.BASE);
  const def = BUILDING_TABLE[BuildingDefId.LUMBER_MILL];
  world.buildings.push({ uid: world.nextUid++, defId: BuildingDefId.LUMBER_MILL, x: BUILD_X, y: BUILD_Y });
  for (let ty = BUILD_Y; ty < BUILD_Y + def.footprint.h; ty++) {
    for (let tx = BUILD_X; tx < BUILD_X + def.footprint.w; tx++) {
      base.walkability[ty * base.width + tx] = 0;
    }
  }

  // BASE map diffs: depleted node, damaged node, opened chest.
  base.nodes[0].hp = 0;
  base.nodes[0].respawnTicks = 77;
  base.nodes[1].hp = 2;
  base.decorations[2].opened = true;

  // Progression flags.
  world.bossesKilled[MapId.WOODS] = true;
  world.rocket = { stage: 2, launched: false };
  world.era = EraId.INDUSTRIAL;
  world.echoSeen['test_line'] = true;
  world.tick = 1234;
  world.nextUid = 999;

  // Consume some rng so the saved state differs from the fresh-world state.
  world.rng.next();
  world.rng.next();
  world.rng.next();

  // Travel to WOODS, mutate it too, then move the player off-spawn.
  switchMap(world, MapId.WOODS);
  const woods = ensureMap(world, MapId.WOODS);
  woods.nodes[1].hp = 0;
  woods.nodes[1].respawnTicks = 50;
  woods.decorations[1].opened = true;
  Position.x[world.player.eid] = 12.25;
  Position.y[world.player.eid] = 18.75;
  Health.hp[world.player.eid] = 33;

  return world;
}

function roundTrip(world: SimWorld): SimWorld {
  const loaded = deserializeWorld(serializeWorld(world));
  expect(loaded).not.toBeNull();
  if (!loaded) throw new Error('deserializeWorld returned null');
  return loaded;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('serializeWorld / deserializeWorld', () => {
  it('round-trips every persisted scalar and progression field', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);

    expect(loaded.seed).toBe(SEED);
    expect(loaded.tick).toBe(1234);
    expect(loaded.era).toBe(EraId.INDUSTRIAL);
    expect(loaded.bank).toEqual(world.bank);
    expect(loaded.nextUid).toBe(999);
    expect(loaded.rng.getState()).toBe(world.rng.getState());
    expect(loaded.bossesKilled).toEqual([false, true, false, false, false, false, false, false, false]);
    expect(loaded.rocket).toEqual({ stage: 2, launched: false });
    expect(loaded.echoSeen['test_line']).toBe(true);
    expect(loaded.echoSeen).toEqual(world.echoSeen);
    expect(loaded.buildings).toEqual(world.buildings);

    // Not persisted: transient entities + queues come back empty.
    expect(loaded.groundItems).toEqual([]);
    expect(loaded.bossEid).toBe(-1);
    expect(loaded.events).toEqual([]);
    expect(loaded.soundCues).toEqual([]);
  });

  it('round-trips the player block: progress, position, hp', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);
    const p = loaded.player;

    expect(p.level).toBe(5);
    expect(p.xp).toBe(220);
    expect(p.potions).toBe(3);
    expect(p.greaterPotions).toBe(2);
    expect(p.potionCounts).toEqual({ 2: 4, 7: 1, 9: 2 }); // satchel survives
    expect(p.kills).toBe(17);
    expect(p.deaths).toBe(2);

    expect(loaded.mapId).toBe(MapId.WOODS);
    expect(Position.x[p.eid]).toBe(12.25);
    expect(Position.y[p.eid]).toBe(18.75);
    expect(PrevPosition.x[p.eid]).toBe(12.25);
    expect(PrevPosition.y[p.eid]).toBe(18.75);
    expect(Health.hp[p.eid]).toBe(33);
    expect(Health.max[p.eid]).toBe(loaded.stats.maxHp);
  });

  it('equipment and inventory survive verbatim, stat objects deep-equal', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);

    expect(loaded.player.equipment).toEqual(world.player.equipment);
    expect(loaded.player.inventory).toEqual(world.player.inventory);
    expect(loaded.player.equipment.length).toBe(7);
    expect(loaded.player.inventory.length).toBe(world.player.inventory.length);

    const weapon = loaded.player.equipment[SlotId.WEAPON];
    expect(weapon?.stats).toEqual({ damage: 14.3, critChance: 0.08, attackSpeed: 0.1 });
    expect(weapon?.rarity).toBe(Rarity.EPIC);
    // Stats were recomputed against the restored equipment.
    expect(loaded.stats).toEqual(computeDerivedStats(loaded));
  });

  it('re-blocks walkability under every building footprint', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);
    const base = ensureMap(loaded, MapId.BASE);
    const def = BUILDING_TABLE[BuildingDefId.LUMBER_MILL];

    for (let ty = BUILD_Y; ty < BUILD_Y + def.footprint.h; ty++) {
      for (let tx = BUILD_X; tx < BUILD_X + def.footprint.w; tx++) {
        expect(base.walkability[ty * base.width + tx]).toBe(0);
      }
    }
    // Tiles just outside the footprint stay walkable.
    expect(base.walkability[BUILD_Y * base.width + (BUILD_X - 1)]).toBe(1);
    expect(base.walkability[(BUILD_Y + def.footprint.h) * base.width + BUILD_X]).toBe(1);
  });

  it('applies node and opened-container diffs per visited map', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);

    const base = ensureMap(loaded, MapId.BASE);
    expect(base.nodes[0].hp).toBe(0);
    expect(base.nodes[0].respawnTicks).toBe(77);
    expect(base.nodes[1].hp).toBe(2);
    expect(base.nodes[1].respawnTicks).toBe(0);
    expect(base.decorations[2].opened).toBe(true);
    expect(base.decorations[0].opened).toBeUndefined();
    expect(base.decorations[1].opened).toBeUndefined();

    const woods = ensureMap(loaded, MapId.WOODS);
    expect(woods.nodes[1].hp).toBe(0);
    expect(woods.nodes[1].respawnTicks).toBe(50);
    expect(woods.nodes[0].hp).toBe(woods.nodes[0].maxHp);
    expect(woods.decorations[1].opened).toBe(true);
  });

  it('returns null on corrupt JSON or wrong shapes', () => {
    expect(deserializeWorld('{definitely not json')).toBeNull();
    expect(deserializeWorld('null')).toBeNull();
    expect(deserializeWorld('42')).toBeNull();
    expect(deserializeWorld('"starfall"')).toBeNull();
    expect(deserializeWorld('[]')).toBeNull();
    expect(deserializeWorld('{}')).toBeNull();

    const valid = JSON.parse(serializeWorld(buildMutatedWorld())) as Record<string, unknown>;
    const mutate = (patch: Record<string, unknown>): string =>
      JSON.stringify({ ...valid, ...patch });
    expect(deserializeWorld(mutate({ player: undefined }))).toBeNull();
    expect(deserializeWorld(mutate({ bank: [1, 2, 3] }))).toBeNull();
    expect(deserializeWorld(mutate({ mapId: 9 }))).toBeNull();
    expect(deserializeWorld(mutate({ rocket: { stage: 7, launched: false } }))).toBeNull();
    expect(deserializeWorld(mutate({ rngState: 'abc' }))).toBeNull();
    // Sanity: the unpatched save still loads.
    expect(deserializeWorld(JSON.stringify(valid))).not.toBeNull();
  });

  it('returns null on a version mismatch', () => {
    const valid = JSON.parse(serializeWorld(buildMutatedWorld())) as Record<string, unknown>;
    expect(valid.version).toBe(SAVE_VERSION);
    expect(deserializeWorld(JSON.stringify({ ...valid, version: SAVE_VERSION + 1 }))).toBeNull();
    expect(deserializeWorld(JSON.stringify({ ...valid, version: 0 }))).toBeNull();
    expect(deserializeWorld(JSON.stringify({ ...valid, version: undefined }))).toBeNull();
  });

  it('a loaded world steps 20 ticks without throwing', () => {
    const world = buildMutatedWorld();
    const loaded = roundTrip(world);
    loaded.paused = false;
    expect(() => {
      for (let i = 0; i < 20; i++) step(loaded);
    }).not.toThrow();
    expect(loaded.tick).toBe(1234 + 20);
  });
});

describe('localStorage helpers', () => {
  it('round-trips through a stubbed localStorage', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    const world = buildMutatedWorld();
    saveToLocalStorage(world);
    expect(store.has(SAVE_KEY)).toBe(true);

    const loaded = loadFromLocalStorage();
    expect(loaded).not.toBeNull();
    expect(loaded?.tick).toBe(1234);
    expect(loaded?.mapId).toBe(MapId.WOODS);
    expect(loaded?.player.equipment).toEqual(world.player.equipment);
  });

  it('is a safe no-op when localStorage is missing', () => {
    if (typeof localStorage !== 'undefined') return; // environment provides one
    expect(() => saveToLocalStorage(buildMutatedWorld())).not.toThrow();
    expect(loadFromLocalStorage()).toBeNull();
  });
});
