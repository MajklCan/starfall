/**
 * Mawgrove (jungle map) enemy voxel models — model-jungle agent.
 *
 * Four rigs, each authored in a forward/side/z local frame and rotated into the
 * 8 game facings exactly like kingdoms' dark-villager rig (see snow-enemies.ts).
 * Fixed bake bounds per entity keep every anim frame registered to the same
 * sprite rectangle. All dither is the deterministic spatial hash `vhash`
 * (imported from props-temperate) — no Math.random, no wall-clock — so re-bakes
 * are byte-stable. Every colour comes from PALETTE.
 *
 *   STALKER PANTHER   — sleek low-slung jungle cat: dappled near-black coat,
 *                       amber eyes, long tail, bounding stride + pounce
 *   THORNKIN DARTER   — lean plant-humanoid hunter: bark body, vine limbs,
 *                       thorn spines, blow-tube raised + puffed on the strike
 *   STRANGLER MAWVINE — rooted carnivore: coiled-vine body, bulbous fanged maw,
 *                       bioluminescent gullet, tendrils that wind up then lash
 *   KORRGAX (BOSS)    — colossal silverback ape: dark-grey fur, pale chest,
 *                       huge knuckle-fists, bone necklace, gold brow-ring,
 *                       knuckle-walk + telegraphed ground-pound
 */

import type { Voxel } from '../voxel-render';
import type { EntityModelEntry, Facing8 } from '../model-types';
import { ENTITY_ANIMS } from '../model-types';
import { PALETTE as P } from '../palette';
import { vhash } from './props-temperate';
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

/** A flat colour, or a deterministic per-voxel picker (local f,s,z coords). */
type Picker = (f: number, s: number, z: number) => number;
type PutFn = (forward: number, side: number, z: number, c: number) => void;
type BoxFn = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: number) => void;
type LineFn = BoxFn;
type BoxCFn = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: Picker) => void;
type LineCFn = BoxCFn;

interface Rig {
  put: PutFn;
  box: BoxFn;
  line: LineFn;
  /** box() filled by a per-voxel colour picker (deterministic dither). */
  boxC: BoxCFn;
  /** line() filled by a per-voxel colour picker (deterministic dither). */
  lineC: LineCFn;
  voxels: () => Voxel[];
}

/** Local rig: `forward` along the facing, `side` to its right, `z` up. Later puts win. */
function createRig(center: number, facing: Facing8): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: PutFn = (forward, side, z, c) => {
    if (z < 0) return;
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
  const boxC: BoxCFn = (f0, s0, z0, f1, s1, z1, c) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, c(f, s, z));
      }
    }
  };
  const lineC: LineCFn = (f0, s0, z0, f1, s1, z1, c) => {
    const steps = Math.max(Math.abs(f1 - f0), Math.abs(s1 - s0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const f = Math.round(f0 + (f1 - f0) * t);
      const s = Math.round(s0 + (s1 - s0) * t);
      const z = Math.round(z0 + (z1 - z0) * t);
      put(f, s, z, c(f, s, z));
    }
  };
  return { put, box, line, boxC, lineC, voxels: () => Array.from(cells.values()) };
}

/**
 * Deterministic two/three-tone dither resolved per local voxel. The hash is
 * seeded on the LOCAL (forward,side,z) coords so a given body voxel keeps its
 * tone across facings and frames — stable, never random.
 */
function tone(
  f: number, s: number, z: number,
  base: number, dark: number,
  opts: { light?: number; lightOdds?: number; darkOdds?: number; salt?: number } = {}
): number {
  const { light, lightOdds = 1, darkOdds = 3, salt = 0 } = opts;
  const h = vhash(f, s, z, salt) % 10;
  if (light !== undefined && h >= 10 - lightOdds) return light;
  return h < darkOdds ? dark : base;
}

// ── Stalker Panther (kind 21) — low + long jungle cat, dappled coat, pounce ──

