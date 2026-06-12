/**
 * Sunscorch (desert) enemy voxel models — Dune Marauder, Giant Scarab,
 * Mummy Guardian and the Tomb Colossus boss.
 *
 * Each enemy is authored as a small local rig in forward/side/z coordinates
 * (same approach as the kingdoms dark-villager) and rotated into the 8 game
 * facings via FACING_VECTOR before baking. Every entity uses FIXED bake
 * bounds covering all of its poses so animation frames never slide.
 *
 * Owner: model-desert agent.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import { ENTITY_ANIMS } from '../model-types';
import type { EntityModelEntry, Facing8, VoxelBounds } from '../model-types';
import { EnemyKindId } from '../../../sim/ids';
import type { EnemyKindIdValue } from '../../../sim/ids';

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

type PutFn = (forward: number, side: number, z: number, color: number) => void;

interface Rig {
  put: PutFn;
  box: (
    f0: number,
    s0: number,
    z0: number,
    f1: number,
    s1: number,
    z1: number,
    color: number
  ) => void;
  line: (
    fromF: number,
    fromS: number,
    fromZ: number,
    toF: number,
    toS: number,
    toZ: number,
    color: number
  ) => void;
  collect: () => Voxel[];
}

/** Local forward/side frame with map-based dedup (later puts overwrite). */
function createRig(centerX: number, centerY: number, facing: Facing8): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: PutFn = (forward, side, z, color) => {
    const x = Math.round(centerX + forward * fx + side * sx);
    const y = Math.round(centerY + forward * fy + side * sy);
    cells.set(`${x},${y},${z}`, { x, y, z, color });
  };

  const box: Rig['box'] = (f0, s0, z0, f1, s1, z1, color) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, color);
      }
    }
  };

  const line: Rig['line'] = (fromF, fromS, fromZ, toF, toS, toZ, color) => {
    const steps = Math.max(
      Math.abs(toF - fromF),
      Math.abs(toS - fromS),
      Math.abs(toZ - fromZ),
      1
    );
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      put(
        Math.round(fromF + (toF - fromF) * t),
        Math.round(fromS + (toS - fromS) * t),
        Math.round(fromZ + (toZ - fromZ) * t),
        color
      );
    }
  };

  return { put, box, line, collect: () => Array.from(cells.values()) };
}

// ── Dune Marauder (EnemyKindId 8) ───────────────────────────────────────────
// Human desert raider: linen head wrap + face veil with a dark eye slit,
// brown tunic with a crimson sash, dusty trailing cloak, curved scimitar.

const DUNE_MARAUDER_BOUNDS: VoxelBounds = {
  minX: -1,
  maxX: 15,
  minY: -1,
  maxY: 15,
  minZ: 0,
  maxZ: 16,
};

