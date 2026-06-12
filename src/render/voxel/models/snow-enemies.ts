/**
 * Frostpeak (snow map) enemy voxel models — model-snow agent.
 *
 * Four rigs, each authored in a forward/side/z local frame and rotated into the
 * 8 game facings exactly like kingdoms' dark-villager rig. Fixed bake bounds per
 * entity keep all anim frames registered to the same sprite rectangle.
 *
 *   FROST WOLF        — low + long white wolf, jagged ice spines, frost breath
 *   NORTHMAN RAIDER   — burly axe-thrower: fur cloak, horned helm, round shield
 *   ICE WRAITH        — hovering specter: tattered ice robe, skull, shard halo
 *   FROST GIANT JARL  — boss: pale-blue giant, pelt mantle, huge ice club slam
 */

import type { Voxel } from '../voxel-render';
import type { EntityModelEntry, Facing8 } from '../model-types';
import { ENTITY_ANIMS } from '../model-types';
import { PALETTE as P } from '../palette';
import { EnemyKindId, type EnemyKindIdValue } from '../../../sim/ids';

// ── Shared local-frame rig ──────────────────────────────────────────────────

const FACING_VECTOR: Record<Facing8, { fx: number; fy: number }> = {
  E: { fx: 1, fy: 0 },
  SE: { fx: 1, fy: 1 },
  S: { fx: 0, fy: 1 },
  SW: { fx: -1, fy: 1 },
  W: { fx: -1, fy: 0 },
  NW: { fx: -1, fy: -1 },
  N: { fx: 0, fy: -1 },
  NE: { fx: 1, fy: -1 },
};

type PutFn = (forward: number, side: number, z: number, c: number) => void;
type BoxFn = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: number) => void;
type LineFn = BoxFn;

interface Rig {
  put: PutFn;
  box: BoxFn;
  line: LineFn;
  voxels: () => Voxel[];
}

/** Local rig: `forward` along the facing, `side` to its right, `z` up. Later puts win. */
function createRig(center: number, facing: Facing8): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: PutFn = (forward, side, z, c) => {
    const x = Math.round(center + forward * fx + side * sx);
    const y = Math.round(center + forward * fy + side * sy);
    cells.set(`${x},${y},${z}`, { x, y, z, color: c });
  };
  const box: BoxFn = (f0, s0, z0, f1, s1, z1, c) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, c);
      }
    }
  };
  const line: LineFn = (f0, s0, z0, f1, s1, z1, c) => {
    const steps = Math.max(Math.abs(f1 - f0), Math.abs(s1 - s0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      put(
        Math.round(f0 + (f1 - f0) * t),
        Math.round(s0 + (s1 - s0) * t),
        Math.round(z0 + (z1 - z0) * t),
        c
      );
    }
  };
  return { put, box, line, voxels: () => Array.from(cells.values()) };
}

// ── Frost Wolf (kind 4) — low + long, ice-spined, frost breath on the lunge ─