function buildStalkerPanther(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, boxC, lineC, voxels } = createRig(11, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const bound = anim === 'move' && frame % 2 === 0; // gathered bound (back arched)
  const crouch = anim === 'attack' && frame % 2 === 0; // coiled windup, low
  const pounce = anim === 'attack' && frame % 2 === 1; // claws + jaws thrust out
  const zB = crouch ? -1 : 0; // whole body drops into the coil
  const arch = bound ? 1 : 0; // spine humps on the gather

  // Dappled coat picker — near-black green-cast fur, darker rosette spots,
  // a touch of top-lit flank. Local coords keep spots fixed across frames.
  const coat = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.PANTHER_M, P.PANTHER_D, { light: P.PANTHER_L, lightOdds: 2, darkOdds: 3, salt: 7 });

  // Legs — diagonal pairs alternate at a run; the crouch/pounce brace the fronts.
  const legs = [
    { f: -3, s: -1, phase: 1 },
    { f: -3, s: 1, phase: -1 },
    { f: 3, s: -1, phase: -1 },
    { f: 3, s: 1, phase: 1 },
  ] as const;
  for (const leg of legs) {
    const front = leg.f > 0;
    const braced = (crouch || pounce) && front;
    let footF = leg.f + (braced ? (pounce ? 2 : 0) : stride * leg.phase);
    if (bound && front) footF = leg.f + 1; // reaching forelimbs on the bound
    const footZ = stride !== 0 && leg.phase !== stride && !bound ? 1 : 0;
    put(footF, leg.s, footZ, P.PANTHER_D); // dark paw
    put(footF, leg.s, footZ + 1, coat(footF, leg.s, footZ + 1));
    put(leg.f, leg.s, 2 + zB, coat(leg.f, leg.s, 2 + zB));
  }

  // Long low body: deep chest forward, slim waist, haunch hump at the rear. The
  // bound arches the mid-spine up a row.
  boxC(-4, -1, 3 + zB, 4, 1, 4 + zB, coat);
  boxC(-4, -1, 5 + zB + arch, 1, 1, 5 + zB + arch, coat); // spine line
  boxC(2, -1, 5 + zB, 4, 1, 6 + zB, coat); // raised shoulders/chest
  boxC(-4, -1, 5 + zB, -3, 1, 6 + zB, coat); // rear haunch hump
  // Shaded underbelly.
  box(-3, -1, 3 + zB, 3, 1, 3 + zB, P.PANTHER_D);

  // Long heavy tail: lashed up at rest / on the coil, streaming flat at a run.
  if (stride !== 0) {
    lineC(-4, 0, 4, -8, 0, 5, coat);
    put(-8, 0, 5, P.PANTHER_D);
  } else {
    lineC(-4, 0, 4 + zB, -6, 0, 6 + zB, coat);
    lineC(-6, 0, 6 + zB, -7, 0, 8 + zB, coat);
    put(-7, 0, 9 + zB, P.PANTHER_D); // curled tip
  }

  // Neck + head. The pounce stretches the neck forward & low; the crouch tucks it.
  const headF = pounce ? 7 : crouch ? 5 : 6;
  const headZ = (pounce ? 4 : 5) + zB;
  lineC(4, -1, 5 + zB, headF - 1, -1, headZ + 1, coat); // neck L
  lineC(4, 1, 5 + zB, headF - 1, 1, headZ + 1, coat); // neck R
  boxC(headF - 1, -1, headZ, headF, 1, headZ + 2, coat); // skull
  // Small rounded feline ears (low + forward, not the wolf's tall points).
  put(headF - 1, -1, headZ + 3, P.PANTHER_M);
  put(headF - 1, 1, headZ + 3, P.PANTHER_M);
  // Cheek ruff + dark muzzle.
  put(headF, -1, headZ + 1, P.PANTHER_L);
  put(headF, 1, headZ + 1, P.PANTHER_L);
  put(headF + 1, 0, headZ, P.PANTHER_D); // nose tip
  put(headF + 1, 0, headZ + 1, P.PANTHER_M);
  // Amber eyeshine.
  put(headF, -1, headZ + 2, P.AMBER_EYE);
  put(headF, 1, headZ + 2, P.AMBER_EYE);

  if (pounce) {
    // Open jaws — bone fangs above & below, dark gullet between.
    put(headF + 2, 0, headZ + 1, P.PANTHER_M);
    put(headF + 2, 0, headZ + 2, P.BONE); // upper fang
    put(headF + 2, 0, headZ, P.PANTHER_D); // mouth gap
    put(headF + 2, 0, headZ - 1, P.BONE); // lower fang
    // Forepaws raked forward, claws bared.
    for (const s of [-1, 1] as const) {
      lineC(4, s, 5 + zB, 6, s * 2, 3, coat);
      put(7, s * 2, 3, P.PANTHER_D);
      put(8, s * 2, 3, P.BONE); // claw
      put(8, s * 2, 4, P.BONE);
    }
  }

  return voxels();
}