function buildDuneMarauder(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, collect } = createRig(7, 7, facing);
  const isMoving = anim === 'move';
  const stride = isMoving ? (frame % 2 === 0 ? 1 : -1) : 0;
  const flutter = isMoving ? frame % 2 : 0;

  // Feet and baggy desert trousers.
  for (const side of [-1, 1] as const) {
    const footF = stride * side;
    put(footF, side, 0, P.LEATHER_D);
    put(footF, side, 1, P.LEATHER_D);
    put(0, side, 2, P.SAND_D);
    put(0, side, 3, P.SAND_D);
  }

  // Dust-stained cloak: hem trails behind (lifts a step while running) and
  // drapes over the shoulders.
  box(-2, -1, 3 + flutter, -2, 1, 6, P.SAND_D);
  put(-1, -1, 7, P.SAND_D);
  put(-1, 1, 7, P.SAND_D);

  // Torso: brown tunic, leather belt, crimson sash knotted at the hip.
  box(-1, -1, 4, 0, 1, 7, P.TUNIC_BROWN);
  put(0, -1, 4, P.LEATHER_D);
  put(0, 0, 4, P.LEATHER_D);
  put(0, 1, 4, P.LEATHER_D);
  put(1, -1, 7, P.TUNIC_RED);
  put(1, 0, 6, P.TUNIC_RED);
  put(1, 1, 5, P.TUNIC_RED);
  put(1, 1, 4, P.TUNIC_RED); // sash knot at the belt

  // Head: linen veil over the lower face, shaded eye slit, layered head wrap
  // pinned with a gold brooch, wrap tail streaming behind.
  put(0, 0, 8, P.WRAP_LINEN_D);
  box(0, -1, 9, 1, 0, 9, P.WRAP_LINEN_D);
  box(0, -1, 10, 1, 0, 10, P.SKIN_D);
  put(1, -1, 10, P.IRON);
  put(1, 0, 10, P.IRON);
  box(0, -1, 11, 1, 0, 11, P.WRAP_LINEN);
  put(0, -1, 12, P.WRAP_LINEN);
  put(0, 0, 12, P.WRAP_LINEN);
  put(1, 0, 11, P.GOLD);
  put(-1, 0, 10, P.WRAP_LINEN);
  put(-1, 0, 9, P.WRAP_LINEN_D);
  put(-1, 0, 8 - flutter, P.WRAP_LINEN_D);

  if (anim === 'attack') {
    if (frame % 2 === 0) {
      // Windup: scimitar coiled high behind the shoulder, off arm braced.
      line(0, 2, 7, 1, 2, 4, P.TUNIC_BROWN);
      put(1, 2, 4, P.SKIN);
      line(0, -2, 7, -2, -2, 10, P.TUNIC_BROWN);
      put(-2, -2, 10, P.SKIN);
      put(-2, -2, 11, P.GOLD); // guard
      put(-3, -2, 12, P.STEEL);
      put(-3, -2, 13, P.STEEL);
      put(-4, -2, 14, P.STEEL);
      put(-4, -2, 15, P.STEEL);
      put(-5, -2, 15, P.STEEL); // curved tip
    } else {
      // Strike: blade swept far out front in a falling arc.
      line(0, 2, 7, -1, 2, 5, P.TUNIC_BROWN);
      put(-1, 2, 5, P.SKIN);
      line(0, -2, 7, 2, -2, 7, P.TUNIC_BROWN);
      put(2, -2, 7, P.SKIN);
      put(3, -2, 7, P.GOLD); // guard
      put(4, -2, 7, P.STEEL);
      put(5, -2, 7, P.STEEL);
      put(5, -1, 6, P.STEEL);
      put(6, -1, 5, P.STEEL);
      put(6, -1, 4, P.STEEL);
      put(6, 0, 3, P.STEEL); // tip curls inward
    }
  } else {
    // Idle / move: arms swing, scimitar carried low with the edge forward.
    const swing = isMoving ? (frame % 2 === 0 ? 1 : -1) : 0;
    line(0, -2, 7, swing, -2, 4, P.TUNIC_BROWN);
    put(swing, -2, 4, P.SKIN);
    line(0, 2, 7, -swing, 2, 4, P.TUNIC_BROWN);
    put(-swing, 2, 4, P.SKIN);
    put(swing, -2, 3, P.GOLD); // guard under the fist
    put(swing + 1, -2, 3, P.STEEL);
    put(swing + 2, -2, 3, P.STEEL);
    put(swing + 3, -2, 2, P.STEEL);
    put(swing + 4, -2, 2, P.STEEL);
  }

  return collect();
}

// ── Giant Scarab (EnemyKindId 9) ────────────────────────────────────────────
// Low, very wide beetle: dark iridescent carapace with a gold elytra seam,
// crystal glints, six stub legs walking in alternating tripods, bone
// mandibles that gape on the windup and snap shut on the strike.

const GIANT_SCARAB_BOUNDS: VoxelBounds = {
  minX: -4,
  maxX: 20,
  minY: -4,
  maxY: 20,
  minZ: 0,
  maxZ: 10,
};

const SCARAB_LEGS = [
  { f: -3, side: -1, phase: 1 },
  { f: -3, side: 1, phase: -1 },
  { f: 0, side: -1, phase: -1 },
  { f: 0, side: 1, phase: 1 },
  { f: 3, side: -1, phase: 1 },
  { f: 3, side: 1, phase: -1 },
] as const;