function buildFrostWolf(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const crouch = anim === 'attack' && frame % 2 === 0; // coiled windup
  const lunge = anim === 'attack' && frame % 2 === 1; // jaws + breath
  const zB = crouch ? -1 : 0; // whole body drops into the pounce

  // Legs — diagonal pairs alternate at a run; the pounce braces the front pair.
  const legs = [
    { f: -3, s: -1, phase: 1 },
    { f: -3, s: 1, phase: -1 },
    { f: 2, s: -1, phase: -1 },
    { f: 2, s: 1, phase: 1 },
  ];
  for (const leg of legs) {
    const braced = (crouch || lunge) && leg.f > 0;
    const footF = leg.f + (braced ? 1 : stride * leg.phase);
    const footZ = stride !== 0 && leg.phase !== stride ? 1 : 0;
    put(footF, leg.s, footZ, P.FUR_WHITE_D);
    put(leg.f, leg.s, 1, P.FUR_WHITE_D);
    put(leg.f, leg.s, 2 + zB, P.FUR_WHITE);
  }

  // Long low body, deeper chest, shaded belly, haunch hump at the rear.
  box(-4, -1, 3 + zB, 2, 1, 5 + zB, P.FUR_WHITE);
  box(-4, -1, 3 + zB, 2, 1, 3 + zB, P.FUR_WHITE_D);
  box(1, -1, 3 + zB, 3, 1, 6 + zB, P.FUR_WHITE);
  box(1, -1, 3 + zB, 3, 1, 3 + zB, P.FUR_WHITE_D);
  box(-4, -1, 4 + zB, -3, 1, 6 + zB, P.FUR_WHITE);
  // Shoulder + flank fur tufts break up the slab.
  put(1, -2, 5 + zB, P.FUR_WHITE_D);
  put(1, 2, 5 + zB, P.FUR_WHITE_D);
  put(-3, -2, 5 + zB, P.FUR_WHITE_D);
  put(-3, 2, 5 + zB, P.FUR_WHITE_D);

  // Jagged ice spines along the spine — the Frostpeak signature silhouette.
  put(-3, 0, 7 + zB, P.ICE_L);
  put(-2, 0, 6 + zB, P.ICE_M);
  put(-1, 0, 6 + zB, P.ICE_L);
  put(-1, 0, 7 + zB, P.ICE_L);
  put(0, 0, 6 + zB, P.ICE_M);
  put(1, 0, 7 + zB, P.ICE_L);
  put(2, 0, 7 + zB, P.ICE_M);

  // Tail: curled up at rest, streaming flat at a run.
  if (stride !== 0) {
    line(-5, 0, 4, -7, 0, 4, P.FUR_WHITE);
    put(-7, 0, 4, P.FUR_WHITE_D);
  } else {
    put(-5, 0, 4 + zB, P.FUR_WHITE);
    put(-6, 0, 5 + zB, P.FUR_WHITE);
    put(-6, 0, 6 + zB, P.FUR_WHITE_D);
  }

  // Neck + head. The lunge stretches the neck forward; the windup tucks it.
  const headF = lunge ? 6 : crouch ? 4 : 5;
  const headZ = 5 + zB;
  box(3, -1, 4 + zB, 4, 1, 6 + zB, P.FUR_WHITE);
  box(headF - 1, -1, headZ, headF, 1, headZ + 2, P.FUR_WHITE);
  put(headF - 1, -1, headZ + 3, P.FUR_WHITE_D); // ears
  put(headF - 1, 1, headZ + 3, P.FUR_WHITE_D);
  put(headF - 1, -2, headZ + 1, P.FUR_WHITE_D); // cheek ruff
  put(headF - 1, 2, headZ + 1, P.FUR_WHITE_D);
  put(headF, -1, headZ + 2, P.ICE_M); // pale glowing eyes
  put(headF, 1, headZ + 2, P.ICE_M);

  if (lunge) {
    // Open jaws: upper muzzle, bone fang, dropped lower jaw, gap = dark mouth.
    put(headF + 1, 0, headZ + 1, P.FUR_WHITE);
    put(headF + 2, 0, headZ + 1, P.FUR_WHITE);
    put(headF + 2, 0, headZ, P.BONE);
    put(headF + 1, 0, headZ - 1, P.FUR_WHITE_D);
    put(headF + 2, 0, headZ - 1, P.FUR_WHITE_D);
    // Frost-breath cone bursting out ahead of the bite.
    put(headF + 3, 0, headZ, P.ICE_L);
    put(headF + 3, -1, headZ + 1, P.SNOW_L);
    put(headF + 3, 1, headZ, P.SNOW_L);
    put(headF + 2, 0, headZ + 2, P.SNOW_L);
  } else {
    // Closed muzzle with an iron-dark nose tip.
    put(headF + 1, 0, headZ, P.FUR_WHITE_D);
    put(headF + 1, 0, headZ + 1, P.FUR_WHITE);
    put(headF + 2, 0, headZ + 1, P.IRON);
  }

  return voxels();
}