// ── Thornkin Darter (kind 22) — plant-humanoid blowpipe hunter ──────────────

function buildThornkinDarter(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, boxC, line, lineC, voxels } = createRig(9, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const stalk = anim === 'move'; // a low, prowling lean while moving
  const lean = stalk ? 1 : 0;
  const raise = anim === 'attack' && frame % 2 === 0; // tube brought to the lips
  const puff = anim === 'attack' && frame % 2 === 1; // cheeks puff, dart looses

  // Vine-green dapple for the supple limbs; bark dapple for the rigid trunk.
  const vine = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.VINE_GREEN, P.VINE_GREEN_D, { light: P.JUNGLE_FERN_L, lightOdds: 1, darkOdds: 3, salt: 3 });
  const bark = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.JUNGLE_BARK_M, P.JUNGLE_BARK_D, { light: P.JUNGLE_BARK_L, lightOdds: 2, darkOdds: 3, salt: 5 });

  // Vine-green legs, splayed-root feet, striding along the facing axis.
  for (const side of [-1, 1] as const) {
    const footF = stride * side;
    put(footF, side, 0, P.JUNGLE_BARK_D); // gnarled root foot
    put(footF + 1, side, 0, P.JUNGLE_BARK_D); // toe-root reaching forward
    lineC(0, side, 1, footF, side, 1, vine);
    boxC(0, side, 2, 0, side, 4, vine);
  }

  // Bark trunk leaning into the stalk; ribbed plating, a knot at the navel.
  boxC(-1 + lean, -1, 5, 0 + lean, 1, 11, bark);
  put(1 + lean, 0, 8, P.JUNGLE_BARK_D); // navel knot
  put(1 + lean, -1, 10, P.JUNGLE_BARK_L); // chest plates catch light
  put(1 + lean, 1, 6, P.JUNGLE_BARK_L);
  // Thorn spines bristling off the spine and shoulders — the signature read.
  put(-2 + lean, 0, 11, P.BONE);
  put(-2 + lean, 0, 9, P.BONE);
  put(-2 + lean, -1, 12, P.BONE);
  put(-2 + lean, 1, 12, P.BONE);
  put(-1 + lean, -2, 11, P.BONE); // shoulder thorns
  put(-1 + lean, 2, 11, P.BONE);

  // A few sprouting fern fronds at the collar.
  put(-1 + lean, -1, 12, P.JUNGLE_FERN_M);
  put(-1 + lean, 1, 12, P.JUNGLE_FERN_M);

  // Head: narrow seed-pod skull with leaf-frill crest and slit amber eyes.
  boxC(0 + lean, -1, 12, 1 + lean, 1, 14, bark);
  put(1 + lean, -1, 13, P.AMBER_EYE); // slit eyes
  put(1 + lean, 1, 13, P.AMBER_EYE);
  put(2 + lean, 0, 12, P.JUNGLE_BARK_D); // jutting jaw
  // Leaf-frill crest sweeping back off the crown.
  put(0 + lean, 0, 15, P.JUNGLE_FERN_L);
  put(-1 + lean, -1, 15, P.JUNGLE_FERN_M);
  put(-1 + lean, 1, 15, P.JUNGLE_FERN_M);
  put(-2 + lean, 0, 14, P.JUNGLE_FERN_D);

  // Off (+side) arm braces the long blow-tube near the muzzle in every pose.
  // The blow-tube: a hollow reed held two-handed, angled per stance.
  if (raise || puff) {
    // Tube brought level to the lips and aimed dead ahead down the facing.
    lineC(0 + lean, 2, 9, 2 + lean, 1, 13, vine); // off arm up
    lineC(0 + lean, -2, 9, 2 + lean, -1, 13, vine); // near arm up
    put(2 + lean, 1, 13, P.SKIN_GREEN);
    put(2 + lean, -1, 13, P.SKIN_GREEN);
    line(2 + lean, 0, 13, 6 + lean, 0, 13, P.JUNGLE_BARK_L); // reed tube forward
    put(6 + lean, 0, 13, P.JUNGLE_BARK_D); // muzzle of the tube
    if (puff) {
      // Cheeks puffed (bright), dart bursting from the tube.
      put(1 + lean, -1, 13, P.JUNGLE_FERN_L);
      put(1 + lean, 1, 13, P.JUNGLE_FERN_L);
      put(7 + lean, 0, 13, P.BONE); // dart in flight
      put(8 + lean, 0, 13, P.JUNGLE_FERN_L); // toxin glint
    }
  } else {
    // Idle / stalk: tube carried low across the body, near hand on the grip.
    lineC(0 + lean, 2, 8, 2 + lean, 1, 6, vine);
    put(2 + lean, 1, 5, P.SKIN_GREEN);
    line(-1 + lean, -1, 5, 4 + lean, 1, 7, P.JUNGLE_BARK_L); // reed slung low
    put(4 + lean, 1, 7, P.JUNGLE_BARK_D);
    lineC(0 + lean, -2, 9, 1 + lean, -1, 6, vine); // near arm down
    put(1 + lean, -1, 5, P.SKIN_GREEN);
  }

  return voxels();
}

