/**
 * Tests for combat.ts (sim-combat agent). Enemies are built manually so the
 * suite does not depend on the (possibly still stubbed) enemies module.
 */

import { describe, expect, it } from 'vitest';
import { addComponent, addEntity } from 'bitecs';
import { PLAYER, secondsToTicks, xpForLevel } from '../config';
import {
  applySlash,
  applyShoot,
  damagePlayer,
  deathSystem,
} from './combat';
import {
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  enemyQuery,
  projectileQuery,
} from './components';
import { ENEMY_TABLE } from './defs/enemy-defs';
import {
  DecorKind,
  EnemyKindId,
  NODE_RESOURCE,
  NodeKind,
  TileKind,
  type EnemyKindIdValue,
} from './ids';
import { createSimWorld, currentMap, step } from './world';
import type { EnemyDef, SimWorld } from './types';

/**
 * Fresh world with a neutralized current map (fully walkable, no nodes/decor)
 * so the tests stay deterministic once the real map generator lands.
 */
function makeWorld(seed = 7): SimWorld {
  const world = createSimWorld(seed);
  world.paused = false;
  const map = currentMap(world);
  map.walkability.fill(1);
  map.nodes.length = 0;
  map.decorations.length = 0;
  return world;
}

function playerPos(world: SimWorld): { x: number; y: number } {
  return { x: Position.x[world.player.eid], y: Position.y[world.player.eid] };
}

function makeEnemy(
  world: SimWorld,
  kind: EnemyKindIdValue,
  x: number,
  y: number,
  hp: number,
  spawnerIdx = 255
): number {
  const eid = addEntity(world.ecs);
  addComponent(world.ecs, Position, eid);
  addComponent(world.ecs, PrevPosition, eid);
  addComponent(world.ecs, Facing, eid);
  addComponent(world.ecs, Health, eid);
  addComponent(world.ecs, EnemyC, eid);
  addComponent(world.ecs, HurtFlash, eid);
  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
  Facing.dir[eid] = 1;
  Health.hp[eid] = hp;
  Health.max[eid] = hp;
  EnemyC.kind[eid] = kind;
  EnemyC.state[eid] = 1;
  EnemyC.stateTicks[eid] = 0;
  EnemyC.anchorX[eid] = x;
  EnemyC.anchorY[eid] = y;
  EnemyC.atkCd[eid] = 0;
  EnemyC.spawnerIdx[eid] = spawnerIdx;
  EnemyC.enraged[eid] = 0;
  return eid;
}

describe('applySlash', () => {
  it('damages an in-arc enemy and not a behind-player enemy', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const front = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 30);
    const behind = makeEnemy(world, EnemyKindId.WOLF, px - 1.2, py, 30);

    applySlash(world, px + 5, py); // aim east

    expect(Health.hp[front]).toBeLessThan(30);
    expect(Health.hp[behind]).toBe(30);
    expect(HurtFlash.ticks[front]).toBeGreaterThan(0);
    // knockback nudged the hit enemy away from the player
    expect(Position.x[front]).toBeGreaterThan(px + 1.2);
    // cooldown set, slash fx + hit cue emitted
    expect(world.player.slashCd).toBeGreaterThan(0);
    expect(world.events.some((e) => e.kind === 'slashFx')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'slash_hit')).toBe(true);
    // a second slash during cooldown is ignored
    const hpAfterFirst = Health.hp[front];
    applySlash(world, px + 5, py);
    expect(Health.hp[front]).toBe(hpAfterFirst);
  });

  it('whiffs with a plain slash cue when nothing is in range', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    applySlash(world, px + 5, py);
    expect(world.soundCues.some((c) => c.kind === 'slash')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'slash_hit')).toBe(false);
  });

  it('harvests a node per hit and depletes it with bonus yield + respawn timer', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    const node = {
      id: 0,
      kind: NodeKind.TREE,
      x: px + 1.2,
      y: py,
      hp: 2,
      maxHp: 2,
      respawnTicks: 0,
    };
    map.nodes.push(node);
    const wood = NODE_RESOURCE[NodeKind.TREE];

    applySlash(world, px + 5, py);
    const afterFirst = world.bank[wood];
    expect(afterFirst).toBeGreaterThanOrEqual(1);
    expect(afterFirst).toBeLessThanOrEqual(3);
    expect(node.hp).toBe(1);
    expect(node.respawnTicks).toBe(0);

    world.player.slashCd = 0;
    applySlash(world, px + 5, py);
    // second hit yield (1–3) + depletion bonus (3–5)
    expect(world.bank[wood]).toBeGreaterThanOrEqual(afterFirst + 4);
    expect(world.bank[wood]).toBeLessThanOrEqual(afterFirst + 8);
    expect(node.hp).toBe(0);
    expect(node.respawnTicks).toBe(secondsToTicks(45));
    expect(world.events.some((e) => e.kind === 'nodeBroken')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'node_break')).toBe(true);
  });

  it('smashes a chest open: gold pile drop + chestOpened event', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    const chest = { kind: DecorKind.CHEST, x: px + 1, y: py };
    map.decorations.push(chest);

    applySlash(world, px + 5, py);

    expect(map.decorations[map.decorations.length - 1].opened).toBe(true);
    const goldPile = world.groundItems.find((g) => g.gold > 0);
    expect(goldPile).toBeDefined();
    // BASE difficulty 0 → 10–30 gold
    expect(goldPile!.gold).toBeGreaterThanOrEqual(10);
    expect(goldPile!.gold).toBeLessThanOrEqual(30);
    expect(goldPile!.ttlTicks).toBeGreaterThan(0);
    expect(world.events.some((e) => e.kind === 'chestOpened')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'chest_open')).toBe(true);

    // opened chests are not hit twice
    const drops = world.groundItems.length;
    world.player.slashCd = 0;
    applySlash(world, px + 5, py);
    expect(world.groundItems.length).toBe(drops);
  });
});

