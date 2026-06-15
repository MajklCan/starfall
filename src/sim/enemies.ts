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
  StatusEffect,
  dirFromVector,
  enemyQuery,
  projectileQuery,
} from './components';
import {
  BossPattern,
  EnemyState,
  MapId,
  ProjectileKind,
  type BossPatternValue,
  type EnemyKindIdValue,
} from './ids';
import {
  applyBurn,
  applyCurse,
  applySlow,
  damagePlayer,
  healEnemy,
  spawnProjectile,
  type SpawnProjectileOpts,
} from './combat';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { MAP_TABLE } from './defs/map-defs';
import { circleFree, currentMap, distSq, elevAtPos, moveCircle } from './world';
import { lineOfWalk, pathHeading } from './pathfind';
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
/**
 * Beyond this distance (squared) a behavior enemy that has NO straight walkable
 * line to the player will path around the barrier instead of running its
 * close-range archetype — orbit/kite/dash standoff points sit near the player
 * and can't be reached from across a river/cliff, so the enemy would otherwise
 * mill against the edge. Inside it, it's close enough to maneuver regardless.
 */
const BEHAVIOR_ROUTE_RANGE_SQ = 2 * 2;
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
// Pattern shaping (special1). RADIAL is the legacy even ring.
const SPIRAL_ARMS = 3;
const SPIRAL_ADVANCE = 0.55; // radians the spiral rotates per cast
const VOLLEY_COUNT = 5;
const VOLLEY_SPREAD = 0.5; // radians — a tight aimed cluster
const ARC_COUNT = 7;
const ARC_SPREAD = Math.PI / 2; // 90° fan centered on the player
/** Summoned adds appear on a ring this far from the boss. */
const SUMMON_RING = 1.8;
/** When a boss is at its add cap, retry the summon after this short delay. */
const SUMMON_RETRY_TICKS = secondsToTicks(2);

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
    // The Mire Warden is a melee soldier-boss: it owns `enraged` as its SHIELD-
    // BRACE flag (so the combat.ts front-guard path reads it) and runs its own
    // routine, opting out of the generic boss enrage latch + caster specials
    // below — it enrages in-tick instead (see tickSoldierBoss).
    const soldier = boss && !!def.soldier;
    // Korrgax is a mobile bruiser-boss: it carries a `lunge` but no caster kit,
    // so it runs the relentless lunge archetype (tickLunge) — long leaping
    // pounces + a run-down chase — instead of summon/projectile specials. It
    // keeps the STANDARD enrage (no guard means `enraged` is free to mean enrage).
    const lungeBoss = boss && !soldier && !!def.lunge;

    // Enrage once below 35% HP (the soldier self-manages; everyone else here).
    if (boss && !soldier && EnemyC.enraged[eid] === 0 && Health.hp[eid] < Health.max[eid] * ENRAGE_HP_FRAC) {
      EnemyC.enraged[eid] = 1;
      pushSoundCue(world, 'boss_roar', x, y);
    }
    const enraged = boss && !soldier && EnemyC.enraged[eid] === 1;
    const dmgMult = enraged ? ENRAGE_MULT : 1;
    // Chill from the player's frost weapons slows enemy locomotion too.
    const slowMul = StatusEffect.slowTicks[eid] > 0 ? StatusEffect.slowMul[eid] : 1;
    const chaseSpeed = def.moveSpeed * (enraged ? ENRAGE_MULT : 1) * slowMul;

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
        moveToward(map, eid, EnemyC.wanderX[eid], EnemyC.wanderY[eid], def.moveSpeed * WANDER_SPEED_MULT * slowMul, moveRadius(def));
      }
    } else if (state === EnemyState.LEASH) {
      if (dAnchorSq < LEASH_ARRIVE_SQ) {
        state = startWander(world, map, eid, def);
      } else {
        moveToward(map, eid, EnemyC.anchorX[eid], EnemyC.anchorY[eid], def.moveSpeed * LEASH_SPEED_MULT, moveRadius(def), true);
      }
    }

    const engaged = state === EnemyState.CHASE || state === EnemyState.ATTACK;
    // FRONT_GUARD with `always` (Magma Golem): braces whenever engaged. Other
    // guards manage their brace flag inside their lunge/phase tick.
    if (!boss && def.guard?.always) EnemyC.enraged[eid] = engaged ? 1 : 0;

    if (engaged && soldier) {
      // A man-at-arms boss: shield + sword + telegraphed charge + a lone arrow.
      // Owns its movement, attack and brace flag; no caster specials run for it.
      state = tickSoldierBoss(world, map, eid, def, x, y, px, py, dPlayerSq, slowMul);
    } else if (engaged && lungeBoss) {
      // A mobile bruiser boss (Korrgax): the proven relentless-lunge archetype,
      // boss-scaled — outpaces the player and leaps the gap in long pounces.
      state = tickLunge(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
    } else if (engaged && !boss && hasBehavior(def)) {
      if (dPlayerSq > BEHAVIOR_ROUTE_RANGE_SQ && !lineOfWalk(map, x, y, px, py, moveRadius(def))) {
        // A river/cliff is between us and the player: navigate AROUND it first.
        // The archetype (orbit/kite/dash) takes over once the player is in a
        // straight walkable line — otherwise it just grinds against the edge.
        moveToward(map, eid, px, py, chaseSpeed, moveRadius(def), true);
        state = EnemyState.CHASE;
      } else {
        // A behavior archetype fully owns this tick's movement + attack.
        state = tickBehavior(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
      }
    } else {
      if (state === EnemyState.CHASE) {
        if (dPlayerSq <= def.attackRange * def.attackRange) {
          EnemyC.stateTicks[eid] = 0;
          state = EnemyState.ATTACK; // falls through to attack handling below
        } else {
          moveToward(map, eid, px, py, chaseSpeed, moveRadius(def), true);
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
              applyEnemyOnHit(world, def); // chill/burn on a connecting melee
            } else {
              spawnProjectile(world, x, y, ndx, ndy, attackOpts(def, dmgMult, def.attackRange + 2));
            }
            EnemyC.atkCd[eid] = def.attackCooldownTicks;
          }
        }
      }
    }

    // Boss specials, while engaged with a living player. Casters get the full
    // kit (bursts + slam + summon); the soldier-boss has none; the bruiser-boss
    // is melee-only BUT still calls its troop, so it runs the summon ALONE.
    if (!playerDead && (state === EnemyState.CHASE || state === EnemyState.ATTACK)) {
      if (boss && !soldier && !lungeBoss) {
        bossSpecials(world, eid, def, x, y, px, py, dPlayerSq, enraged, dmgMult);
      } else if (lungeBoss && def.summon) {
        bossSummon(world, eid, def, x, y);
      }
    }

    EnemyC.state[eid] = state;
  }
}

