/**
 * Enemy AI (wander/aggro/chase/attack/leash), spawner zones, boss behavior
 * (specials, enrage, once-per-save spawn gating).
 *
 * Owned by the `sim-enemies` agent (phase 1). Contract: docs/CONTRACTS.md §enemies.
 * Uses combat.ts spawnProjectile/damagePlayer for attacks and world.ts
 * moveCircle/circleFree for movement. Pure sim: all randomness via world.rng.
 */

import { addComponent, addEntity, hasComponent, removeEntity } from 'bitecs';
import { SIM, secondsToTicks } from '../config';
import {
  BossTag,
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  dirFromVector,
  enemyQuery,
  projectileQuery,
} from './components';
import { EnemyState, MapId, ProjectileKind, type EnemyKindIdValue } from './ids';
import { damagePlayer, spawnProjectile } from './combat';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { MAP_TABLE } from './defs/map-defs';
import { circleFree, currentMap, distSq, elevAtPos, moveCircle } from './world';
import {
  pushEvent,
  pushSoundCue,
  type EnemyDef,
  type MapData,
  type MapDef,
  type SimWorld,
  type SpawnerZone,
} from './types';

// ── Tuning ──────────────────────────────────────────────────────────────────

/** Max distance of wander targets from the spawn anchor (tiles). */
const WANDER_RADIUS = 3;
/** Wander is a lazy stroll relative to chase speed. */
const WANDER_SPEED_MULT = 0.55;
/** Give up on a wander leg after this long (stuck on geometry). */
const WANDER_TIMEOUT_TICKS = secondsToTicks(6);
/** Squared distance considered "arrived" at a wander target. */
const ARRIVE_SQ = 0.04;
/** Squared distance to the anchor at which a leashing enemy resumes wandering. */
const LEASH_ARRIVE_SQ = 0.36;
/** Leash sprint multiplier (contract: run home at 1.5×, ignore the player). */
const LEASH_SPEED_MULT = 1.5;
/** Hysteresis so enemies don't flicker between ATTACK and CHASE. */
const ATTACK_BREAK_BONUS = 0.25;
/** Ranged fallback when the def is missing optional projectile fields. */
const DEFAULT_PROJECTILE_SPEED = 6;

// Boss specials.
const ENRAGE_HP_FRAC = 0.35;
const ENRAGE_MULT = 1.4; // +40% damage and move speed
const SPECIAL1_COOLDOWN_TICKS = secondsToTicks(6);
const SPECIAL2_COOLDOWN_TICKS = secondsToTicks(9);
const BURST_COUNT = 8;
const BURST_COUNT_ENRAGED = 10;
const BURST_RANGE = 7;
const SLAM_RADIUS = 2.6;
const SLAM_DAMAGE_MULT = 1.8;

// ── Per-tick AI ─────────────────────────────────────────────────────────────