describe('projectiles', () => {
  it('travels straight and damages the first enemy on the impact tick', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const enemy = makeEnemy(world, EnemyKindId.WOLF, px + 3, py, 30);

    applyShoot(world, px + 3, py);
    expect(projectileQuery(world.ecs).length).toBe(1);
    expect(world.soundCues.some((c) => c.kind === 'bow_shoot')).toBe(true);

    // 9 tiles/s = 0.45 tiles/tick: after 2 ticks the projectile is still in flight
    step(world);
    step(world);
    expect(Health.hp[enemy]).toBe(30);
    expect(projectileQuery(world.ecs).length).toBe(1);

    for (let i = 0; i < 8; i++) step(world);
    expect(Health.hp[enemy]).toBeLessThan(30);
    expect(projectileQuery(world.ecs).length).toBe(0); // despawned on first hit
    expect(world.soundCues.some((c) => c.kind === 'arrow_hit')).toBe(true);
    expect(
      world.events.some((e) => e.kind === 'damage' && e.target === 'enemy')
    ).toBe(true);
  });

  it('despawns on a wall and never hits through it', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    map.walkability[Math.floor(py) * map.width + (Math.floor(px) + 2)] = 0;
    const enemy = makeEnemy(world, EnemyKindId.WOLF, px + 4, py, 30);

    applyShoot(world, px + 6, py);
    for (let i = 0; i < 25; i++) step(world);

    expect(Health.hp[enemy]).toBe(30);
    expect(projectileQuery(world.ecs).length).toBe(0);
  });

  it('flies OVER water and still hits an enemy on the far bank', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    // A water column between the player and the target (unwalkable, but flat).
    const wx = Math.floor(px) + 2;
    const idx = Math.floor(py) * map.width + wx;
    map.tiles[idx] = TileKind.WATER;
    map.walkability[idx] = 0;
    const enemy = makeEnemy(world, EnemyKindId.WOLF, px + 4, py, 30);

    applyShoot(world, px + 6, py);
    for (let i = 0; i < 25; i++) step(world);

    expect(Health.hp[enemy]).toBeLessThan(30); // arrow crossed the water
    expect(projectileQuery(world.ecs).length).toBe(0);
  });

  it('stops at a cliff wall ≥2 levels above the firing line', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    const wallX = Math.floor(px) + 2;
    map.elevation[Math.floor(py) * map.width + wallX] = 2; // plateau wall
    const enemy = makeEnemy(world, EnemyKindId.WOLF, px + 4, py, 30);

    applyShoot(world, px + 6, py);
    for (let i = 0; i < 25; i++) step(world);

    expect(Health.hp[enemy]).toBe(30); // wall blocked the shot
    expect(projectileQuery(world.ecs).length).toBe(0);
  });

  it('despawns at max range without hitting anything', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    applyShoot(world, px + 6, py);
    const flightTicks = Math.ceil(
      (PLAYER.PROJECTILE_RANGE / world.stats.projectileSpeed) * 20
    );
    for (let i = 0; i <= flightTicks; i++) step(world);
    expect(projectileQuery(world.ecs).length).toBe(0);
  });
});

