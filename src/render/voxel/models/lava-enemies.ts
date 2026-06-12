/**
 * Cinderdeep (lava biome) enemy rigs — Fire Imp, Ash Cultist, Magma Golem,
 * and the Infernal Drake final boss.
 *
 * Authored like kingdoms' dark-villager rig: each model is built in a local
 * forward/side/z frame, rotated into all 8 facings via FACING_VECTOR, and
 * baked with FIXED per-entity bounds so animation frames never slide.
 * All colors come from PALETTE — no raw hex.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import {
  ENTITY_ANIMS,
  type EntityModelEntry,
  type Facing8,
  type VoxelBounds,
} from '../model-types';
import { EnemyKindId, type EnemyKindIdValue } from '@sim/ids';

// ── Shared local-frame rig tools ────────────────────────────────────────────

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

type PutFn = (forward: number, side: number, z: number, color: number) => void;
type SpanFn = (
  f0: number,
  s0: number,
  z0: number,
  f1: number,
  s1: number,
  z1: number,
  color: number
) => void;

interface Rig {
  put: PutFn;
  box: SpanFn;
  line: SpanFn;
  voxels: () => Voxel[];
}

/** Local forward/side/z frame centered at (center, center); dedups via Map. */
function makeRig(facing: Facing8, center: number): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: PutFn = (forward, side, z, color) => {
    const x = Math.round(center + forward * fx + side * sx);
    const y = Math.round(center + forward * fy + side * sy);
    const zi = Math.round(z);
    cells.set(`${x},${y},${zi}`, { x, y, z: zi, color });
  };

  const box: SpanFn = (f0, s0, z0, f1, s1, z1, color) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, color);
      }
    }
  };

  const line: SpanFn = (f0, s0, z0, f1, s1, z1, color) => {
    const steps = Math.max(
      Math.abs(f1 - f0),
      Math.abs(s1 - s0),
      Math.abs(z1 - z0),
      1
    );
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      put(f0 + (f1 - f0) * t, s0 + (s1 - s0) * t, z0 + (z1 - z0) * t, color);
    }
  };

  return { put, box, line, voxels: () => Array.from(cells.values()) };
}

function strideOf(anim: string, frame: number): number {
  return anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
}

// ── Fire Imp (kind 12) — small skittering demon, ~9 voxels tall ────────────

const IMP_CENTER = 8;
const IMP_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 16,
  minY: 0,
  maxY: 16,
  minZ: 0,
  maxZ: 10,
};