/**
 * Build the spawn opts for an enemy projectile, attaching the def's on-hit
 * chill/burn ONLY when present — so vanilla ranged enemies still produce the
 * exact 5-key opts the contract pins.
 */
function attackOpts(def: EnemyDef, dmgMult: number, range: number): SpawnProjectileOpts {
  const opts: SpawnProjectileOpts = {
    speed: def.projectileSpeed ?? DEFAULT_PROJECTILE_SPEED,
    damage: def.damage * dmgMult,
    range,
    source: 1,
    kind: def.projectileKind ?? ProjectileKind.ROCK,
  };
  if (def.onHitSlow) {
    opts.slowMul = def.onHitSlow.mul;
    opts.slowTicks = secondsToTicks(def.onHitSlow.durationS);
  }
  if (def.onHitBurn) {
    opts.burnDps = def.onHitBurn.dps;
    opts.burnTicks = secondsToTicks(def.onHitBurn.durationS);
  }
  if (def.curse) {
    opts.curseMul = def.curse.outMul;
    opts.curseTicks = secondsToTicks(def.curse.durationS);
  }
  return opts;
}

/** Apply a melee enemy's on-hit chill/burn/curse to the player. */
function applyEnemyOnHit(world: SimWorld, def: EnemyDef): void {
  const pe = world.player.eid;
  if (def.onHitSlow) applySlow(world, pe, def.onHitSlow.mul, secondsToTicks(def.onHitSlow.durationS));
  if (def.onHitBurn) applyBurn(world, pe, def.onHitBurn.dps, secondsToTicks(def.onHitBurn.durationS));
  if (def.curse) applyCurse(world, def.curse.outMul, secondsToTicks(def.curse.durationS));
}

function bossSpecials(
  world: SimWorld,
  eid: number,
  def: EnemyDef,
  x: number,
  y: number,
  px: number,
  py: number,
  dPlayerSq: number,
  enraged: boolean,
  dmgMult: number
): void {
  // Special 1: ranged pattern, cycling through def.patterns (default RADIAL).
  if (EnemyC.special1Cd[eid] > 0) {
    EnemyC.special1Cd[eid] -= 1;
  } else {
    const patterns = def.patterns ?? [BossPattern.RADIAL];
    const pattern = patterns[EnemyC.patternIdx[eid] % patterns.length];
    // ui8 wraps cleanly at 256 (even); a wider modulus could desync even-length
    // pattern lists at the wrap, firing one shape twice in a row.
    EnemyC.patternIdx[eid] = (EnemyC.patternIdx[eid] + 1) & 0xff;
    firePattern(world, eid, def, x, y, px, py, pattern, enraged, dmgMult);
    EnemyC.special1Cd[eid] = SPECIAL1_COOLDOWN_TICKS;
  }

  // Special 2: heavy slam every ~9 s — hits the player if within SLAM_RADIUS.
  if (EnemyC.special2Cd[eid] > 0) {
    EnemyC.special2Cd[eid] -= 1;
  } else {
    if (dPlayerSq <= SLAM_RADIUS * SLAM_RADIUS) {
      damagePlayer(world, def.damage * SLAM_DAMAGE_MULT * dmgMult, x, y);
      applyEnemyOnHit(world, def); // a connecting slam also chills/burns
    }
    EnemyC.special2Cd[eid] = SPECIAL2_COOLDOWN_TICKS;
  }

  // Special 3: summon helper units (only summoner bosses; others skip entirely).
  if (def.summon) bossSummon(world, eid, def, x, y);
}

/**
 * Fire one ranged pattern of boss projectiles. Every boss projectile inherits
 * the boss's on-hit chill/burn via attackOpts, so "all boss projectiles slow"
 * is data-driven. RADIAL keeps the exact legacy 8/10 count.
 */
