/**
 * Combat: player slash (Q) + shoot (E), projectile flight/impact, damage,
 * deaths, XP/levels, loot drops. Owned by the `sim-combat` agent.
 *
 * Contract: docs/CONTRACTS.md §combat. world.ts and enemies.ts call these.
 */

import { addComponent, addEntity, removeEntity } from 'bitecs';
import { ECONOMY, PLAYER, SIM, secondsToTicks, xpForLevel } from '../config';
import {
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  ProjectileC,
  dirFromVector,
  enemyQuery,
  projectileQuery,
} from './components';
import {
  DecorKind,
  NODE_RESOURCE,
  NodeKind,
  ProjectileKind,
  Rarity,
  SlotId,
  TierId,
  TileKind,
  type EnemyKindIdValue,
  type ProjectileKindValue,
  type RarityValue,
  type TierIdValue,
} from './ids';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { ITEM_TABLE } from './defs/item-defs';
import { MAP_TABLE } from './defs/map-defs';
import { computeDerivedStats, rollItem } from './inventory';
import { currentMap, distSq, elevAtPos, isWalkableTile, moveCircle } from './world';
import {
  pushEcho,
  pushEvent,
  pushSoundCue,
  type EnemyDef,
  type ItemInstance,
  type SimWorld,
} from './types';

export interface SpawnProjectileOpts {
  speed: number;
  damage: number;
  /** Max range in tiles (converted to ticksLeft internally). */
  range: number;
  /** 0 = player-owned, 1 = enemy-owned. */
  source: 0 | 1;
  kind: ProjectileKindValue;
  crit?: boolean;
}

const NODE_RESPAWN_S = 45;
const KNOCKBACK_TILES = 0.3;
const HURT_FLASH_TICKS = 6;
const PROJECTILE_HIT_PAD = 0.25;
const CONTAINER_REACH_PAD = 0.5;
const NODE_REACH_PAD = 0.5;
const DEFAULT_ENEMY_RADIUS = 0.4;

// ── Internal helpers ────────────────────────────────────────────────────────

function enemyDefOf(eid: number): EnemyDef | undefined {
  return ENEMY_TABLE[EnemyC.kind[eid]] as EnemyDef | undefined;
}

function dropGround(
  world: SimWorld,
  x: number,
  y: number,
  gold: number,
  item: ItemInstance | null
): void {
  world.groundItems.push({
    uid: world.nextUid++,
    x,
    y,
    gold,
    item,
    ttlTicks: secondsToTicks(ECONOMY.LOOT_TTL_S),
  });
}

/** Small deterministic scatter so stacked drops don't overlap exactly. */
function scatter(world: SimWorld, v: number): number {
  return v + (world.rng.next() - 0.5) * 0.8;
}

/** Loot rarity weights shifted up by the current map's difficulty. */
function rollDropRarity(world: SimWorld): RarityValue {
  const d = MAP_TABLE[world.mapId]?.difficulty ?? 0;
  const weights = [Math.max(0, 70 - 2 * d), 20, 8 + d, 2 + d];
  let r = world.rng.next() * (weights[0] + weights[1] + weights[2] + weights[3]);
  for (let i = 0; i < 4; i++) {
    r -= weights[i];
    if (r < 0) return i as RarityValue;
  }
  return Rarity.LEGENDARY;
}

/** Uniform non-unique def of the wanted tier; walks tiers down when empty. */
function pickDefIdForTier(world: SimWorld, tier: TierIdValue): number {
  for (let t = tier; t >= 0; t--) {
    const candidates: number[] = [];
    for (const def of ITEM_TABLE) {
      if (!def.unique && def.tier === t) candidates.push(def.id);
    }
    if (candidates.length > 0) return candidates[world.rng.int(candidates.length)];
  }
  return -1;
}

function cooldownTicks(world: SimWorld, seconds: number): number {
  const aspd = Math.max(0.05, world.stats.attackSpeed);
  return Math.max(1, Math.round(secondsToTicks(seconds) / aspd));
}

