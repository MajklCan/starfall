/**
 * Greenwood (Woods) enemy voxel rigs: Wolf, Bandit Spearman, Goblin Shaman and
 * the Elderwood Treant boss.
 *
 * Authored with the kingdoms local-frame technique (see dark-villager.ts):
 * voxels are placed in a forward/side/z frame, rotated into one of the 8
 * canonical facings via FACING_VECTOR, deduped through a coordinate-keyed Map,
 * and baked with FIXED bounds so animation frames never slide.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import { ENTITY_ANIMS } from '../model-types';
import type { EntityModelEntry, Facing8, VoxelBounds } from '../model-types';
import { EnemyKindId, type EnemyKindIdValue } from '../../../sim/ids';

/** Entity entry tagged with the enemy kind it renders (manifest convenience). */
export interface EnemyModelEntry extends EntityModelEntry {
  enemyKind: EnemyKindIdValue;
}

// ── Local-frame rig helpers ─────────────────────────────────────────────────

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
type BoxFn = (
  f0: number, s0: number, z0: number,
  f1: number, s1: number, z1: number, color: number
) => void;
type LineFn = (
  fromF: number, fromS: number, fromZ: number,
  toF: number, toS: number, toZ: number, color: number
) => void;

interface Rig {
  put: PutFn;
  box: BoxFn;
  line: LineFn;
  voxels: () => Voxel[];
}

