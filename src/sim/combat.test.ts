/**
 * Tests for combat.ts (sim-combat agent). Enemies are built manually so the
 * suite does not depend on the (possibly still stubbed) enemies module.
 */

import { describe, expect, it } from 'vitest';
import { addComponent, addEntity } from 'bitecs';
import { EFFECTS, PLAYER, secondsToTicks, xpForLevel } from '../config';
import {
  applyBurn,
  applyDash,
  applySlash,
  applyShoot,
  applySlow,
  applyThrowPotion,
  damageEnemy,
  damagePlayer,
  deathSystem,
  environmentalHazardSystem,
  hazardSystem,
  projectileSystem,
  spawnHazard,
  spawnProjectile,
  statusSystem,
} from './combat';
import { addPotion, potionCount } from './defs/potion-defs';
import {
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
import { ENEMY_TABLE } from './defs/enemy-defs';
import {
  DecorKind,
  EnemyKindId,
  EnemyState,
  NODE_RESOURCE,
  NodeKind,
  ProjectileKind,
  TileKind,
  type EnemyKindIdValue,
} from './ids';
import { createSimWorld, currentMap, step } from './world';
import type { Decoration, EnemyDef, SimWorld, WeaponRuntimeFx } from './types';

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

  it('fells any wood decoration (tree/snag/log) for wood with one Q, once', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const map = currentMap(world);
    const wood = NODE_RESOURCE[NodeKind.TREE];
    const tree: Decoration = { kind: DecorKind.OAK, x: px + 1.2, y: py }; // a "tree" decoration, not a node
    const flowers: Decoration = { kind: DecorKind.FLOWERS, x: px + 1.0, y: py + 0.3 }; // in-arc but not wood
    map.decorations.push(tree, flowers);
    const before = world.bank[wood];

    applySlash(world, px + 5, py); // aim east, into both props
    expect(tree.opened).toBe(true);
    expect(world.bank[wood]).toBeGreaterThanOrEqual(before + 4); // a standing tree drops a full haul (4–6)
    expect(world.bank[wood]).toBeLessThanOrEqual(before + 6);
    expect(flowers.opened).toBeUndefined(); // flowers aren't wood — untouched
    expect(world.events.some((e) => e.kind === 'nodeBroken')).toBe(true);

    // An already-felled tree doesn't re-harvest on a second swing.
    const after = world.bank[wood];
    world.player.slashCd = 0;
    applySlash(world, px + 5, py);
    expect(world.bank[wood]).toBe(after);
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

  it('a fast arrow SWEEPS through a small enemy instead of tunnelling past it', () => {
    const world = makeWorld();
    const { y: py } = playerPos(world);
    const ex = 10;
    const enemy = makeEnemy(world, EnemyKindId.WOLF, ex, py, 30); // radius 0.4 → hit band r=0.65
    const r = 0.65; // WOLF radius 0.4 + PROJECTILE_HIT_PAD 0.25
    // Spawn a player arrow just OUTSIDE the near edge, moving +x fast enough that
    // a single 20 Hz step lands just outside the FAR edge: stepDist = 2·(r+0.01),
    // so NEITHER tick-sample endpoint is inside the band (point-sampling tunnels
    // straight past). The swept segment passes through the centre and must hit.
    const startX = ex - (r + 0.01);
    spawnProjectile(world, startX, py, 1, 0, {
      speed: 2 * (r + 0.01) * 20, // 20 = SIM.TICK_HZ → stepDist = 2·(r+0.01) = 1.32 tiles/tick
      damage: 10,
      range: 8,
      source: 0,
      kind: ProjectileKind.ARROW,
    });
    // Both endpoints sit outside the 0.65 band, so the OLD point-in-circle test missed.
    expect(Math.abs(startX - ex)).toBeGreaterThan(r);
    expect(Math.abs(startX + 2 * (r + 0.01) - ex)).toBeGreaterThan(r);

    projectileSystem(world);

    expect(Health.hp[enemy]).toBeLessThan(30); // swept collision caught it
    expect(projectileQuery(world.ecs).length).toBe(0); // and the arrow was consumed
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
    // Isolate projectile physics from enemy AI: hold the target still on the far
    // bank (wolves now sprint + pounce, which would dodge the arrow mid-flight).
    world.player.respawnTicks = 1000;
    EnemyC.state[enemy] = EnemyState.IDLE;
    EnemyC.stateTicks[enemy] = 1000;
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
      stocked: true,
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

// ── Status effects & advanced-weapon mechanics ──────────────────────────────

/** Full neutral weapon runtime fx, with the given overrides applied. */
function fx(overrides: Partial<WeaponRuntimeFx> = {}): WeaponRuntimeFx {
  return {
    splashRadius: 0,
    splashDamageFrac: 0,
    slowMul: 1,
    slowTicks: 0,
    burnDps: 0,
    burnTicks: 0,
    pierce: 0,
    multishot: 1,
    spreadRad: 0,
    projectileKind: -1,
    shotSpeed: 0,
    attackStyle: 'slash',
    comboLength: 1,
    label: '',
    ...overrides,
  };
}

describe('weapon mechanics — bow', () => {
  it('a scattershot bow fires `multishot` projectiles in a fan', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ multishot: 3, spreadRad: 0.4 });
    applyShoot(world, px + 5, py);
    expect(projectileQuery(world.ecs).length).toBe(3);
  });

  it('a piercing arrow hits multiple enemies in a line', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ pierce: 1 });
    const near = makeEnemy(world, EnemyKindId.WOLF, px + 2, py, 30);
    const far = makeEnemy(world, EnemyKindId.WOLF, px + 4, py, 30);
    applyShoot(world, px + 6, py);
    for (let i = 0; i < 20; i++) projectileSystem(world);
    expect(Health.hp[near]).toBeLessThan(30);
    expect(Health.hp[far]).toBeLessThan(30);
    expect(projectileQuery(world.ecs).length).toBe(0);
  });

  it('a bomb arrow explodes, damaging every enemy in the blast', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ splashRadius: 1.5, splashDamageFrac: 1 });
    const a = makeEnemy(world, EnemyKindId.WOLF, px + 3, py, 30);
    const b = makeEnemy(world, EnemyKindId.WOLF, px + 3, py + 0.9, 30);
    applyShoot(world, px + 3, py);
    for (let i = 0; i < 12; i++) projectileSystem(world);
    expect(Health.hp[a]).toBeLessThan(30);
    expect(Health.hp[b]).toBeLessThan(30); // caught in the splash
    expect(world.events.some((e) => e.kind === 'explode')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'explosion')).toBe(true);
  });

  it('fires the bow-specified projectile kind at its own shot speed', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ projectileKind: ProjectileKind.FROST_ARROW, shotSpeed: 6 });
    applyShoot(world, px + 5, py);
    const ids = projectileQuery(world.ecs);
    expect(ids.length).toBe(1);
    expect(ProjectileC.kindOf[ids[0]]).toBe(ProjectileKind.FROST_ARROW);
    // shotSpeed override beats the take-max base speed (9), proving slow lobs work.
    expect(ProjectileC.speed[ids[0]]).toBeCloseTo(6, 5);
  });

  it('falls back to the tier-default arrow with no override', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    applyShoot(world, px + 5, py); // starting kit: Crude Bow, no weapon block
    const ids = projectileQuery(world.ecs);
    expect(ProjectileC.kindOf[ids[0]]).toBe(ProjectileKind.ARROW);
  });

  it('plays a projectile-specific shot sound (frost bow ≠ default twang)', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ projectileKind: ProjectileKind.FROST_ARROW });
    applyShoot(world, px + 5, py);
    expect(world.soundCues.some((c) => c.kind === 'bow_frost')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'bow_shoot')).toBe(false);
  });

  it('a chilling arrow applies slow that statusSystem then decays', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.rangedEffect = fx({ slowMul: 0.5, slowTicks: 40 });
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 2, py, 30);
    applyShoot(world, px + 2, py);
    for (let i = 0; i < 10; i++) projectileSystem(world);
    expect(StatusEffect.slowMul[e]).toBeCloseTo(0.5, 5);
    const t0 = StatusEffect.slowTicks[e];
    expect(t0).toBeGreaterThan(0);
    statusSystem(world);
    expect(StatusEffect.slowTicks[e]).toBe(t0 - 1);
  });
});

