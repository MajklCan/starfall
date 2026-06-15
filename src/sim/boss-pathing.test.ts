/**
 * REGRESSION GUARD — "all bosses get stuck a lot during navigation".
 *
 * Root cause (diagnosed & adversarially verified): the distance-field router
 * (pathfind.ts) is built on a POINT-WISE walkability graph that ignores the
 * mover's radius, and map-gen only guarantees a path that is ≥1 tile wide (the
 * castle gate is a deliberate 1-wide door). A circle of radius r needs ~2r free
 * width to pass, so a fat boss (def.radius 1.0–1.1) was routed straight into a
 * 1-tile neck it physically cannot enter; moveCircle then refused to clip the
 * wall and the boss jammed. Regular enemies (≤0.5) always fit, so it only ever
 * bit bosses.
 *
 * FIX: navigation uses moveRadius(def), which caps a boss's *collision* body at
 * BOSS_NAV_RADIUS (0.45 — the size of the largest regular that traverses the
 * tight castle map) while def.radius stays the *combat* hit size. A boss now
 * navigates exactly like a proven-fine regular. This file pins that:
 *   1. end-to-end — a boss chases through a 1-tile doorway and reaches the
 *      player, just like a small control mover (the exact reported symptom);
 *   2. per-boss — every boss's nav body fits a 1-tile gap that its full combat
 *      radius does not (behaviour-independent; covers all bosses incl. ranged).
 *
 * Built deterministically in the style of combat.test.ts: a neutralized current
 * map made fully walkable, then a single non-walkable WALL column carved across
 * it with one 1-tile-wide gap.
 */

import { describe, expect, it } from 'vitest';
import { addComponent, addEntity } from 'bitecs';
import {
  BossTag,
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  StatusEffect,
} from './components';
import { EnemyKindId, EnemyState, type EnemyKindIdValue } from './ids';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { moveRadius } from './enemies';
import { circleFree, createSimWorld, currentMap, step } from './world';
import type { SimWorld } from './types';

const TICKS = 120;

/** Every boss in the table — the fix must hold for ALL of them. */
const BOSS_KINDS: EnemyKindIdValue[] = ENEMY_TABLE.map((d, i) => (d.boss ? i : -1)).filter(
  (i): i is EnemyKindIdValue => i >= 0
);

/**
 * Fresh world, current map fully walkable, flat, no nodes/decor — a clean arena
 * we then carve a wall into. paused=false so step() runs.
 */
function makeArena(seed = 11): SimWorld {
  const world = createSimWorld(seed);
  world.paused = false;
  const map = currentMap(world);
  map.walkability.fill(1);
  map.elevation.fill(0); // flat — isolate the radius/doorway effect from cliffs
  map.tiles.fill(map.tiles[0]); // uniform tile kind (cosmetic)
  map.nodes.length = 0;
  map.decorations.length = 0;
  return world;
}

/**
 * Carve a solid vertical wall at column `wallX` spanning the full map height,
 * leaving a single walkable doorway tile at row `gapY`. A 1-tile gap is narrower
 * than 2*bossRadius (≈2.0–2.2), so the boss's full combat circle cannot fit, but
 * its capped nav body (≤0.45, diameter ≤0.9 < 1.0) can.
 */
function carveWall(world: SimWorld, wallX: number, gapY: number): void {
  const map = currentMap(world);
  for (let y = 0; y < map.height; y++) {
    if (y === gapY) continue; // the doorway
    map.walkability[y * map.width + wallX] = 0;
  }
}

