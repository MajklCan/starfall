/**
 * Mistmoor boss rig: THE MIRE WARDEN — a bandit-warlord soldier, ~1.5× the
 * Bandit Spearman, who holds a stake-walled war-camp in the drowned woods. He
 * fights with a heavy broadsword behind a raised heater shield, looses a single
 * arrow from a recurve bow slung across his back, and commits a telegraphed
 * shoulder-CHARGE on the strike frame — where the shield DROPS to his hip and he
 * is wide open, mirroring the sim's "shield down during the charge" exposure.
 *
 * Authored with the kingdoms local-frame technique (see woods-enemies.ts):
 * voxels placed in a forward/side/z frame, rotated into the 8 facings via
 * FACING_VECTOR, deduped through a coordinate Map, baked with FIXED bounds so
 * animation frames never slide. Bandit menace via dark leather + scavenged mail,
 * a fur mantle, a horned iron helm with a red war-rag, and bone trophies.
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
    if (z < 0) return;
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

// ── The Mire Warden ─────────────────────────────────────────────────────────

const CENTER = 12;
// Fixed bounds (diagonal facings sum forward+side). Sized for "slightly larger
// soldier", NOT a giant: baked at voxelW 4 (same pixel density as the Bandit
// Spearman, head-top ~z13) with a BROAD but SHORT build — helm-top ~z17, horns
// ~z20 — so he reads ≈1.5× the spearman, a burly man-at-arms, not a colossus.
const WARDEN_BOUNDS: VoxelBounds = {
  minX: 0, maxX: 24, minY: 0, maxY: 24, minZ: 0, maxZ: 21,
};

function buildMireWarden(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(CENTER, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0; // charge wind-up, shield up
  const strike = anim === 'attack' && frame % 2 === 1; // charge lunge, shield DOWN

  // ── Legs: broad stance, march stride, deep charge-lunge on the strike ─────
  for (const side of [-2, 2] as const) {
    const s = side < 0 ? -1 : 1;
    let footF = stride * s;
    if (windup) footF = s === 1 ? -2 : 1; // coil, sword-side foot loaded back
    if (strike) footF = s === 1 ? 3 : -2; // drive forward off the back foot
    box(footF - 1, side - 1, 0, footF, side + 1, 1, P.BOOTS); // heavy boots
    line(0, side, 3, footF, side, 1, P.LEATHER_D); // greave / breeches
    put(0, side, 2, P.MAIL); // mail skirt over the thigh
  }

  // ── Torso: scavenged mail under a black raider tabard, wide belt. Broad
  // (side −2..2) for boss bulk, but SHORT — z3..11 — so he reads burly, not tall.
  box(-1, -2, 3, 1, 2, 11, P.MAIL); // broad mail trunk
  box(1, -2, 4, 1, 2, 10, P.TUNIC_BLACK); // dark tabard front
  line(1, 0, 5, 1, 0, 9, P.TUNIC_RED); // blood-red center stripe
  box(-1, -2, 3, 1, 2, 3, P.LEATHER_D); // thick belt
  put(2, 0, 3, P.BRASS); // buckle
  put(2, -1, 3, P.IRON);
  put(2, 1, 3, P.IRON);

  // Fur mantle heaped over the broad shoulders (a warlord's spoils).
  box(-2, -3, 11, 0, 3, 12, P.FUR_GRAY);
  for (const s of [-3, -1, 1, 3] as const) put(-2, s, 10, P.FUR_GRAY_D);
  put(0, -3, 11, P.FUR_WHITE);
  put(0, 3, 11, P.FUR_WHITE);
  // Iron pauldrons capping the mantle.
  box(0, -3, 12, 1, -2, 13, P.IRON);
  box(0, 2, 12, 1, 3, 13, P.IRON);
  put(1, -3, 13, P.STEEL);
  put(1, 3, 13, P.STEEL);

  // ── Head: a thick neck into a stubbled face under a horned iron great-helm ─
  put(1, 0, 13, P.SKIN); // bull neck
  box(0, -1, 14, 1, 1, 15, P.SKIN);
  put(1, 0, 14, P.SKIN_D); // shadowed jaw
  box(0, -1, 16, 1, 1, 17, P.IRON); // helm dome
  put(2, -1, 16, P.IRON); // brow ridge
  put(2, 0, 16, P.STEEL);
  put(2, 1, 16, P.IRON);
  line(2, -1, 15, 2, 1, 15, P.TUNIC_BLACK); // dark visor slit
  put(1, 0, 18, P.STEEL); // crown rivet
  // Short bone horns curving up off the temples.
  line(0, -2, 17, -1, -3, 20, P.BONE);
  line(0, 2, 17, -1, 3, 20, P.BONE);
  put(-1, -3, 20, P.BONE_D);
  put(-1, 3, 20, P.BONE_D);
  // A red war-rag knotted round the helm, a tail trailing back.
  line(-1, -1, 17, -1, 1, 17, P.TUNIC_RED);
  line(-2, 0, 17, -3, 0, 16, P.TUNIC_RED);

  // ── Recurve bow + quiver slung across the back (the ranged threat) ────────
  // Bow stave runs low-front to high-back over the off shoulder.
  line(-2, -3, 5, -3, -1, 13, P.BOW_WOOD);
  line(-3, -1, 13, -3, 1, 15, P.BOW_WOOD);
  put(-3, 0, 9, P.LEATHER_D); // grip wrap
  line(-3, 1, 15, -2, 2, 7, P.BOW_WOOD); // lower limb curving back in
  // Quiver of arrows over the right hip, fletchings up.
  box(-2, -3, 7, -2, -2, 10, P.LEATHER);
  for (const s of [-3, -2] as const) {
    put(-2, s, 11, P.FLETCHING);
    put(-3, s, 12, P.ARROW_SHAFT);
  }

  // ── Heater shield on the off (+side) arm — RAISED, except on the charge ───
  // frontF = how far in front the disc sits; baseZ = its centre height. On the
  // strike it drops to the hip and swings wide: he is committed and exposed.
  const drawShield = (frontF: number, baseZ: number): void => {
    for (let s = 1; s <= 5; s++) {
      const ds = s - 3; // centre column at s = 3
      for (let z = baseZ - 4; z <= baseZ + 4; z++) {
        if (z >= baseZ - 1) {
          // Rounded top half.
          if (ds * ds + (z - (baseZ + 1)) * (z - (baseZ + 1)) * 0.55 > 7.2) continue;
        } else {
          // Tapering point toward the bottom.
          const taper = (baseZ - 1 - z) * 0.8;
          if (Math.abs(ds) > 2.2 - taper) continue;
        }
        put(frontF, s, z, Math.abs(ds) >= 2 ? P.IRON : P.SHIELD_WOOD);
        put(frontF - 1, s, z, P.WOOD_D); // plank backing / edge thickness
      }
    }
    // Iron boss + a daubed blood-red bandit device.
    put(frontF, 3, baseZ, P.STEEL);
    put(frontF, 3, baseZ + 1, P.IRON);
    put(frontF, 2, baseZ, P.IRON);
    put(frontF, 4, baseZ, P.IRON);
    put(frontF, 3, baseZ + 2, P.TUNIC_RED);
    put(frontF, 2, baseZ + 1, P.TUNIC_RED);
    put(frontF, 4, baseZ + 1, P.TUNIC_RED);
    put(frontF, 3, baseZ - 2, P.TUNIC_RED);
    // Off-forearm braced behind the boss.
    line(0, 2, 8, frontF - 1, 3, baseZ, P.MAIL);
    put(frontF - 1, 3, baseZ, P.SKIN);
  };

  // ── Sword arm (−side) + the broadsword, posed per stance ──────────────────
  if (windup) {
    // Shield up and braced; sword reared back over the shoulder, foot loaded.
    line(0, -2, 9, -1, -2, 12, P.MAIL);
    put(-1, -2, 13, P.SKIN);
    put(-1, -2, 14, P.SWORD_HILT);
    line(-2, -2, 14, -3, -1, 18, P.SWORD_BLADE); // blade reared high
    put(-2, -3, 14, P.IRON); // crossguard
    put(-2, -1, 14, P.IRON);
    drawShield(3, 8);
  } else if (strike) {
    // CHARGE: shield DROPPED to the hip (exposed), sword driven out front.
    line(0, -2, 9, 3, -2, 8, P.MAIL); // arm thrust forward
    put(4, -2, 8, P.SKIN);
    put(5, -2, 8, P.SWORD_HILT);
    put(5, -3, 8, P.IRON); // crossguard
    put(5, -1, 8, P.IRON);
    line(5, -2, 7, 8, -2, 4, P.SWORD_BLADE); // broadsword slashing down-forward
    put(8, -2, 3, P.STEEL); // bright tip
    drawShield(2, 4); // lowered + swung wide = open
  } else {
    // Guard / march: shield up and forward, broadsword carried at the ready.
    line(0, -2, 9, 1, -2, 7, P.MAIL);
    put(1, -2, 6, P.SKIN);
    put(1, -2, 5, P.SWORD_HILT); // grip below the hand
    put(1, -3, 6, P.IRON); // crossguard
    put(1, -1, 6, P.IRON);
    line(1, -2, 7, 2, -2, 15, P.SWORD_BLADE); // long blade angled up
    put(2, -2, 16, P.STEEL); // tip
    drawShield(3, 8);
  }

  return voxels();
}

// ── Exports ─────────────────────────────────────────────────────────────────

export const ENTITY_MODELS: EnemyModelEntry[] = [
  {
    keyPrefix: 'vx-mire-warden',
    enemyKind: EnemyKindId.MIRE_WARDEN_BOSS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4, // same pixel density as the Bandit Spearman — he's ~1.5× by build, not chunk
    bounds: WARDEN_BOUNDS,
    originY: 0.85,
    build: buildMireWarden,
  },
];