describe('weapon mechanics — melee', () => {
  it('a cleave shockwave hits enemies behind the player, outside the arc', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ splashRadius: 2, splashDamageFrac: 0.5 });
    const front = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 50);
    const behind = makeEnemy(world, EnemyKindId.WOLF, px - 1.5, py, 50);
    applySlash(world, px + 5, py); // aim east — behind is outside the arc
    expect(Health.hp[front]).toBeLessThan(50);
    expect(Health.hp[behind]).toBeLessThan(50); // still caught by the shockwave
    expect(world.events.some((e) => e.kind === 'explode')).toBe(true);
  });

  it('a 2-hit combo sword chains a quick second swing, then a full recovery', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ comboLength: 2 });
    const p = world.player;

    applySlash(world, px + 5, py); // chain hit 1
    expect(p.comboStep).toBe(1);
    const stepCd = p.slashCd;
    expect(stepCd).toBeGreaterThan(0);
    expect(p.comboWindow).toBeGreaterThan(0);

    p.slashCd = 0; // quick mid-combo recovery elapses
    applySlash(world, px + 5, py); // finisher
    expect(p.comboStep).toBe(0); // chain complete → reset
    expect(p.comboWindow).toBe(0);
    expect(p.slashCd).toBeGreaterThan(stepCd); // full recovery is longer than a combo step
  });

  it('a 3-hit combo sword chains three swings before the recovery', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ comboLength: 3 });
    const p = world.player;
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) {
      p.slashCd = 0;
      applySlash(world, px + 5, py);
      seen.push(p.comboStep);
    }
    expect(seen).toEqual([1, 2, 0]); // step climbs, finisher resets
    expect(p.slashCd).toBeGreaterThan(secondsToTicks(PLAYER.COMBO_STEP_COOLDOWN_S)); // full recovery
  });

  it('drops the combo if the chain window lapses', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ comboLength: 3 });
    const p = world.player;
    applySlash(world, px + 5, py);
    expect(p.comboStep).toBe(1);
    for (let i = 0; i < 20; i++) step(world); // window + cd lapse
    expect(p.comboStep).toBe(0); // chain dropped
    p.slashCd = 0;
    applySlash(world, px + 5, py);
    expect(p.comboStep).toBe(1); // fresh chain restarts at step 1
  });

  it('a thrust weapon reaches farther than a default slash', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const far = makeEnemy(world, EnemyKindId.WOLF, px + 2.3, py, 30);

    world.stats.meleeEffect = fx({}); // default slash (range 1.6)
    applySlash(world, px + 5, py);
    expect(Health.hp[far]).toBe(30); // out of reach

    const p = world.player;
    p.slashCd = 0;
    p.comboStep = 0;
    p.comboWindow = 0;
    world.stats.meleeEffect = fx({ attackStyle: 'thrust' }); // long lunge (range 2.7)
    applySlash(world, px + 5, py);
    expect(Health.hp[far]).toBeLessThan(30); // the lunge connects
  });

  it('a spin weapon hits enemies behind the player (360°)', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const behind = makeEnemy(world, EnemyKindId.WOLF, px - 1.2, py, 30);
    world.stats.meleeEffect = fx({ attackStyle: 'spin' });
    applySlash(world, px + 5, py); // aim east; the whirl still hits behind
    expect(Health.hp[behind]).toBeLessThan(30);
  });

  it('a cleave weapon swings with a heavy attack sound, not the default slash', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ attackStyle: 'cleave' }); // no splash → whiff into air
    applySlash(world, px + 5, py);
    expect(world.soundCues.some((c) => c.kind === 'slash_heavy')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'slash')).toBe(false);
  });

  it('a burning weapon ignites a struck enemy; burn ticks down its HP', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ burnDps: 30, burnTicks: 12 });
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 200);
    applySlash(world, px + 5, py);
    expect(StatusEffect.burnTicks[e]).toBeGreaterThan(0);
    const hpAfterSlash = Health.hp[e];
    for (let i = 0; i < 6; i++) statusSystem(world);
    expect(Health.hp[e]).toBeLessThan(hpAfterSlash); // DoT bit in
  });
});