function buildGiantScarab(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, collect } = createRig(8, 8, facing);
  const isMoving = anim === 'move';
  const isAttack = anim === 'attack';
  const gait = isMoving ? (frame % 2 === 0 ? 1 : -1) : 0;

  // Six stub legs in two alternating tripods; attack keeps all six braced.
  for (const leg of SCARAB_LEGS) {
    const reach = leg.f + gait * leg.phase;
    const lifted = gait !== 0 && leg.phase === gait;
    const footZ = lifted ? 1 : 0;
    line(leg.f, leg.side * 3, 3, reach, leg.side * 5, footZ, P.OBSIDIAN_D);
    put(reach, leg.side * 5, footZ, P.BONE_D); // chitin claw tip
  }

  // Underbelly plate.
  box(-4, -2, 2, 4, 2, 3, P.OBSIDIAN_D);

  // Carapace: stacked elliptical shells, dark rim to a lighter crown.
  const dome = (z: number, a: number, b: number, color: number) => {
    for (let f = -6; f <= 6; f++) {
      for (let s = -6; s <= 6; s++) {
        if ((f * f) / (a * a) + (s * s) / (b * b) <= 1) put(f, s, z, color);
      }
    }
  };
  dome(4, 5.6, 6.2, P.OBSIDIAN_D);
  dome(5, 5.4, 5.8, P.OBSIDIAN_M);
  dome(6, 4.8, 5.0, P.OBSIDIAN_M);
  dome(7, 3.8, 3.8, P.OBSIDIAN_M);
  dome(8, 2.4, 2.2, P.OBSIDIAN_L);

  // Gold seam along the elytra split, following the shell down to the tail.
  put(2, 0, 8, P.GOLD);
  put(1, 0, 8, P.GOLD);
  put(0, 0, 8, P.GOLD);
  put(-1, 0, 8, P.GOLD);
  put(-2, 0, 8, P.GOLD);
  put(-3, 0, 7, P.GOLD);
  put(-4, 0, 6, P.GOLD);
  put(-5, 0, 5, P.GOLD);

  // Pronotum ridge between shell and head.
  for (let s = -2; s <= 2; s++) put(3, s, 7, P.OBSIDIAN_SHEEN);

  // Iridescent glints catching the desert sun.
  put(-1, -3, 7, P.CRYSTAL_M);
  put(2, 3, 6, P.CRYSTAL_M);
  put(-3, 2, 6, P.CRYSTAL_M);
  put(0, -5, 5, P.CRYSTAL_M);
  put(-4, -2, 5, P.CRYSTAL_L);
  put(1, 4, 5, P.CRYSTAL_M);
  put(-2, 4, 6, P.OBSIDIAN_SHEEN);
  put(3, -2, 6, P.OBSIDIAN_SHEEN);

  // Head: ember eyes, bone nose-horn, thin antennae.
  box(4, -2, 3, 6, 2, 4, P.OBSIDIAN_D);
  box(5, -1, 5, 6, 1, 5, P.OBSIDIAN_M);
  put(6, -1, 5, P.EMBER);
  put(6, 1, 5, P.EMBER);
  put(6, 0, 6, P.BONE);
  put(7, 0, 6, P.BONE);
  put(7, 0, 7, P.BONE_D);
  put(6, -2, 5, P.BONE_D);
  put(7, -3, 6, P.BONE_D);
  put(6, 2, 5, P.BONE_D);
  put(7, 3, 6, P.BONE_D);

  // Mandibles: closed at rest, gaping wide on windup, snapping shut extended.
  if (isAttack && frame % 2 === 0) {
    line(6, -2, 3, 8, -4, 4, P.BONE);
    line(6, 2, 3, 8, 4, 4, P.BONE);
    put(8, -4, 5, P.BONE_D);
    put(8, 4, 5, P.BONE_D);
  } else if (isAttack) {
    line(6, -2, 3, 9, -1, 4, P.BONE);
    line(6, 2, 3, 9, 1, 4, P.BONE);
    put(10, 0, 4, P.BONE_D); // bite point
  } else {
    line(6, -2, 3, 8, -1, 3, P.BONE);
    line(6, 2, 3, 8, 1, 3, P.BONE);
  }

  return collect();
}

// ── Mummy Guardian (EnemyKindId 10) ─────────────────────────────────────────
// Shambling bandaged humanoid: alternating linen bands, loose trailing wraps,
// exposed bone fingertips, ember eyes, gold scarab amulet. Attack raises both
// arms and conjures an ember orb between the palms.

const MUMMY_GUARDIAN_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 14,
  minY: 0,
  maxY: 14,
  minZ: 0,
  maxZ: 17,
};

