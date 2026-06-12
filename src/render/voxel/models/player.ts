/**
 * Kael Veyra — crashed engineer of the survey ship Prométheus; the player.
 *
 * Reads as a "future castaway": navy flight suit with cyan accent piping,
 * one chrome salvage pauldron on the left shoulder, a life-support backpack
 * carrying ECHO's glowing data-slate, a cyan visor strip across the eyes,
 * dark boots. Silhouette stays knight-compatible (~14 voxels standing) so
 * the medieval gear drops read on the same body.
 *
 * Rig: local forward/side/z frame rotated through FACING_VECTOR per the
 * kingdoms dark-villager reference. Fixed bake bounds so frames never slide.
 *
 * Anims:
 *   idle  (1) — at ease, sword sheathed at the right hip, bow slung on back.
 *   move  (2) — alternating stride + counter arm swing, weapons stowed.
 *   slash (2) — frame 0 sword raised across the body over the left shoulder;
 *               frame 1 full extended arc with three blade motion-trail voxels.
 *   shoot (2) — frame 0 bow raised, string drawn to the cheek, arrow nocked;
 *               frame 1 released: string snapped forward, hand in follow-through.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { EntityModelEntry, Facing8, VoxelBounds } from '../model-types';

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

const CENTER_X = 10;
const CENTER_Y = 10;

/** Fixed across every facing/anim/frame so baked sprites never slide. */
const PLAYER_BOUNDS: VoxelBounds = {
  minX: 0,
  maxX: 20,
  minY: 0,
  maxY: 20,
  minZ: 0,
  maxZ: 15,
};

type Put = (forward: number, side: number, z: number, c: number) => void;
type Line = (
  fromF: number,
  fromS: number,
  fromZ: number,
  toF: number,
  toS: number,
  toZ: number,
  c: number
) => void;

export function buildPlayerVoxels(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: Put = (forward, side, z, c) => {
    const x = Math.round(CENTER_X + forward * fx + side * sx);
    const y = Math.round(CENTER_Y + forward * fy + side * sy);
    cells.set(`${x},${y},${z}`, { x, y, z, color: c });
  };

  const box = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: number) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, c);
      }
    }
  };

  const line: Line = (fromF, fromS, fromZ, toF, toS, toZ, c) => {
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
        c
      );
    }
  };

  const attacking = anim === 'slash' || anim === 'shoot';
  // Move alternates the stride; attacks plant a fighting stance (one foot forward).
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : attacking ? 1 : 0;

  // ---- Boots + legs ------------------------------------------------------
  for (const side of [-1, 1] as const) {
    const footF = stride * side;
    put(footF, side, 0, P.BOOTS);
    put(footF, side, 1, P.BOOTS);
    put(0, side, 2, P.SUIT_NAVY_D);
    put(0, side, 3, P.SUIT_NAVY_D);
  }

  // ---- Flight-suit torso -------------------------------------------------
  box(-1, -1, 4, 0, 1, 7, P.SUIT_NAVY);
  box(-1, -1, 4, 0, 1, 4, P.SUIT_NAVY_D); // utility belt
  put(1, 0, 4, P.SUIT_ACCENT); // belt buckle / suit seal
  // Chest panel with cyan accent piping down the sternum.
  put(1, -1, 6, P.SUIT_NAVY);
  put(1, 1, 6, P.SUIT_NAVY);
  put(1, 0, 5, P.SUIT_ACCENT);
  put(1, 0, 6, P.SUIT_ACCENT);

  // Chrome salvage pauldron, left shoulder only (hull plate bolted on).
  put(-1, -2, 8, P.HULL_M);
  put(0, -2, 8, P.HULL_M);

  // ---- Life-support backpack + ECHO data-slate ---------------------------
  box(-2, -1, 5, -2, 1, 7, P.HULL_D);
  put(-2, 1, 5, P.HULL_BURNT); // re-entry scorch streak
  put(-2, -1, 7, P.WARNING_ORANGE); // O2 valve marker
  put(-2, 0, 6, P.ECHO_CYAN); // ECHO's slate, glowing in its cradle
  put(-2, 1, 8, P.CABLE_DARK); // comms antenna
  put(-2, 1, 9, P.NAV_LIGHT_GREEN); // blinking status tip

  // ---- Head: skin, visor strip, cropped hair -----------------------------
  put(0, 0, 8, P.SKIN); // neck
  box(0, -1, 9, 1, 0, 11, P.SKIN);
  put(1, -1, 10, P.VISOR_CYAN); // HUD visor strip across the eyes
  put(1, 0, 10, P.VISOR_CYAN);
  box(0, -1, 12, 1, 0, 12, P.HAIR_BROWN); // short crash-cut hair
  put(-1, 0, 11, P.HAIR_BROWN); // back of head

  // ---- Arms + weapons per anim -------------------------------------------
  if (anim === 'slash') {
    addSlashPose(put, line, frame);
    addStowedBow(line); // bow stays slung while the sword is out
  } else if (anim === 'shoot') {
    addShootPose(put, line, frame);
    addStowedSword(put, line); // sword stays sheathed while the bow is out
  } else {
    addNeutralArms(put, line, anim === 'move' ? frame : -1);
    addStowedSword(put, line);
    addStowedBow(line);
    // Arrow fletchings peeking over the pack when the bow is slung.
    put(-2, -1, 8, P.FLETCHING);
    put(-2, 0, 8, P.FLETCHING);
  }

  return Array.from(cells.values());
}