describe('status effects — player', () => {
  it('an enemy chill projectile slows the player on impact', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    spawnProjectile(world, px + 1, py, -1, 0, {
      speed: 9,
      damage: 5,
      range: 5,
      source: 1,
      kind: 0,
      slowMul: 0.5,
      slowTicks: 30,
    });
    for (let i = 0; i < 6; i++) projectileSystem(world);
    expect(StatusEffect.slowTicks[world.player.eid]).toBeGreaterThan(0);
    expect(StatusEffect.slowMul[world.player.eid]).toBeCloseTo(0.5, 5);
  });

  it('a slowed player covers less ground per tick', () => {
    const world = makeWorld();
    const eid = world.player.eid;
    const startX = Position.x[eid];

    world.inputs.push({ kind: 'move', dx: 1, dy: 0 });
    step(world);
    const fullStep = Math.abs(Position.x[eid] - startX);

    // Reset and chill the player to half speed.
    Position.x[eid] = startX;
    PrevPosition.x[eid] = startX;
    StatusEffect.slowTicks[eid] = 100;
    StatusEffect.slowMul[eid] = 0.5;
    world.inputs.push({ kind: 'move', dx: 1, dy: 0 });
    step(world);
    const slowStep = Math.abs(Position.x[eid] - startX);

    expect(slowStep).toBeCloseTo(fullStep * 0.5, 2);
  });
});