function buildFireImp(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = makeRig(facing, IMP_CENTER);
  const moving = anim === 'move';
  const stride = strideOf(anim, frame);

  // Stubby digitigrade legs with obsidian claw toes.
  for (const side of [-1, 1] as const) {
    const footF = stride * side;
    put(footF, side, 0, P.OBSIDIAN_D);
    put(footF + 1, side, 0, P.OBSIDIAN_D);
    put(0, side, 1, P.LAVA_M);
  }

  // Hunched ovoid torso: dark raised back, molten skin, bright belly cracks.
  box(-1, -1, 2, 1, 1, 4, P.LAVA_M);
  box(-2, -1, 3, -1, 1, 5, P.LAVA_D);
  put(1, 0, 2, P.LAVA_BRIGHT);
  put(1, -1, 3, P.LAVA_BRIGHT);
  put(1, 1, 3, P.LAVA_L);
  put(1, 0, 4, P.LAVA_BRIGHT);

  // Head jutting forward: snub snout, furnace eyes, swept-back obsidian horns.
  box(1, -1, 5, 2, 1, 6, P.LAVA_M);
  put(3, 0, 5, P.LAVA_D);
  put(2, -1, 6, P.LAVA_BRIGHT);
  put(2, 1, 6, P.LAVA_BRIGHT);
  line(1, -1, 7, -1, -2, 9, P.OBSIDIAN_D);
  line(1, 1, 7, -1, 2, 9, P.OBSIDIAN_D);

  if (anim === 'attack') {
    if (frame % 2 === 0) {
      // Windup: claw arms coiled high behind the shoulders, tail charged.
      for (const side of [-1, 1] as const) {
        line(0, side * 2, 5, -1, side * 3, 7, P.LAVA_M);
        put(-1, side * 3, 8, P.OBSIDIAN_D);
        put(-2, side * 3, 8, P.OBSIDIAN_D);
      }
      line(-2, 0, 3, -4, -1, 5, P.LAVA_D);
      line(-4, -1, 5, -5, -1, 7, P.LAVA_D);
      put(-5, -1, 8, P.EMBER);
    } else {
      // Strike: claws raked forward through a burst of flame.
      for (const side of [-1, 1] as const) {
        line(0, side * 2, 5, 3, side * 2, 3, P.LAVA_M);
        put(4, side * 2, 3, P.OBSIDIAN_D);
        put(5, side * 2, 3, P.OBSIDIAN_D);
        put(4, side, 4, P.OBSIDIAN_D);
      }
      put(4, 0, 4, P.LAVA_BRIGHT);
      put(5, 0, 5, P.LAVA_L);
      put(5, -1, 4, P.EMBER);
      put(5, 1, 4, P.EMBER);
      put(6, 0, 4, P.EMBER);
      put(6, -1, 5, P.LAVA_L);
      put(6, 1, 3, P.LAVA_L);
      // Tail snapped flat behind for balance.
      line(-2, 0, 3, -6, 1, 2, P.LAVA_D);
      put(-6, 1, 2, P.EMBER);
    }
  } else {
    const sw = moving ? stride : 0;
    // Dangling claw arms, counter-swinging the legs.
    line(0, -2, 5, -sw, -2, 2, P.LAVA_M);
    put(-sw, -2, 1, P.OBSIDIAN_D);
    line(0, 2, 5, sw, 2, 2, P.LAVA_M);
    put(sw, 2, 1, P.OBSIDIAN_D);
    // Whip tail curling up behind, ember-hot tip, swaying with the stride.
    const ts = moving ? stride : 1;
    line(-2, 0, 3, -4, ts, 2, P.LAVA_M);
    line(-4, ts, 2, -6, ts, 5, P.LAVA_D);
    put(-6, ts, 6, P.EMBER);
  }

  return voxels();
}

// ── Ash Cultist (kind 13) — hooded human zealot, ~13 voxels tall ───────────

const CULTIST_CENTER = 8;
const CULTIST_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 16,
  minY: 0,
  maxY: 16,
  minZ: 0,
  maxZ: 16,
};