// ── Player attacks ──────────────────────────────────────────────────────────

/** Q pressed: melee arc toward cursor tile. Hits enemies, nodes, crates/chests. */
export function applySlash(world: SimWorld, tx: number, ty: number): void {
  const p = world.player;
  if (p.slashCd > 0) return;
  const eid = p.eid;
  const px = Position.x[eid];
  const py = Position.y[eid];

  let dx = tx - px;
  let dy = ty - py;
  const aimLen = Math.hypot(dx, dy);
  if (aimLen < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= aimLen;
    dy /= aimLen;
  }

  p.slashCd = cooldownTicks(world, PLAYER.SLASH_COOLDOWN_S);
  p.aimX = tx;
  p.aimY = ty;
  Facing.dir[eid] = dirFromVector(dx, dy);
  pushEvent(world, { kind: 'slashFx', x: px, y: py, dirX: dx, dirY: dy });

  const map = currentMap(world);
  const cosHalfArc = Math.cos(PLAYER.SLASH_ARC_RAD / 2);
  let hitSomething = false;

  const inArc = (x: number, y: number, pad: number): boolean => {
    const ex = x - px;
    const ey = y - py;
    const d = Math.hypot(ex, ey);
    if (d > PLAYER.SLASH_RANGE + pad) return false;
    if (d < 1e-6) return true;
    return (ex / d) * dx + (ey / d) * dy >= cosHalfArc - 1e-9;
  };

  // Enemies: damage + knockback away from the player.
  for (const e of enemyQuery(world.ecs)) {
    if (Health.hp[e] <= 0) continue;
    const radius = enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS;
    const ex = Position.x[e];
    const ey = Position.y[e];
    if (!inArc(ex, ey, radius)) continue;
    const crit = world.rng.next() < world.stats.critChance;
    damageEnemy(world, e, world.stats.meleeDamage * (crit ? 2 : 1), crit);
    hitSomething = true;

    let kx = ex - px;
    let ky = ey - py;
    const kLen = Math.hypot(kx, ky);
    if (kLen < 1e-6) {
      kx = dx;
      ky = dy;
    } else {
      kx /= kLen;
      ky /= kLen;
    }
    const moved = moveCircle(map, ex, ey, kx * KNOCKBACK_TILES, ky * KNOCKBACK_TILES, radius);
    Position.x[e] = moved.x;
    Position.y[e] = moved.y;
  }

  // Resource nodes: yield per hit, deplete with bonus + respawn timer.
  for (const node of map.nodes) {
    if (node.respawnTicks > 0 || node.hp <= 0) continue;
    if (!inArc(node.x, node.y, NODE_REACH_PAD)) continue;
    const resource = NODE_RESOURCE[node.kind];
    const yielded = 1 + world.rng.int(3);
    world.bank[resource] += yielded;
    node.hp -= 1;
    hitSomething = true;
    pushEvent(world, {
      kind: 'damage',
      x: node.x,
      y: node.y,
      amount: yielded,
      crit: false,
      target: 'node',
    });
    pushSoundCue(world, node.kind === NodeKind.TREE ? 'harvest_wood' : 'harvest_stone', node.x, node.y);
    if (node.hp <= 0) {
      node.hp = 0;
      node.respawnTicks = secondsToTicks(NODE_RESPAWN_S);
      world.bank[resource] += 3 + world.rng.int(3);
      pushEvent(world, { kind: 'nodeBroken', x: node.x, y: node.y, nodeKind: node.kind });
      pushSoundCue(world, 'node_break', node.x, node.y);
    }
  }

  // Loot containers: smash open, drop gold + chance of an item.
  const difficulty = MAP_TABLE[world.mapId]?.difficulty ?? 0;
  const reachSq = (PLAYER.SLASH_RANGE + CONTAINER_REACH_PAD) ** 2;
  for (const dec of map.decorations) {
    if (dec.kind !== DecorKind.CRATE && dec.kind !== DecorKind.CHEST) continue;
    if (dec.opened) continue;
    if (distSq(dec.x, dec.y, px, py) > reachSq) continue;
    dec.opened = true;
    hitSomething = true;
    const gold = (10 + world.rng.int(21)) * (1 + difficulty);
    dropGround(world, scatter(world, dec.x), scatter(world, dec.y), gold, null);
    if (world.rng.next() < 0.4) {
      const usualTier = Math.min(TierId.PLASMA, difficulty) as TierIdValue;
      const tier =
        dec.kind === DecorKind.CHEST
          ? (Math.min(TierId.PLASMA, usualTier + world.rng.int(2)) as TierIdValue)
          : usualTier;
      const defId = pickDefIdForTier(world, tier);
      if (defId >= 0) {
        const item = rollItem(world, defId, rollDropRarity(world));
        dropGround(world, scatter(world, dec.x), scatter(world, dec.y), 0, item);
      }
    }
    pushEvent(world, { kind: 'chestOpened', x: dec.x, y: dec.y });
    pushSoundCue(world, 'chest_open', dec.x, dec.y);
  }

  pushSoundCue(world, hitSomething ? 'slash_hit' : 'slash', px, py);
}