describe('slow/burn stacking & diminishing returns', () => {
  it('clamps a very deep slow to MIN_SLOW_MULT', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 6, py, 100);
    applySlow(world, e, 0.05, 40); // below the floor
    expect(StatusEffect.slowMul[e]).toBeCloseTo(EFFECTS.MIN_SLOW_MULT, 5);
  });

  it('a weaker slow never prolongs a stronger active one (anti-perma-slow)', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 6, py, 100);
    applySlow(world, e, 0.4, 40); // strong, full (first hit)
    applySlow(world, e, 0.9, 100); // weak re-hit — must NOT extend the strong slow
    expect(StatusEffect.slowMul[e]).toBeCloseTo(0.4, 5);
    expect(StatusEffect.slowTicks[e]).toBeLessThanOrEqual(40);
  });

  it('diminishing returns: a rapid re-slow lands weakened', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 6, py, 100);
    applySlow(world, e, 0.5, 20); // first → full strength
    expect(StatusEffect.slowMul[e]).toBeCloseTo(0.5, 5);
    // Let the slow lapse but stay inside the DR window (4s = 80 ticks).
    for (let i = 0; i < 25; i++) statusSystem(world);
    expect(StatusEffect.slowTicks[e]).toBe(0);
    applySlow(world, e, 0.5, 20); // re-slow within DR window → 1-(1-0.5)*0.5 = 0.75
    expect(StatusEffect.slowMul[e]).toBeCloseTo(1 - (1 - 0.5) * EFFECTS.SLOW_DR_FACTOR, 5);
  });

  it('burn keeps the strongest dps and the longest duration', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 6, py, 100);
    applyBurn(world, e, 10, 20);
    applyBurn(world, e, 30, 10);
    expect(StatusEffect.burnDps[e]).toBe(30); // strongest dps wins
    expect(StatusEffect.burnTicks[e]).toBe(20); // longest duration kept
  });

  it('burn can kill an enemy and deathSystem reaps it', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    world.stats.meleeEffect = fx({ burnDps: 50, burnTicks: 80 });
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 60);
    applySlash(world, px + 5, py); // hit + ignite
    expect(Health.hp[e]).toBeGreaterThan(0); // the slash itself did not kill
    expect(StatusEffect.burnTicks[e]).toBeGreaterThan(0);

    let reaped = false;
    for (let i = 0; i < 80 && !reaped; i++) {
      statusSystem(world);
      deathSystem(world);
      if (enemyQuery(world.ecs).length === 0) reaped = true;
    }
    expect(reaped).toBe(true); // burn DoT finished it
    expect(world.events.some((ev) => ev.kind === 'enemyDied')).toBe(true);
  });
});

