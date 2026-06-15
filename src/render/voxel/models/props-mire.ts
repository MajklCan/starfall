/**
 * Mistmoor bandit war-camp props — the Mire Warden's lair dressing, the flat
 * replacement for the old elevated root-mound. Covers DecorKind:
 *   WAR_TENT(38) PALISADE(39) WAR_BANNER(40) WEAPON_RACK(41) WATCHTOWER(42)
 *
 * Authored with the shared prop-builder helpers (propBuilder/dapple/staticEntry
 * from props-temperate) at the same world scale (~10 voxels ≈ 1 tile at voxelW
 * 4). All colors from PALETTE; all dither is the deterministic spatial hash, so
 * re-bakes are stable. Lashed logs (WOOD_*), raw hide (LEATHER_*), blood-red
 * raider cloth (TUNIC_RED/BLACK) and bone trophies give the camp its menace.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import { DecorKind } from '../../../sim/ids';
import type { StaticModelEntry } from '../model-types';
import { propBuilder, dapple, staticEntry } from './props-temperate';

// ─── Shared palette mixes ───────────────────────────────────────────────────

const lashedLog = dapple(P.WOOD_M, P.WOOD_D, { light: P.WOOD_L, lightOdds: 1, salt: 40 });
const darkLog = dapple(P.WOOD_D, P.TREE_TRUNK_D, { light: P.WOOD_M, lightOdds: 1, salt: 41 });
const rawHide = dapple(P.LEATHER, P.LEATHER_D, { light: P.TUNIC_BROWN, lightOdds: 1, salt: 42 });
const bloodCloth = dapple(P.TUNIC_RED, P.TUNIC_BLACK, { darkOdds: 4, salt: 43 });

// ─── PALISADE(39) — a lashed-log stake-wall segment (~1 tile wide) ──────────

function buildPalisade(): Voxel[] {
  const b = propBuilder();
  // Four sharpened stakes across the tile, uneven heights, a couple leaning —
  // a hand-driven wall, not a fence. Each is a 2-wide trunk with a pointed cap.
  const stakes: ReadonlyArray<readonly [number, number, number]> = [
    // [x, height, lean]
    [-4, 9, 0],
    [-1, 11, 0],
    [2, 10, 1],
    [4, 8, 0],
  ];
  for (const [sx, h, lean] of stakes) {
    for (let z = 0; z <= h; z++) {
      const lx = sx + Math.round((z / h) * lean);
      b.put(lx, -1, z, lashedLog);
      b.put(lx, 0, z, lashedLog);
    }
    const tipX = sx + lean;
    b.put(tipX, -1, h + 1, P.WOOD_D); // whittled point
    b.put(tipX, 0, h + 1, P.WOOD_D);
    b.put(tipX, 0, h + 2, P.WOOD_D);
  }
  // Two horizontal lashing rails tying the stakes together (rope-dark leather).
  b.line(-4, -1, 6, 4, -1, 6, P.LEATHER_D);
  b.line(-4, 0, 2, 4, 0, 2, P.LEATHER_D);
  // Trampled dirt + a grass tuft churned up at the foot.
  b.put(0, 1, 0, P.DIRT_M);
  b.put(-3, 1, 0, P.GRASS_D);
  b.put(3, 1, 0, P.DIRT_D);
  return b.done();
}

// ─── WAR_TENT(38) — a hide-and-pole raider ridge tent ───────────────────────

function buildWarTent(): Voxel[] {
  const b = propBuilder();
  const HALF_X = 5;
  const HALF_Y = 5;
  const RIDGE_Z = 10;
  // Solid hide ridge tent: a triangular cross-section (in y) extruded along x,
  // ridge running front-to-back, skin sloping to the ground at y = ±HALF_Y.
  for (let x = -HALF_X; x <= HALF_X; x++) {
    for (let y = -HALF_Y; y <= HALF_Y; y++) {
      const topZ = Math.round(RIDGE_Z * (1 - Math.abs(y) / (HALF_Y + 0.6)));
      for (let z = 0; z <= topZ; z++) b.put(x, y, z, rawHide);
    }
  }
  // Stitched seam lines down the slopes for a sewn-hide read.
  for (let x = -HALF_X; x <= HALF_X; x += 3) {
    for (let y = -HALF_Y + 1; y <= HALF_Y - 1; y++) {
      const topZ = Math.round(RIDGE_Z * (1 - Math.abs(y) / (HALF_Y + 0.6)));
      b.put(x, y, topZ, P.LEATHER_D);
    }
  }
  // Ridge pole + crossed support poles jutting past the gable ends.
  b.line(-HALF_X - 1, 0, RIDGE_Z, HALF_X + 1, 0, RIDGE_Z, P.WOOD_D);
  for (const ex of [-HALF_X, HALF_X] as const) {
    b.line(ex, -2, RIDGE_Z - 1, ex, 0, RIDGE_Z + 3, P.WOOD_D);
    b.line(ex, 2, RIDGE_Z - 1, ex, 0, RIDGE_Z + 3, P.WOOD_D);
  }
  // Dark entrance carved into the front gable (−x), flap pinned aside.
  for (let z = 0; z <= 5; z++) {
    b.put(-HALF_X, 0, z, P.TUNIC_BLACK);
    b.put(-HALF_X, 1, z, P.TUNIC_BLACK);
  }
  b.put(-HALF_X, -1, 5, P.LEATHER_D); // peeled-back flap
  b.put(-HALF_X, -1, 4, P.LEATHER_D);
  // A raider's red pennant snapping on the front pole tip.
  b.put(-HALF_X, 0, RIDGE_Z + 3, P.TUNIC_RED);
  b.put(-HALF_X - 1, 0, RIDGE_Z + 3, P.TUNIC_RED);
  b.put(-HALF_X - 1, 0, RIDGE_Z + 2, P.TUNIC_RED);
  // Guy-rope staked out from the back hem.
  b.line(HALF_X, 4, 6, HALF_X + 2, 5, 0, P.LEATHER_D);
  b.put(HALF_X + 2, 5, 0, P.WOOD_D);
  return b.done();
}

// ─── WAR_BANNER(40) — a ragged bandit standard on a crooked pole ────────────

function buildWarBanner(): Voxel[] {
  const b = propBuilder();
  // Crooked, hand-lashed pole leaning slightly as it rises, z 0..15.
  for (let z = 0; z <= 15; z++) b.put(Math.round(z * 0.07), 0, z, darkLog);
  // Rough dirt-and-stone footing rammed around the base.
  b.put(0, 0, 0, P.STONE_ORE_D);
  b.put(1, 0, 0, P.DIRT_M);
  b.put(0, 1, 0, P.DIRT_D);
  b.put(-1, 0, 0, P.DIRT_M);
  b.put(0, -1, 0, P.DIRT_D);
  // A long bone lashed across as a crossbar (no clean spar out here).
  b.line(1, 0, 14, 5, 0, 14, P.BONE);
  b.put(1, 0, 14, P.LEATHER_D); // lashing knot
  // Tattered blood-red field hanging from the bone, ragged uneven hem.
  const cols: ReadonlyArray<readonly [number, number, number]> = [
    // [x, topZ, bottomZ]
    [1, 13, 7],
    [2, 13, 6],
    [3, 13, 8],
    [4, 12, 5],
    [5, 12, 9],
  ];
  for (const [cx, top, bottom] of cols)
    for (let z = bottom; z <= top; z++) b.put(cx, 0, z, bloodCloth);
  // Battle-torn slashes through the cloth.
  b.clear(3, 0, 9);
  b.clear(4, 0, 8);
  b.clear(2, 0, 7);
  // A crude bone sigil daubed across the field.
  b.put(2, 0, 11, P.BONE);
  b.put(3, 0, 11, P.BONE);
  b.put(2, 0, 10, P.BONE);
  b.put(3, 0, 12, P.BONE);
  // A skull totem jammed on the pole-top — the warlord's mark.
  b.put(0, 0, 16, P.BONE);
  b.put(1, 0, 16, P.BONE);
  b.put(0, 0, 17, P.BONE_D);
  b.put(0, -1, 16, P.BONE_D);
  return b.done();
}

// ─── WEAPON_RACK(41) — looted spears, an axe and a blade on a frame ─────────

function buildWeaponRack(): Voxel[] {
  const b = propBuilder();
  // Two uprights with splayed feet + two rails: a simple field arms-rack.
  for (const ux of [-4, 4] as const) {
    b.box(ux, -1, 0, ux, 0, 7, lashedLog);
    b.line(ux, 0, 0, ux + (ux < 0 ? -2 : 2), 1, 0, lashedLog); // splayed foot
  }
  b.line(-4, -1, 7, 4, -1, 7, lashedLog); // top rail
  b.line(-4, 0, 3, 4, 0, 3, lashedLog); // lower rail
  // Four looted spears stood in the rack, leaf tips above the rail.
  for (const sx of [-3, -1, 1, 3] as const) {
    for (let z = 1; z <= 11; z++) b.put(sx, 0, z, P.WOOD_L);
    b.put(sx, 0, 12, P.STEEL);
    b.put(sx, 0, 13, P.STEEL);
    b.put(sx, 0, 11, P.STEEL);
  }
  // A war-axe hung on the right post: short haft + an iron bit.
  b.line(4, 1, 4, 4, 1, 9, P.WOOD_M);
  b.put(4, 1, 9, P.IRON);
  b.put(5, 1, 9, P.IRON);
  b.put(5, 1, 8, P.STEEL);
  b.put(5, 1, 10, P.IRON);
  // A bare sword propped at the left end: blade up, dark hilt low.
  for (let z = 1; z <= 9; z++) b.put(-4, 1, z, P.SWORD_BLADE);
  b.put(-4, 1, 0, P.SWORD_HILT);
  b.line(-5, 1, 2, -3, 1, 2, P.SWORD_HILT); // crossguard
  return b.done();
}

// ─── WATCHTOWER(42) — a crude lashed-log lookout over the stakes ────────────

function buildWatchtower(): Voxel[] {
  const b = propBuilder();
  const TOP = 18;
  const corners: ReadonlyArray<readonly [number, number]> = [
    [-3, -3], [3, -3], [-3, 3], [3, 3],
  ];
  // Four corner log posts, splayed a touch wider at the base for a sturdy read.
  for (const [cx, cy] of corners) {
    for (let z = 0; z <= TOP; z++) {
      const spread = Math.round((1 - z / TOP) * 1);
      b.put(cx + Math.sign(cx) * spread, cy + Math.sign(cy) * spread, z, darkLog);
    }
  }
  // Horizontal tie-rails ringing the frame at two heights.
  for (const z of [6, 12] as const) {
    b.line(-3, -3, z, 3, -3, z, lashedLog);
    b.line(-3, 3, z, 3, 3, z, lashedLog);
    b.line(-3, -3, z, -3, 3, z, lashedLog);
    b.line(3, -3, z, 3, 3, z, lashedLog);
  }
  // Diagonal cross-braces on the front face.
  b.line(-3, -3, 2, 3, -3, 8, lashedLog);
  b.line(3, -3, 2, -3, -3, 8, lashedLog);
  // Ladder up the front (−y) face: two rails + rungs.
  b.box(-1, -3, 0, -1, -3, TOP, P.WOOD_D);
  b.box(1, -3, 0, 1, -3, TOP, P.WOOD_D);
  for (let z = 1; z <= TOP; z += 2) b.line(-1, -3, z, 1, -3, z, P.WOOD_M);
  // Plank lookout deck + a low rail of corner posts and bars.
  b.box(-3, -3, TOP, 3, 3, TOP, dapple(P.WOOD_M, P.WOOD_D, { salt: 47 }));
  for (const [cx, cy] of corners) {
    b.put(cx, cy, TOP + 1, darkLog);
    b.put(cx, cy, TOP + 2, darkLog);
  }
  b.line(-3, -3, TOP + 2, 3, -3, TOP + 2, P.WOOD_M);
  b.line(-3, 3, TOP + 2, 3, 3, TOP + 2, P.WOOD_M);
  b.line(-3, 3, TOP + 2, -3, -3, TOP + 2, P.WOOD_M);
  b.line(3, 3, TOP + 2, 3, -3, TOP + 2, P.WOOD_M);
  // A peaked hide canopy shading the platform.
  for (let z = TOP + 3; z <= TOP + 5; z++) {
    const r = TOP + 5 - z + 1;
    b.box(-r, -r, z, r, r, z, rawHide);
  }
  b.put(0, 0, TOP + 6, P.WOOD_D); // ridge knob
  // The warlord's red rag flying from a corner pole, and a skull on another.
  b.box(3, 3, TOP + 1, 3, 3, TOP + 6, P.WOOD_D);
  for (let z = TOP + 3; z <= TOP + 5; z++) {
    b.put(4, 3, z, P.TUNIC_RED);
    b.put(5, 3, z, z % 2 === 0 ? P.TUNIC_BLACK : P.TUNIC_RED);
  }
  b.put(-3, -3, TOP + 3, P.BONE); // a skull lashed atop the front post
  b.put(-3, -3, TOP + 4, P.BONE_D);
  return b.done();
}

// ─── Exports ────────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry(`vx-decor-${DecorKind.WAR_TENT}`, 5, buildWarTent, { originY: 0.82 }),
  staticEntry(`vx-decor-${DecorKind.PALISADE}`, 4, buildPalisade, { originY: 0.86 }),
  staticEntry(`vx-decor-${DecorKind.WAR_BANNER}`, 4, buildWarBanner, { originY: 0.88 }),
  staticEntry(`vx-decor-${DecorKind.WEAPON_RACK}`, 4, buildWeaponRack, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.WATCHTOWER}`, 5, buildWatchtower, { originY: 0.9 }),
];