/** E pressed: spawn a player projectile toward the cursor tile. */
export function applyShoot(world: SimWorld, tx: number, ty: number): void {
  const p = world.player;
  if (p.shootCd > 0) return;
  const eid = p.eid;
  const px = Position.x[eid];
  const py = Position.y[eid];

  let dx = tx - px;
  let dy = ty - py;
  const aimLen = Math.hypot(dx, dy);
  if (aimLen < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= aimLen;
    dy /= aimLen;
  }

  p.shootCd = cooldownTicks(world, PLAYER.SHOOT_COOLDOWN_S);
  p.aimX = tx;
  p.aimY = ty;
  Facing.dir[eid] = dirFromVector(dx, dy);

  const bow = p.equipment[SlotId.BOW];
  const bowDef = bow ? ITEM_TABLE[bow.defId] : undefined;
  const kind: ProjectileKindValue =
    bowDef && bowDef.tier === TierId.PLASMA ? ProjectileKind.PLASMA_BOLT : ProjectileKind.ARROW;
  const crit = world.rng.next() < world.stats.critChance;

  spawnProjectile(world, px + dx * 0.3, py + dy * 0.3, dx, dy, {
    speed: world.stats.projectileSpeed,
    damage: world.stats.rangedDamage * (crit ? 2 : 1),
    range: PLAYER.PROJECTILE_RANGE,
    source: 0,
    kind,
    crit,
  });
  pushSoundCue(world, 'bow_shoot', px, py);
}

// ── Projectiles ─────────────────────────────────────────────────────────────

/** Spawn any projectile (player or enemy). Returns the eid. */
export function spawnProjectile(
  world: SimWorld,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  opts: SpawnProjectileOpts
): number {
  let nx = 1;
  let ny = 0;
  const len = Math.hypot(dirX, dirY);
  if (len > 1e-6) {
    nx = dirX / len;
    ny = dirY / len;
  }
  const eid = addEntity(world.ecs);
  addComponent(world.ecs, Position, eid);
  addComponent(world.ecs, PrevPosition, eid);
  addComponent(world.ecs, ProjectileC, eid);
  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
  ProjectileC.dirX[eid] = nx;
  ProjectileC.dirY[eid] = ny;
  ProjectileC.speed[eid] = opts.speed;
  ProjectileC.damage[eid] = opts.damage;
  ProjectileC.ticksLeft[eid] = Math.max(
    1,
    Math.ceil((opts.range / Math.max(0.001, opts.speed)) * SIM.TICK_HZ)
  );
  ProjectileC.source[eid] = opts.source;
  ProjectileC.kindOf[eid] = opts.kind;
  ProjectileC.crit[eid] = opts.crit ? 1 : 0;
  ProjectileC.elev0[eid] = elevAtPos(currentMap(world), x, y);
  return eid;
}