// ── Aggro on hit (ranged wakes distant enemies) ─────────────────────────────

describe('damageEnemy — aggro on hit', () => {
  it('wakes a wandering enemy into CHASE when damaged, even at long range', () => {
    const world = makeWorld();
    // Far from the player spawn — well beyond any aggro radius.
    const eid = makeEnemy(world, EnemyKindId.WOLF, 50, 50, 30);
    EnemyC.state[eid] = EnemyState.WANDER;
    damageEnemy(world, eid, 5, false);
    expect(EnemyC.state[eid]).toBe(EnemyState.CHASE);
  });

  it('wakes an idle enemy too', () => {
    const world = makeWorld();
    const eid = makeEnemy(world, EnemyKindId.WOLF, 50, 50, 30);
    EnemyC.state[eid] = EnemyState.IDLE;
    damageEnemy(world, eid, 5, false);
    expect(EnemyC.state[eid]).toBe(EnemyState.CHASE);
  });

  it('does not yank an enemy that is already attacking or leashing home', () => {
    const world = makeWorld();
    const attacking = makeEnemy(world, EnemyKindId.WOLF, 50, 50, 30);
    EnemyC.state[attacking] = EnemyState.ATTACK;
    damageEnemy(world, attacking, 5, false);
    expect(EnemyC.state[attacking]).toBe(EnemyState.ATTACK);

    const leashing = makeEnemy(world, EnemyKindId.WOLF, 52, 52, 30);
    EnemyC.state[leashing] = EnemyState.LEASH;
    damageEnemy(world, leashing, 5, false);
    expect(EnemyC.state[leashing]).toBe(EnemyState.LEASH);
  });

  it('a player projectile that connects aggros the struck enemy from range', () => {
    const world = makeWorld();
    const p = playerPos(world);
    // Wandering enemy a few tiles due east; shoot straight through it.
    const eid = makeEnemy(world, EnemyKindId.WOLF, p.x + 4, p.y, 60);
    EnemyC.state[eid] = EnemyState.WANDER;
    applyShoot(world, p.x + 12, p.y);
    for (let t = 0; t < 30 && EnemyC.state[eid] === EnemyState.WANDER; t++) {
      projectileSystem(world);
    }
    expect(EnemyC.state[eid]).toBe(EnemyState.CHASE);
  });
});

