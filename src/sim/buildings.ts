/**
 * Base building: placement validation, passive production, era keystones,
 * rocket stages + launch (victory).
 *
 * Owned by the `sim-economy` agent. Contract: docs/CONTRACTS.md §economy;
 * world.ts wires applyBuild / rocket ops into the input switch and
 * productionSystem into step().
 */

import { SIM } from '../config';
import { BuildingDefId, ERA_NAMES, MapId, type BuildingDefIdValue, type EraIdValue } from './ids';
import { pushEcho, pushEvent, pushSoundCue, type BuildingDef, type SimWorld } from './types';
import { ensureMap } from './world';
import {
  BUILDING_TABLE,
  ERA_PRODUCTION_MULT,
  ROCKET_STAGES,
  canAfford,
  hasBuilding,
  spend,
} from './defs/building-defs';

// Re-export so consumers can take the helper from either module.
export { hasBuilding };

// ── ECHO flavor (one-shot per save, keyed in world.echoSeen) ────────────────

const ERA_ECHO: Record<EraIdValue, string> = {
  0: '', // MEDIEVAL is the starting era; no keystone unlocks it.
  1: 'ECHO: Steam pressure nominal. Your ancestors needed ten thousand years to reach this point, Kael. We did it in a season.',
  2: 'ECHO: Assembly lines online. Listen — the valley has a heartbeat now, and it is ours.',
  3: 'ECHO: Current flowing. For the first time since the crash I am not running on borrowed power. It feels like breathing.',
  4: 'ECHO: Datacenter synchronized. I have room to think again. Uploading every star chart I carry — let us find the way home.',
  5: 'ECHO: Gantry anchored and aligned. The age of iron ends where this scaffold stands, Kael. Now we build our way off this rock.',
};

const ROCKET_ECHO: Record<number, string> = {
  1: "ECHO: Hull plating sealed. She is no Prométheus... but she will fly truer.",
  2: 'ECHO: Guidance core calibrated. I have plotted the route home eight hundred times. This one holds.',
  3: 'ECHO: Fuel cells loaded and stable. One switch between us and the sky, Kael.',
};

const LAUNCH_ECHO =
  'ECHO: Ignition. Hold on, Kael — Aerthos gave us iron and fire, and we leave it the future. Going home.';

// ── Internal helpers ────────────────────────────────────────────────────────

interface Rect { x: number; y: number; w: number; h: number }

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** True when the rect touches the 3×3 neighborhood around a point of interest. */
function nearPoint(rect: Rect, p: { x: number; y: number }): boolean {
  return rectsOverlap(rect, { x: Math.floor(p.x) - 1, y: Math.floor(p.y) - 1, w: 3, h: 3 });
}

/** Keystone that unlocks the era right before this one (Steam Engine has none). */
function previousKeystone(def: BuildingDef): BuildingDef | undefined {
  if (def.unlocksEra === undefined) return undefined;
  const target = def.unlocksEra - 1;
  return BUILDING_TABLE.find((d) => d.kind === 'keystone' && d.unlocksEra === target);
}

function fail(world: SimWorld, text: string): void {
  pushEvent(world, { kind: 'error', text });
  pushSoundCue(world, 'error');
}

// ── Placement ───────────────────────────────────────────────────────────────

/**
 * Footprint fits on the BASE map: every tile in-bounds, walkable and buildable,
 * no overlap with existing building footprints, and clear of the waystone and
 * player spawn (1-tile margin). Pure check (no mutation) — the UI uses it for
 * the green/red placement ghost.
 */
export function canPlaceBuilding(
  world: SimWorld,
  defId: BuildingDefIdValue,
  x: number,
  y: number
): boolean {
  if (world.mapId !== MapId.BASE) return false;
  const def = BUILDING_TABLE[defId];
  if (!def) return false;
  const map = ensureMap(world, MapId.BASE);
  const buildable = map.buildable;
  if (!buildable) return false;

  const bx = Math.floor(x);
  const by = Math.floor(y);
  const { w, h } = def.footprint;
  if (bx < 0 || by < 0 || bx + w > map.width || by + h > map.height) return false;

  for (let ty = by; ty < by + h; ty++) {
    for (let tx = bx; tx < bx + w; tx++) {
      const idx = ty * map.width + tx;
      if (map.walkability[idx] !== 1 || buildable[idx] !== 1) return false;
    }
  }

  const rect: Rect = { x: bx, y: by, w, h };
  for (const b of world.buildings) {
    const other = BUILDING_TABLE[b.defId];
    if (rectsOverlap(rect, { x: b.x, y: b.y, w: other.footprint.w, h: other.footprint.h })) {
      return false;
    }
  }

  if (nearPoint(rect, map.waystone) || nearPoint(rect, map.playerSpawn)) return false;
  return true;
}