// ── Strangler Mawvine (kind 23) — rooted carnivorous plant brute ────────────

function buildStranglerMawvine(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, boxC, lineC, voxels } = createRig(12, facing);
  const sway = anim === 'move' && frame % 2 === 1 ? 1 : 0; // undulating shuffle
  const windup = anim === 'attack' && frame % 2 === 0; // tendrils coil back
  const lash = anim === 'attack' && frame % 2 === 1; // tendrils whip forward
  const gape = lash ? 2 : windup ? -1 : 0; // maw opens wide on the strike

  // Coiled-vine body dapple; gullet flesh; bioluminescent throat glow.
  const coil = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.VINE_GREEN, P.VINE_GREEN_D, { light: P.MOSS_L, lightOdds: 1, darkOdds: 4, salt: 11 });

  // Splayed root anchor fanning out at the base (rooted — no legs).
  for (const [rf, rs] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, -2], [2, -2], [-2, 2]] as const) {
    put(rf, rs, 0, P.JUNGLE_BARK_D);
    put(Math.round(rf * 0.5), Math.round(rs * 0.5), 1, P.JUNGLE_BARK_M);
  }
  box(-1, -1, 0, 1, 1, 1, P.JUNGLE_BARK_M); // stump base

  // Thick coiled-vine stalk, front-heavy: leans forward and bulges toward the
  // top where the maw-head sits. A visible coil wrap spirals up the trunk.
  boxC(-1, -2, 2, 2, 2, 9, coil);
  boxC(0, -2, 9, 3, 2, 12, coil); // front-heavy upper bulge
  // Coil-wrap ridges (deterministic by height, reads as a wound vine).
  for (const z of [3, 5, 7, 10] as const) {
    const off = z % 4 === 0 ? 1 : -1;
    put(2 + sway, off * 2, z, P.VINE_GREEN_D);
    put(-1, off * -2, z, P.MOSS_M);
  }

  // ── Bulbous fanged maw-head, front-heavy, atop the stalk ──────────────────
  const mawF = 2; // sits forward
  const mawZ = 12;
  // Outer pod shell.
  boxC(mawF - 1, -2, mawZ, mawF + 2, 2, mawZ + 4, coil);
  put(mawF + 2, -2, mawZ + 2, P.MOSS_L); // lit cheeks of the pod
  put(mawF + 2, 2, mawZ + 2, P.MOSS_L);
  // The upper lip lifts on the gape; lower jaw drops.
  const upper = mawZ + 4 + (gape > 0 ? 1 : 0);
  const lower = mawZ + (gape > 0 ? -1 : 0);
  boxC(mawF + 2, -1, upper, mawF + 3, 1, upper, coil); // upper lip
  box(mawF + 2, -1, lower, mawF + 3, 1, lower, P.JUNGLE_BARK_D); // lower jaw
  // Ring of bone fangs around the rim.
  for (const s of [-1, 0, 1] as const) {
    put(mawF + 3, s, upper - 1, P.BONE); // upper fangs
    put(mawF + 3, s, lower + 1, P.BONE); // lower fangs
  }
  // Bioluminescent gullet glowing inside the open maw.
  if (gape >= 0) {
    box(mawF + 1, -1, lower + 1, mawF + 2, 1, upper - 1, P.MAW_FLESH_D);
    put(mawF + 2, 0, mawZ + 2, P.MAW_FLESH);
    put(mawF + 1, 0, mawZ + 2, P.FUNGAL_GLOW); // glowing core
    if (lash) {
      put(mawF + 2, -1, mawZ + 2, P.FUNGAL_GLOW);
      put(mawF + 2, 1, mawZ + 2, P.FUNGAL_GLOW);
      put(mawF + 1, 0, mawZ + 1, P.MAW_FLESH);
    }
  } else {
    // Closed maw on the windup — fleshy seam showing.
    put(mawF + 3, 0, mawZ + 2, P.MAW_FLESH);
  }

  // ── Strangling tendril arms from the upper stalk ──────────────────────────
  if (windup) {
    // Coiled back, gathering — tendrils curl up and behind the head.
    for (const s of [-1, 1] as const) {
      lineC(0, s * 2, 9, -3, s * 2, 13, coil);
      put(-3, s * 2, 14, P.JUNGLE_FERN_M); // leafy tendril tip cocked back
      put(-3, s * 3, 13, P.VINE_GREEN_D);
    }
  } else if (lash) {
    // Whip forward past the maw — barbed tips reaching out front.
    for (const s of [-1, 1] as const) {
      lineC(1, s * 2, 9, 6, s, 9, coil);
      put(7, s, 9, P.JUNGLE_BARK_D); // barb
      put(8, s, 9, P.BONE);
      put(7, s, 10, P.JUNGLE_FERN_M);
    }
  } else {
    // Idle / shuffle: tendrils drape low and outward, swaying with the body.
    for (const s of [-1, 1] as const) {
      lineC(0, s * 2, 8, 3 + sway, s * 3, 4, coil);
      put(3 + sway, s * 3, 3, P.VINE_GREEN_D);
      put(4 + sway, s * 3, 3, P.JUNGLE_FERN_M); // leafy hand
    }
  }

  return voxels();
}