describe('damagePlayer', () => {
  it('applies damageReduction', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const before = Health.hp[world.player.eid];
    world.stats.damageReduction = 0.5;
    damagePlayer(world, 20, px + 1, py);
    expect(Health.hp[world.player.eid]).toBeCloseTo(before - 10, 5);
    expect(
      world.events.some((e) => e.kind === 'damage' && e.target === 'player')
    ).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'player_hurt')).toBe(true);
  });
});

describe('deathSystem', () => {
  it('drops a gold pile, grants a kill + first-blood echo, removes the enemy', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const eid = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 1);
    Health.hp[eid] = 0;

    deathSystem(world);

    expect(enemyQuery(world.ecs).length).toBe(0);
    expect(world.player.kills).toBe(1);
    const def = ENEMY_TABLE[EnemyKindId.WOLF];
    const pile = world.groundItems.find((g) => g.gold > 0);
    expect(pile).toBeDefined();
    expect(pile!.gold).toBeGreaterThanOrEqual(def.goldMin);
    expect(pile!.gold).toBeLessThanOrEqual(def.goldMax);
    expect(world.events.some((e) => e.kind === 'enemyDied')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'enemy_die')).toBe(true);
    expect(world.echoSeen['first_blood']).toBe(true);
  });

  it('levels up at the xp threshold and heals to full', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const eid = makeEnemy(world, EnemyKindId.WOLF, px + 1, py, 1);
    Health.hp[eid] = 0;
    world.player.xp = xpForLevel(1) - 1; // any kill xp ≥ 1 levels us
    Health.hp[world.player.eid] = 5;

    deathSystem(world);

    expect(world.player.level).toBe(2);
    expect(world.player.xp).toBe(xpForLevel(1) - 1 + ENEMY_TABLE[EnemyKindId.WOLF].xp - xpForLevel(1));
    expect(Health.hp[world.player.eid]).toBe(world.stats.maxHp);
    expect(world.events.some((e) => e.kind === 'levelUp' && e.level === 2)).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'level_up')).toBe(true);
  });

  it('cleans the killed enemy out of its spawner alive list', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    const eid = makeEnemy(world, EnemyKindId.WOLF, px + 1, py, 1, 0);
    map.spawners.push({
      x: px,
      y: py,
      radius: 5,
      enemyKind: EnemyKindId.WOLF,
      maxAlive: 3,
      respawnTicks: 100,
      cooldown: 0,
      alive: [eid],
    });
    Health.hp[eid] = 0;

    deathSystem(world);
    expect(map.spawners[0].alive).toEqual([]);
  });

  it('boss death: flags, bossEid reset, boss_die cue, guaranteed unique drop', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const prevDef = ENEMY_TABLE[EnemyKindId.TREANT_BOSS];
    const bossDef: EnemyDef = {
      id: EnemyKindId.TREANT_BOSS,
      name: 'Test Treant',
      map: 1,
      boss: true,
      maxHp: 100,
      damage: 10,
      attackKind: 'melee',
      attackRange: 1.4,
      attackCooldownTicks: 30,
      moveSpeed: 2,
      aggroRadius: 8,
      leashRadius: 20,
      xp: 0,
      goldMin: 0,
      goldMax: 0,
      dropChance: 0,
      dropTiers: [],
      uniqueDropDefId: 0,
      radius: 0.8,
      scale: 2,
    };
    ENEMY_TABLE[EnemyKindId.TREANT_BOSS] = bossDef;
    try {
      const eid = makeEnemy(world, EnemyKindId.TREANT_BOSS, px + 1, py, 100);
      world.bossEid = eid;
      Health.hp[eid] = 0;

      deathSystem(world);

      expect(world.bossesKilled[world.mapId]).toBe(true);
      expect(world.bossEid).toBe(-1);
      expect(world.events.some((e) => e.kind === 'bossKilled')).toBe(true);
      expect(world.soundCues.some((c) => c.kind === 'boss_die')).toBe(true);
      expect(world.echoSeen['first_boss']).toBe(true);
      const drop = world.groundItems.find((g) => g.item !== null);
      expect(drop).toBeDefined();
      expect(drop!.item!.defId).toBe(0);
    } finally {
      ENEMY_TABLE[EnemyKindId.TREANT_BOSS] = prevDef;
    }
  });

  it('player death sets deaths + respawn timer and emits playerDied', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.damageReduction = 0;
    damagePlayer(world, 100000, px, py);

    deathSystem(world);

    expect(world.player.deaths).toBe(1);
    expect(world.player.respawnTicks).toBe(secondsToTicks(PLAYER.RESPAWN_S));
    expect(world.events.some((e) => e.kind === 'playerDied')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'player_die')).toBe(true);

    // already-dead player is not reaped twice
    deathSystem(world);
    expect(world.player.deaths).toBe(1);
  });
});