// ── Building ────────────────────────────────────────────────────────────────

/**
 * Validate (map, era, keystone chain + uniqueness, placement, cost) → spend,
 * append the building, block walkability under the footprint. Keystones also
 * advance world.era (event + cue + ECHO line).
 */
export function applyBuild(world: SimWorld, defId: BuildingDefIdValue, x: number, y: number): void {
  const def = BUILDING_TABLE[defId];
  if (world.mapId !== MapId.BASE) {
    fail(world, 'You can only build at the Crash Site.');
    return;
  }
  if (!def || def.kind === 'wreck') {
    fail(world, 'That cannot be built.');
    return;
  }
  if (world.era < def.eraRequired) {
    fail(world, `Requires the ${ERA_NAMES[def.eraRequired]} era.`);
    return;
  }
  if (def.kind === 'keystone') {
    const prev = previousKeystone(def);
    if (prev && !hasBuilding(world, prev.id)) {
      fail(world, `Requires the ${prev.name} to be built first.`);
      return;
    }
    if (def.uniquePerSave && hasBuilding(world, def.id)) {
      fail(world, `The ${def.name} has already been built.`);
      return;
    }
  }
  const bx = Math.floor(x);
  const by = Math.floor(y);
  if (!canPlaceBuilding(world, defId, bx, by)) {
    fail(world, 'Cannot place a building there.');
    return;
  }
  if (!canAfford(world, def.cost)) {
    fail(world, 'Not enough resources.');
    return;
  }

  spend(world, def.cost);
  world.buildings.push({ uid: world.nextUid++, defId, x: bx, y: by });

  const map = ensureMap(world, MapId.BASE);
  for (let ty = by; ty < by + def.footprint.h; ty++) {
    for (let tx = bx; tx < bx + def.footprint.w; tx++) {
      map.walkability[ty * map.width + tx] = 0;
    }
  }

  pushSoundCue(world, 'build_place', bx + def.footprint.w / 2, by + def.footprint.h / 2);
  pushEvent(world, { kind: 'toast', text: `${def.name} built.` });

  if (def.kind === 'keystone' && def.unlocksEra !== undefined) {
    world.era = def.unlocksEra;
    pushEvent(world, { kind: 'eraAdvanced', era: def.unlocksEra });
    pushSoundCue(world, 'era_advance');
    pushEcho(world, `era_${def.unlocksEra}`, ERA_ECHO[def.unlocksEra]);
  }
}

// ── Production ──────────────────────────────────────────────────────────────

/** Passive production trickle × era multiplier. Runs every tick, any map. */
export function productionSystem(world: SimWorld): void {
  if (world.buildings.length === 0) return;
  const perTickMult = ERA_PRODUCTION_MULT[world.era] / (60 * SIM.TICK_HZ);
  for (const b of world.buildings) {
    const produces = BUILDING_TABLE[b.defId].produces;
    if (produces) world.bank[produces.resource] += produces.perMinute * perTickMult;
  }
}

// ── Rocket ──────────────────────────────────────────────────────────────────

/** Pay the next rocket stage at the Rocket Assembly. */
export function applyBuildRocketStage(world: SimWorld): void {
  if (!hasBuilding(world, BuildingDefId.ROCKET_ASSEMBLY)) {
    fail(world, 'The Rocket Assembly must be built first.');
    return;
  }
  const stage = world.rocket.stage;
  if (stage >= 3) {
    fail(world, 'The rocket is already complete.');
    return;
  }
  const stageDef = ROCKET_STAGES[stage];
  if (!canAfford(world, stageDef.cost)) {
    fail(world, 'Not enough resources.');
    return;
  }
  spend(world, stageDef.cost);
  world.rocket.stage = (stage + 1) as 1 | 2 | 3;
  pushEvent(world, { kind: 'rocketStage', stage: world.rocket.stage });
  pushSoundCue(world, 'rocket_stage');
  pushEvent(world, { kind: 'toast', text: `Rocket stage complete: ${stageDef.name}.` });
  pushEcho(world, `rocket_${world.rocket.stage}`, ROCKET_ECHO[world.rocket.stage] ?? '');
}

/** Stage 3 complete → launch → world.victory = true + victory event. */
export function applyLaunchRocket(world: SimWorld): void {
  if (world.rocket.stage !== 3 || world.rocket.launched) {
    fail(world, 'The rocket is not ready to launch.');
    return;
  }
  world.rocket.launched = true;
  world.victory = true;
  pushEvent(world, { kind: 'victory' });
  pushSoundCue(world, 'rocket_launch');
  pushEcho(world, 'rocket_launch', LAUNCH_ECHO);
}