// ── Mawkin Howler (kind 25) — a tiny, weak swarm MONKEY: a big-headed primate
// with a PALE FACE + amber eyes, ears, a curling tail and long arms. Crouches,
// then springs in a screeching pounce. Korrgax's troop, in miniature. ──

function buildMawkinHowler(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, boxC, lineC, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const crouch = anim === 'attack' && frame % 2 === 0; // coils to spring
  const leap = anim === 'attack' && frame % 2 === 1; // flung forward, mouth open
  const bz = crouch ? -1 : 0;

  const fur = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.APE_FUR, P.APE_FUR_D, { darkOdds: 3, salt: 31 });
  const pale = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.APE_CHEST, P.APE_FUR, { darkOdds: 2, salt: 33 });

  // Little legs (scamper on the move).
  for (const dir of [-1, 1] as const) {
    const footF = leap ? -1 : crouch ? 0 : stride * dir;
    put(footF, dir, 0, P.APE_SKIN);
    lineC(0, dir, 2 + bz, footF, dir, 0, fur);
  }

  // Small hunched body + a hint of pale belly.
  boxC(-1, -1, 2 + bz, 1, 1, 5 + bz, fur);
  lineC(1, 0, 3 + bz, 1, 0, 4 + bz, pale);

  // Curling tail arcing up + back — the unmistakable monkey signal.
  lineC(-1, 0, 3 + bz, -3, 0, 4, fur);
  lineC(-3, 0, 4, -2, 0, 6, fur);
  put(-2, 0, 7, P.APE_FUR_D);

  // Long thin arms.
  for (const dir of [-1, 1] as const) {
    const s = dir * 2;
    if (leap) {
      lineC(0, s, 5, 3, dir, 3, fur); // flung forward to grab
      put(3, dir, 3, P.APE_SKIN);
    } else if (crouch) {
      lineC(0, s, 4, 1, s, 1, fur); // coiled under
      put(1, s, 1, P.APE_SKIN);
    } else {
      const r = 2 + (stride !== 0 ? (dir === 1 ? stride : -stride) : 0);
      lineC(0, s, 5, r, dir, 0, fur); // long arm to the ground
      put(r, dir, 0, P.APE_SKIN);
    }
  }

  // BIG head with a PALE FACE — eyes, ears, crown tuft. The monkey read.
  const hz = 6 + bz;
  boxC(0, -1, hz, 1, 1, hz + 2, fur); // furred head
  boxC(2, -1, hz, 2, 1, hz + 1, pale); // pale face patch (front)
  put(2, -1, hz + 1, P.AMBER_EYE); // eyes
  put(2, 1, hz + 1, P.AMBER_EYE);
  put(2, 0, hz, leap ? P.APE_SKIN : P.APE_FUR_D); // mouth (open on the leap)
  put(0, -2, hz, P.APE_FUR_D); // ears
  put(0, 2, hz, P.APE_FUR_D);
  put(0, 0, hz + 2, P.APE_FUR_D); // crown tuft

  return voxels();
}