/** Advance projectiles, resolve first impact (player↔enemy by source). */
export function projectileSystem(world: SimWorld): void {
  const map = currentMap(world);
  const p = world.player;
  const playerAlive = p.respawnTicks === 0;

  for (const eid of projectileQuery(world.ecs)) {
    const stepDist = ProjectileC.speed[eid] / SIM.TICK_HZ;
    const nx = Position.x[eid] + ProjectileC.dirX[eid] * stepDist;
    const ny = Position.y[eid] + ProjectileC.dirY[eid] * stepDist;
    Position.x[eid] = nx;
    Position.y[eid] = ny;

    // Flight obstruction. Arrows fly OVER liquids (water/lava are flat — you
    // can shoot across a river), but a solid prop/building/border or a cliff
    // wall ≥2 levels above the firing line stops them.
    const ftx = Math.floor(nx);
    const fty = Math.floor(ny);
    const inBounds = ftx >= 0 && fty >= 0 && ftx < map.width && fty < map.height;
    const tile = inBounds ? map.tiles[fty * map.width + ftx] : -1;
    const overLiquid = tile === TileKind.WATER || tile === TileKind.LAVA;
    const solidBlock = !inBounds || (!isWalkableTile(map, ftx, fty) && !overLiquid);
    const wallBlock = inBounds && map.elevation[fty * map.width + ftx] - ProjectileC.elev0[eid] >= 2;
    if (solidBlock || wallBlock) {
      removeEntity(world.ecs, eid);
      continue;
    }

    let hit = false;
    if (ProjectileC.source[eid] === 0) {
      // Player projectile: first live enemy within radius + pad. Never nodes.
      for (const e of enemyQuery(world.ecs)) {
        if (Health.hp[e] <= 0) continue;
        const r = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + PROJECTILE_HIT_PAD;
        if (distSq(nx, ny, Position.x[e], Position.y[e]) <= r * r) {
          damageEnemy(world, e, ProjectileC.damage[eid], ProjectileC.crit[eid] === 1);
          pushSoundCue(world, 'arrow_hit', nx, ny);
          hit = true;
          break;
        }
      }
    } else if (playerAlive) {
      const r = PLAYER.COLLISION_RADIUS + PROJECTILE_HIT_PAD;
      if (distSq(nx, ny, Position.x[p.eid], Position.y[p.eid]) <= r * r) {
        damagePlayer(world, ProjectileC.damage[eid], nx, ny);
        hit = true;
      }
    }

    if (hit || ProjectileC.ticksLeft[eid] <= 1) {
      removeEntity(world.ecs, eid);
      continue;
    }
    ProjectileC.ticksLeft[eid] -= 1;
  }
}

// ── Damage ──────────────────────────────────────────────────────────────────

/** Apply damage to an enemy (armor not applicable). Pushes events/cues/flash. */
export function damageEnemy(world: SimWorld, eid: number, amount: number, crit: boolean): void {
  if (Health.hp[eid] <= 0) return;
  Health.hp[eid] -= amount;
  HurtFlash.ticks[eid] = HURT_FLASH_TICKS;
  pushEvent(world, {
    kind: 'damage',
    x: Position.x[eid],
    y: Position.y[eid],
    amount: Math.max(1, Math.round(amount)),
    crit,
    target: 'enemy',
  });
  pushSoundCue(world, 'enemy_hit', Position.x[eid], Position.y[eid]);
}

/** Apply damage to the player (after damageReduction). Pushes events/cues. */
export function damagePlayer(world: SimWorld, amount: number, srcX: number, srcY: number): void {
  void srcX;
  void srcY;
  const p = world.player;
  if (p.respawnTicks > 0) return;
  const reduced = amount * (1 - world.stats.damageReduction);
  Health.hp[p.eid] -= reduced;
  HurtFlash.ticks[p.eid] = HURT_FLASH_TICKS;
  pushEvent(world, {
    kind: 'damage',
    x: Position.x[p.eid],
    y: Position.y[p.eid],
    amount: Math.max(1, Math.round(reduced)),
    crit: false,
    target: 'player',
  });
  pushSoundCue(world, 'player_hurt', Position.x[p.eid], Position.y[p.eid]);
}