function buildMummyGuardian(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, collect } = createRig(7, 7, facing);
  const isMoving = anim === 'move';
  const stride = isMoving ? (frame % 2 === 0 ? 1 : -1) : 0;
  const sway = isMoving ? frame % 2 : 0;

  // Bandaged feet with a heavy shuffle.
  for (const side of [-1, 1] as const) {
    const footF = stride * side;
    put(footF, side, 0, P.WRAP_LINEN_D);
    put(footF, side, 1, P.WRAP_LINEN);
    put(0, side, 2, P.WRAP_LINEN_D);
    put(0, side, 3, P.WRAP_LINEN);
  }

  // Torso wrapped in alternating linen bands, one slipped band at the front.
  box(-1, -1, 4, 0, 1, 7, P.WRAP_LINEN);
  box(-1, -1, 4, 0, 1, 4, P.WRAP_LINEN_D);
  box(-1, -1, 6, 0, 1, 6, P.WRAP_LINEN_D);
  put(1, -1, 5, P.WRAP_LINEN_D);

  // Golden scarab amulet set into the chest wraps (gold body, dark wings).
  put(1, 0, 6, P.GOLD);
  put(1, -1, 6, P.GOLD_ORE_D);
  put(1, 1, 6, P.GOLD_ORE_D);

  // Head: banded skull, burning ember eyes, loose strip off the back.
  put(0, 0, 8, P.WRAP_LINEN_D);
  box(0, -1, 9, 1, 0, 11, P.WRAP_LINEN);
  put(1, -1, 9, P.WRAP_LINEN_D);
  put(1, 0, 9, P.WRAP_LINEN_D);
  put(0, -1, 11, P.WRAP_LINEN_D);
  put(1, 0, 11, P.WRAP_LINEN_D);
  put(1, -1, 10, P.EMBER);
  put(1, 0, 10, P.EMBER);
  put(-1, 0, 10, P.WRAP_LINEN);
  put(-1, 0, 9, P.WRAP_LINEN_D);
  put(-1, 0, 8 - sway, P.WRAP_LINEN_D);

  // Tattered wraps trailing from the waist.
  line(-1, -1, 4, -3, -1, 1 + sway, P.WRAP_LINEN_D);
  line(-1, 1, 5, -2, 1, 2, P.WRAP_LINEN);
  put(-3, 1, 1, P.WRAP_LINEN_D);

  if (anim === 'attack') {
    if (frame % 2 === 0) {
      // Gather: arms rising to the sides, a first ember spark over the brow.
      line(0, -2, 7, 1, -2, 10, P.WRAP_LINEN);
      put(1, -2, 10, P.BONE_D);
      line(0, 2, 7, 1, 2, 10, P.WRAP_LINEN);
      put(1, 2, 10, P.BONE_D);
      put(1, 0, 12, P.EMBER);
      line(1, -2, 9, 0, -2, 6, P.WRAP_LINEN_D);
      line(1, 2, 9, 0, 2, 6, P.WRAP_LINEN_D);
    } else {
      // Release: both arms thrown up, orb blazing between the raised palms.
      line(0, -2, 7, 1, -1, 12, P.WRAP_LINEN);
      put(1, -1, 12, P.BONE_D);
      line(0, 2, 7, 1, 1, 12, P.WRAP_LINEN);
      put(1, 1, 12, P.BONE_D);
      put(1, 0, 14, P.LAVA_BRIGHT);
      put(1, -1, 14, P.EMBER);
      put(1, 1, 14, P.EMBER);
      put(1, 0, 13, P.EMBER);
      put(1, 0, 15, P.EMBER);
      put(0, 0, 14, P.EMBER);
      put(2, 0, 14, P.EMBER);
      line(0, -2, 9, -1, -2, 5, P.WRAP_LINEN_D);
      line(0, 2, 9, -1, 2, 5, P.WRAP_LINEN_D);
    }
  } else {
    // Idle / move: classic shamble, arms groping forward with bone fingertips
    // and loose wrist wraps dangling.
    const reachL = isMoving ? (frame % 2 === 0 ? 3 : 2) : 2;
    const reachR = isMoving ? 5 - reachL : 2;
    line(0, -2, 7, reachL, -2, 6, P.WRAP_LINEN);
    put(reachL, -2, 6, P.BONE_D);
    line(0, 2, 7, reachR, 2, 6, P.WRAP_LINEN);
    put(reachR, 2, 6, P.BONE_D);
    line(2, -2, 5, 1, -2, 2 + sway, P.WRAP_LINEN_D);
    line(2, 2, 5, 1, 2, 3 - sway, P.WRAP_LINEN_D);
  }

  return collect();
}

// ── Tomb Colossus, boss (EnemyKindId 11) ────────────────────────────────────
// ~28-voxel animated sandstone statue: gold-striped nemes headdress with a
// uraeus, gold chest hieroglyph and belt, ember eyes, weathering cracks, one
// arm a broken stump with the bone core exposed. Attack slams the colossal
// intact fist into the ground; move is a grinding stomp.