function buildAshCultist(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = makeRig(facing, CULTIST_CENTER);
  const moving = anim === 'move';
  const stride = strideOf(anim, frame);

  // Floor-length black robe; hem flares wide and sways with the stride.
  box(-1, -1, 0, 1, 1, 3, P.TUNIC_BLACK);
  put(-1, -2, 0, P.TUNIC_BLACK);
  put(-1, 2, 0, P.TUNIC_BLACK);
  if (moving) {
    put(1, stride, 0, P.BOOTS); // boot peeking out mid-step
    put(-2, -stride, 0, P.TUNIC_BLACK); // trailing hem
    put(-2, -stride, 1, P.TUNIC_BLACK);
  }
  // Ember trim glowing along the hem.
  put(1, -1, 0, P.EMBER);
  put(1, 1, 0, P.EMBER);
  put(0, -2, 0, P.EMBER);
  put(0, 2, 0, P.EMBER);

  // Torso: rope belt, brass clasp, and the cult's ember flame-sigil.
  box(-1, -1, 4, 0, 1, 7, P.TUNIC_BLACK);
  box(-1, -1, 4, 0, 1, 4, P.LEATHER_D);
  put(1, 0, 4, P.BRASS);
  put(1, 0, 5, P.EMBER);
  put(1, -1, 6, P.EMBER);
  put(1, 1, 6, P.EMBER);
  put(1, 0, 7, P.LAVA_L);

  // Hooded head: pale ash face deep in a black cowl, ember eyes.
  put(0, 0, 8, P.ASH_L);
  box(0, -1, 9, 1, 0, 10, P.ASH_L);
  put(1, -1, 10, P.EMBER);
  put(1, 0, 10, P.EMBER);
  box(-1, -1, 9, -1, 1, 11, P.TUNIC_BLACK);
  box(0, -1, 11, 1, 0, 11, P.TUNIC_BLACK);
  put(2, -1, 11, P.TUNIC_BLACK); // brim overhanging the face
  put(2, 0, 11, P.TUNIC_BLACK);
  put(0, 0, 12, P.TUNIC_BLACK); // hood point trailing back
  put(-1, 0, 12, P.TUNIC_BLACK);
  put(-2, 0, 11, P.TUNIC_BLACK);
  put(-3, 0, 10, P.EMBER); // ember bead on the hood tassel

  if (anim === 'attack') {
    if (frame % 2 === 0) {
      // Windup: hands cupped at the chest, the fire orb kindling between them.
      line(0, -2, 7, 2, -1, 6, P.TUNIC_BLACK);
      line(0, 2, 7, 2, 1, 6, P.TUNIC_BLACK);
      put(2, -1, 6, P.ASH_L);
      put(2, 1, 6, P.ASH_L);
      put(2, 0, 7, P.LAVA_BRIGHT);
      put(3, 0, 7, P.LAVA_L);
      put(2, 0, 8, P.EMBER);
    } else {
      // Strike: the orb thrust overhead — bright core wrapped in a corona.
      line(0, -2, 7, 1, -1, 10, P.TUNIC_BLACK);
      put(1, -1, 11, P.ASH_L);
      put(1, -1, 13, P.LAVA_BRIGHT);
      put(1, 0, 13, P.LAVA_BRIGHT);
      put(1, -2, 13, P.LAVA_L);
      put(1, 1, 13, P.LAVA_L);
      put(1, -1, 14, P.LAVA_L);
      put(1, 0, 14, P.LAVA_L);
      put(1, -1, 12, P.LAVA_L);
      put(1, 0, 12, P.LAVA_L);
      put(2, -1, 13, P.LAVA_L);
      put(2, 0, 13, P.LAVA_L);
      put(0, -1, 13, P.LAVA_L);
      put(0, 0, 13, P.LAVA_L);
      put(2, 0, 14, P.EMBER); // sparks spitting off the corona
      put(0, -1, 15, P.EMBER);
      // Off-hand levels the obsidian dagger at the victim.
      line(0, 2, 7, 2, 2, 5, P.TUNIC_BLACK);
      put(2, 2, 5, P.ASH_L);
      line(3, 2, 5, 5, 2, 5, P.OBSIDIAN_M);
      put(5, 2, 5, P.OBSIDIAN_SHEEN);
    }
  } else {
    const sw = moving ? stride : 0;
    // Dagger arm: obsidian blade carried low, sheen glint at the tip.
    line(0, -2, 7, sw + 1, -2, 4, P.TUNIC_BLACK);
    put(sw + 1, -2, 4, P.ASH_L);
    line(sw + 2, -2, 4, sw + 3, -2, 5, P.OBSIDIAN_M);
    put(sw + 4, -2, 6, P.OBSIDIAN_SHEEN);
    // Off arm tucked into the sleeve.
    line(0, 2, 7, -sw + 1, 2, 5, P.TUNIC_BLACK);
    put(-sw + 1, 2, 5, P.ASH_L);
  }

  return voxels();
}

// ── Magma Golem (kind 14) — wide basalt construct, ~14 voxels tall ─────────

const GOLEM_CENTER = 9;
const GOLEM_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 18,
  minY: 0,
  maxY: 18,
  minZ: 0,
  maxZ: 17,
};