/** Per-tick AI: state machine + attacks for every alive enemy on the map. */
export function enemySystem(world: SimWorld): void {
  const map = currentMap(world);
  const playerEid = world.player.eid;
  const playerDead = world.player.respawnTicks > 0;
  const px = Position.x[playerEid];
  const py = Position.y[playerEid];

  const eids = enemyQuery(world.ecs);
  for (let i = 0; i < eids.length; i++) {
    const eid = eids[i];
    if (Health.hp[eid] <= 0) continue; // dead, awaiting deathSystem reap
    const def = ENEMY_TABLE[EnemyC.kind[eid]] as EnemyDef | undefined;
    if (!def) continue;

    if (HurtFlash.ticks[eid] > 0) HurtFlash.ticks[eid] -= 1;
    if (EnemyC.atkCd[eid] > 0) EnemyC.atkCd[eid] -= 1;

    const x = Position.x[eid];
    const y = Position.y[eid];
    const boss = hasComponent(world.ecs, BossTag, eid);

    // Enrage once below 35% HP (bosses only).
    if (boss && EnemyC.enraged[eid] === 0 && Health.hp[eid] < Health.max[eid] * ENRAGE_HP_FRAC) {
      EnemyC.enraged[eid] = 1;
      pushSoundCue(world, 'boss_roar', x, y);
    }
    const enraged = boss && EnemyC.enraged[eid] === 1;
    const dmgMult = enraged ? ENRAGE_MULT : 1;
    const chaseSpeed = def.moveSpeed * (enraged ? ENRAGE_MULT : 1);

    const dPlayerSq = distSq(x, y, px, py);
    const dAnchorSq = distSq(x, y, EnemyC.anchorX[eid], EnemyC.anchorY[eid]);
    let state: number = EnemyC.state[eid];

    // Break off when the player is dead (no aggro while respawning).
    if (playerDead && (state === EnemyState.CHASE || state === EnemyState.ATTACK)) {
      state = startWander(world, map, eid, def);
    }

    // Leash when dragged too far from the anchor while engaged.
    if (
      (state === EnemyState.CHASE || state === EnemyState.ATTACK) &&
      dAnchorSq > def.leashRadius * def.leashRadius
    ) {
      Health.hp[eid] = Health.max[eid]; // full heal on reset
      EnemyC.stateTicks[eid] = 0;
      state = EnemyState.LEASH;
    }

    // Aggro from idle/wander.
    if (
      !playerDead &&
      (state === EnemyState.IDLE || state === EnemyState.WANDER) &&
      dPlayerSq <= def.aggroRadius * def.aggroRadius
    ) {
      EnemyC.stateTicks[eid] = 0;
      state = EnemyState.CHASE;
    }

    if (state === EnemyState.IDLE) {
      if (EnemyC.stateTicks[eid] > 0) EnemyC.stateTicks[eid] -= 1;
      else state = startWander(world, map, eid, def);
    } else if (state === EnemyState.WANDER) {
      EnemyC.stateTicks[eid] += 1;
      const dWanderSq = distSq(x, y, EnemyC.wanderX[eid], EnemyC.wanderY[eid]);
      if (dWanderSq < ARRIVE_SQ || EnemyC.stateTicks[eid] > WANDER_TIMEOUT_TICKS) {
        state = startIdle(world, eid);
      } else {
        moveToward(map, eid, EnemyC.wanderX[eid], EnemyC.wanderY[eid], def.moveSpeed * WANDER_SPEED_MULT, def.radius);
      }
    } else if (state === EnemyState.LEASH) {
      if (dAnchorSq < LEASH_ARRIVE_SQ) {
        state = startWander(world, map, eid, def);
      } else {
        moveToward(map, eid, EnemyC.anchorX[eid], EnemyC.anchorY[eid], def.moveSpeed * LEASH_SPEED_MULT, def.radius);
      }
    }

    if (state === EnemyState.CHASE) {
      if (dPlayerSq <= def.attackRange * def.attackRange) {
        EnemyC.stateTicks[eid] = 0;
        state = EnemyState.ATTACK; // falls through to attack handling below
      } else {
        moveToward(map, eid, px, py, chaseSpeed, def.radius);
      }
    }

    if (state === EnemyState.ATTACK) {
      const breakRange = def.attackRange + ATTACK_BREAK_BONUS;
      if (dPlayerSq > breakRange * breakRange) {
        EnemyC.stateTicks[eid] = 0;
        state = EnemyState.CHASE;
      } else {
        const d = Math.sqrt(dPlayerSq) || 0.0001;
        const ndx = (px - x) / d;
        const ndy = (py - y) / d;
        Facing.dir[eid] = dirFromVector(ndx, ndy);
        if (EnemyC.atkCd[eid] === 0) {
          if (def.attackKind === 'melee') {
            damagePlayer(world, def.damage * dmgMult, x, y);
          } else {
            spawnProjectile(world, x, y, ndx, ndy, {
              speed: def.projectileSpeed ?? DEFAULT_PROJECTILE_SPEED,
              damage: def.damage * dmgMult,
              range: def.attackRange + 2,
              source: 1,
              kind: def.projectileKind ?? ProjectileKind.ROCK,
            });
          }
          EnemyC.atkCd[eid] = def.attackCooldownTicks;
        }
      }
    }

    // Boss specials only tick while actively engaged with a living player.
    if (boss && !playerDead && (state === EnemyState.CHASE || state === EnemyState.ATTACK)) {
      bossSpecials(world, eid, def, x, y, dPlayerSq, enraged, dmgMult);
    }

    EnemyC.state[eid] = state;
  }
}

function bossSpecials(
  world: SimWorld,
  eid: number,
  def: EnemyDef,
  x: number,
  y: number,
  dPlayerSq: number,
  enraged: boolean,
  dmgMult: number
): void {
  // Special 1: radial projectile burst every ~6 s.
  if (EnemyC.special1Cd[eid] > 0) {
    EnemyC.special1Cd[eid] -= 1;
  } else {
    const count = enraged ? BURST_COUNT_ENRAGED : BURST_COUNT;
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * Math.PI * 2;
      spawnProjectile(world, x, y, Math.cos(angle), Math.sin(angle), {
        speed: def.projectileSpeed ?? DEFAULT_PROJECTILE_SPEED,
        damage: def.damage * dmgMult,
        range: BURST_RANGE,
        source: 1,
        kind: def.projectileKind ?? ProjectileKind.ROCK,
      });
    }
    EnemyC.special1Cd[eid] = SPECIAL1_COOLDOWN_TICKS;
  }

  // Special 2: heavy slam every ~9 s — hits the player if within SLAM_RADIUS.
  if (EnemyC.special2Cd[eid] > 0) {
    EnemyC.special2Cd[eid] -= 1;
  } else {
    if (dPlayerSq <= SLAM_RADIUS * SLAM_RADIUS) {
      damagePlayer(world, def.damage * SLAM_DAMAGE_MULT * dmgMult, x, y);
    }
    EnemyC.special2Cd[eid] = SPECIAL2_COOLDOWN_TICKS;
  }
}