/** Spawn one real enemy of `kind` at (x,y) in CHASE, aimed at the player. */
function spawnChaser(world: SimWorld, kind: EnemyKindIdValue, x: number, y: number): number {
  const def = ENEMY_TABLE[kind];
  const ecs = world.ecs;
  const eid = addEntity(ecs);
  addComponent(ecs, Position, eid);
  addComponent(ecs, PrevPosition, eid);
  addComponent(ecs, Facing, eid);
  addComponent(ecs, Health, eid);
  addComponent(ecs, EnemyC, eid);
  addComponent(ecs, HurtFlash, eid);
  addComponent(ecs, StatusEffect, eid);
  if (def.boss) addComponent(ecs, BossTag, eid);

  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
  Facing.dir[eid] = 1;
  Health.hp[eid] = def.maxHp;
  Health.max[eid] = def.maxHp;

  EnemyC.kind[eid] = kind;
  EnemyC.state[eid] = EnemyState.CHASE;
  EnemyC.stateTicks[eid] = 0;
  // Anchor at the spawn so the (huge) leashRadius never trips during the run.
  EnemyC.anchorX[eid] = x;
  EnemyC.anchorY[eid] = y;
  EnemyC.wanderX[eid] = x;
  EnemyC.wanderY[eid] = y;
  EnemyC.atkCd[eid] = 0;
  // Timer setup for a clean locomotion-only run:
  //  - special1Cd = 0 → NOT mid-special (a non-zero value here would freeze a
  //    lunge mover in its windup or keep a caster mid-cast).
  //  - special2/3 parked far out → no burst/summon/lunge re-arm fires to
  //    reshuffle the arena. We only care whether the mover reaches the doorway.
  EnemyC.special1Cd[eid] = 0;
  EnemyC.special2Cd[eid] = 100000;
  EnemyC.special3Cd[eid] = 100000;
  EnemyC.patternIdx[eid] = 0;
  EnemyC.patternPhase[eid] = 0;
  EnemyC.enraged[eid] = 0;
  EnemyC.spawnerIdx[eid] = 255;
  EnemyC.detourSign[eid] = 0;
  EnemyC.detourTicks[eid] = 0;
  StatusEffect.slowTicks[eid] = 0;
  StatusEffect.slowMul[eid] = 1;
  StatusEffect.burnTicks[eid] = 0;
  StatusEffect.burnDps[eid] = 0;
  StatusEffect.slowDrTicks[eid] = 0;
  return eid;
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Place the player to the LEFT of the wall, spawn `kind` to the RIGHT lined up
 * with the doorway, and run TICKS. Returns start/end straight-line distance to
 * the player plus a small diagnostic trace.
 */
function runScenario(kind: EnemyKindIdValue): {
  start: number;
  end: number;
  minGapDist: number;
  enteredGap: boolean;
  finalX: number;
  wallX: number;
} {
  const world = makeArena();
  const wallX = 30;
  const gapY = 20;

  carveWall(world, wallX, gapY);

  // Player parked WEST of the wall, on the doorway row, alive and stationary
  // (no AI moves it; a dead player would make chasers break off).
  const peid = world.player.eid;
  const px = wallX - 6;
  const py = gapY + 0.5;
  Position.x[peid] = px;
  Position.y[peid] = py;
  PrevPosition.x[peid] = px;
  PrevPosition.y[peid] = py;
  Health.max[peid] = 1e9;
  Health.hp[peid] = 1e9;

  // Mover parked EAST of the wall, lined up with the doorway centre.
  const sx = wallX + 5;
  const sy = gapY + 0.5;
  const eid = spawnChaser(world, kind, sx, sy);

  const start = dist(Position.x[eid], Position.y[eid], px, py);
  let minGapDist = Infinity; // closest the mover ever got to the doorway tile centre
  let enteredGap = false; // did the mover's centre ever cross the wall column?
  const gapCx = wallX + 0.5;
  const gapCy = gapY + 0.5;

  for (let t = 0; t < TICKS; t++) {
    // Keep the player pinned + topped up every tick.
    Position.x[peid] = px;
    Position.y[peid] = py;
    Health.hp[peid] = 1e9;
    world.player.respawnTicks = 0;

    step(world);

    const ex = Position.x[eid];
    const ey = Position.y[eid];
    minGapDist = Math.min(minGapDist, dist(ex, ey, gapCx, gapCy));
    if (ex <= wallX + 0.5) enteredGap = true;
  }

  return {
    start,
    end: dist(Position.x[eid], Position.y[eid], px, py),
    minGapDist,
    enteredGap,
    finalX: Position.x[eid],
    wallX,
  };
}

describe('boss navigation through a 1-tile doorway (regression: bosses got stuck)', () => {
  // A Man-at-Arms is a PLAIN generic chaser (no lunge/kite/burrow), so it runs
  // the exact same routed-chase code path as a caster boss — only its radius
  // differs. The clean apples-to-apples small control.
  const CONTROL = EnemyKindId.MAN_AT_ARMS;

  it('control: a small enemy (r≈0.42) walks through the gap and reaches the player', () => {
    const ctrl = runScenario(CONTROL);
    expect(ENEMY_TABLE[CONTROL].radius).toBeLessThanOrEqual(0.5);
    expect(ctrl.enteredGap).toBe(true);
    expect(ctrl.finalX).toBeLessThan(ctrl.wallX); // got to the player's side
    expect(ctrl.end).toBeLessThan(2); // closed almost the whole 11-tile gap
  });

  it('FIXED: a boss (combat r≈1.0) now fits the gap and reaches the player too', () => {
    const boss = runScenario(EnemyKindId.TREANT_BOSS);
    const def = ENEMY_TABLE[EnemyKindId.TREANT_BOSS];
    // Its COMBAT radius is still big (unchanged — still an easy, fat target)…
    expect(def.radius).toBeGreaterThanOrEqual(1);
    // …but its NAVIGATION body is capped so it threads the 1-tile doorway.
    expect(moveRadius(def)).toBeLessThanOrEqual(0.45);
    expect(boss.enteredGap).toBe(true); // crossed the wall column
    expect(boss.finalX).toBeLessThan(boss.wallX); // reached the player's side
    expect(boss.end).toBeLessThan(2); // closed essentially the whole gap
  });

  it('side-by-side: the boss now closes the gap about as well as the small mover', () => {
    const ctrl = runScenario(CONTROL);
    const boss = runScenario(EnemyKindId.TREANT_BOSS);
    const ctrlClosed = ctrl.start - ctrl.end;
    const bossClosed = boss.start - boss.end;
    expect(ctrlClosed).toBeGreaterThan(8);
    // Pre-fix the boss closed < 3.5 and jammed at the wall; now it tracks the
    // control within a couple of tiles.
    expect(bossClosed).toBeGreaterThan(ctrlClosed - 2);
    expect(boss.enteredGap).toBe(true);
  });

  it('every boss nav-body fits a 1-tile doorway that its full combat radius does NOT', () => {
    const world = makeArena();
    const map = currentMap(world);
    const wallX = 30;
    const gapY = 20;
    carveWall(world, wallX, gapY);
    const cx = wallX + 0.5; // doorway tile centre
    const cy = gapY + 0.5;

    expect(BOSS_KINDS.length).toBeGreaterThanOrEqual(7); // all bosses present

    for (const kind of BOSS_KINDS) {
      const def = ENEMY_TABLE[kind];
      const navR = moveRadius(def);
      // Capped nav body clears the 1-tile gap…
      expect(circleFree(map, cx, cy, navR, 0)).toBe(true);
      // …and is genuinely smaller than the full combat body (the decoupling).
      expect(navR).toBeLessThanOrEqual(def.radius);
      // Big bosses (combat radius > the gap half-width) would NOT fit at full
      // size — proving the cap is what unjams them.
      if (def.radius >= 0.6) {
        expect(circleFree(map, cx, cy, def.radius, 0)).toBe(false);
      }
    }
  });
});