function buildMagmaGolem(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = makeRig(facing, GOLEM_CENTER);
  const moving = anim === 'move';
  const stride = strideOf(anim, frame);
  const attack = anim === 'attack';
  // Magma seams flare white-hot for the whole smash.
  const seam = attack ? P.LAVA_BRIGHT : P.LAVA_L;

  // Massive stumpy legs — the stepping foot lifts for a heavy stomp.
  for (const side of [-1, 1] as const) {
    const s0 = side === -1 ? -3 : 2;
    const footF = stride * side;
    const lift = moving && stride * side > 0 ? 1 : 0;
    box(footF - 1, s0, lift, footF + 1, s0 + 1, lift + 1, P.BASALT_D);
    box(-1, s0, 2, 0, s0 + 1, 4, P.BASALT_M);
    put(0, s0 + (side === -1 ? 1 : 0), 3, seam); // inner knee magma seam
  }

  // Pelvis block with a glowing waist seam across the front.
  box(-1, -2, 5, 1, 2, 5, P.BASALT_D);
  for (let s = -2; s <= 2; s++) put(1, s, 5, seam);

  // Hulking torso: basalt plates split by a lattice of molten seams.
  box(-2, -3, 6, 1, 3, 11, P.BASALT_M);
  box(-2, -3, 8, -2, 3, 11, P.BASALT_D); // back plating
  box(1, -3, 10, 1, 3, 11, P.BASALT_D); // chest top plate
  for (let z = 6; z <= 9; z++) put(1, 0, z, seam); // vertical chest seam
  for (let s = -2; s <= 2; s++) put(1, s, 8, seam); // horizontal chest seam
  put(1, 0, 8, P.LAVA_BRIGHT); // molten core at the crossing
  put(0, -3, 7, seam); // flank seams
  put(0, 3, 9, seam);
  put(-1, -3, 10, seam);
  put(-1, 3, 7, seam);

  // Boulder shoulder pads with weathered caps.
  box(-1, -5, 9, 1, -4, 11, P.BASALT_D);
  box(-1, 4, 9, 1, 5, 11, P.BASALT_D);
  box(0, -5, 12, 0, -4, 12, P.BASALT_L);
  box(0, 4, 12, 0, 5, 12, P.BASALT_L);

  // Squat head sunk between the shoulders: brow ridge, furnace eyes.
  box(1, -1, 12, 2, 1, 13, P.BASALT_M);
  box(1, -1, 14, 2, 1, 14, P.BASALT_D);
  put(2, -1, 13, P.LAVA_BRIGHT);
  put(2, 1, 13, P.LAVA_BRIGHT);
  put(2, 0, 12, seam); // vented jaw seam

  if (attack) {
    if (frame % 2 === 0) {
      // Windup: both boulder fists hoisted overhead.
      for (const side of [-1, 1] as const) {
        const sA = side === -1 ? -4 : 3;
        line(0, side * 5, 10, 2, side * 3, 13, P.BASALT_M);
        box(2, sA, 14, 3, sA + 1, 16, P.BASALT_D);
        put(2, side * 3, 14, seam); // wrist seam flare
      }
    } else {
      // Strike: fists slammed into the ground, magma erupting through cracks.
      for (const side of [-1, 1] as const) {
        const sA = side === -1 ? -4 : 3;
        line(0, side * 5, 10, 2, side * 4, 4, P.BASALT_M);
        box(3, sA, 0, 4, sA + 1, 1, P.BASALT_D);
        put(3, side * 4, 2, seam);
      }
      put(5, 0, 0, P.LAVA_BRIGHT); // impact shockwave cracks
      put(4, -1, 0, P.LAVA_BRIGHT);
      put(4, 1, 0, P.LAVA_BRIGHT);
      put(5, -2, 0, P.EMBER);
      put(5, 2, 0, P.EMBER);
      put(6, 0, 0, P.EMBER);
      put(6, -1, 0, P.LAVA_L);
      put(6, 1, 0, P.LAVA_L);
    }
  } else {
    // Arms hang like derrick cables, counter-swinging the stomp.
    for (const side of [-1, 1] as const) {
      const sA = side === -1 ? -6 : 5;
      const swing = -stride * side;
      line(0, side * 5, 10, swing, side * 5, 5, P.BASALT_M);
      box(swing - 1, sA, 2, swing, sA + 1, 4, P.BASALT_D); // boulder fist
      put(swing, side * 5, 5, seam); // wrist seam
      put(swing, side * 6, 3, P.BASALT_L); // knuckle highlight
    }
  }

  return voxels();
}