// ── Deaths, XP, loot ────────────────────────────────────────────────────────

function grantXp(world: SimWorld, xp: number): void {
  const p = world.player;
  if (p.level >= PLAYER.LEVEL_CAP) return;
  p.xp += xp;
  while (p.level < PLAYER.LEVEL_CAP && p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level += 1;
    world.stats = computeDerivedStats(world);
    Health.max[p.eid] = world.stats.maxHp;
    Health.hp[p.eid] = world.stats.maxHp; // level-up = full heal
    pushEvent(world, { kind: 'levelUp', level: p.level });
    pushSoundCue(world, 'level_up');
  }
}

function dropEnemyLoot(world: SimWorld, def: EnemyDef, x: number, y: number): void {
  const gold = def.goldMin + world.rng.int(Math.max(1, def.goldMax - def.goldMin + 1));
  if (gold > 0) dropGround(world, scatter(world, x), scatter(world, y), gold, null);
  if (def.dropTiers.length > 0 && world.rng.next() < def.dropChance) {
    const tier = def.dropTiers[world.rng.int(def.dropTiers.length)];
    const defId = pickDefIdForTier(world, tier);
    if (defId >= 0) {
      const item = rollItem(world, defId, rollDropRarity(world));
      dropGround(world, scatter(world, x), scatter(world, y), 0, item);
    }
  }
}

/**
 * Reap dead entities: enemies → XP/level-ups, gold + item drops (rarity by map
 * difficulty), boss flags + unique legendary; player → respawn timer + deaths.
 */
export function deathSystem(world: SimWorld): void {
  const p = world.player;
  const map = currentMap(world);

  for (const eid of enemyQuery(world.ecs)) {
    if (Health.hp[eid] > 0) continue;
    const kind = EnemyC.kind[eid] as EnemyKindIdValue;
    const def = ENEMY_TABLE[kind] as EnemyDef | undefined;
    const ex = Position.x[eid];
    const ey = Position.y[eid];

    if (p.kills === 0) {
      pushEcho(
        world,
        'first_blood',
        'ECHO: Hostile neutralized. Filing local fauna under "aggressively medieval". Salvage and move, Kael.'
      );
    }
    p.kills += 1;

    if (def) {
      grantXp(world, def.xp);
      dropEnemyLoot(world, def, ex, ey);
    }

    pushEvent(world, { kind: 'enemyDied', x: ex, y: ey, enemyKind: kind });

    if (def?.boss) {
      world.bossesKilled[world.mapId] = true;
      world.bossEid = -1;
      pushEvent(world, { kind: 'bossKilled', mapId: world.mapId });
      pushSoundCue(world, 'boss_die', ex, ey);
      pushEcho(
        world,
        'first_boss',
        'ECHO: Apex signature eliminated. This region just became considerably more negotiable. Well fought, Kael.'
      );
      if (def.uniqueDropDefId !== undefined) {
        const unique = rollItem(world, def.uniqueDropDefId, Rarity.LEGENDARY);
        dropGround(world, scatter(world, ex), scatter(world, ey), 0, unique);
      }
    } else {
      pushSoundCue(world, 'enemy_die', ex, ey);
    }

    // Spawner alive-list cleanup.
    const sIdx = EnemyC.spawnerIdx[eid];
    if (sIdx !== 255) {
      const zone = map.spawners[sIdx];
      if (zone) zone.alive = zone.alive.filter((a) => a !== eid);
    }

    removeEntity(world.ecs, eid);
  }

  // Player death → soft respawn timer (world.ts respawns at base).
  if (p.respawnTicks === 0 && Health.hp[p.eid] <= 0) {
    p.deaths += 1;
    p.respawnTicks = secondsToTicks(PLAYER.RESPAWN_S);
    pushEvent(world, { kind: 'playerDied' });
    pushSoundCue(world, 'player_die');
  }
}
