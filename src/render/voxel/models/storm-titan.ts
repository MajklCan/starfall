/**
 * Stormcrown boss voxel rig: the Storm Titan — a colossal basalt elemental of
 * the summit, its stone body veined with caged lightning and crowned by a living
 * thundercloud. Casting boss (×2): raises both arms to gather the storm on
 * windup, hurls a forked bolt on the strike frame.
 *
 * Same local-frame technique as woods-enemies.ts (forward/side/z placed, rotated
 * into 8 facings via FACING_VECTOR, deduped, baked with FIXED bounds so frames
 * never slide).
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import { ENTITY_ANIMS } from '../model-types';
import type { EntityModelEntry, Facing8, VoxelBounds } from '../model-types';
import { EnemyKindId, type EnemyKindIdValue } from '../../../sim/ids';

interface EnemyModelEntry extends EntityModelEntry {
  enemyKind: EnemyKindIdValue;
}

const FACING_VECTOR: Record<Facing8, { fx: number; fy: number }> = {
  E: { fx: 1, fy: 0 }, SE: { fx: 1, fy: 1 }, S: { fx: 0, fy: 1 }, SW: { fx: -1, fy: 1 },
  W: { fx: -1, fy: 0 }, NW: { fx: -1, fy: -1 }, N: { fx: 0, fy: -1 }, NE: { fx: 1, fy: -1 },
};

interface Rig {
  put: (f: number, s: number, z: number, c: number) => void;
  box: (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: number) => void;
  line: (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, c: number) => void;
  voxels: () => Voxel[];
}

function createRig(center: number, facing: Facing8): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();
  const put = (forward: number, side: number, z: number, color: number): void => {
    const x = Math.round(center + forward * fx + side * sx);
    const y = Math.round(center + forward * fy + side * sy);
    cells.set(`${x},${y},${z}`, { x, y, z, color });
  };
  const box = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, color: number): void => {
    for (let z = z0; z <= z1; z++) for (let f = f0; f <= f1; f++) for (let s = s0; s <= s1; s++) put(f, s, z, color);
  };
  const line = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number, color: number): void => {
    const steps = Math.max(Math.abs(f1 - f0), Math.abs(s1 - s0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      put(Math.round(f0 + (f1 - f0) * t), Math.round(s0 + (s1 - s0) * t), Math.round(z0 + (z1 - z0) * t), color);
    }
  };
  return { put, box, line, voxels: () => Array.from(cells.values()) };
}

// ── Storm Titan ─────────────────────────────────────────────────────────────

const STONE_D = P.OBSIDIAN_D;    // deep body shadow
const STONE_M = P.OBSIDIAN_M;    // body mid
const STONE_L = P.OBSIDIAN_L;    // body lit faces
const SHEEN = P.OBSIDIAN_SHEEN;  // beveled edge sheen
const CLOUD_D = P.ASH_M;         // storm-cloud shadow
const CLOUD_M = P.ASH_L;         // storm-cloud body
const CLOUD_L = P.STEEL;         // storm-cloud lit
const PALE = P.FUR_WHITE_D;      // brightest cloud puff
const ARC = P.PLASMA_CORE;       // lightning core (bright cyan)
const ARC_HOT = P.PLASMA_GLOW;   // lightning hottest (near-white)
const EYE = P.VISOR_CYAN;        // glowing eyes

const STORM_TITAN_BOUNDS: VoxelBounds = {
  minX: -2, maxX: 28, minY: -2, maxY: 28, minZ: 0, maxZ: 29,
};

function buildStormTitan(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(13, facing);
  const stepFrame = anim === 'move' ? frame % 2 : -1;
  const windup = anim === 'attack' && frame % 2 === 0;
  const strike = anim === 'attack' && frame % 2 === 1;

  /** A glowing electric vein (core flanked by softer crystal). */
  const vein = (f0: number, s0: number, z0: number, f1: number, s1: number, z1: number): void => {
    line(f0, s0, z0, f1, s1, z1, ARC);
  };

  // Legs — two heavy basalt pillars; the lumbering walk lifts one at a time.
  for (const side of [-1, 1] as const) {
    const s = side * 3;
    const stepping = stepFrame === (side === 1 ? 0 : 1);
    const dz = stepping ? 1 : 0;
    const df = stepping ? 1 : 0;
    box(-2 + df, s - 1, dz, 1 + df, s + 1, 6, STONE_M);
    box(-2 + df, s - 1, dz, -2 + df, s + 1, 6, STONE_D);      // back shade
    box(1 + df, s - 1, dz, 1 + df, s + 1, 6, STONE_L);        // front lit
    line(-2 + df, s, dz, 2 + df, s, dz, STONE_D);             // wide stone foot
    put(2 + df, s, dz, SHEEN);
    vein(0 + df, s, 1 + dz, 0 + df, s, 5);                    // lightning runs up the shin
  }

  // Pelvis + lower trunk: a broad obsidian mass.
  box(-2, -3, 6, 2, 3, 9, STONE_M);
  box(2, -3, 6, 2, 3, 9, STONE_L);
  box(-2, -3, 6, -2, 3, 9, STONE_D);

  // Torso: a tapering stormstone column, lit front, veined with caged lightning
  // and a bright storm-heart in the chest.
  box(-2, -3, 9, 2, 3, 17, STONE_M);
  box(2, -3, 9, 2, 3, 17, STONE_L);
  box(-2, -3, 9, -2, 3, 17, STONE_D);
  for (const s of [-2, 0, 2] as const) vein(2, s, 10, 2, s, 16);
  put(2, -1, 13, ARC_HOT);                                   // storm-heart core
  put(2, 0, 13, ARC_HOT);
  put(2, 1, 13, ARC);
  put(2, 0, 12, ARC);
  put(2, 0, 14, ARC);

  // Boulder shoulders.
  box(-1, -5, 17, 1, 5, 19, STONE_M);
  box(1, -5, 17, 1, 5, 19, STONE_L);
  for (const side of [-1, 1] as const) put(1, side * 5, 19, SHEEN);

  // Head: a craggy obsidian skull with blazing cyan eyes and a jagged brow.
  box(-1, -2, 20, 1, 2, 23, STONE_M);
  box(1, -2, 20, 1, 2, 23, STONE_L);
  box(-1, -2, 23, 1, 2, 23, STONE_D);
  put(2, -1, 22, EYE);
  put(2, 1, 22, EYE);
  put(2, -1, 23, STONE_D); // brow ridge
  put(2, 1, 23, STONE_D);
  put(2, -2, 24, SHEEN);   // jagged horns of stone
  put(2, 2, 24, SHEEN);

  // The living thundercloud crowning the titan — grey puff layers with a few
  // sparks, sitting just above the head. Drifts with the gait.
  const drift = stepFrame === 0 ? 1 : stepFrame === 1 ? -1 : 0;
  const cloud = (z: number, r: number, color: number): void => {
    for (let f = -r; f <= r; f++) {
      for (let s = -r; s <= r; s++) {
        if (Math.abs(f) + Math.abs(s) > r + 1) continue;
        const hash = (((f * 7 + s * 13 + z * 5) % 7) + 7) % 7;
        if (hash === 0) continue; // billowing gaps
        const c = hash === 1 ? color : hash === 2 ? CLOUD_D : color;
        put(f + drift, s, z, c);
      }
    }
  };
  cloud(25, 3, CLOUD_M);
  cloud(26, 4, CLOUD_M);
  cloud(27, 4, CLOUD_L);
  cloud(28, 3, PALE);
  put(-1 + drift, -3, 26, ARC);   // sparks flickering in the cloud
  put(2 + drift, 2, 27, ARC_HOT);
  put(0 + drift, 3, 28, EYE);

  // Arms + lightning. At rest they hang heavy at the sides; on windup both heave
  // overhead to gather the storm into the palms; on the strike they thrust
  // forward and a FORKED BOLT leaps from the hands.
  for (const side of [-1, 1] as const) {
    const s5 = side * 5;
    if (windup) {
      line(1, s5, 18, 1, side * 4, 23, STONE_M);
      line(1, side * 4, 23, 2, side * 2, 27, STONE_L);
      put(2, side * 2, 28, ARC_HOT);                 // gathered charge in the palm
      put(2, side * 2, 27, ARC);
      vein(2, side * 2, 27, 0, 0, 28);               // arcs converge on the cloud
    } else if (strike) {
      line(1, s5, 18, 4, side * 4, 14, STONE_M);
      line(4, side * 4, 14, 6, side * 3, 11, STONE_L);
      put(7, side * 3, 11, ARC_HOT);                 // hurling hand
      // Forked bolt leaping forward from the hand.
      line(7, side * 3, 11, 11, side * 2, 9, ARC);
      line(11, side * 2, 9, 14, side * 3, 8, ARC_HOT);
      line(11, side * 2, 9, 13, side, 7, ARC);
      put(15, side * 3, 8, ARC_HOT);
    } else {
      // Hang at the sides, swaying opposite the stepping leg.
      const stepping = stepFrame === (side === 1 ? 0 : 1);
      const armDf = stepFrame < 0 ? 0 : stepping ? -1 : 1;
      box(0, s5, 11, 1 + armDf, s5 + side, 18, STONE_M);
      put(1 + armDf, s5, 17, STONE_L);
      put(1 + armDf, s5 + side, 10, SHEEN);          // stone knuckles
      vein(1, s5, 12, 1 + armDf, s5, 16);            // lightning in the forearm
    }
  }

  return voxels();
}

// ── Export ──────────────────────────────────────────────────────────────────

export const ENTITY_MODELS: EnemyModelEntry[] = [
  {
    keyPrefix: 'vx-storm-titan',
    enemyKind: EnemyKindId.STORM_TITAN_BOSS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 5,
    bounds: STORM_TITAN_BOUNDS,
    originY: 0.85,
    build: buildStormTitan,
  },
];