function firePattern(
  world: SimWorld,
  eid: number,
  def: EnemyDef,
  x: number,
  y: number,
  px: number,
  py: number,
  pattern: BossPatternValue,
  enraged: boolean,
  dmgMult: number
): void {
  const opts = attackOpts(def, dmgMult, BURST_RANGE);
  const fire = (angle: number): void => {
    spawnProjectile(world, x, y, Math.cos(angle), Math.sin(angle), opts);
  };

  if (pattern === BossPattern.SPIRAL) {
    EnemyC.patternPhase[eid] += SPIRAL_ADVANCE;
    const arms = enraged ? SPIRAL_ARMS + 1 : SPIRAL_ARMS;
    for (let k = 0; k < arms; k++) fire(EnemyC.patternPhase[eid] + (k / arms) * Math.PI * 2);
  } else if (pattern === BossPattern.AIMED_VOLLEY) {
    const base = Math.atan2(py - y, px - x);
    const n = enraged ? VOLLEY_COUNT + 2 : VOLLEY_COUNT;
    for (let i = 0; i < n; i++) fire(base + (i / (n - 1) - 0.5) * VOLLEY_SPREAD);
  } else if (pattern === BossPattern.ARC_SPREAD) {
    const base = Math.atan2(py - y, px - x);
    const n = enraged ? ARC_COUNT + 2 : ARC_COUNT;
    for (let i = 0; i < n; i++) fire(base + (i / (n - 1) - 0.5) * ARC_SPREAD);
  } else {
    // RADIAL — even ring (legacy default).
    const count = enraged ? BURST_COUNT_ENRAGED : BURST_COUNT;
    for (let k = 0; k < count; k++) fire((k / count) * Math.PI * 2);
  }
}

/** Periodically summon helper units around a summoner boss, capped at its max. */
function bossSummon(world: SimWorld, eid: number, def: EnemyDef, x: number, y: number): void {
  const cfg = def.summon!;
  if (EnemyC.special3Cd[eid] > 0) {
    EnemyC.special3Cd[eid] -= 1;
    return;
  }
  // Count the boss's living adds (unmanaged, non-boss enemies).
  let adds = 0;
  for (const e of enemyQuery(world.ecs)) {
    if (e === eid || Health.hp[e] <= 0) continue;
    if (EnemyC.spawnerIdx[e] === 255 && !hasComponent(world.ecs, BossTag, e)) adds++;
  }
  const room = cfg.max - adds;
  if (room <= 0) {
    EnemyC.special3Cd[eid] = SUMMON_RETRY_TICKS; // at cap — try again soon
    return;
  }
  const map = currentMap(world);
  const refE = elevAtPos(map, x, y);
  const n = Math.min(cfg.count, room);
  let summoned = 0;
  for (let i = 0; i < n; i++) {
    const kind = cfg.kinds[i % cfg.kinds.length];
    const r = ENEMY_TABLE[kind]?.radius ?? 0.4;
    const baseAngle = EnemyC.patternPhase[eid] + (i / n) * Math.PI * 2;
    // Try angles around the ring; only spawn on a free, walkable tile so adds
    // never appear stuck inside lava/water/cliffs (mirrors pickSpawnPoint).
    for (let attempt = 0; attempt < 6; attempt++) {
      const a = baseAngle + attempt * (Math.PI / 3);
      const sx = Math.max(r, Math.min(map.width - r, x + Math.cos(a) * SUMMON_RING));
      const sy = Math.max(r, Math.min(map.height - r, y + Math.sin(a) * SUMMON_RING));
      if (!circleFree(map, sx, sy, r, refE)) continue;
      const add = spawnEnemy(world, kind, sx, sy, 255);
      EnemyC.state[add] = EnemyState.CHASE; // adds rush the player at once
      pushEvent(world, { kind: 'summon', x: sx, y: sy, enemyKind: kind });
      summoned++;
      break;
    }
  }
  if (summoned > 0) pushSoundCue(world, 'boss_summon', x, y);
  // Boxed in (no free tile) → retry soon rather than burning the full cooldown.
  EnemyC.special3Cd[eid] = summoned > 0 ? secondsToTicks(cfg.cooldownS) : SUMMON_RETRY_TICKS;
}

// ── Non-boss behavior archetypes ────────────────────────────────────────────
// Each tick OWNS movement + attack for an engaged (CHASE/ATTACK) enemy and
// returns its next state. They reuse moveToward / spawnProjectile / damagePlayer
// and the boss-only timers (special1Cd/special2Cd/patternPhase, free for
// non-bosses) + wanderX/Y as a locked dash target. The generic chase/attack in
// enemySystem still handles any enemy without a behavior block.

const ORBIT_SPEED_MULT = 0.75;
const ORBIT_TANGENT = 1.2; // sideways push that turns "hold distance" into a circle

/** True if this def drives a custom locomotion archetype. */
function hasBehavior(def: EnemyDef): boolean {
  return !!(def.lunge || def.kite || def.burrow || def.phaseSwitch);
}

/** Living OTHER enemies within `radius` of (x, y) — pack gating. */
function countAlliesNear(world: SimWorld, self: number, x: number, y: number, radius: number): number {
  const r2 = radius * radius;
  let n = 0;
  for (const e of enemyQuery(world.ecs)) {
    if (e === self || Health.hp[e] <= 0) continue;
    if (distSq(x, y, Position.x[e], Position.y[e]) <= r2) n++;
  }
  return n;
}