/** Relaxed/striding arms. frame -1 = idle (right hand rests on the hilt). */
function addNeutralArms(put: Put, line: Line, frame: number): void {
  if (frame < 0) {
    line(0, -2, 7, 0, -2, 4, P.SUIT_NAVY);
    put(0, -2, 4, P.SKIN);
    line(0, 2, 7, 1, 2, 5, P.SUIT_NAVY);
    put(1, 2, 4, P.SKIN); // resting on the sword grip
    return;
  }
  const swing = frame % 2 === 0 ? 1 : -1;
  line(0, -2, 7, swing, -2, 4, P.SUIT_NAVY);
  put(swing, -2, 4, P.SKIN);
  line(0, 2, 7, -swing, 2, 4, P.SUIT_NAVY);
  put(-swing, 2, 4, P.SKIN);
}

/** Sword sheathed at the right hip: grip + brass guard up, blade angled down-back. */
function addStowedSword(put: Put, line: Line): void {
  put(1, 2, 6, P.SWORD_HILT);
  put(1, 2, 5, P.SWORD_HILT);
  put(0, 2, 5, P.BRASS); // crossguard
  line(0, 2, 4, -2, 2, 1, P.SWORD_BLADE);
}

/** Bow slung diagonally across the backpack. */
function addStowedBow(line: Line): void {
  line(-3, -2, 4, -3, 2, 11, P.BOW_WOOD);
}

/**
 * Q slash. Frame 0: blade cocked high across the body over the left shoulder.
 * Frame 1: full horizontal arc, blade thrust forward with a 3-voxel motion
 * trail curving back up where the edge just was.
 */
function addSlashPose(put: Put, line: Line, frame: number): void {
  if (frame % 2 === 0) {
    // Windup — right arm crosses the chest, blade rises past the left ear.
    line(0, 2, 7, 1, -1, 9, P.SUIT_NAVY);
    put(1, -1, 9, P.SKIN);
    put(2, -1, 10, P.SWORD_HILT);
    line(2, -1, 11, 4, -2, 14, P.SWORD_BLADE);
    // Left arm guards forward.
    line(0, -2, 7, 2, 0, 6, P.SUIT_NAVY);
    put(2, 0, 6, P.SKIN);
  } else {
    // Strike — arm fully extended, blade swept flat through the arc.
    line(0, 2, 7, 3, 1, 7, P.SUIT_NAVY);
    put(3, 1, 7, P.SKIN);
    put(4, 1, 7, P.SWORD_HILT); // crossguard at the fist
    line(5, 1, 7, 7, 0, 7, P.SWORD_BLADE);
    // Motion trail: ghost of the edge arcing back up toward the windup.
    put(6, -1, 9, P.SWORD_BLADE);
    put(5, -2, 11, P.SWORD_BLADE);
    put(4, -2, 13, P.SWORD_BLADE);
    // Left arm whips back for balance.
    line(0, -2, 7, -2, -2, 5, P.SUIT_NAVY);
    put(-2, -2, 5, P.SKIN);
  }
}

/**
 * E shoot. Frame 0: bow arm locked forward, string drawn to the cheek with an
 * arrow nocked. Frame 1: released — string snapped straight forward at the
 * tips, draw hand in follow-through past the ear, arrow gone.
 */
function addShootPose(put: Put, line: Line, frame: number): void {
  // Bow arm + stave are common to both frames.
  line(0, -2, 7, 3, 0, 8, P.SUIT_NAVY);
  put(3, 0, 8, P.SKIN); // grip hand
  line(3, 0, 9, 2, 0, 12, P.BOW_WOOD); // upper limb
  line(3, 0, 7, 2, 0, 4, P.BOW_WOOD); // lower limb

  if (frame % 2 === 0) {
    // Drawn: string makes a V back to the anchor point at the cheek.
    line(2, 0, 12, 0, 0, 8, P.FLETCHING);
    line(2, 0, 4, 0, 0, 8, P.FLETCHING);
    // Nocked arrow: fletching at the string, steel head past the stave.
    line(1, 0, 8, 4, 0, 8, P.ARROW_SHAFT);
    put(5, 0, 8, P.STEEL);
    put(0, 0, 8, P.FLETCHING);
    // Draw arm pulled to the cheek.
    line(0, 2, 7, 0, 1, 8, P.SUIT_NAVY);
    put(0, 1, 8, P.SKIN);
  } else {
    // Released: string straight between the limb tips, forward of the draw.
    line(2, 0, 5, 2, 0, 11, P.FLETCHING);
    // Follow-through: draw hand flung back past the ear.
    line(0, 2, 7, -1, 1, 9, P.SUIT_NAVY);
    put(-1, 1, 9, P.SKIN);
  }
}

export const ENTITY_MODELS: EntityModelEntry[] = [
  {
    keyPrefix: 'vx-player',
    anims: { idle: 1, move: 2, slash: 2, shoot: 2 },
    voxelW: 4,
    bounds: PLAYER_BOUNDS,
    originY: 0.85,
    build: buildPlayerVoxels,
  },
];