// ── Infernal Drake BOSS (kind 15) — ~34 voxels long, head at ~24 z ─────────

const DRAKE_CENTER = 23;
const DRAKE_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 46,
  minY: 0,
  maxY: 46,
  minZ: 0,
  maxZ: 26,
};

function buildInfernalDrake(
  facing: Facing8,
  anim: string,
  frame: number
): Voxel[] {
  const { put, box, line, voxels } = makeRig(facing, DRAKE_CENTER);
  const moving = anim === 'move';
  const attack = anim === 'attack';
  const windup = attack && frame % 2 === 0;
  const strike = attack && frame % 2 === 1;
  const stride = strideOf(anim, frame);

  // Serpentine spine curve: move frames flip phase for the slither.
  const phase = moving ? (frame % 2 === 0 ? 0.9 : 0.9 + Math.PI) : 0.5;
  const amp = moving ? 2 : attack ? 1 : 1.5;
  const curve = (f: number): number => Math.round(amp * Math.sin(f * 0.4 + phase));

  // ── Torso: long armored barrel — lava-scale flanks over a molten belly ──
  for (let f = -6; f <= 4; f++) {
    const c = curve(f);
    const w = f >= -4 && f <= 3 ? 2 : 1;
    box(f, c - w, 5, f, c + w, 5, P.LAVA_M); // belly plates
    box(f, c - w, 6, f, c + w, 8, P.LAVA_D); // scale flanks
    box(f, c - w + 1, 9, f, c + w - 1, 9, P.LAVA_D); // spine row
  }
  // Molten cracks glowing through the chest scales.
  put(4, curve(4), 6, P.LAVA_L);
  put(3, curve(3) - 1, 6, P.LAVA_L);
  put(4, curve(4), 7, P.LAVA_BRIGHT);

  // ── Four clawed legs with a diagonal slither gait ──
  for (const lf of [-4, 2] as const) {
    for (const side of [-1, 1] as const) {
      const ls = curve(lf) + side * 3;
      const gait = lf > 0 ? side : -side;
      const footF = lf + (moving ? stride * gait : 0) + (strike && lf > 0 ? 1 : 0);
      box(lf, ls, 3, lf + 1, ls, 4, P.LAVA_D); // haunch
      line(footF, ls, 1, lf, ls, 3, P.LAVA_M); // shin
      put(footF, ls, 0, P.LAVA_D); // foot
      put(footF + 1, ls, 0, P.OBSIDIAN_D); // fore-claw
    }
  }

  // ── Obsidian back-ridge spikes, taller over the shoulders ──
  for (let f = -6; f <= 4; f += 2) {
    const c = curve(f);
    put(f, c, 10, P.OBSIDIAN_M);
    if (f >= -2 && f <= 2) {
      put(f, c, 11, P.OBSIDIAN_M);
      put(f - 1, c, 12, P.OBSIDIAN_D); // swept-back tip
    }
  }

  // ── Tail: tapering, spiked, whipping opposite the stride ──
  const whip = moving ? stride : windup ? -1 : 1;
  for (let i = 0; i < 10; i++) {
    const f = -7 - i;
    const t = i / 9;
    const c = Math.round((amp + 1.5 * t) * Math.sin(f * 0.4 + phase) + whip * t * 2);
    const z = 5 - Math.round(t * 2);
    put(f, c, z, P.LAVA_D);
    if (i < 6) {
      put(f, c - 1, z, P.LAVA_D);
      put(f, c + 1, z, P.LAVA_M);
      put(f, c, z + 1, P.LAVA_D);
      if (i % 2 === 0) put(f, c, z + 2, P.OBSIDIAN_M); // tail ridge spikes
    } else {
      put(f, c, z + 1, i % 2 === 1 ? P.LAVA_D : P.OBSIDIAN_M);
    }
  }
  // Barbed tip hooked upward, ember-hot.
  const tipC = Math.round((amp + 1.5) * Math.sin(-17 * 0.4 + phase) + whip * 2);
  put(-17, tipC, 4, P.OBSIDIAN_M);
  put(-17, tipC, 5, P.OBSIDIAN_D);
  put(-17, tipC, 6, P.EMBER);

  // ── Neck: rears back on windup, lunges flat on strike ──
  let headF: number;
  let headZ: number;
  if (windup) {
    headF = 8;
    headZ = 19;
  } else if (strike) {
    headF = 11;
    headZ = 13;
  } else {
    headF = 10;
    headZ = 16;
  }
  const baseF = 4;
  const baseZ = 8;
  const neckLen = 5;
  for (let i = 1; i <= neckLen; i++) {
    const t = i / neckLen;
    const rise = windup ? Math.sin((t * Math.PI) / 2) : t;
    const f = Math.round(baseF + (headF - baseF) * t);
    const z = Math.round(baseZ + (headZ - baseZ) * rise);
    box(f, -1, z, f, 1, z + 2, P.LAVA_D);
    put(f, 0, z, P.LAVA_M); // throat scales
    if (i % 2 === 0) put(f, 0, z + 3, P.OBSIDIAN_M); // neck ridge spikes
  }

  // ── Horned head: furnace eyes, jaw glowing like an open kiln ──
  const hf = headF;
  const hz = headZ + 2;
  box(hf, -2, hz, hf + 2, 2, hz + 2, P.LAVA_D); // skull
  put(hf + 2, -2, hz + 2, P.LAVA_BRIGHT); // eyes
  put(hf + 2, 2, hz + 2, P.LAVA_BRIGHT);
  put(hf + 1, -2, hz + 3, P.OBSIDIAN_M); // brow ridges
  put(hf + 1, 2, hz + 3, P.OBSIDIAN_M);
  line(hf, -2, hz + 3, hf - 3, -3, hz + 5, P.OBSIDIAN_D); // swept-back horns
  line(hf, 2, hz + 3, hf - 3, 3, hz + 5, P.OBSIDIAN_D);
  box(hf + 3, -1, hz + 1, hf + 5, 1, hz + 2, P.LAVA_D); // upper jaw / snout
  put(hf + 5, -1, hz + 2, P.EMBER); // nostril vents
  put(hf + 5, 1, hz + 2, P.EMBER);

  if (attack) {
    // Jaw wrenched open, kiln-glow spilling out between the fangs.
    for (let i = 0; i <= 2; i++) {
      box(hf + 3 + i, -1, hz - i, hf + 3 + i, 1, hz - i, P.LAVA_M);
    }
    put(hf + 5, -1, hz - 1, P.BONE); // fangs
    put(hf + 5, 1, hz - 1, P.BONE);
    put(hf + 3, 0, hz, P.LAVA_BRIGHT); // throat glow
    put(hf + 4, 0, hz + 1, P.LAVA_BRIGHT);
    put(hf + 4, 0, hz, P.LAVA_L);
  } else {
    box(hf + 3, -1, hz, hf + 4, 1, hz, P.LAVA_M); // jaw closed
    put(hf + 5, -1, hz, P.BONE); // fang tips showing
    put(hf + 5, 1, hz, P.BONE);
  }

  if (strike) {
    // Fire breath roaring out of the open maw, raking the ground.
    const bf = hf + 6;
    const bz = hz;
    put(bf, 0, bz, P.LAVA_BRIGHT);
    put(bf + 1, 0, bz - 1, P.LAVA_BRIGHT);
    put(bf + 1, -1, bz, P.LAVA_L);
    put(bf + 1, 1, bz, P.LAVA_L);
    put(bf + 2, 0, bz - 1, P.LAVA_L);
    put(bf + 2, -1, bz - 2, P.EMBER);
    put(bf + 2, 1, bz - 1, P.EMBER);
    put(bf + 3, 0, bz - 2, P.LAVA_L);
    put(bf + 3, -2, bz - 2, P.EMBER);
    put(bf + 3, 2, bz - 3, P.EMBER);
    put(bf + 4, -1, bz - 3, P.EMBER);
    put(bf + 4, 1, bz - 3, P.LAVA_L);
    put(bf + 5, 0, bz - 3, P.EMBER);
  }

  // ── Wings: folded at rest, half-lifted mid-slither, spread to attack ──
  for (const side of [-1, 1] as const) {
    const sh = curve(1) + side * 2; // shoulder root follows the slither
    if (attack) {
      // Full spread: obsidian finger bones radiating from a raised elbow,
      // lava membrane webbed between them.
      const ebF = strike ? 1 : -1;
      const ebS = side * 7;
      const ebZ = windup ? 17 : 15;
      const lean = strike ? 2 : 0;
      line(1, sh, 10, ebF, ebS, ebZ, P.OBSIDIAN_D);
      const tips: Array<[number, number, number]> = [
        [5 + lean, side * 11, ebZ - 2],
        [lean, side * 13, ebZ - 3],
        [-4 + lean, side * 11, ebZ - 4],
      ];
      // Membrane first, bones drawn over it.
      for (let k = 0; k < tips.length - 1; k++) {
        const a = tips[k];
        const b = tips[k + 1];
        for (let m = 1; m <= 3; m++) {
          const t = m / 4;
          line(
            ebF,
            ebS,
            ebZ,
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t),
            P.LAVA_M
          );
        }
      }
      for (const tip of tips) {
        line(ebF, ebS, ebZ, tip[0], tip[1], tip[2], P.OBSIDIAN_D);
      }
      put(ebF, ebS, ebZ + 1, P.OBSIDIAN_M); // elbow spur
    } else if (moving) {
      // Half-lifted, catching thermals mid-slither.
      const ebS = side * 6;
      line(1, sh, 10, -1, ebS, 14, P.OBSIDIAN_D);
      line(-1, ebS, 14, -6, side * 8, 12, P.OBSIDIAN_D);
      line(-1, ebS, 13, -4, side * 6, 11, P.LAVA_M);
      line(-1, ebS, 13, -6, side * 7, 12, P.LAVA_M);
      put(-1, ebS, 15, P.OBSIDIAN_M); // elbow spur
    } else {
      // Folded tight along the spine.
      line(1, sh, 10, -3, side * 4, 13, P.OBSIDIAN_D);
      line(-3, side * 4, 13, -8, side * 4, 12, P.OBSIDIAN_D);
      line(0, side * 3, 10, -6, side * 4, 11, P.LAVA_M);
      put(-3, side * 4, 14, P.OBSIDIAN_M); // wrist spur
    }
  }

  return voxels();
}