/** Enemy melee strike on the player + on-hit chill/burn/curse. */
function enemyMelee(world: SimWorld, def: EnemyDef, x: number, y: number, dmgMult: number): void {
  damagePlayer(world, def.damage * dmgMult, x, y);
  applyEnemyOnHit(world, def);
}

function tickBehavior(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  if (def.phaseSwitch) return tickPhaseSwitch(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
  if (def.burrow) return tickBurrow(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
  if (def.heal) return tickSupportChannel(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
  if (def.lunge) return tickLunge(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
  if (def.kite) return tickKite(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
  return EnemyState.CHASE;
}

/** Fallback kite params: a def that routes here without its own `kite` (e.g. a
 *  phaseSwitch enemy whose ranged phase calls tickKite) degrades to a sane
 *  kiter instead of crashing the whole sim on `undefined.fleeInside`. */
const DEFAULT_KITE = { keepDist: 4, fleeInside: 2.5, fleeMul: 1 } as const;

/** KITER: hold range, backpedal when crowded, fire on cooldown. */
function tickKite(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  const k = def.kite ?? DEFAULT_KITE;
  const d = Math.sqrt(dPlayerSq) || 0.0001;
  const ndx = (px - x) / d;
  const ndy = (py - y) / d;
  const speed = def.moveSpeed * slowMul;
  // A small perpendicular wobble so it doesn't backpedal in a dead-straight line.
  EnemyC.patternPhase[eid] += 0.3;
  const j = Math.sin(EnemyC.patternPhase[eid]) * 0.45;
  if (d < k.fleeInside) {
    moveToward(map, eid, x - ndx + -ndy * j, y - ndy + ndx * j, speed * (k.fleeMul ?? 1), moveRadius(def));
  } else if (d > k.keepDist) {
    moveToward(map, eid, px, py, speed, moveRadius(def), true);
  }
  // Always face the player and fire when in range + ready (overrides move facing).
  Facing.dir[eid] = dirFromVector(ndx, ndy);
  if (d <= def.attackRange && EnemyC.atkCd[eid] === 0) {
    spawnProjectile(world, x, y, ndx, ndy, attackOpts(def, dmgMult, def.attackRange + 2));
    EnemyC.atkCd[eid] = def.attackCooldownTicks;
  }
  return EnemyState.ATTACK;
}

/** PACK_LUNGE / WINDUP_STRIKE: orbit, then commit a telegraphed dash. */
function tickLunge(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  const L = def.lunge!;
  const total = L.windupTicks + L.dashTicks + L.recoverTicks;
  const manageBrace = !!def.guard && !def.phaseSwitch; // phaseSwitch owns its brace flag
  const d = Math.sqrt(dPlayerSq) || 0.0001;
  const ndx = (px - x) / d;
  const ndy = (py - y) / d;

  if (EnemyC.special1Cd[eid] > 0) {
    const phase = EnemyC.special1Cd[eid];
    EnemyC.special1Cd[eid] -= 1;
    if (manageBrace) EnemyC.enraged[eid] = 0; // unguarded throughout the commit
    if (phase > L.dashTicks + L.recoverTicks) {
      // WINDUP — frozen tell, face the locked point.
      Facing.dir[eid] = dirFromVector(EnemyC.wanderX[eid] - x, EnemyC.wanderY[eid] - y);
    } else if (phase > L.recoverTicks) {
      // DASH — fast toward the locked point; bite on contact (once).
      moveToward(map, eid, EnemyC.wanderX[eid], EnemyC.wanderY[eid], L.dashSpeed, moveRadius(def));
      const hitR = def.attackRange + 0.25;
      const fresh = distSq(Position.x[eid], Position.y[eid], px, py);
      if (fresh <= hitR * hitR && EnemyC.atkCd[eid] === 0) {
        enemyMelee(world, def, Position.x[eid], Position.y[eid], dmgMult);
        EnemyC.atkCd[eid] = def.attackCooldownTicks;
      }
    } // else RECOVER — stand, vulnerable.
    return EnemyState.ATTACK;
  }

  // Opportunistic bite: any time it's genuinely in reach and off cooldown it
  // snaps — so a wolf at your heels keeps drawing blood between pounces.
  if (d <= def.attackRange && EnemyC.atkCd[eid] === 0) {
    Facing.dir[eid] = dirFromVector(ndx, ndy);
    enemyMelee(world, def, x, y, dmgMult);
    EnemyC.atkCd[eid] = def.attackCooldownTicks;
  }

  if (EnemyC.special2Cd[eid] > 0) EnemyC.special2Cd[eid] -= 1; // lunge re-arm
  const reach = (L.dashRange ?? (L.dashSpeed * L.dashTicks) / SIM.TICK_HZ) + 0.6;

  // RELENTLESS (wolves): pounce to open / re-close the gap, then run the player
  // down and bite like a normal melee chaser — NO standoff orbit (that circling
  // is what snagged on terrain). The chase is pathfound (never sticks) and runs
  // at full moveSpeed, so a fast wolf outruns the player instead of milling.
  if (L.relentless) {
    if (EnemyC.special2Cd[eid] === 0 && d > def.attackRange * 1.5 && d <= reach) {
      EnemyC.wanderX[eid] = px; // lock the pounce target
      EnemyC.wanderY[eid] = py;
      EnemyC.special1Cd[eid] = total;
      EnemyC.special2Cd[eid] = secondsToTicks(L.cooldownS);
      Facing.dir[eid] = dirFromVector(ndx, ndy);
      pushEvent(world, { kind: 'telegraph', x, y, dirX: ndx, dirY: ndy, variant: 'lunge', ticks: L.windupTicks });
      pushSoundCue(world, 'enemy_lunge', x, y);
      return EnemyState.ATTACK;
    }
    if (d > def.attackRange) moveToward(map, eid, px, py, def.moveSpeed * slowMul, moveRadius(def), true);
    else Facing.dir[eid] = dirFromVector(ndx, ndy);
    return EnemyState.ATTACK;
  }

  // Idle between lunges: brace (if a guard) + orbit; commit when armed.
  if (manageBrace) EnemyC.enraged[eid] = 1;
  const alliesOk = !L.requireAllies || countAlliesNear(world, eid, x, y, L.packRadius ?? 4) >= 1;
  if (EnemyC.special2Cd[eid] === 0 && d <= reach && alliesOk) {
    EnemyC.wanderX[eid] = px; // lock the dash target
    EnemyC.wanderY[eid] = py;
    EnemyC.special1Cd[eid] = total;
    EnemyC.special2Cd[eid] = secondsToTicks(L.cooldownS);
    if (manageBrace) EnemyC.enraged[eid] = 0;
    Facing.dir[eid] = dirFromVector(ndx, ndy);
    pushEvent(world, { kind: 'telegraph', x, y, dirX: ndx, dirY: ndy, variant: L.melee ? 'charge' : 'lunge', ticks: L.windupTicks });
    pushSoundCue(world, L.melee ? 'spear_thrust' : 'enemy_lunge', x, y);
    return EnemyState.ATTACK;
  }

  // Orbit the player at the standoff band (CW/CCW from eid parity).
  const sign = (eid & 1) === 0 ? 1 : -1;
  const rx = (x - px) / d;
  const ry = (y - py) / d;
  const tx = px + rx * L.standoff + -ry * sign * ORBIT_TANGENT;
  const ty = py + ry * L.standoff + rx * sign * ORBIT_TANGENT;
  moveToward(map, eid, tx, ty, def.moveSpeed * ORBIT_SPEED_MULT * slowMul, moveRadius(def));
  Facing.dir[eid] = dirFromVector(ndx, ndy);
  return EnemyState.ATTACK;
}

/**
 * SOLDIER_BOSS (Mire Warden): a man-at-arms, not a sorcerer. Sword-fights behind
 * a raised shield (brace flag in `enraged`, read by combat.ts front-guard),
 * commits a telegraphed shoulder-CHARGE that drops the shield (open the whole
 * windup→dash→recover, exactly like the Bandit Spearman's thrust), and looses a
 * single aimed arrow on its own cadence at mid range. Enrages in-tick under 35%
 * HP (no `enraged` latch — that field is the shield). Timer roles for this boss:
 *   special1Cd = active charge phase   special2Cd = charge re-arm
 *   special3Cd = arrow re-arm          wanderX/Y  = locked charge target
 *   patternIdx = enrage-roar latch (0→1, fires the roar once)
 */
function tickSoldierBoss(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, slowMul: number
): number {
  const L = def.lunge!;     // the charge (melee lunge config)
  const S = def.soldier!;   // arrow cadence
  const total = L.windupTicks + L.dashTicks + L.recoverTicks;
  const d = Math.sqrt(dPlayerSq) || 0.0001;
  const ndx = (px - x) / d;
  const ndy = (py - y) / d;

  // In-tick enrage (the `enraged` field is busy being the shield): one roar.
  const lowHp = Health.hp[eid] < Health.max[eid] * ENRAGE_HP_FRAC;
  if (lowHp && EnemyC.patternIdx[eid] === 0) {
    EnemyC.patternIdx[eid] = 1;
    pushSoundCue(world, 'boss_roar', x, y);
  }
  const dmgMult = lowHp ? ENRAGE_MULT : 1;
  const spdMult = (lowHp ? ENRAGE_MULT : 1) * slowMul;

  if (EnemyC.special3Cd[eid] > 0) EnemyC.special3Cd[eid] -= 1; // arrow re-arm
  if (EnemyC.special2Cd[eid] > 0) EnemyC.special2Cd[eid] -= 1; // charge re-arm

  // ── Mid-charge: shield DOWN the whole commit → fully exposed (punish him) ──
  if (EnemyC.special1Cd[eid] > 0) {
    const phase = EnemyC.special1Cd[eid];
    EnemyC.special1Cd[eid] -= 1;
    EnemyC.enraged[eid] = 0; // shield dropped throughout windup/dash/recover
    if (phase > L.dashTicks + L.recoverTicks) {
      // WINDUP — planted, telegraphing toward the locked point.
      Facing.dir[eid] = dirFromVector(EnemyC.wanderX[eid] - x, EnemyC.wanderY[eid] - y);
    } else if (phase > L.recoverTicks) {
      // DASH — drive at the locked point; a heavy sword hit on contact (once).
      moveToward(map, eid, EnemyC.wanderX[eid], EnemyC.wanderY[eid], L.dashSpeed, moveRadius(def));
      const hitR = def.attackRange + 0.3;
      if (distSq(Position.x[eid], Position.y[eid], px, py) <= hitR * hitR && EnemyC.atkCd[eid] === 0) {
        enemyMelee(world, def, Position.x[eid], Position.y[eid], dmgMult * 1.5); // charge bites hard
        EnemyC.atkCd[eid] = def.attackCooldownTicks;
      }
    } // else RECOVER — planted, vulnerable.
    return EnemyState.ATTACK;
  }

  // ── Between charges: shield UP (frontal block via combat.ts) ──────────────
  EnemyC.enraged[eid] = 1;

  // Opportunistic sword strike whenever genuinely in reach + off cooldown.
  if (d <= def.attackRange && EnemyC.atkCd[eid] === 0) {
    Facing.dir[eid] = dirFromVector(ndx, ndy);
    enemyMelee(world, def, x, y, dmgMult);
    EnemyC.atkCd[eid] = def.attackCooldownTicks;
  }

  // A lone aimed arrow at mid range — one shaft, like the player's (shield stays
  // up while he looses it, so the bow is not the window; the charge is).
  if (EnemyC.special3Cd[eid] === 0 && d >= S.arrowMinRange && d <= S.arrowMaxRange) {
    Facing.dir[eid] = dirFromVector(ndx, ndy);
    spawnProjectile(world, x, y, ndx, ndy, attackOpts(def, dmgMult, S.arrowMaxRange + 2));
    EnemyC.special3Cd[eid] = secondsToTicks(S.arrowCooldownS);
    pushSoundCue(world, 'bow_shoot', x, y);
    return EnemyState.ATTACK;
  }

  // Commit a charge when armed and in the dash band (not point-blank).
  const reach = (L.dashRange ?? (L.dashSpeed * L.dashTicks) / SIM.TICK_HZ) + 0.6;
  if (EnemyC.special2Cd[eid] === 0 && d <= reach && d > def.attackRange * 0.6) {
    EnemyC.wanderX[eid] = px; // lock the charge target
    EnemyC.wanderY[eid] = py;
    EnemyC.special1Cd[eid] = total;
    EnemyC.special2Cd[eid] = secondsToTicks(L.cooldownS);
    EnemyC.enraged[eid] = 0; // shield drops the instant he commits
    Facing.dir[eid] = dirFromVector(ndx, ndy);
    pushEvent(world, { kind: 'telegraph', x, y, dirX: ndx, dirY: ndy, variant: 'charge', ticks: L.windupTicks });
    pushSoundCue(world, 'spear_thrust', x, y);
    return EnemyState.ATTACK;
  }

  // Otherwise advance on the player behind the shield (guard slows him a touch).
  const moveMul = def.guard?.moveMul ?? 1;
  if (d > def.attackRange) {
    moveToward(map, eid, px, py, def.moveSpeed * spdMult * moveMul, moveRadius(def), true);
  } else {
    Facing.dir[eid] = dirFromVector(ndx, ndy); // hold the line, shield to the player
  }
  return EnemyState.ATTACK;
}

/** PHASE_SWITCH (Northman): kite+axe far, brace+charge near (hysteresis). */
function tickPhaseSwitch(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  const ps = def.phaseSwitch!;
  const d = Math.sqrt(dPlayerSq);
  if (EnemyC.enraged[eid] === 1) {
    if (d > ps.meleeExit) EnemyC.enraged[eid] = 0; // back to ranged
  } else if (d < ps.meleeEnter) {
    EnemyC.enraged[eid] = 1; // enter melee phase (also = bracing flag)
  }
  return EnemyC.enraged[eid] === 1
    ? tickLunge(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul)
    : tickKite(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
}

/** BURROW_REPOSITION (Scarab): dive on a hit, tunnel, erupt adjacent. */
function tickBurrow(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  const B = def.burrow!;
  if (EnemyC.special2Cd[eid] > 0) EnemyC.special2Cd[eid] -= 1; // re-arm timer
  if (EnemyC.special1Cd[eid] > 0) {
    // HIDDEN: untargetable (damageEnemy gate), tunnel toward the player.
    EnemyC.special1Cd[eid] -= 1;
    moveToward(map, eid, px, py, def.moveSpeed * B.moveMul * slowMul, moveRadius(def), true);
    if (EnemyC.special1Cd[eid] === 0) {
      pushEvent(world, { kind: 'burrow', x: Position.x[eid], y: Position.y[eid], surfacing: true });
      pushSoundCue(world, 'enemy_burrow', Position.x[eid], Position.y[eid]);
      const hitR = def.attackRange + 0.3;
      if (distSq(Position.x[eid], Position.y[eid], px, py) <= hitR * hitR) {
        enemyMelee(world, def, Position.x[eid], Position.y[eid], dmgMult);
        EnemyC.atkCd[eid] = def.attackCooldownTicks;
      }
    }
    return EnemyState.ATTACK;
  }
  // Surfaced: ordinary chase + melee.
  const d = Math.sqrt(dPlayerSq) || 0.0001;
  if (d > def.attackRange) {
    moveToward(map, eid, px, py, def.moveSpeed * slowMul, moveRadius(def), true);
  } else {
    Facing.dir[eid] = dirFromVector((px - x) / d, (py - y) / d);
    if (EnemyC.atkCd[eid] === 0) {
      enemyMelee(world, def, x, y, dmgMult);
      EnemyC.atkCd[eid] = def.attackCooldownTicks;
    }
  }
  return EnemyState.ATTACK;
}

/** Does the shaman have a reason to channel (self or an ally is wounded)? */
function shouldChannelHeal(world: SimWorld, eid: number, def: EnemyDef, x: number, y: number): boolean {
  const H = def.heal!;
  if (H.includesSelf && Health.hp[eid] < Health.max[eid] * 0.85) return true;
  const r2 = H.radius * H.radius;
  for (const e of enemyQuery(world.ecs)) {
    if (e === eid || Health.hp[e] <= 0) continue;
    if (Health.hp[e] < Health.max[e] * 0.85 && distSq(x, y, Position.x[e], Position.y[e]) <= r2) return true;
  }
  return false;
}

/** SUPPORT_CHANNEL (Goblin Shaman): KITER that periodically heals the pack. */
function tickSupportChannel(
  world: SimWorld, map: MapData, eid: number, def: EnemyDef,
  x: number, y: number, px: number, py: number, dPlayerSq: number, dmgMult: number, slowMul: number
): number {
  const H = def.heal!;
  if (EnemyC.special2Cd[eid] > 0) {
    // CHANNELING — rooted; any hit clears special2Cd in damageEnemy (interrupt).
    EnemyC.special2Cd[eid] -= 1;
    Facing.dir[eid] = dirFromVector(px - x, py - y);
    pushEvent(world, { kind: 'channel', x, y, progress: 1 - EnemyC.special2Cd[eid] / H.channelTicks });
    if (EnemyC.special2Cd[eid] === 0) {
      if (H.includesSelf) healEnemy(world, eid, H.amount);
      const r2 = H.radius * H.radius;
      for (const e of enemyQuery(world.ecs)) {
        if (e === eid || Health.hp[e] <= 0 || Health.hp[e] >= Health.max[e]) continue;
        if (distSq(x, y, Position.x[e], Position.y[e]) <= r2) healEnemy(world, e, H.amount);
      }
      EnemyC.special1Cd[eid] = secondsToTicks(H.cooldownS);
    }
    return EnemyState.ATTACK;
  }
  if (EnemyC.special1Cd[eid] > 0) EnemyC.special1Cd[eid] -= 1;
  if (EnemyC.special1Cd[eid] === 0 && shouldChannelHeal(world, eid, def, x, y)) {
    EnemyC.special2Cd[eid] = H.channelTicks;
    pushSoundCue(world, 'cast_channel', x, y);
    return EnemyState.ATTACK;
  }
  return tickKite(world, map, eid, def, x, y, px, py, dPlayerSq, dmgMult, slowMul);
}

// ── Movement / state helpers ────────────────────────────────────────────────

/**
 * Largest collision radius used for NAVIGATION. The tile graph the router and
 * map generator guarantee is only point-wise connected — every walkable corridor
 * is an integer number of tiles wide, and map-gen promises a path that is merely
 * ≥1 tile wide (e.g. the castle gate is a deliberate 1-wide door). A circle of
 * radius r needs ~2r free width to pass, so any body wider than ~0.5 can be
 * routed (by the radius-blind distance field) straight into a 1-tile neck it
 * physically cannot enter — then moveCircle refuses to clip the wall and the
 * mover jams. Regular enemies are all ≤0.5 so they fit; bosses are 1.0–1.1 and
 * got stuck constantly. 0.45 matches the largest regular that traverses the
 * tight castle map (the Castle Knight), so a boss now navigates exactly like a
 * proven-fine mover. This is the standard action-RPG "small physics body, big
 * hit/visual" split — see moveRadius below.
 */
const BOSS_NAV_RADIUS = 0.45;

/**
 * The radius a mover uses to fit through the WORLD (pathing + tile collision),
 * as opposed to def.radius which stays the COMBAT/target size (how big the body
 * is to hit — combat.ts keeps using def.radius, so bosses are still easy to hit
 * and their sprite/scale is unchanged). Bosses navigate with a capped radius so
 * they stop wedging in 1-tile necks the way a regular enemy never would. There
 * is no actor-vs-actor collision anywhere (moveCircle only tests map tiles), so
 * shrinking the nav body cannot create overlap bugs.
 */
export function moveRadius(def: EnemyDef): number {
  return def.boss ? Math.min(def.radius, BOSS_NAV_RADIUS) : def.radius;
}

function moveToward(
  map: MapData,
  eid: number,
  tx: number,
  ty: number,
  speedTilesPerSec: number,
  radius: number,
  route = false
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

  let dx = ndx;
  let dy = ndy;
  if (route) {
    // Long-range approach: follow the real walkable route to the target
    // (rivers/cliffs routed around via the goal's distance field). On open
    // ground pathHeading returns the straight heading, so this is a no-op.
    const h = pathHeading(map, x, y, tx, ty, radius);
    if (h.x !== 0 || h.y !== 0) {
      dx = h.x;
      dy = h.y;
    }
  } else if (EnemyC.detourTicks[eid] > 0) {
    // Wall-steering: while detouring, swing the heading toward the chosen
    // perpendicular so close-range maneuvers (wander/orbit/dash to a fixed
    // point) slide around geometry instead of grinding into it face-first.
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

  // Local wall-steering nudge for the non-routed (close-range) callers only —
  // a routed mover already follows a valid path and never needs a detour.
  // Barely moved → blocked. Pick the detour side whose flank is open ~1.2
  // tiles out (deterministic tie-break — no rng available here, none needed).
  if (route) return;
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
  const navR = moveRadius(def);
  let wx = ax;
  let wy = ay;
  for (let attempt = 0; attempt < 8; attempt++) {
    const angle = world.rng.next() * Math.PI * 2;
    const r = 0.5 + world.rng.next() * (WANDER_RADIUS - 0.5);
    const cx = Math.max(navR, Math.min(map.width - navR, ax + Math.cos(angle) * r));
    const cy = Math.max(navR, Math.min(map.height - navR, ay + Math.sin(angle) * r));
    if (circleFree(map, cx, cy, navR, elevAtPos(map, ax, ay))) {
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
 * Populate spawner zones ON MAP ENTRY only — each zone is filled to maxAlive
 * the first time it's ticked for a visit (`stocked`), then NEVER refilled while
 * the player stays on the map. Killed enemies stay dead until the player leaves
 * and returns (despawnMapEntities clears `stocked`, so re-entry restocks).
 * Also spawns the map boss at bossArena when the map has one, it hasn't been
 * killed this save, and none is alive (world.bossEid).
 */
export function spawnerSystem(world: SimWorld): void {
  if (world.mapId === MapId.BASE) return; // the Crash Site is safe
  const map = currentMap(world);

  for (let i = 0; i < map.spawners.length; i++) {
    const zone = map.spawners[i];
    // Prune dead / despawned eids (so the live count stays honest for UI/save).
    if (zone.alive.length > 0) {
      zone.alive = zone.alive.filter(
        (eid) => Health.hp[eid] > 0 && hasComponent(world.ecs, EnemyC, eid)
      );
    }
    if (zone.stocked) continue; // already populated this visit — no mid-visit respawn
    // Initial stock: fill to maxAlive in one go at map entry. The safety guard
    // bounds rng misses on cramped zones; a short zone is acceptable.
    for (let guard = 0; zone.alive.length < zone.maxAlive && guard < zone.maxAlive * 4; guard++) {
      const spot = pickSpawnPoint(world, map, zone);
      if (spot) zone.alive.push(spawnEnemy(world, zone.enemyKind, spot.x, spot.y, i));
    }
    zone.stocked = true;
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
  addComponent(ecs, StatusEffect, eid);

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
  if (def?.boss && def.soldier) {
    // Soldier-boss: timers are charge/arrow, not caster specials. A brief
    // warmup so he opens by closing in + an arrow before the first charge.
    EnemyC.special1Cd[eid] = 0; // no charge underway
    EnemyC.special2Cd[eid] = secondsToTicks(1.5); // first charge after a beat
    EnemyC.special3Cd[eid] = secondsToTicks(1.5); // first arrow after a beat
  } else if (def?.boss && def.lunge) {
    // Bruiser-boss (Korrgax): special1/2 drive the relentless lunge (opens with a
    // pounce); special3 is the troop-summon timer — first wave after a beat.
    EnemyC.special1Cd[eid] = 0;
    EnemyC.special2Cd[eid] = 0;
    EnemyC.special3Cd[eid] = def.summon ? secondsToTicks(4) : 0;
  } else if (def?.boss) {
    EnemyC.special1Cd[eid] = SPECIAL1_COOLDOWN_TICKS;
    EnemyC.special2Cd[eid] = SPECIAL2_COOLDOWN_TICKS;
    EnemyC.special3Cd[eid] = secondsToTicks(3); // first summon wave comes quickly
  } else {
    // Non-bosses repurpose these timers for behavior phases — start idle. A
    // small deterministic warmup on lunge re-arm staggers a pack's first dash.
    EnemyC.special1Cd[eid] = 0;
    // Relentless wolves arm at once (opener pounce on first approach); other
    // lungers get a short rng stagger so a pack doesn't dash in lockstep.
    EnemyC.special2Cd[eid] =
      def?.lunge && !def.lunge.relentless ? world.rng.int(secondsToTicks(2)) : 0;
    EnemyC.special3Cd[eid] = 0;
  }
  EnemyC.patternIdx[eid] = 0;
  EnemyC.patternPhase[eid] = 0;
  // Soldier-boss starts with its shield raised (enraged = brace flag for it);
  // patternIdx doubles as its one-shot enrage-roar latch (0 = not yet).
  EnemyC.enraged[eid] = def?.soldier ? 1 : 0;
  EnemyC.spawnerIdx[eid] = spawnerIdx;
  EnemyC.detourSign[eid] = 0;
  EnemyC.detourTicks[eid] = 0;

  StatusEffect.slowTicks[eid] = 0;
  StatusEffect.slowMul[eid] = 1;
  StatusEffect.burnTicks[eid] = 0;
  StatusEffect.burnDps[eid] = 0;
  StatusEffect.slowDrTicks[eid] = 0;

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
  for (const zone of map.spawners) {
    zone.alive.length = 0;
    zone.stocked = false; // re-entry repopulates from scratch
    zone.cooldown = 0;
  }
}