const TOMB_COLOSSUS_BOUNDS: VoxelBounds = {
  minX: -3,
  maxX: 25,
  minY: -3,
  maxY: 25,
  minZ: 0,
  maxZ: 30,
};

function buildTombColossus(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, collect } = createRig(11, 11, facing);
  const isMoving = anim === 'move';
  const isAttack = anim === 'attack';
  const stomp = isMoving ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = isAttack && frame % 2 === 0;
  const strike = isAttack && frame % 2 === 1;
  const lean = strike ? 1 : windup ? -1 : 0; // upper body shifts with the slam
  const armF = isMoving ? -stomp : 0; // arms counter-swing the stomp

  // Legs: two sandstone pillars with a grinding stomp.
  for (const side of [-1, 1] as const) {
    const legF = stomp * side;
    const s0 = side === -1 ? -3 : 1;
    const s1 = side === -1 ? -1 : 3;
    box(legF - 1, s0, 0, legF + 2, s1, 1, P.STONE_M); // foot slab
    put(legF + 2, s0 + 1, 0, P.GOLD); // sandal strap
    box(legF - 1, s0, 2, legF + 1, s1, 5, P.STONE_M); // shin
    box(-1, s0, 6, 1, s1, 9, P.STONE_M); // thigh
    line(legF + 1, s0 + 1, 2, legF + 1, s0 + 1, 5, P.STONE_L); // worn edge
  }
  if (isMoving) {
    // Dust ground out by the lead foot.
    put(4, stomp, 0, P.SAND_L);
    put(3, stomp * 2, 0, P.SAND_D);
  }
  // Old cracks across the thighs.
  put(1, -2, 7, P.STONE_D);
  put(1, -1, 6, P.STONE_D);
  put(1, 2, 8, P.STONE_D);

  // Pleated kilt with a gold belt ring.
  for (let s = -4; s <= 4; s++) {
    box(-2, s, 9, 2, s, 11, s % 2 === 0 ? P.STONE_L : P.STONE_M);
  }
  box(-2, -4, 12, 2, 4, 12, P.STONE_M);
  for (let s = -4; s <= 4; s++) {
    put(2, s, 12, P.GOLD);
    put(-2, s, 12, P.GOLD);
  }
  for (let f = -1; f <= 1; f++) {
    put(f, -4, 12, P.GOLD);
    put(f, 4, 12, P.GOLD);
  }
  put(2, -3, 10, P.STONE_D); // chipped pleat

  // Torso with the gold hieroglyph chestpiece (an ankh).
  box(-2 + lean, -3, 13, 2 + lean, 3, 18, P.STONE_M);
  const cf = 2 + lean; // chest front face
  put(cf, 0, 17, P.GOLD);
  put(cf, 0, 16, P.GOLD);
  put(cf, -1, 16, P.GOLD);
  put(cf, 1, 16, P.GOLD);
  put(cf, 0, 15, P.GOLD);
  put(cf, 0, 14, P.GOLD);
  // Weathering cracks running through the torso.
  put(cf, -2, 13, P.STONE_D);
  put(cf, -2, 14, P.STONE_D);
  put(cf, 2, 18, P.STONE_D);
  put(lean, -3, 15, P.STONE_D);
  put(-1 + lean, 3, 14, P.STONE_D);

  // Shoulders with drifted sand resting on the slabs.
  box(-2 + lean, -5, 19, 2 + lean, 5, 20, P.STONE_M);
  box(-2 + lean, -5, 21, 2 + lean, 5, 21, P.STONE_L);
  put(lean, -5, 20, P.STONE_D);
  put(lean, -4, 22, P.SAND_L);
  put(1 + lean, 3, 22, P.SAND_L);
  put(-1 + lean, 4, 22, P.SAND_D);

  // Head: sandstone face, ember eyes, broken nose, stern mouth.
  box(-1 + lean, -2, 22, 1 + lean, 2, 26, P.STONE_L);
  put(1 + lean, -1, 25, P.EMBER);
  put(1 + lean, 1, 25, P.EMBER);
  put(2 + lean, 0, 24, P.STONE_L); // nose
  put(1 + lean, 0, 23, P.STONE_D); // mouth
  put(1 + lean, 2, 26, P.STONE_D); // chipped brow

  // Nemes headdress: striped crown, brow band, side flaps, back drape, uraeus.
  for (let s = -2; s <= 2; s++) {
    box(-2 + lean, s, 27, 1 + lean, s, 27, s % 2 === 0 ? P.GOLD : P.STONE_L);
    put(2 + lean, s, 26, s % 2 === 0 ? P.GOLD : P.STONE_L);
  }
  for (const fs of [-3, 3] as const) {
    for (let z = 22; z <= 26; z++) {
      box(-1 + lean, fs, z, 1 + lean, fs, z, z % 2 === 0 ? P.GOLD : P.STONE_L);
    }
  }
  for (let z = 22; z <= 26; z++) {
    box(-2 + lean, -2, z, -2 + lean, 2, z, z % 2 === 0 ? P.GOLD : P.STONE_M);
  }
  put(2 + lean, 0, 27, P.GOLD);
  put(2 + lean, 0, 28, P.GOLD);

  // Broken arm (left): jagged stump with the bone core hanging exposed.
  box(-1 + lean + armF, 4, 15, lean + armF, 5, 19, P.STONE_M);
  put(lean + armF, 5, 15, P.STONE_D); // cracked rim
  put(lean + armF, 4, 14, P.STONE_D); // jagged shard
  put(-1 + lean + armF, 5, 14, P.STONE_M); // jagged shard
  put(lean + armF, 5, 14, P.BONE);
  put(lean + armF, 5, 13, P.BONE_D);

  // Intact arm (right): hangs as a column, rises overhead on the windup, then
  // slams a colossal fist into the ground on the strike.
  if (windup) {
    box(-3, -5, 18, -2, -4, 21, P.STONE_M); // upper arm thrown back
    box(-3, -5, 22, -2, -4, 25, P.STONE_M); // forearm raised
    box(-3, -5, 26, -1, -3, 28, P.STONE_L); // fist overhead
    put(-1, -4, 27, P.STONE_D); // knuckle shadow
  } else if (strike) {
    line(1, -5, 19, 5, -5, 3, P.STONE_M);
    line(1, -4, 19, 5, -4, 3, P.STONE_M);
    line(2, -5, 18, 6, -5, 4, P.STONE_M);
    line(2, -4, 18, 6, -4, 4, P.STONE_M);
    box(5, -5, 0, 7, -3, 2, P.STONE_L); // fist buried in the ground
    put(7, -4, 2, P.STONE_D);
    put(7, -3, 1, P.STONE_D);
    // Impact debris and kicked-up sand.
    put(8, -2, 0, P.SAND_L);
    put(6, -1, 0, P.SAND_D);
    put(9, -4, 0, P.SAND_L);
    put(8, -5, 1, P.STONE_D);
    put(4, -1, 0, P.SAND_L);
  } else {
    box(-1 + armF, -5, 13, armF, -4, 19, P.STONE_M); // hanging arm
    box(-1 + armF, -5, 10, 1 + armF, -4, 12, P.STONE_L); // massive fist
    put(1 + armF, -5, 11, P.STONE_D); // knuckles
    put(1 + armF, -4, 11, P.STONE_D);
  }

  return collect();
}