describe('enemy behavior hooks (damageEnemy / deathSystem)', () => {
  // A bracing FRONT_GUARD enemy (Bandit Spearman) deflects frontal hits.
  it('FRONT_GUARD: full-blocks a hit inside the facing arc, takes flank hits', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    // Spearman to the east, facing WEST (toward the player) → braced front = west.
    const e = makeEnemy(world, EnemyKindId.BANDIT_SPEARMAN, px + 3, py, 45);
    Facing.dir[e] = 4; // W (toward the player)
    EnemyC.enraged[e] = 1; // bracing

    // Hit coming from the player (west of the enemy) = frontal → blocked.
    damageEnemy(world, e, 20, false, px, py);
    expect(Health.hp[e]).toBe(45);
    expect(world.events.some((ev) => ev.kind === 'block')).toBe(true);

    // Hit coming from the east (its back) = lands full.
    damageEnemy(world, e, 20, false, Position.x[e] + 2, py);
    expect(Health.hp[e]).toBeLessThan(45);
  });

  it('FRONT_GUARD: unbraced (enraged=0) takes full frontal damage', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.BANDIT_SPEARMAN, px + 3, py, 45);
    Facing.dir[e] = 4;
    EnemyC.enraged[e] = 0; // open (mid-thrust window)
    damageEnemy(world, e, 20, false, px, py);
    expect(Health.hp[e]).toBeLessThan(45);
  });

  it('BURROW: hidden (special1Cd>0) enemy is untargetable', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.GIANT_SCARAB, px + 2, py, 220);
    EnemyC.special1Cd[e] = 10; // hidden
    damageEnemy(world, e, 50, false, px, py);
    expect(Health.hp[e]).toBe(220); // can't be hit while burrowed
    EnemyC.special1Cd[e] = 0; // surfaced
    damageEnemy(world, e, 50, false, px, py);
    expect(Health.hp[e]).toBeLessThan(220);
  });

  it('CURSE_ON_HIT: a Mummy fireball weakens the player\'s outgoing damage', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    // Fire a Mummy projectile straight at the player.
    spawnProjectile(world, px + 3, py, -1, 0, {
      speed: 8, damage: 5, range: 6, source: 1, kind: 2 as never,
      curseMul: 0.6, curseTicks: secondsToTicks(3),
    });
    for (let i = 0; i < 12 && world.player.curseTicks === 0; i++) projectileSystem(world);
    expect(world.player.curseTicks).toBeGreaterThan(0);
    expect(world.player.curseOutMul).toBeCloseTo(0.6, 5);

    // The curse scales the player's slash damage down.
    const target = makeEnemy(world, EnemyKindId.WOLF, px + 1.2, py, 1000);
    applySlash(world, px + 5, py);
    const cursedDmg = 1000 - Health.hp[target];
    expect(cursedDmg).toBeGreaterThan(0);
    expect(cursedDmg).toBeLessThan(world.stats.meleeDamage * 0.95); // clearly reduced
  });

  it('EXPLODE_ON_DEATH: a Fire Imp dying next to the player blasts it', () => {
    const world = makeWorld();
    world.player.level = PLAYER.LEVEL_CAP; // no level-up full-heal masking the blast
    const { x: px, y: py } = playerPos(world);
    const hp0 = Health.hp[world.player.eid];
    const imp = makeEnemy(world, EnemyKindId.FIRE_IMP, px + 1, py, 5);
    Health.hp[imp] = 0; // mark dead for the reap
    deathSystem(world);
    expect(Health.hp[world.player.eid]).toBeLessThan(hp0); // caught in the blast
    expect(world.events.some((ev) => ev.kind === 'explode')).toBe(true);
  });
});

// ── Thrown potions + lingering hazards ──────────────────────────────────────

const FIREBOMB_ID = 7;
const THUNDERCLAP_ID = 10;

describe('thrown potions', () => {
  it('a Firebomb flies, bursts and damages every enemy in the blast + drops a cloud', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    addPotion(world.player, FIREBOMB_ID, 1);
    const a = makeEnemy(world, EnemyKindId.WOLF, px + 3, py, 400);
    const b = makeEnemy(world, EnemyKindId.WOLF, px + 3, py + 1, 400);

    applyThrowPotion(world, FIREBOMB_ID, px + 3, py);
    expect(projectileQuery(world.ecs).length).toBe(1); // flask in flight
    expect(potionCount(world.player, FIREBOMB_ID)).toBe(0); // consumed
    expect(world.player.throwCd).toBeGreaterThan(0);

    for (let i = 0; i < 20; i++) projectileSystem(world);
    expect(Health.hp[a]).toBeLessThan(400);
    expect(Health.hp[b]).toBeLessThan(400); // caught in the splash
    expect(projectileQuery(world.ecs).length).toBe(0); // flask burst
    expect(world.hazards.length).toBe(1); // wildfire patch left behind
    expect(world.events.some((e) => e.kind === 'explode' && e.flavor === 'fire')).toBe(true);
  });

  it('throwing is blocked while on cooldown and with none left', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    addPotion(world.player, FIREBOMB_ID, 1);
    applyThrowPotion(world, FIREBOMB_ID, px + 3, py);
    expect(world.soundCues.some((c) => c.kind === 'bow_bomb')).toBe(true);

    addPotion(world.player, FIREBOMB_ID, 1); // give another, but cooldown blocks it
    applyThrowPotion(world, FIREBOMB_ID, px + 3, py);
    expect(world.events.some((e) => e.kind === 'error')).toBe(true);
    expect(potionCount(world.player, FIREBOMB_ID)).toBe(1); // not consumed
  });

  it('a Thunderclap shoves enemies away from the blast', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    addPotion(world.player, THUNDERCLAP_ID, 1);
    const e = makeEnemy(world, EnemyKindId.WOLF, px + 3, py, 2000); // tanky → survives the burst
    const x0 = Position.x[e];
    applyThrowPotion(world, THUNDERCLAP_ID, px + 4, py);
    for (let i = 0; i < 20; i++) projectileSystem(world);
    expect(Position.x[e]).toBeGreaterThan(x0); // knocked further from the player
  });
});