// ── Movement / state helpers ────────────────────────────────────────────────

function moveToward(
  map: MapData,
  eid: number,
  tx: number,
  ty: number,
  speedTilesPerSec: number,
  radius: number
): void {
  const x = Position.x[eid];
  const y = Position.y[eid];
  const odx = tx - x;
  const ody = ty - y;
  const d = Math.hypot(odx, ody);
  if (d < 0.0001) return;
  const ndx = odx / d;
  const ndy = ody / d;
  const step = Math.min(speedTilesPerSec / SIM.TICK_HZ, d);

  // Wall-steering: while detouring, swing the heading toward the chosen
  // perpendicular so enemies slide around cliffs/water instead of grinding
  // into them face-first.
  let dx = ndx;
  let dy = ndy;
  if (EnemyC.detourTicks[eid] > 0) {
    EnemyC.detourTicks[eid] -= 1;
    const s = EnemyC.detourSign[eid] >= 0 ? 1 : -1;
    const mix = 0.8;
    dx = ndx * (1 - mix) + -ndy * s * mix;
    dy = ndy * (1 - mix) + ndx * s * mix;
    const n = Math.hypot(dx, dy) || 1;
    dx /= n;
    dy /= n;
  }

  const moved = moveCircle(map, x, y, dx * step, dy * step, radius);
  Position.x[eid] = moved.x;
  Position.y[eid] = moved.y;
  Facing.dir[eid] = dirFromVector(odx, ody);

  // Barely moved → blocked. Pick the detour side whose flank is open ~1.2
  // tiles out (deterministic tie-break — no rng available here, none needed).
  const progress = Math.hypot(moved.x - x, moved.y - y);
  if (progress < step * 0.35 && EnemyC.detourTicks[eid] === 0) {
    const refE = elevAtPos(map, x, y);
    const leftFree = circleFree(map, x - ndy * 1.2, y + ndx * 1.2, radius, refE);
    const rightFree = circleFree(map, x + ndy * 1.2, y - ndx * 1.2, radius, refE);
    let sign: number;
    if (leftFree !== rightFree) sign = leftFree ? 1 : -1;
    else sign = (eid + Math.floor(x * 3) + Math.floor(y * 3)) % 2 === 0 ? 1 : -1;
    EnemyC.detourSign[eid] = sign;
    EnemyC.detourTicks[eid] = 12;
  }
}

/** Pick a fresh rng wander target near the anchor; returns the WANDER state. */
function startWander(world: SimWorld, map: MapData, eid: number, def: EnemyDef): number {
  const ax = EnemyC.anchorX[eid];
  const ay = EnemyC.anchorY[eid];
  let wx = ax;
  let wy = ay;
  for (let attempt = 0; attempt < 8; attempt++) {
    const angle = world.rng.next() * Math.PI * 2;
    const r = 0.5 + world.rng.next() * (WANDER_RADIUS - 0.5);
    const cx = Math.max(def.radius, Math.min(map.width - def.radius, ax + Math.cos(angle) * r));
    const cy = Math.max(def.radius, Math.min(map.height - def.radius, ay + Math.sin(angle) * r));
    if (circleFree(map, cx, cy, def.radius, elevAtPos(map, ax, ay))) {
      wx = cx;
      wy = cy;
      break;
    }
  }
  EnemyC.wanderX[eid] = wx;
  EnemyC.wanderY[eid] = wy;
  EnemyC.stateTicks[eid] = 0;
  return EnemyState.WANDER;
}

/** Pause 1–3 s (rng); returns the IDLE state (~50% of ambient time is idle). */
function startIdle(world: SimWorld, eid: number): number {
  EnemyC.stateTicks[eid] = secondsToTicks(1) + world.rng.int(secondsToTicks(2));
  return EnemyState.IDLE;
}

// ── Spawners ────────────────────────────────────────────────────────────────

/**
 * Keep spawner zones topped up; spawn the map boss at bossArena when the map
 * has one, it hasn't been killed this save, and none is alive (world.bossEid).
 */