// ── Korrgax (kind 24, BOSS) — the alpha of the troop: a SILVERBACK MONKEY.
// Smaller + clearly primate: a big PALE FACE (amber eyes, gold ring, heavy brow),
// rounded ears, a thick curling TAIL, long ground-reaching arms, a silver back,
// bone necklace. Same creature as the Mawkin, scaled to a boss. ──

function buildKorrgax(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, boxC, line, lineC, voxels } = createRig(13, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0; // rears up, arms hauled back
  const smash = anim === 'attack' && frame % 2 === 1; // arms driven down-forward
  const rear = windup ? 1 : 0;

  const fur = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.APE_FUR, P.APE_FUR_D, { darkOdds: 3, salt: 17 });
  const silver = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.APE_SILVER, P.APE_FUR, { light: P.APE_SILVER, lightOdds: 4, darkOdds: 1, salt: 19 });
  const pale = (f: number, s: number, z: number): number =>
    tone(f, s, z, P.APE_CHEST, P.APE_FUR, { darkOdds: 2, salt: 23 });

  /** A thick limb (≈3 wide × 2 deep) from a→b. */
  const limb = (
    f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: Picker
  ): void => {
    for (const ds of [-1, 0, 1] as const) {
      for (const dz of [0, 1] as const) lineC(f0, s0 + ds, z0 + dz, f1, s1 + ds, z1 + dz, c);
    }
  };

  // Short bent legs, planted wide.
  for (const dir of [-1, 1] as const) {
    const sLo = dir < 0 ? -3 : 1;
    const sHi = dir < 0 ? -1 : 3;
    const footF = smash ? 2 : stride * dir;
    box(footF, sLo, 0, footF + 1, sHi, 1, P.APE_SKIN);
    boxC(0, sLo, 2, 1, sHi, 4, fur);
  }

  // Compact torso + a broad pale belly + a bone necklace at the collar.
  boxC(-2, -3, 3, 1, 3, 9, fur); // trunk
  boxC(2, -2, 4, 2, 2, 8, pale); // pale belly / chest (front)
  for (const s of [-2, -1, 0, 1, 2] as const) put(2, s, 9 - Math.abs(s), P.BONE); // necklace
  put(2, 0, 8, P.BONE_D);

  // Curling tail arcing up + back.
  limb(-3, 0, 4, -5, 0, 7, fur);
  lineC(-5, 0, 8, -4, 0, 10, fur);
  put(-4, 0, 11, P.APE_FUR_D);

  // SILVER mantle over the shoulders / upper back — set BEHIND + below the head
  // so it reads as a silverback's saddle, never a block on top of the face.
  boxC(-3, -3, 8, 0, 3, 10, silver); // silver shoulders
  boxC(-3, -2, 10, -1, 2, 11, silver); // back crown receding behind the head
  put(0, -3, 10, P.APE_FUR_D); // shoulder tufts
  put(0, 3, 10, P.APE_FUR_D);

  // ── HEAD on top — the crowning feature. A big round skull with a clear PALE
  // FACE forward: amber eyes, dark brow, flat nose, a gold crown-band + crest.
  // This is the whole point: the FACE is what reads as a primate, so it leads. ──
  const hz = 10 + rear;
  boxC(0, -2, hz + 2, 2, 2, hz + 5, fur); // furred round skull (top + sides)
  boxC(3, -1, hz, 3, 1, hz + 3, pale); // pale face wall (front)
  put(3, 0, hz - 1, P.APE_SKIN); // jutting chin / muzzle
  for (const s of [-1, 0, 1] as const) put(3, s, hz + 3, P.APE_FUR_D); // heavy brow ridge
  put(3, -1, hz + 2, P.AMBER_EYE); // big amber eyes
  put(3, 1, hz + 2, P.AMBER_EYE);
  put(3, 0, hz + 1, P.APE_SKIN); // flat nose
  line(3, -1, hz + 4, 3, 1, hz + 4, P.GOLD); // gold crown-band over the brow
  put(1, 0, hz + 5, P.APE_FUR_D); // sagittal crest
  put(0, -3, hz + 2, P.APE_FUR_D); // rounded ears
  put(0, 3, hz + 2, P.APE_FUR_D);

  // ── Long arms hanging from the shoulders down past the body (monkey arms). ──
  for (const dir of [-1, 1] as const) {
    const sh = dir * 3;
    if (windup) {
      limb(0, sh, 9, 2, dir * 4, 13, fur); // hauled up + out
      box(2, dir * 4 - 1, 13, 3, dir * 4 + 1, 15, P.APE_SKIN); // raised fist
    } else if (smash) {
      limb(0, sh, 9, 5, dir * 3, 1, fur); // driven down-forward
      box(5, dir * 3 - 1, 0, 6, dir * 3 + 1, 2, P.APE_SKIN); // grounded fist
    } else {
      const reach = 4 + (stride !== 0 ? (dir === 1 ? stride : -stride) : 0);
      limb(0, sh, 9, reach, dir * 4, 1, fur); // hang to the ground
      box(reach, dir * 4 - 1, 0, reach + 1, dir * 4 + 1, 1, P.APE_SKIN); // knuckle-hand
    }
  }
  if (smash) {
    put(7, 0, 0, P.JUNGLE_FERN_M);
    put(7, -2, 1, P.MOSS_L);
  }

  return voxels();
}

