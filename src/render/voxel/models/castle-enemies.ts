/**
 * Greycairn Keep (Castle) enemy voxel rigs: Man-at-Arms, Crossbowman, Castle
 * Knight and the Black Castellan boss — a medieval human garrison.
 *
 * Authored with the kingdoms local-frame technique (see woods-enemies.ts):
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

// ── Man-at-Arms — mail hauberk + red tabard, sword & round shield ───────────

const MAN_AT_ARMS_BOUNDS: VoxelBounds = {
  minX: -1, maxX: 21, minY: -1, maxY: 21, minZ: 0, maxZ: 18,
};

function buildManAtArms(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const strike = anim === 'attack' && frame % 2 === 1;

  // Legs: march stride on the move, braced lunge on the strike.
  for (const side of [-1, 1] as const) {
    let footF = stride * side;
    if (windup) footF = side === 1 ? -1 : 1; // coil, sword-side foot back
    if (strike) footF = side === 1 ? 2 : -1; // step in behind the chop
    line(0, side, 3, footF, side, 0, P.MAIL_D);
    put(footF, side, 0, P.BOOTS);
    put(footF, side, 1, P.BOOTS);
    put(0, side, 2, P.MAIL); // mail skirt hem over the thigh
  }

  // Torso: mail hauberk under a red tabard, leather belt at the waist.
  box(-1, -1, 4, 0, 1, 11, P.MAIL);
  box(0, -1, 5, 0, 1, 10, P.TUNIC_RED); // tabard front panel
  put(0, 0, 4, P.TUNIC_RED);
  box(-1, -1, 4, 0, 1, 4, P.LEATHER_D); // belt
  put(1, 0, 4, P.BRASS); // buckle
  // Mail shoulders / collar.
  put(0, -2, 10, P.MAIL_D);
  put(0, 2, 10, P.MAIL_D);
  box(-1, -1, 11, 0, 1, 11, P.MAIL_D); // mail coif neck

  // Head: skin face under an open kettle/nasal helm with an iron nasal bar.
  box(0, -1, 12, 1, 1, 13, P.SKIN);
  put(1, 0, 12, P.IRON); // nasal bar down the face
  put(1, 0, 13, P.STEEL);
  box(-1, -1, 14, 1, 1, 14, P.STEEL); // helm dome
  box(-1, -1, 15, 1, 1, 15, P.STEEL);
  put(0, 0, 16, P.STEEL); // crown rivet
  put(2, -1, 14, P.STEEL); // brim peak
  put(2, 1, 14, P.STEEL);
  put(2, 0, 14, P.STEEL);

  // Left arm — round/heater shield held up (stays raised in every pose).
  // Shield body offset out to the man's left side (positive side).
  box(1, 2, 5, 2, 4, 9, P.SHIELD_WOOD); // wooden face
  box(1, 2, 6, 1, 4, 8, P.STEEL); // central boss
  put(1, 3, 7, P.IRON); // boss spike shadow
  // Iron rim ringing the shield edge.
  for (const z of [5, 9] as const) {
    put(1, 2, z, P.IRON);
    put(1, 3, z, P.IRON);
    put(1, 4, z, P.IRON);
  }
  put(1, 2, 6, P.IRON);
  put(1, 2, 8, P.IRON);
  put(1, 4, 6, P.IRON);
  put(1, 4, 8, P.IRON);
  // Shield arm tucked behind it.
  line(0, 1, 9, 1, 2, 7, P.MAIL);
  put(1, 2, 7, P.SKIN); // gripping hand

  // Right arm + short sword — overhead chop.
  if (windup) {
    // Blade raised high behind the head, pommel near the shoulder.
    line(0, -2, 9, -1, -2, 12, P.MAIL); // upper arm cocked back
    line(-1, -2, 12, -1, -1, 14, P.MAIL); // forearm up
    put(-1, -1, 14, P.SKIN); // fist over the head
    put(-1, -1, 15, P.SWORD_HILT); // grip
    line(-1, -1, 16, -2, -1, 21, P.SWORD_BLADE); // blade reared back
    put(-2, -2, 15, P.IRON); // crossguard
    put(-2, 0, 15, P.IRON);
  } else if (strike) {
    // Swung forward and down, blade out past the body.
    line(0, -2, 9, 2, -2, 8, P.MAIL); // arm driven forward
    put(3, -2, 7, P.SKIN); // fist
    put(4, -2, 7, P.SWORD_HILT);
    put(4, -3, 7, P.IRON); // crossguard
    put(4, -1, 7, P.IRON);
    line(4, -2, 6, 7, -2, 3, P.SWORD_BLADE); // blade slashing down
    put(8, -2, 2, P.SWORD_BLADE); // tip
  } else {
    // Sword carried at the ready; free-ish arm swings while walking.
    line(0, -2, 9, 1, -2, 6, P.MAIL); // arm down the side
    put(1, -2, 5, P.SKIN); // hand
    put(1, -2, 4, P.SWORD_HILT); // grip below the hand
    put(1, -3, 5, P.IRON); // crossguard
    put(1, -1, 5, P.IRON);
    line(1, -2, 6, 2, -2, 13, P.SWORD_BLADE); // blade angled up at rest
    put(2, -2, 14, P.SWORD_BLADE); // tip
  }

  return voxels();
}

// ── Crossbowman — leather + light mail, level crossbow, backpedalling kiter ──

const CROSSBOWMAN_BOUNDS: VoxelBounds = {
  minX: -1, maxX: 21, minY: -1, maxY: 21, minZ: 0, maxZ: 17,
};

function buildCrossbowman(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  // Wary backpedal: the rear (sword-side) foot drags, weight stays low.
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const aim = anim === 'attack' && frame % 2 === 0; // raised + sighting
  const loose = anim === 'attack' && frame % 2 === 1; // recoil + bolt flies

  // Legs: backpedalling stride — leading foot reaches back, never lunges in.
  for (const side of [-1, 1] as const) {
    let footF = -stride * side; // reversed gait = retreating
    if (aim) footF = side === 1 ? 1 : -1; // braced, slight stagger
    if (loose) footF = side === 1 ? -1 : 0; // rock back on recoil
    line(0, side, 3, footF, side, 0, P.LEATHER_D);
    put(footF, side, 0, P.BOOTS);
    put(footF, side, 1, P.BOOTS);
  }

  // Torso: leather jerkin with a little mail at the shoulders, belt + quiver.
  box(-1, -1, 4, 0, 1, 10, P.LEATHER);
  box(-1, -1, 4, 0, 1, 4, P.LEATHER_D); // belt
  put(1, 0, 4, P.BRASS);
  put(0, -2, 9, P.MAIL); // mail-trimmed shoulders
  put(0, 2, 9, P.MAIL);
  box(-1, -1, 10, 0, 1, 10, P.MAIL); // mail collar
  // Bolt quiver slung on the back.
  line(-2, 1, 5, -2, 1, 9, P.LEATHER_D);
  put(-2, 1, 9, P.STEEL); // bolt heads poking up
  put(-2, 1, 10, P.STEEL);

  // Head: skin face under a broad-brimmed steel kettle helm.
  box(0, -1, 11, 1, 1, 12, P.SKIN);
  put(1, -1, 11, P.SKIN_D);
  put(1, 1, 11, P.SKIN_D);
  box(-1, -1, 13, 1, 1, 13, P.STEEL); // helm bowl
  put(0, 0, 14, P.STEEL); // crown
  // Wide brim ringing the helm.
  for (const s of [-2, -1, 0, 1, 2] as const) {
    put(2, s, 13, P.STEEL);
    put(-2, s, 13, P.STEEL);
  }
  put(0, -2, 13, P.STEEL);
  put(0, 2, 13, P.STEEL);

  // Crossbow held level in both hands. Stock = WOOD_M, prod = STEEL across the
  // front, plus a loaded STEEL bolt.
  if (aim) {
    // Raised and sighting forward, bolt seated and ready.
    line(0, 0, 9, 4, 0, 9, P.WOOD_M); // stock thrust forward
    put(5, 0, 9, P.WOOD_M);
    line(4, -3, 9, 4, 3, 9, P.STEEL); // prod (bow limbs) across the front
    put(4, -3, 10, P.STEEL);
    put(4, 3, 10, P.STEEL);
    line(4, 0, 9, 6, 0, 9, P.STEEL); // loaded bolt down the groove
    // Both hands on the weapon.
    line(0, -2, 8, 2, -1, 9, P.LEATHER); // forward support arm
    put(2, -1, 9, P.SKIN);
    line(0, 2, 8, 1, 1, 9, P.LEATHER); // trigger hand at the stock
    put(1, 1, 9, P.SKIN);
  } else if (loose) {
    // Small backward recoil; the bolt has left the front.
    line(-1, 0, 9, 3, 0, 9, P.WOOD_M); // stock kicked back
    line(3, -3, 9, 3, 3, 9, P.STEEL); // prod (string released, limbs forward)
    put(3, -3, 8, P.STEEL);
    put(3, 3, 8, P.STEEL);
    // The loosed bolt streaking off the front.
    line(6, 0, 9, 9, 0, 9, P.STEEL);
    put(9, 0, 9, P.IRON); // bolt head
    // Hands recoiling.
    line(0, -2, 8, 1, -1, 9, P.LEATHER);
    put(1, -1, 9, P.SKIN);
    line(0, 2, 8, 0, 1, 9, P.LEATHER);
    put(0, 1, 9, P.SKIN);
  } else {
    // Carried level at the ready while backpedalling.
    line(0, 0, 8, 3, 0, 8, P.WOOD_M); // stock
    line(3, -3, 8, 3, 3, 8, P.STEEL); // prod across the front
    put(3, -3, 9, P.STEEL);
    put(3, 3, 9, P.STEEL);
    line(3, 0, 8, 5, 0, 8, P.STEEL); // loaded bolt
    // Hands on the weapon; arms read as cradling it.
    line(0, -2, 8, 2, -1, 8, P.LEATHER);
    put(2, -1, 8, P.SKIN);
    line(0, 2, 8, 1, 1, 8, P.LEATHER);
    put(1, 1, 8, P.SKIN);
  }

  return voxels();
}

// ── Castle Knight — full plate, closed great-helm w/ red crest, big shield ──

const CASTLE_KNIGHT_BOUNDS: VoxelBounds = {
  minX: -1, maxX: 22, minY: -1, maxY: 22, minZ: 0, maxZ: 19,
};

function buildCastleKnight(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(10, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const strike = anim === 'attack' && frame % 2 === 1;

  // Legs: heavy plated greaves. Wider stance than the man-at-arms (bulkier).
  for (const side of [-1, 1] as const) {
    const s = side * 2;
    let footF = stride * side;
    if (windup) footF = side === 1 ? -1 : 1; // coil for the big swing
    if (strike) footF = side === 1 ? 2 : -1; // brace into the slam
    box(-1, s - 1, 2, 0, s + 1, 3, P.STEEL); // plated thigh
    line(0, s, 2, footF, s, 0, P.HULL_D); // shin
    box(footF - 1, s - 1, 0, footF, s + 1, 0, P.IRON); // sabaton foot
  }

  // Torso: a bulky plate breastplate with a fauld below the waist.
  box(-1, -2, 4, 1, 2, 12, P.STEEL); // broad cuirass
  box(0, -2, 4, 1, 2, 5, P.HULL_D); // fauld / belt skirt shadow
  put(2, 0, 9, P.HULL_M); // breastplate ridge
  put(2, 0, 10, P.HULL_M);
  put(2, -1, 8, P.HULL_D); // chest fluting
  put(2, 1, 8, P.HULL_D);
  // Big pauldrons capping the shoulders.
  box(0, -3, 11, 1, -2, 13, P.STEEL); // left pauldron
  box(0, 2, 11, 1, 3, 13, P.STEEL); // right pauldron
  put(1, -3, 13, P.HULL_M);
  put(1, 3, 13, P.HULL_M);

  // Closed great-helm with a dark visor slit and a red plume crest on top.
  box(0, -1, 13, 1, 1, 16, P.STEEL); // helm box
  put(2, -1, 15, P.STEEL); // faceplate bevel
  put(2, 0, 15, P.STEEL);
  put(2, 1, 15, P.STEEL);
  box(2, -1, 14, 2, 1, 14, P.IRON); // dark visor slit
  for (let s = -1; s <= 1; s++) put(2, s, 13, P.IRON); // breath holes row
  // Red plume crest running along the crown.
  line(-1, 0, 17, 1, 0, 17, P.TUNIC_RED);
  put(0, 0, 18, P.TUNIC_RED);
  put(-1, 0, 18, P.TUNIC_RED);

  // LARGE heater shield on the left arm — prominent, held forward at rest.
  // (Left = positive side.) Wide steel face with a gold chevron + iron rim.
  box(2, 2, 3, 3, 5, 11, P.STEEL); // big shield face
  put(3, 3, 8, P.GOLD); // heraldic chevron
  put(3, 4, 7, P.GOLD);
  put(3, 5, 6, P.GOLD);
  put(3, 3, 6, P.GOLD);
  put(3, 4, 5, P.GOLD);
  put(3, 5, 4, P.GOLD);
  // Iron rim around the shield.
  for (let z = 3; z <= 11; z++) {
    put(3, 2, z, P.IRON);
    put(3, 5, z, P.IRON);
  }
  for (let s = 2; s <= 5; s++) {
    put(3, s, 3, P.IRON);
    put(3, s, 11, P.IRON);
  }
  // Shield arm behind it.
  line(1, 1, 10, 2, 3, 7, P.STEEL);

  // Right hand — a longsword, heavy two-handed downward swing.
  if (windup) {
    // Hauled up high and back over the shoulder, both hands on the hilt.
    line(0, -2, 11, -1, -2, 14, P.STEEL); // arm reared back
    put(-1, -2, 15, P.SKIN); // fists
    put(-1, -1, 15, P.SKIN);
    put(-1, -2, 16, P.SWORD_HILT); // grip
    line(-1, -2, 17, -2, -2, 22, P.SWORD_BLADE); // long blade up & back
    put(-2, -3, 16, P.IRON); // crossguard
    put(-2, -1, 16, P.IRON);
  } else if (strike) {
    // Slammed forward and down in a wide arc, blade well past the body.
    line(0, -2, 11, 2, -2, 9, P.STEEL); // arms driven forward
    put(3, -2, 8, P.SKIN);
    put(3, -1, 8, P.SKIN);
    put(4, -2, 8, P.SWORD_HILT);
    put(4, -3, 8, P.IRON); // crossguard
    put(4, -1, 8, P.IRON);
    line(4, -2, 7, 8, -2, 2, P.SWORD_BLADE); // long blade cleaving down
    put(9, -2, 1, P.SWORD_BLADE); // tip near the ground
  } else {
    // Longsword held point-up at the ready; shield forward.
    line(0, -3, 11, 1, -3, 8, P.STEEL); // arm down the side
    put(1, -3, 7, P.SKIN); // hand
    put(1, -3, 6, P.SWORD_HILT); // grip
    put(1, -4, 7, P.IRON); // crossguard
    put(1, -2, 7, P.IRON);
    line(1, -3, 8, 2, -3, 16, P.SWORD_BLADE); // long blade up
    put(2, -3, 17, P.SWORD_BLADE); // tip
  }

  return voxels();
}

// ── The Black Castellan (BOSS) — towering warlord in blackened plate ────────

const CASTELLAN_BOUNDS: VoxelBounds = {
  minX: -2, maxX: 28, minY: -2, maxY: 28, minZ: 0, maxZ: 27,
};

function buildCastellan(facing: Facing8, anim: string, frame: number): Voxel[] {
  const { put, box, line, voxels } = createRig(13, facing);
  const stride = anim === 'move' ? (frame % 2 === 0 ? 1 : -1) : 0;
  const windup = anim === 'attack' && frame % 2 === 0;
  const slam = anim === 'attack' && frame % 2 === 1;
  // Whole body leans back to haul the greatsword up, forward on the cleave.
  const leanF = windup ? -2 : slam ? 2 : 0;

  // Legs: massive plated greaves, a heavy deliberate stride (wide stance).
  for (const side of [-1, 1] as const) {
    const s = side * 3;
    let footF = stride * side * 2; // long, slow steps
    if (windup) footF = side === 1 ? -2 : 1;
    if (slam) footF = side === 1 ? 3 : -2; // plant and drive forward
    box(-1, s - 1, 3, 1, s + 1, 6, P.OBSIDIAN_M); // thigh plate
    line(0, s, 3, footF, s, 0, P.OBSIDIAN_D); // shin
    box(footF - 1, s - 1, 0, footF + 1, s + 1, 1, P.IRON); // greave/sabaton
    put(footF + 2, s, 0, P.IRON); // toe spur
  }

  // Hips + a towering blackened-plate torso (~2x a soldier's mass).
  box(-2 + leanF, -3, 6, 2 + leanF, 3, 7, P.OBSIDIAN_D); // belt of plates
  box(-2 + leanF, -3, 8, 2 + leanF, 3, 18, P.TUNIC_BLACK); // breastplate body
  // Obsidian highlight ridges down the chest.
  line(3 + leanF, 0, 9, 3 + leanF, 0, 17, P.OBSIDIAN_L);
  put(3 + leanF, -2, 12, P.OBSIDIAN_L);
  put(3 + leanF, 2, 12, P.OBSIDIAN_L);
  put(3 + leanF, -1, 15, P.OBSIDIAN_M);
  put(3 + leanF, 1, 15, P.OBSIDIAN_M);
  put(3 + leanF, 0, 10, P.GOLD); // a gold rivel boss on the chest
  // Huge spiked pauldrons.
  box(-1 + leanF, -5, 17, 1 + leanF, -3, 19, P.OBSIDIAN_M); // left pauldron
  box(-1 + leanF, 3, 17, 1 + leanF, 5, 19, P.OBSIDIAN_M); // right pauldron
  put(1 + leanF, -5, 20, P.OBSIDIAN_L); // spikes
  put(1 + leanF, 5, 20, P.OBSIDIAN_L);
  put(0 + leanF, -5, 20, P.OBSIDIAN_L);
  put(0 + leanF, 5, 20, P.OBSIDIAN_L);

  // Tattered dark-red cape streaming off the back (drawn before the head).
  for (let z = 7; z <= 18; z++) {
    put(-3 + leanF, -2, z, P.TUNIC_RED);
    put(-3 + leanF, 0, z, P.TUNIC_RED);
    put(-3 + leanF, 2, z, P.TUNIC_RED);
  }
  // Ragged uneven hem trailing low.
  line(-3 + leanF, -2, 7, -5 + leanF, -2, 2, P.TUNIC_RED);
  line(-3 + leanF, 2, 7, -5 + leanF, 2, 4, P.TUNIC_RED);
  put(-4 + leanF, 0, 5, P.TUNIC_RED);
  put(-5 + leanF, 0, 3, P.TUNIC_RED);

  // Head: a horned/crowned great-helm — gold crown band, dark iron visor slit,
  // two short horns.
  box(0 + leanF, -2, 19, 2 + leanF, 2, 23, P.OBSIDIAN_M); // helm box
  put(3 + leanF, -2, 21, P.OBSIDIAN_M); // faceplate
  put(3 + leanF, -1, 21, P.OBSIDIAN_M);
  put(3 + leanF, 0, 21, P.OBSIDIAN_M);
  put(3 + leanF, 1, 21, P.OBSIDIAN_M);
  put(3 + leanF, 2, 21, P.OBSIDIAN_M);
  box(3 + leanF, -2, 20, 3 + leanF, 2, 20, P.IRON); // dark visor slit
  // Gold crown band ringing the helm.
  for (let s = -2; s <= 2; s++) {
    put(0 + leanF, s, 22, P.GOLD);
    put(2 + leanF, s, 22, P.GOLD);
  }
  put(1 + leanF, -2, 22, P.GOLD);
  put(1 + leanF, 2, 22, P.GOLD);
  // Two short horns sweeping up from the sides of the helm.
  line(0 + leanF, -2, 23, -1 + leanF, -3, 26, P.IRON);
  line(0 + leanF, 2, 23, -1 + leanF, 3, 26, P.IRON);
  put(-1 + leanF, -3, 26, P.OBSIDIAN_L);
  put(-1 + leanF, 3, 26, P.OBSIDIAN_L);

  // Left arm — a tower shield held forward (massive slab).
  box(3 + leanF, 4, 6, 4 + leanF, 6, 17, P.OBSIDIAN_M); // tower shield face
  for (let z = 6; z <= 17; z++) {
    put(4 + leanF, 4, z, P.IRON); // rim
    put(4 + leanF, 6, z, P.IRON);
  }
  for (let s = 4; s <= 6; s++) {
    put(4 + leanF, s, 6, P.IRON);
    put(4 + leanF, s, 17, P.IRON);
  }
  put(4 + leanF, 5, 12, P.GOLD); // gold boss
  put(4 + leanF, 5, 11, P.GOLD);
  line(2 + leanF, 3, 16, 3 + leanF, 5, 11, P.OBSIDIAN_D); // shield arm behind

  // Right arm + a massive two-handed greatsword — great overhead cleave.
  // STEEL blade, GOLD crossguard, SWORD_HILT grip.
  if (windup) {
    // Hauled high overhead, both gauntlets on the hilt, leaning back.
    line(1 + leanF, -3, 18, 0 + leanF, -3, 23, P.OBSIDIAN_D); // arms up
    put(0 + leanF, -3, 24, P.OBSIDIAN_L); // gauntlets
    put(0 + leanF, -2, 24, P.OBSIDIAN_L);
    line(0 + leanF, -3, 25, 0 + leanF, -3, 27, P.SWORD_HILT); // grip
    put(1 + leanF, -3, 24, P.GOLD); // crossguard
    put(-1 + leanF, -3, 24, P.GOLD);
    // Long blade reared way back behind the head.
    line(0 + leanF, -3, 27, -3 + leanF, -3, 27, P.SWORD_BLADE);
    line(-3 + leanF, -3, 27, -6 + leanF, -3, 24, P.SWORD_BLADE);
  } else if (slam) {
    // Slammed down in front, blade out past the feet, leaning forward.
    line(1 + leanF, -3, 18, 4 + leanF, -3, 14, P.OBSIDIAN_D); // arms driven down
    put(5 + leanF, -3, 13, P.OBSIDIAN_L); // gauntlets
    put(5 + leanF, -2, 13, P.OBSIDIAN_L);
    put(6 + leanF, -3, 12, P.SWORD_HILT); // grip
    put(6 + leanF, -4, 12, P.GOLD); // crossguard
    put(6 + leanF, -2, 12, P.GOLD);
    // Huge blade cleaving down to the ground in front.
    line(6 + leanF, -3, 11, 10 + leanF, -3, 3, P.SWORD_BLADE);
    line(10 + leanF, -3, 3, 12 + leanF, -3, 0, P.SWORD_BLADE);
    put(13 + leanF, -3, 0, P.SWORD_BLADE); // tip biting earth
    put(11 + leanF, -2, 0, P.DIRT_M); // kicked-up dirt
    put(11 + leanF, -4, 0, P.DIRT_M);
  } else {
    // Greatsword shouldered, point-up at the ready; heavy stride.
    line(1 + leanF, -4, 18, 2 + leanF, -4, 14, P.OBSIDIAN_D); // arm down
    put(2 + leanF, -4, 13, P.OBSIDIAN_L); // gauntlet
    put(2 + leanF, -4, 12, P.SWORD_HILT); // grip
    put(2 + leanF, -5, 13, P.GOLD); // crossguard
    put(2 + leanF, -3, 13, P.GOLD);
    // Long blade angled up over the shoulder.
    line(2 + leanF, -4, 14, 4 + leanF, -4, 24, P.SWORD_BLADE);
    put(4 + leanF, -4, 25, P.SWORD_BLADE); // tip
    put(3 + leanF, -4, 19, P.SWORD_BLADE);
  }

  return voxels();
}

// ── Exports ─────────────────────────────────────────────────────────────────

export const ENTITY_MODELS: EnemyModelEntry[] = [
  {
    keyPrefix: 'vx-man-at-arms',
    enemyKind: EnemyKindId.MAN_AT_ARMS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: MAN_AT_ARMS_BOUNDS,
    originY: 0.85,
    build: buildManAtArms,
  },
  {
    keyPrefix: 'vx-crossbowman',
    enemyKind: EnemyKindId.CROSSBOWMAN,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: CROSSBOWMAN_BOUNDS,
    originY: 0.85,
    build: buildCrossbowman,
  },
  {
    keyPrefix: 'vx-castle-knight',
    enemyKind: EnemyKindId.CASTLE_KNIGHT,
    anims: { ...ENTITY_ANIMS },
    voxelW: 4,
    bounds: CASTLE_KNIGHT_BOUNDS,
    originY: 0.85,
    build: buildCastleKnight,
  },
  {
    keyPrefix: 'vx-castellan',
    enemyKind: EnemyKindId.BLACK_CASTELLAN_BOSS,
    anims: { ...ENTITY_ANIMS },
    voxelW: 5,
    bounds: CASTELLAN_BOUNDS,
    originY: 0.85,
    build: buildCastellan,
  },
];