export function spawnerSystem(world: SimWorld): void {
  if (world.mapId === MapId.BASE) return; // the Crash Site is safe
  const map = currentMap(world);

  for (let i = 0; i < map.spawners.length; i++) {
    const zone = map.spawners[i];
    // Prune dead / despawned eids.
    if (zone.alive.length > 0) {
      zone.alive = zone.alive.filter(
        (eid) => Health.hp[eid] > 0 && hasComponent(world.ecs, EnemyC, eid)
      );
    }
    if (zone.alive.length >= zone.maxAlive) continue; // full: cooldown frozen
    if (zone.cooldown > 0) {
      zone.cooldown -= 1;
      continue;
    }
    const spot = pickSpawnPoint(world, map, zone);
    if (spot) zone.alive.push(spawnEnemy(world, zone.enemyKind, spot.x, spot.y, i));
    zone.cooldown = zone.respawnTicks;
  }

  // Boss spawn (once per save, one alive at a time).
  const mapDef = MAP_TABLE[world.mapId] as MapDef | undefined;
  const bossKind = mapDef?.boss;
  if (
    bossKind !== undefined &&
    map.bossArena !== undefined &&
    !world.bossesKilled[world.mapId] &&
    world.bossEid === -1 &&
    (ENEMY_TABLE[bossKind] as EnemyDef | undefined) !== undefined
  ) {
    const eid = spawnEnemy(world, bossKind, map.bossArena.x, map.bossArena.y, 255);
    world.bossEid = eid;
    pushEvent(world, { kind: 'bossSpawned', enemyKind: bossKind, eid });
    pushSoundCue(world, 'boss_roar', map.bossArena.x, map.bossArena.y);
  }
}

function pickSpawnPoint(
  world: SimWorld,
  map: MapData,
  zone: SpawnerZone
): { x: number; y: number } | null {
  const def = ENEMY_TABLE[zone.enemyKind] as EnemyDef | undefined;
  const radius = def?.radius ?? 0.4;
  for (let attempt = 0; attempt < 10; attempt++) {
    const angle = world.rng.next() * Math.PI * 2;
    const r = world.rng.next() * zone.radius;
    const x = Math.max(radius, Math.min(map.width - radius, zone.x + Math.cos(angle) * r));
    const y = Math.max(radius, Math.min(map.height - radius, zone.y + Math.sin(angle) * r));
    if (circleFree(map, x, y, radius, elevAtPos(map, zone.x, zone.y))) return { x, y };
  }
  return null;
}

// ── Spawn / despawn ─────────────────────────────────────────────────────────

/** Spawn one enemy. spawnerIdx 255 = unmanaged (boss/scripted). Returns eid. */
export function spawnEnemy(
  world: SimWorld,
  kind: EnemyKindIdValue,
  x: number,
  y: number,
  spawnerIdx = 255
): number {
  const def = ENEMY_TABLE[kind] as EnemyDef | undefined;
  const ecs = world.ecs;
  const eid = addEntity(ecs);
  addComponent(ecs, Position, eid);
  addComponent(ecs, PrevPosition, eid);
  addComponent(ecs, Facing, eid);
  addComponent(ecs, Health, eid);
  addComponent(ecs, EnemyC, eid);
  addComponent(ecs, HurtFlash, eid);

  const maxHp = def?.maxHp ?? 30;
  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
  Facing.dir[eid] = 2; // south
  Health.hp[eid] = maxHp;
  Health.max[eid] = maxHp;
  HurtFlash.ticks[eid] = 0;

  EnemyC.kind[eid] = kind;
  EnemyC.state[eid] = EnemyState.WANDER;
  EnemyC.stateTicks[eid] = 0;
  EnemyC.anchorX[eid] = x;
  EnemyC.anchorY[eid] = y;
  // Wander target = spawn point: first tick "arrives" and rolls an idle pause.
  EnemyC.wanderX[eid] = x;
  EnemyC.wanderY[eid] = y;
  EnemyC.atkCd[eid] = 0;
  EnemyC.special1Cd[eid] = SPECIAL1_COOLDOWN_TICKS;
  EnemyC.special2Cd[eid] = SPECIAL2_COOLDOWN_TICKS;
  EnemyC.enraged[eid] = 0;
  EnemyC.spawnerIdx[eid] = spawnerIdx;
  EnemyC.detourSign[eid] = 0;
  EnemyC.detourTicks[eid] = 0;

  if (def?.boss) addComponent(ecs, BossTag, eid);
  return eid;
}

/** Remove ALL enemies + projectiles (map switch). Resets spawner alive lists. */
export function despawnMapEntities(world: SimWorld): void {
  const ecs = world.ecs;
  for (const eid of [...enemyQuery(ecs)]) removeEntity(ecs, eid);
  for (const eid of [...projectileQuery(ecs)]) removeEntity(ecs, eid);
  // world.mapId still points at the map being left.
  const map = currentMap(world);
  for (const zone of map.spawners) zone.alive.length = 0;
}