// ── Northman Raider (kind 5) — fur cloak, horned helm, shield, thrown axe ──

/** Spinning throwing axe: short haft + steel head, drawn at a local offset. */
function putAxe(put: PutFn, line: LineFn, f: number, s: number, z: number): void {
  line(f, s, z, f, s, z + 2, P.WOOD_M);
  put(f + 1, s, z + 1, P.STEEL);
  put(f + 1, s, z + 2, P.STEEL);
}

function buildNorthmanRaider(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(8, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const release = anim === 'attack' && frame % 2 === 1;

  // Boots + trousered legs, striding along the facing axis.
  for (const side of [-1, 1] as const) {
    put(stride * side, side, 0, P.BOOTS);
    put(stride * side, side, 1, P.BOOTS);
    put(0, side, 2, P.LEATHER);
    put(0, side, 3, P.LEATHER);
  }

  // Mail torso, dark leather belt, iron buckle out front.
  box(-1, -1, 4, 0, 1, 8, P.MAIL);
  box(-1, -1, 4, 0, 1, 4, P.LEATHER_D);
  put(1, 0, 4, P.IRON);
  put(1, 0, 6, P.MAIL_D); // chest strap

  // Gray fur cloak: draped back panel + shoulder tufts + collar.
  box(-2, -1, 4, -2, 1, 9, P.FUR_GRAY);
  box(-2, -1, 4, -2, 1, 5, P.FUR_GRAY_D);
  put(0, -2, 8, P.FUR_GRAY);
  put(0, 2, 8, P.FUR_GRAY);
  put(-1, -2, 8, P.FUR_GRAY_D);
  put(-1, 2, 8, P.FUR_GRAY_D);
  put(0, -2, 6, P.MAIL); // thick upper arm under the cloak
  put(0, -2, 7, P.MAIL);

  // Head: weathered face, blond beard, iron cap, bone horns curving up-forward.
  put(0, 0, 9, P.SKIN);
  box(0, -1, 10, 1, 1, 11, P.SKIN);
  put(1, -1, 10, P.THATCH_M);
  put(1, 0, 10, P.THATCH_M);
  put(1, 1, 10, P.THATCH_M);
  put(1, 0, 9, P.THATCH_M); // braided chin
  put(1, -1, 11, P.IRON); // shadowed eyes under the brim
  put(1, 1, 11, P.IRON);
  box(0, -1, 12, 1, 1, 12, P.IRON);
  for (const side of [-1, 1] as const) {
    put(0, side * 2, 12, P.BONE);
    put(0, side * 2, 13, P.BONE);
    put(1, side * 2, 14, P.BONE);
  }

  // Round wooden shield on the left arm (side +2 plane), iron rim caps + boss.
  put(0, 2, 3, P.IRON);
  box(-1, 2, 4, 1, 2, 6, P.SHIELD_WOOD);
  put(-1, 2, 4, P.WOOD_D);
  put(1, 2, 6, P.WOOD_D);
  put(0, 2, 7, P.IRON);
  put(0, 3, 5, P.IRON);

  // Right arm + axe across the three poses.
  if (windup) {
    // Arm hauled up behind the head, axe cocked high.
    line(0, -2, 7, -1, -2, 11, P.MAIL);
    line(-1, -2, 11, 1, -2, 14, P.WOOD_M);
    put(-1, -2, 11, P.SKIN);
    put(2, -2, 14, P.STEEL);
    put(2, -2, 13, P.STEEL);
    put(1, -2, 15, P.STEEL);
  } else if (release) {
    // Follow-through: arm flung forward, axe spinning away mid-flight.
    line(0, -2, 7, 3, -1, 9, P.MAIL);
    put(3, -1, 9, P.SKIN);
    putAxe(put, line, 5, -1, 8);
  } else {
    // Idle/move: axe carried low at the side, arm swinging with the stride.
    line(0, -2, 7, 1 + stride, -2, 5, P.MAIL);
    put(1 + stride, -2, 4, P.SKIN);
    line(2 + stride, -2, 3, 2 + stride, -2, 7, P.WOOD_M);
    put(3 + stride, -2, 6, P.STEEL);
    put(3 + stride, -2, 7, P.STEEL);
  }

  return voxels();
}

// ── Ice Wraith (kind 6) — hovering specter, no legs, crystal shard halo ────

function buildIceWraith(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(8, facing);
  const zO = anim === 'move' && frame % 2 === 1 ? 1 : 0; // hover bob
  const gather = anim === 'attack' && frame % 2 === 0;
  const burst = anim === 'attack' && frame % 2 === 1;

  // Tattered robe tapering to nothing — hover gap below z3 stays empty.
  put(0, -1, 3 + zO, P.ICE_D); // ragged hem points
  put(-1, 1, 3 + zO, P.ICE_D);
  put(1, 0, 3 + zO, P.ICE_D);
  box(-1, -1, 4 + zO, 0, 1, 4 + zO, P.ICE_D);
  put(1, 0, 4 + zO, P.ICE_M); // front fold
  box(-1, -1, 5 + zO, 0, 1, 7 + zO, P.ICE_M);
  put(0, -1, 6 + zO, P.ICE_L); // rime streaks
  put(0, 1, 5 + zO, P.ICE_L);
  put(-1, 0, 7 + zO, P.ICE_D);
  box(-1, -1, 8 + zO, 0, 1, 8 + zO, P.ICE_L); // frosted shoulders

  // Bare skull with glowing crystal eyes and a dark grimace.
  box(0, -1, 9 + zO, 1, 1, 11 + zO, P.SKIN_PALE);
  put(1, -1, 10 + zO, P.CRYSTAL_L);
  put(1, 1, 10 + zO, P.CRYSTAL_L);
  put(1, 0, 9 + zO, P.ICE_D);

  // Floating shard halo orbiting above the skull.
  for (const [hf, hs] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
    put(hf, hs, 12 + zO, P.CRYSTAL_M);
    put(hf, hs, 13 + zO, P.CRYSTAL_L);
  }

  if (gather) {
    // Windup: claw arms raised wide, shards condensing over the halo.
    for (const side of [-1, 1] as const) {
      line(0, side * 2, 8, -1, side * 3, 11, P.ICE_M);
      put(-1, side * 3, 12, P.ICE_L);
    }
    put(1, 0, 13, P.CRYSTAL_L);
    put(0, 0, 14, P.CRYSTAL_L);
  } else if (burst) {
    // Strike: both claws thrust forward behind a shard burst.
    for (const side of [-1, 1] as const) {
      line(0, side * 2, 8, 3, side, 7, P.ICE_M);
      put(4, side, 7, P.ICE_L);
      put(4, side, 6, P.ICE_L);
    }
    put(3, 0, 8, P.CRYSTAL_L);
    put(5, -1, 7, P.ICE_L);
    put(5, 1, 8, P.ICE_L);
    put(5, 0, 9, P.CRYSTAL_L);
    put(4, 0, 6, P.SNOW_L);
  } else {
    // Idle/move: long claw arms trailing down-forward.
    for (const side of [-1, 1] as const) {
      line(0, side * 2, 8 + zO, 2, side * 2, 5 + zO, P.ICE_M);
      put(2, side * 2, 4 + zO, P.ICE_L);
      put(3, side * 2, 5 + zO, P.ICE_L);
    }
  }

  return voxels();
}

// ── Frost Giant Jarl (kind 7, BOSS) — pelt mantle, bone necklace, ice club ─

function buildFrostGiant(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(12, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 2 : -2) : 0;
  const raise = anim === 'attack' && frame % 2 === 0; // club overhead
  const slam = anim === 'attack' && frame % 2 === 1; // club into the ground
  const lean = slam ? 1 : 0; // upper body pitches into the slam

  // Massive fur-wrapped legs; the slam plants a staggered stance.
  for (const dir of [-1, 1] as const) {
    const sLo = dir < 0 ? -2 : 1;
    const sHi = dir < 0 ? -1 : 2;
    const footF = slam ? dir : raise ? 0 : stride * dir;
    box(footF - 1, sLo, 0, footF, sHi, 1, P.LEATHER);
    box(footF - 1, sLo, 2, footF, sHi, 2, P.FUR_GRAY_D);
    box(-1, sLo, 3, 0, sHi, 4, P.SKIN_PALE);
    box(-1, sLo, 5, 0, sHi, 7, P.SKIN_PALE);
    put(0, dir < 0 ? -2 : 2, 4, P.ICE_M); // frost-veined shins
  }

  // Hips, leather kilt, gold buckle.
  box(-1, -2, 8, 0, 2, 9, P.LEATHER);
  put(1, 0, 8, P.LEATHER);
  put(1, 0, 9, P.GOLD);

  // Pale-blue torso with frost shading, then the bone-tooth necklace in front.
  box(-1 + lean, -2, 10, 1 + lean, 2, 16, P.SKIN_PALE);
  box(-1 + lean, -3, 16, 1 + lean, 3, 18, P.SKIN_PALE); // shoulder mass
  put(1 + lean, -2, 12, P.ICE_M);
  put(1 + lean, 2, 14, P.ICE_M);
  put(-1 + lean, 1, 11, P.ICE_M);
  put(1 + lean, -2, 15, P.BONE);
  put(1 + lean, -1, 15, P.LEATHER_D);
  put(1 + lean, 0, 15, P.BONE);
  put(1 + lean, 1, 15, P.LEATHER_D);
  put(1 + lean, 2, 15, P.BONE);

  // White pelt mantle: shoulder cap + back drape + snow dusting on top.
  box(-2 + lean, -2, 12, -2 + lean, 2, 18, P.FUR_WHITE);
  box(-2 + lean, -2, 12, -2 + lean, 2, 13, P.FUR_WHITE_D);
  box(-1 + lean, -3, 19, 0 + lean, 3, 19, P.FUR_WHITE);
  put(0 + lean, -4, 17, P.FUR_WHITE_D); // tufts spilling over the arms
  put(0 + lean, 4, 17, P.FUR_WHITE_D);
  put(0 + lean, -2, 20, P.SNOW_L);
  put(-1 + lean, 1, 20, P.SNOW_L);
  put(0 + lean, 3, 20, P.SNOW_L);

  // Head: icicle beard, ice-lit eyes, iron crown band, bone horn stubs.
  box(0 + lean, -1, 20, 1 + lean, 1, 23, P.SKIN_PALE);
  put(1 + lean, -1, 20, P.ICE_L);
  put(1 + lean, 0, 20, P.ICE_L);
  put(1 + lean, 1, 20, P.ICE_L);
  put(1 + lean, 0, 19, P.ICE_M); // hanging icicle tips
  put(1 + lean, -1, 19, P.ICE_L);
  put(1 + lean, -1, 22, P.ICE_M);
  put(1 + lean, 1, 22, P.ICE_M);
  box(0 + lean, -1, 24, 1 + lean, 1, 24, P.IRON);
  put(1 + lean, 0, 24, P.GOLD);
  put(0 + lean, -2, 24, P.BONE);
  put(0 + lean, -2, 25, P.BONE);
  put(0 + lean, 2, 24, P.BONE);
  put(0 + lean, 2, 25, P.BONE);

  if (raise) {
    // Both arms hoist the club vertically overhead — the telegraph frame.
    for (const side of [-1, 1] as const) {
      line(0, side * 3, 17, 1, side, 22, P.SKIN_PALE);
      put(0, side * 2, 19, P.GOLD); // arm rings ride up with the arms
      box(1, side, 22, 1, side, 23, P.SKIN_PALE);
    }
    line(1, 0, 22, 2, 0, 25, P.ICE_D);
    box(1, -1, 26, 3, 1, 29, P.ICE_L);
    put(1, -1, 26, P.ICE_M);
    put(3, 1, 29, P.ICE_M);
    put(3, -1, 27, P.ICE_M);
    put(1, 1, 28, P.ICE_M);
  } else if (slam) {
    // Impact frame: arms driven down, club head buried, snow kicked up.
    for (const side of [-1, 1] as const) {
      line(lean, side * 3, 17, 3, side, 13, P.SKIN_PALE);
      put(1 + lean, side * 2, 16, P.GOLD);
      put(3, side, 12, P.SKIN_PALE);
    }
    line(3, 0, 13, 6, 0, 4, P.ICE_D);
    box(5, -1, 1, 7, 1, 4, P.ICE_L);
    put(5, -1, 1, P.ICE_M);
    put(7, 1, 4, P.ICE_M);
    put(7, -1, 2, P.ICE_D);
    put(8, 0, 0, P.ICE_L); // shatter debris
    put(7, -2, 0, P.SNOW_L);
    put(7, 2, 1, P.SNOW_L);
    put(9, 0, 1, P.SNOW_L);
    put(8, -1, 2, P.SNOW_L);
  } else {
    // Idle/move: left arm hangs with gold rings; club rests on the right shoulder.
    box(-1, -4, 13, 0, -4, 16, P.SKIN_PALE);
    box(0, -4, 10, 0, -4, 13, P.SKIN_PALE);
    put(0, -4, 15, P.GOLD); // bicep ring
    put(0, -4, 10, P.GOLD); // wrist ring
    put(0, -4, 9, P.SKIN_PALE);
    put(0, -4, 8, P.SKIN_PALE);
    box(-1, 4, 13, 0, 4, 16, P.SKIN_PALE);
    put(0, 4, 15, P.GOLD);
    line(0, 4, 13, 2, 4, 14, P.SKIN_PALE);
    line(3, 4, 13, -1, 4, 18, P.ICE_D); // haft over the shoulder
    box(2, 4, 14, 2, 4, 15, P.SKIN_PALE); // grip
    box(-4, 3, 18, -2, 5, 21, P.ICE_L); // resting club head
    put(-4, 3, 18, P.ICE_M);
    put(-2, 5, 21, P.ICE_M);
    put(-3, 4, 19, P.ICE_M);
    put(-3, 5, 20, P.ICE_D);
  }

  return voxels();
}

// ── Manifest export ─────────────────────────────────────────────────────────

export type SnowEnemyModelEntry = EntityModelEntry & { enemyKind: EnemyKindIdValue };

export const ENTITY_MODELS: SnowEnemyModelEntry[] = [
  {
    enemyKind: EnemyKindId.FROST_WOLF,
    keyPrefix: 'vx-frost-wolf',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 20, minY: 0, maxY: 20, minZ: 0, maxZ: 9 },
    originY: 0.85,
    build: buildFrostWolf,
  },
  {
    enemyKind: EnemyKindId.NORTHMAN_RAIDER,
    keyPrefix: 'vx-northman-raider',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 16, minY: 0, maxY: 16, minZ: 0, maxZ: 16 },
    originY: 0.85,
    build: buildNorthmanRaider,
  },
  {
    enemyKind: EnemyKindId.ICE_WRAITH,
    keyPrefix: 'vx-ice-wraith',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 16, minY: 0, maxY: 16, minZ: 0, maxZ: 15 },
    originY: 0.84,
    build: buildIceWraith,
  },
  {
    enemyKind: EnemyKindId.FROST_GIANT_BOSS,
    keyPrefix: 'vx-frost-giant',
    anims: { ...ENTITY_ANIMS },
    voxelW: 5,
    bounds: { minX: 0, maxX: 24, minY: 0, maxY: 24, minZ: 0, maxZ: 30 },
    originY: 0.86,
    build: buildFrostGiant,
  },
];