// ── Manifest export ─────────────────────────────────────────────────────────

export type JungleEnemyModelEntry = EntityModelEntry & { enemyKind: EnemyKindIdValue };

export const ENTITY_MODELS: JungleEnemyModelEntry[] = [
  {
    enemyKind: EnemyKindId.STALKER_PANTHER,
    keyPrefix: 'vx-stalker-panther',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 22, minY: 0, maxY: 22, minZ: 0, maxZ: 11 },
    originY: 0.85,
    build: buildStalkerPanther,
  },
  {
    enemyKind: EnemyKindId.THORNKIN_DARTER,
    keyPrefix: 'vx-thornkin-darter',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 18, minY: 0, maxY: 18, minZ: 0, maxZ: 16 },
    originY: 0.85,
    build: buildThornkinDarter,
  },
  {
    enemyKind: EnemyKindId.STRANGLER_MAWVINE,
    keyPrefix: 'vx-strangler-mawvine',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: { minX: 0, maxX: 24, minY: 0, maxY: 24, minZ: 0, maxZ: 18 },
    originY: 0.86,
    build: buildStranglerMawvine,
  },
  {
    enemyKind: EnemyKindId.KORRGAX_BOSS,
    keyPrefix: 'vx-korrgax',
    anims: { ...ENTITY_ANIMS },
    voxelW: 5, // smaller than before — an agile silverback monkey, not a giant slab
    bounds: { minX: 0, maxX: 26, minY: 0, maxY: 26, minZ: 0, maxZ: 19 },
    originY: 0.86,
    build: buildKorrgax,
  },
  {
    enemyKind: EnemyKindId.MAWKIN_HOWLER,
    keyPrefix: 'vx-mawkin-howler',
    anims: { ...ENTITY_ANIMS },
    voxelW: 4, // tiny swarm monkey
    bounds: { minX: 0, maxX: 20, minY: 0, maxY: 20, minZ: 0, maxZ: 10 },
    originY: 0.85,
    build: buildMawkinHowler,
  },
];