// ── Manifest entries ────────────────────────────────────────────────────────

/** EntityModelEntry tagged with the sim enemy kind this rig renders. */
export interface LavaEnemyModelEntry extends EntityModelEntry {
  enemyKind: EnemyKindIdValue;
}

const LAVA_ENEMY_MODELS: LavaEnemyModelEntry[] = [
  {
    enemyKind: EnemyKindId.FIRE_IMP,
    keyPrefix: 'vx-fire-imp',
    anims: ENTITY_ANIMS,
    voxelW: 4,
    bounds: IMP_BOUNDS,
    originY: 0.85,
    build: buildFireImp,
  },
  {
    enemyKind: EnemyKindId.ASH_CULTIST,
    keyPrefix: 'vx-ash-cultist',
    anims: ENTITY_ANIMS,
    voxelW: 4,
    bounds: CULTIST_BOUNDS,
    originY: 0.85,
    build: buildAshCultist,
  },
  {
    enemyKind: EnemyKindId.MAGMA_GOLEM,
    keyPrefix: 'vx-magma-golem',
    anims: ENTITY_ANIMS,
    voxelW: 4,
    bounds: GOLEM_BOUNDS,
    originY: 0.85,
    build: buildMagmaGolem,
  },
  {
    enemyKind: EnemyKindId.INFERNAL_DRAKE_BOSS,
    keyPrefix: 'vx-infernal-drake',
    anims: ENTITY_ANIMS,
    voxelW: 5,
    bounds: DRAKE_BOUNDS,
    originY: 0.85,
    build: buildInfernalDrake,
  },
];

export const ENTITY_MODELS: EntityModelEntry[] = LAVA_ENEMY_MODELS;