function createRig(center: number, facing: Facing8): Rig {
  const { fx, fy } = FACING_VECTOR[facing];
  const sx = -fy;
  const sy = fx;
  const cells = new Map<string, Voxel>();

  const put: PutFn = (forward, side, z, color) => {
    const x = Math.round(center + forward * fx + side * sx);
    const y = Math.round(center + forward * fy + side * sy);
    cells.set(`${x},${y},${z}`, { x, y, z, color });
  };
  const box: BoxFn = (f0, s0, z0, f1, s1, z1, color) => {
    for (let z = z0; z <= z1; z++) {
      for (let f = f0; f <= f1; f++) {
        for (let s = s0; s <= s1; s++) put(f, s, z, color);
      }
    }
  };
  const line: LineFn = (fromF, fromS, fromZ, toF, toS, toZ, color) => {
    const steps = Math.max(
      Math.abs(toF - fromF), Math.abs(toS - fromS), Math.abs(toZ - fromZ), 1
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
  return { put, box, line, voxels: () => Array.from(cells.values()) };
}

// ── Wolf — low + long gray quadruped, amber eyes, lunging bite ──────────────

const WOLF_BOUNDS: VoxelBounds = {
  minX: -1, maxX: 21, minY: -1, maxY: 21, minZ: 0, maxZ: 10,
};

function buildWolf(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const lunge = anim === 'attack' && frame % 2 === 1;
  const bf = lunge ? 1 : 0; // trunk surges forward on the pounce
  const bz = windup ? -1 : 0; // crouch drop before the pounce
  const hf = lunge ? 2 : windup ? -1 : 0; // head extension / pull-back

  // Legs: trot alternates diagonal pairs; windup coils them, lunge stretches.
  const legSeeds = [
    { f: 2, s: -1, phase: 1 },
    { f: 2, s: 1, phase: -1 },
    { f: -3, s: -1, phase: -1 },
    { f: -3, s: 1, phase: 1 },
  ];
  for (const leg of legSeeds) {
    const front = leg.f > 0;
    const hipF = leg.f + bf;
    let footF = hipF;
    let footZ = 0;
    if (stride !== 0) {
      footF = hipF + stride * leg.phase;
      footZ = leg.phase === stride ? 0 : 1;
    } else if (windup) {
      footF = hipF + (front ? -1 : 1);
    } else if (lunge) {
      footF = hipF + (front ? 3 : -2);
      footZ = 1; // airborne, fully stretched
    }
    line(hipF, leg.s, 3 + bz, footF, leg.s, footZ, P.FUR_GRAY_D);
  }

  // Long low trunk, white chest bib, dark haunch tufts, shoulder hump.
  box(-4 + bf, -1, 3 + bz, 3 + bf, 1, 5 + bz, P.FUR_GRAY);
  box(3 + bf, -1, 3 + bz, 3 + bf, 1, 4 + bz, P.FUR_WHITE);
  put(-3 + bf, -2, 4 + bz, P.FUR_GRAY_D);
  put(-3 + bf, 2, 4 + bz, P.FUR_GRAY_D);
  put(-4 + bf, 0, 4 + bz, P.FUR_GRAY_D);
  box(0 + bf, -1, 6 + bz, 2 + bf, 1, 6 + bz, P.FUR_GRAY);
  // Spine ridge; hackles spike up while it winds up to pounce.
  for (let f = -4; f <= 1; f++) {
    put(f + bf, 0, 6 + bz, P.FUR_GRAY_D);
    if (windup && f % 2 === 0) put(f + bf, 0, 7 + bz, P.FUR_GRAY_D);
  }

  // Neck + skull with cheek ruffs, ears (pinned back mid-lunge), amber eyes.
  box(3 + bf, -1, 5 + bz, 4 + bf, 1, 6 + bz, P.FUR_GRAY);
  box(4 + hf, -1, 5 + bz, 5 + hf, 1, 7 + bz, P.FUR_GRAY);
  put(4 + hf, -2, 6 + bz, P.FUR_GRAY_D);
  put(4 + hf, 2, 6 + bz, P.FUR_GRAY_D);
  const earF = lunge ? 3 + hf : 4 + hf;
  put(earF, -1, 8 + bz, P.FUR_GRAY_D);
  put(earF, 1, 8 + bz, P.FUR_GRAY_D);
  put(5 + hf, -1, 7 + bz, P.GOLD);
  put(5 + hf, 1, 7 + bz, P.GOLD);

  // Muzzle: closed normally; gaping with white fangs + tongue mid-lunge.
  if (lunge) {
    box(6 + hf, -1, 6 + bz, 7 + hf, 1, 6 + bz, P.FUR_GRAY); // upper jaw
    put(7 + hf, 0, 7 + bz, P.IRON); // nose
    put(6 + hf, 0, 5 + bz, P.IRON); // mouth shadow
    put(7 + hf, -1, 5 + bz, P.FUR_WHITE); // upper fangs
    put(7 + hf, 1, 5 + bz, P.FUR_WHITE);
    box(6 + hf, -1, 4 + bz, 8 + hf, 1, 4 + bz, P.FUR_GRAY_D); // lower jaw
    put(7 + hf, 0, 4 + bz, P.BERRY); // tongue
    put(8 + hf, -1, 5 + bz, P.FUR_WHITE); // lower fangs
    put(8 + hf, 1, 5 + bz, P.FUR_WHITE);
  } else {
    box(6 + hf, 0, 5 + bz, 7 + hf, 0, 6 + bz, P.FUR_GRAY);
    put(7 + hf, 0, 6 + bz, P.IRON); // nose tip
    put(6 + hf, 0, 4 + bz, P.FUR_WHITE); // fang glint under the lip
  }

  // Bushy tail: raised curl at rest, streaming at a trot, flat in the attack.
  if (stride !== 0) {
    line(-5 + bf, 0, 5 + bz, -8 + bf, 0, 6 + bz, P.FUR_GRAY_D);
    put(-7 + bf, 0, 7 + bz, P.FUR_GRAY);
    put(-8 + bf, 0, 7 + bz, P.FUR_WHITE);
  } else if (anim === 'attack') {
    line(-5 + bf, 0, 4 + bz, -7 + bf, 0, 5 + bz, P.FUR_GRAY_D);
    put(-7 + bf, 0, 6 + bz, P.FUR_WHITE);
  } else {
    line(-5, 0, 5, -7, 0, 7, P.FUR_GRAY_D);
    put(-6, 0, 7, P.FUR_GRAY);
    put(-7, 0, 8, P.FUR_WHITE);
  }

  return voxels();
}

// ── Bandit Spearman — scruffy hooded human with a long thrusting spear ──────

const BANDIT_BOUNDS: VoxelBounds = {
  minX: -1, maxX: 21, minY: -1, maxY: 21, minZ: 0, maxZ: 18,
};

function buildBanditSpearman(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const strike = anim === 'attack' && frame % 2 === 1;

  // Legs: stride on the move, coiled stance on windup, lunge on the strike.
  for (const side of [-1, 1] as const) {
    let footF = stride * side;
    if (windup) footF = side === -1 ? -2 : 1;
    if (strike) footF = side === -1 ? 2 : -1; // spear-side leg leads
    line(0, side, 3, footF, side, 0, P.LEATHER_D);
    put(footF, side, 0, P.BOOTS);
    put(footF, side, 1, P.BOOTS);
  }

  // Tunic, belt with brass buckle, open leather vest, shoulder pads.
  box(-1, -1, 4, 0, 1, 7, P.TUNIC_BROWN);
  box(-1, -1, 4, 0, 1, 4, P.LEATHER_D);
  put(1, 0, 4, P.BRASS);
  for (const s of [-1, 1] as const) {
    put(1, s, 5, P.LEATHER);
    put(1, s, 6, P.LEATHER);
    put(1, s, 7, P.LEATHER);
  }
  put(0, -2, 8, P.LEATHER);
  put(0, 2, 8, P.LEATHER);

  // Ragged green cloak scraps hanging off the back (uneven lengths).
  line(-2, -1, 7, -2, -1, 5, P.TUNIC_GREEN);
  put(-2, 0, 7, P.TUNIC_GREEN);
  put(-2, 0, 6, P.TUNIC_GREEN);
  line(-2, 1, 7, -2, 1, 4, P.TUNIC_GREEN);

  // Head: stubbled jaw, eyes shadowed by a scruffy forest hood with a brim.
  put(0, 0, 8, P.SKIN);
  box(0, -1, 9, 1, 0, 11, P.SKIN);
  put(1, -1, 9, P.SKIN_D);
  put(1, 0, 9, P.SKIN_D);
  put(1, -1, 10, P.IRON);
  put(1, 0, 10, P.IRON);
  box(-1, -1, 12, 1, 0, 12, P.TUNIC_GREEN); // skull cap
  box(-1, -1, 11, -1, 0, 11, P.TUNIC_GREEN); // back of hood
  put(0, 0, 13, P.TUNIC_GREEN); // droopy peak
  put(-1, 0, 13, P.TUNIC_GREEN);
  put(-2, 0, 10, P.TUNIC_GREEN); // hood tail down the back
  put(2, -1, 11, P.TUNIC_GREEN); // brim overhanging the eyes
  put(2, 0, 11, P.TUNIC_GREEN);

  // Round wooden shield on the OFF (right, +side) arm — this is the FRONT_GUARD
  // enemy, so the raised shield is his identity: he turtles behind it and only
  // drops it to lunge. `frontF` = how far forward the disc sits; `baseZ` = its
  // centre height (lowered when he commits a thrust = open + punishable).
  const drawShield = (frontF: number, baseZ: number): void => {
    for (let s = -1; s <= 3; s++) {
      for (let z = baseZ - 3; z <= baseZ + 3; z++) {
        const ds = s - 1;
        const dz = (z - baseZ) * 0.8;
        const rr = ds * ds + dz * dz;
        if (rr > 6.6) continue;
        // Bright STEEL rim band outlines the disc against the dark body; a
        // painted brick-red field inside reads instantly as a shield (the brown
        // wood version vanished into his leather). Inner field stays warmer at
        // the very centre so the boss has something to sit on.
        put(frontF, s, z, rr > 4.0 ? P.STEEL : P.TUNIC_RED);
        put(frontF - 1, s, z, P.WOOD_D); // plank backing / edge thickness
      }
    }
    // Brass boss dome at the centre — the unmistakable focal "this is a shield".
    put(frontF, 1, baseZ, P.BRASS);
    put(frontF, 1, baseZ + 1, P.BRASS);
    put(frontF, 0, baseZ, P.BRASS);
    put(frontF, 2, baseZ, P.GOLD);
    // Dark plank seams radiating from the boss for a hand-built-shield read.
    put(frontF, 1, baseZ + 2, P.WOOD_D);
    put(frontF, 1, baseZ - 2, P.WOOD_D);
    // Off-forearm braced behind the shield, gripping the boss.
    line(0, 2, 7, frontF - 1, 1, baseZ, P.TUNIC_BROWN);
    put(frontF - 1, 1, baseZ, P.SKIN);
  };

  // Arms + the long spear (WOOD_L shaft, STEEL leaf tip).
  if (windup) {
    // Spear level at the shoulder, pulled back; shield still up and braced.
    line(-4, -2, 8, 3, -2, 8, P.WOOD_L);
    put(4, -2, 8, P.STEEL);
    put(5, -2, 8, P.STEEL);
    line(0, -2, 7, -2, -2, 8, P.TUNIC_BROWN);
    put(-2, -2, 8, P.SKIN);
    drawShield(3, 7);
  } else if (strike) {
    // Full thrust — tip way out front, shield DROPPED to the hip (he's open).
    line(-1, -2, 8, 7, -2, 8, P.WOOD_L);
    put(8, -2, 8, P.STEEL);
    put(9, -2, 8, P.STEEL);
    put(8, -2, 9, P.STEEL);
    line(0, -2, 7, 2, -2, 8, P.TUNIC_BROWN);
    put(2, -2, 8, P.SKIN);
    drawShield(2, 4);
  } else {
    // Braced guard stance: spear carried upright, shield up and forward.
    line(0, -2, 7, 1, -2, 5, P.TUNIC_BROWN);
    line(1, -2, 1, 1, -2, 15, P.WOOD_L);
    put(1, -2, 6, P.LEATHER_D); // grip wrap
    put(1, -2, 5, P.SKIN); // hand
    put(1, -2, 16, P.STEEL);
    put(1, -2, 17, P.STEEL);
    drawShield(3, 7);
  }

  return voxels();
}

// ── Goblin Shaman — small green caster, bone charms, ember staff ────────────

const SHAMAN_BOUNDS: VoxelBounds = {
  minX: 0, maxX: 20, minY: 0, maxY: 20, minZ: 0, maxZ: 13,
};

function buildGoblinShaman(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const raise = anim === 'attack' && frame % 2 === 0;
  const flare = anim === 'attack' && frame % 2 === 1;

  // Bare green feet + stubby legs.
  for (const side of [-1, 1] as const) {
    put(stride * side, side, 0, P.SKIN_GREEN);
    put(0, side, 1, P.SKIN_GREEN);
  }

  // Ragged red robe, rope knot, loot pouch.
  box(-1, -1, 2, 0, 1, 5, P.TUNIC_RED);
  put(1, 0, 3, P.WOOD_M);
  put(1, -1, 3, P.LEATHER);

  // Bone necklace with a hanging fang.
  put(1, -1, 5, P.BONE);
  put(1, 0, 5, P.BONE);
  put(1, 1, 5, P.BONE);
  put(1, 0, 4, P.BONE_D);

  // Oversized head: hooked nose, ember eyes, swept ears, bone topknot spike.
  box(0, -1, 6, 1, 1, 8, P.SKIN_GREEN);
  put(2, 0, 7, P.SKIN_GREEN);
  put(2, 0, 6, P.SKIN_GREEN);
  put(2, -1, 7, P.EMBER);
  put(2, 1, 7, P.EMBER);
  line(0, 2, 7, -1, 4, 8, P.SKIN_GREEN);
  line(0, -2, 7, -1, -4, 8, P.SKIN_GREEN);
  put(0, 0, 9, P.BONE);

  // Crooked staff with an ember orb — raised to channel, flares on the cast.
  if (raise) {
    line(1, -2, 3, 1, -2, 10, P.WOOD_D);
    put(1, -2, 11, P.EMBER);
    put(1, -2, 12, P.LAVA_BRIGHT);
    line(0, -2, 5, 1, -2, 7, P.TUNIC_RED);
    put(1, -2, 6, P.SKIN_GREEN);
    line(0, 2, 5, 1, 2, 7, P.TUNIC_RED); // off hand channeling upward
    put(1, 2, 7, P.SKIN_GREEN);
  } else if (flare) {
    line(0, -2, 2, 4, -2, 7, P.WOOD_D); // staff thrust forward
    line(0, -2, 5, 2, -2, 6, P.TUNIC_RED);
    put(2, -2, 5, P.SKIN_GREEN);
    line(0, 2, 5, -2, 2, 4, P.TUNIC_RED); // off arm flung back
    put(-2, 2, 4, P.SKIN_GREEN);
    // Orb detonation: bright core, ember shell, flying sparks.
    put(5, -2, 8, P.LAVA_BRIGHT);
    put(4, -2, 8, P.EMBER);
    put(6, -2, 8, P.EMBER);
    put(5, -2, 9, P.EMBER);
    put(5, -2, 7, P.EMBER);
    put(5, -1, 8, P.EMBER);
    put(5, -3, 8, P.EMBER);
    put(7, -2, 9, P.LAVA_BRIGHT);
    put(6, -3, 7, P.LAVA_BRIGHT);
    put(6, -1, 9, P.LAVA_BRIGHT);
  } else {
    line(1, -2, 0, 1, -2, 5, P.WOOD_D); // crooked shaft, kinked near the top
    line(1, -2, 5, 2, -2, 8, P.WOOD_D);
    put(2, -2, 9, P.EMBER);
    put(2, -2, 10, P.LAVA_BRIGHT);
    line(0, -2, 5, 1, -2, 4, P.TUNIC_RED);
    put(1, -2, 3, P.SKIN_GREEN); // hand on the shaft
    line(0, 2, 5, stride, 2, 3, P.TUNIC_RED);
    put(stride, 2, 2, P.SKIN_GREEN);
  }

  return voxels();
}

// ── Elderwood Treant — walking-tree boss, branch-arm slam, gold eye-knots ───

const TREANT_BOUNDS: VoxelBounds = {
  minX: 0, maxX: 26, minY: 0, maxY: 26, minZ: 0, maxZ: 27,
};

function buildTreant(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(13, facing);
  const stepFrame = anim === 'move' ? frame % 2 : -1;
  const windup = anim === 'attack' && frame % 2 === 0;
  const slam = anim === 'attack' && frame % 2 === 1;

  /** Two parallel lines = a branch limb thick enough to read at boss scale. */
  const limb = (
    f0: number, s0: number, z0: number,
    f1: number, s1: number, z1: number, color: number
  ): void => {
    line(f0, s0, z0, f1, s1, z1, color);
    line(f0, s0, z0 + 1, f1, s1, z1 + 1, color);
  };

  // Root feet + trunk legs. Lumbering walk lifts one root cluster at a time.
  for (const side of [-1, 1] as const) {
    const s = side * 2;
    const stepping = stepFrame === (side === 1 ? 0 : 1);
    const df = stepping ? 1 : 0;
    const dz = stepping ? 1 : 0;
    box(-1 + df, s - 1, dz, 1 + df, s + 1, 1 + dz, P.TREE_TRUNK_D);
    line(1 + df, s, dz, 3 + df, s, dz, P.TREE_TRUNK_D); // front root toe
    put(3 + df, s - side, dz, P.TREE_TRUNK_D);
    line(-1 + df, s, dz, -3 + df, s, dz, P.TREE_TRUNK_D); // heel root
    put(0 + df, s + side * 2, dz, P.TREE_TRUNK_D); // outward toe
    box(-1 + df, s - 1, 2 + dz, 0 + df, s + 1, 6, P.TREE_TRUNK_L);
    line(0 + df, s, 2 + dz, 0 + df, s, 6, P.TREE_TRUNK_D); // bark streak
  }

  // Hip root mass + tall trunk torso.
  box(-3, -3, 7, 2, 3, 7, P.TREE_TRUNK_D);
  box(-2, -2, 8, 1, 2, 16, P.TREE_TRUNK_L);

  // Bark plates (WOOD_D) and dark grain streaks wrapped around the trunk.
  line(1, -2, 8, 1, -2, 12, P.WOOD_D);
  line(1, 1, 8, 1, 1, 10, P.WOOD_D);
  line(0, 2, 9, 0, 2, 14, P.WOOD_D);
  line(-2, -1, 9, -2, -1, 13, P.WOOD_D);
  line(-2, 1, 10, -2, 1, 15, P.WOOD_D);
  put(1, 0, 9, P.TREE_TRUNK_D);
  put(1, -1, 13, P.TREE_TRUNK_D);
  put(0, -2, 11, P.WOOD_D);
  put(0, -2, 12, P.WOOD_D);

  // Face: heavy brow ridge, glowing gold eye-knots, hollow mouth crack that
  // gapes into a roar while it attacks.
  put(2, -1, 15, P.WOOD_D);
  put(2, 0, 15, P.WOOD_D);
  put(2, 1, 15, P.WOOD_D);
  put(2, -1, 14, P.GOLD);
  put(2, 1, 14, P.GOLD);
  put(1, 0, 12, P.WOOD_DOOR);
  put(1, 0, 11, P.WOOD_DOOR);
  if (windup || slam) {
    put(1, -1, 11, P.WOOD_DOOR);
    put(1, 1, 11, P.WOOD_DOOR);
    put(1, 0, 10, P.WOOD_DOOR);
  }

  // Broad shoulder boughs.
  box(-1, -4, 15, 0, 4, 16, P.TREE_TRUNK_L);

  // Crown canopy: layered leaf discs with deterministic gaps, lit tips and a
  // few berry clusters. Sways with the gait; tilts back on windup, forward on
  // the slam. Drawn BEFORE the arms so raised branches cut through the leaves.
  const tiltF = windup ? -1 : slam ? 1 : 0;
  const swayS = stepFrame === 0 ? 1 : stepFrame === 1 ? -1 : 0;
  const crown = (z: number, r: number, cut: number, color: number): void => {
    for (let f = -r; f <= r; f++) {
      for (let s = -r; s <= r; s++) {
        if (Math.abs(f) + Math.abs(s) > cut) continue;
        const hash = (((f * 7 + s * 13 + z * 5) % 9) + 9) % 9;
        if (hash === 0) continue; // leafy holes
        const c =
          hash === 1 && z >= 19 ? P.TREE_CANOPY_L
          : hash === 2 && z <= 18 ? P.TREE_CANOPY_D
          : color;
        put(f + tiltF, s + swayS, z, c);
      }
    }
  };
  crown(17, 5, 6, P.TREE_CANOPY_D);
  crown(18, 5, 7, P.TREE_CANOPY_M);
  crown(19, 6, 7, P.TREE_CANOPY_M);
  crown(20, 6, 7, P.TREE_CANOPY_M);
  crown(21, 5, 6, P.TREE_CANOPY_M);
  crown(22, 4, 5, P.TREE_CANOPY_M);
  crown(23, 3, 4, P.TREE_CANOPY_L);
  crown(24, 2, 3, P.TREE_CANOPY_L);
  put(tiltF, swayS, 25, P.TREE_CANOPY_L);
  put(3 + tiltF, 3 + swayS, 20, P.BERRY);
  put(-3 + tiltF, 2 + swayS, 21, P.BERRY);
  put(2 + tiltF, -4 + swayS, 19, P.BERRY);

  // Branch arms: hang at rest, heave overhead on windup, slam into the ground
  // with splayed claw twigs (plus kicked-up dirt) on the strike frame.
  for (const side of [-1, 1] as const) {
    const s4 = side * 4;
    if (windup) {
      limb(0, s4, 15, 2, side * 3, 21, P.TREE_TRUNK_D);
      limb(2, side * 3, 21, 3, side * 2, 24, P.TREE_TRUNK_D);
      line(3, side * 2, 24, 5, side * 2, 26, P.WOOD_D);
      line(3, side * 2, 24, 2, side * 3, 26, P.WOOD_D);
      line(3, side * 2, 24, 4, side, 26, P.WOOD_D);
    } else if (slam) {
      limb(0, s4, 15, 4, side * 3, 8, P.TREE_TRUNK_D);
      limb(4, side * 3, 8, 6, side * 2, 3, P.TREE_TRUNK_D);
      line(6, side * 2, 3, 8, side * 2, 0, P.WOOD_D);
      line(6, side * 2, 3, 8, side * 3, 0, P.WOOD_D);
      line(6, side * 2, 3, 8, side, 0, P.WOOD_D);
      put(9, side, 0, P.DIRT_M); // kicked-up dirt
    } else {
      // Arms counter-swing the stepping leg while walking.
      const stepping = stepFrame === (side === 1 ? 0 : 1);
      const armDf = stepFrame < 0 ? 0 : stepping ? -1 : 1;
      limb(0, s4, 15, 1 + armDf, side * 5, 10, P.TREE_TRUNK_D);
      limb(1 + armDf, side * 5, 10, 2 + armDf, side * 5, 6, P.TREE_TRUNK_D);
      put(3 + armDf, side * 5, 5, P.WOOD_D);
      put(2 + armDf, side * 6, 5, P.WOOD_D);
      put(2 + armDf, side * 4, 5, P.WOOD_D);
    }
  }

  return voxels();
}

// ── Exports ─────────────────────────────────────────────────────────────────

export const ENTITY_MODELS: EnemyModelEntry[] = [
  {
    keyPrefix: 'vx-wolf',
    enemyKind: EnemyKindId.WOLF,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: WOLF_BOUNDS,
    originY: 0.85,
    build: buildWolf,
  },
  {
    keyPrefix: 'vx-bandit-spearman',
    enemyKind: EnemyKindId.BANDIT_SPEARMAN,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: BANDIT_BOUNDS,
    originY: 0.85,
    build: buildBanditSpearman,
  },
  {
    keyPrefix: 'vx-goblin-shaman',
    enemyKind: EnemyKindId.GOBLIN_SHAMAN,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: SHAMAN_BOUNDS,
    originY: 0.85,
    build: buildGoblinShaman,
  },
  {
    keyPrefix: 'vx-treant',
    enemyKind: EnemyKindId.TREANT_BOSS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 5,
    bounds: TREANT_BOUNDS,
    originY: 0.85,
    build: buildTreant,
  },
];