describe('lingering hazards (hazardSystem)', () => {
  it('a toxin cloud keeps damaging an enemy inside it, then dissipates', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const e = makeEnemy(world, EnemyKindId.WOLF, px, py, 500);
    spawnHazard(world, { x: px, y: py, radius: 2, durationTicks: 30, tickDamage: 10, flavor: 'toxic' });
    const hp0 = Health.hp[e];

    for (let i = 0; i < 30; i++) hazardSystem(world);
    expect(Health.hp[e]).toBeLessThan(hp0); // poisoned while standing in it
    expect(world.hazards.length).toBe(0); // cloud spent
  });

  it('a frost field chills enemies inside but spares those outside', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    const inside = makeEnemy(world, EnemyKindId.WOLF, px, py, 500);
    const outside = makeEnemy(world, EnemyKindId.WOLF, px + 8, py, 500);
    spawnHazard(world, {
      x: px, y: py, radius: 2, durationTicks: 30, slowMul: 0.4, slowTicks: 12, flavor: 'frost',
    });
    hazardSystem(world); // first tick window applies the chill
    expect(StatusEffect.slowTicks[inside]).toBeGreaterThan(0);
    expect(StatusEffect.slowMul[inside]).toBeLessThan(1);
    expect(StatusEffect.slowTicks[outside]).toBe(0);
  });

  it('cloud damage can finish an enemy and deathSystem reaps it', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    makeEnemy(world, EnemyKindId.WOLF, px, py, 25);
    spawnHazard(world, { x: px, y: py, radius: 2, durationTicks: 40, tickDamage: 10, flavor: 'toxic' });
    let reaped = false;
    for (let i = 0; i < 40 && !reaped; i++) {
      hazardSystem(world);
      deathSystem(world);
      if (enemyQuery(world.ecs).length === 0) reaped = true;
    }
    expect(reaped).toBe(true);
  });
});

// ── Dash / dodge ────────────────────────────────────────────────────────────