// ── Exports ─────────────────────────────────────────────────────────────────

/**
 * EntityModelEntry plus the EnemyKindId this rig renders, so the manifest /
 * render layer can map enemy kinds to texture key prefixes.
 */
export interface DesertEnemyModelEntry extends EntityModelEntry {
  enemyKind: EnemyKindIdValue;
}

export const ENTITY_MODELS: DesertEnemyModelEntry[] = [
  {
    keyPrefix: 'vx-dune-marauder',
    enemyKind: EnemyKindId.DUNE_MARAUDER,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: DUNE_MARAUDER_BOUNDS,
    originY: 0.85,
    build: buildDuneMarauder,
  },
  {
    keyPrefix: 'vx-giant-scarab',
    enemyKind: EnemyKindId.GIANT_SCARAB,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: GIANT_SCARAB_BOUNDS,
    originY: 0.85,
    build: buildGiantScarab,
  },
  {
    keyPrefix: 'vx-mummy-guardian',
    enemyKind: EnemyKindId.MUMMY_GUARDIAN,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: MUMMY_GUARDIAN_BOUNDS,
    originY: 0.85,
    build: buildMummyGuardian,
  },
  {
    keyPrefix: 'vx-tomb-colossus',
    enemyKind: EnemyKindId.TOMB_COLOSSUS_BOSS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 5,
    bounds: TOMB_COLOSSUS_BOUNDS,
    originY: 0.85,
    build: buildTombColossus,
  },
];