describe('dash / dodge', () => {
  it('spends stamina, sets i-frames + dash ticks, emits a dash event + dodge cue', () => {
    const world = makeWorld();
    const p = world.player;
    expect(p.stamina).toBe(PLAYER.BASE_MAX_STAMINA);
    applyDash(world, 1, 0);
    expect(p.stamina).toBe(PLAYER.BASE_MAX_STAMINA - PLAYER.DASH_STAMINA_COST);
    expect(p.dashTicks).toBe(PLAYER.DASH_TICKS);
    expect(p.iframeTicks).toBe(PLAYER.DASH_IFRAME_TICKS);
    expect(p.dashDirX).toBeCloseTo(1, 5);
    expect(p.dashDirY).toBeCloseTo(0, 5);
    expect(world.events.some((e) => e.kind === 'dash')).toBe(true);
    expect(world.soundCues.some((c) => c.kind === 'dodge')).toBe(true);
  });

  it('cannot dash without a full enough stamina bar (no spend, no dash)', () => {
    const world = makeWorld();
    const p = world.player;
    p.stamina = PLAYER.DASH_STAMINA_COST - 1;
    applyDash(world, 1, 0);
    expect(p.dashTicks).toBe(0);
    expect(p.stamina).toBe(PLAYER.DASH_STAMINA_COST - 1);
    expect(world.events.some((e) => e.kind === 'dash')).toBe(false);
  });

  it('dodge i-frames negate incoming damage, then wear off', () => {
    const world = makeWorld();
    const eid = world.player.eid;
    world.stats.damageReduction = 0;
    const hp0 = Health.hp[eid];
    world.player.iframeTicks = 5;
    damagePlayer(world, 50, 0, 0);
    expect(Health.hp[eid]).toBe(hp0); // fully dodged
    world.player.iframeTicks = 0;
    damagePlayer(world, 50, 0, 0);
    expect(Health.hp[eid]).toBe(hp0 - 50); // now it lands
  });

  it('lunges much farther than a walking step and never clips through a wall', () => {
    const world = makeWorld();
    const eid = world.player.eid;
    const x0 = Position.x[eid];
    applyDash(world, 1, 0); // dash east
    step(world); // one dash tick of movement
    const dashStep = Position.x[eid] - x0;
    expect(dashStep).toBeGreaterThan(world.stats.moveSpeed / 20); // clearly faster than walking

    const world2 = makeWorld();
    const e2 = world2.player.eid;
    const map = currentMap(world2);
    const wallX = Math.floor(Position.x[e2]) + 1;
    map.walkability[Math.floor(Position.y[e2]) * map.width + wallX] = 0; // solid tile east
    applyDash(world2, 1, 0);
    for (let i = 0; i < PLAYER.DASH_TICKS + 1; i++) step(world2);
    expect(Position.x[e2]).toBeLessThan(wallX); // collided, didn't pass through
  });

  it('refills the stamina bar over STAMINA_RECOVER_S', () => {
    const world = makeWorld();
    const p = world.player;
    applyDash(world, 1, 0);
    expect(p.stamina).toBe(0);
    const fullTicks = PLAYER.STAMINA_RECOVER_S * 20;
    for (let i = 0; i < fullTicks / 2; i++) step(world);
    expect(p.stamina).toBeGreaterThan(0);
    expect(p.stamina).toBeLessThan(world.stats.maxStamina); // only partway at the halfway mark
    for (let i = 0; i < fullTicks / 2 + 2; i++) step(world);
    expect(p.stamina).toBeCloseTo(world.stats.maxStamina, 3); // fully recovered
  });

  it('a larger stamina pool (amulet) allows back-to-back dashes', () => {
    const world = makeWorld();
    const p = world.player;
    world.stats.maxStamina = 2 * PLAYER.DASH_STAMINA_COST; // ~Reserve Cell sized
    p.stamina = world.stats.maxStamina;

    applyDash(world, 1, 0);
    expect(p.stamina).toBe(PLAYER.DASH_STAMINA_COST); // one charge left
    p.dashTicks = 0; // simulate the first dash finishing

    applyDash(world, 0, 1);
    expect(p.stamina).toBe(0); // second dash spent the last charge
    expect(p.dashTicks).toBe(PLAYER.DASH_TICKS);

    p.dashTicks = 0;
    applyDash(world, 1, 0); // third is blocked — bar empty
    expect(p.stamina).toBe(0);
    expect(p.dashTicks).toBe(0);
  });
});

describe('environmental hazards (Mawgrove spore clouds)', () => {
  it('poisons + slows the player standing in a spore zone, sparing enemies', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    currentMap(world).hazardZones = [{ x: px, y: py, radius: 2 }];
    const enemy = makeEnemy(world, EnemyKindId.WOLF, px, py, 100); // a native, also in the cloud
    environmentalHazardSystem(world); // world.tick 0 → a hurt tick
    expect(StatusEffect.burnTicks[world.player.eid]).toBeGreaterThan(0); // poison DoT
    expect(StatusEffect.slowTicks[world.player.eid]).toBeGreaterThan(0); // cloying air
    expect(StatusEffect.burnTicks[enemy]).toBe(0); // the jungle spares its own
  });

  it('leaves a player clear of every zone unharmed', () => {
    const world = makeWorld();
    const { x: px, y: py } = playerPos(world);
    currentMap(world).hazardZones = [{ x: px + 20, y: py + 20, radius: 2 }];
    environmentalHazardSystem(world);
    expect(StatusEffect.burnTicks[world.player.eid]).toBe(0);
    expect(StatusEffect.slowTicks[world.player.eid]).toBe(0);
  });
});
