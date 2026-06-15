/**
 * Greycairn Keep castle props — hand-crafted STATIC voxel models for the
 * medieval-castle map. Warm dressed sandstone + grey stone, weathered wood,
 * iron and heraldry. Reuses the shared prop-building helpers from
 * props-temperate so all dither stays a deterministic spatial hash (no
 * Math.random, no clock) and re-bakes are stable.
 *
 * Covers DecorKind: CASTLE_WALL(32) CASTLE_TOWER(33) CASTLE_BANNER(34)
 * BRAZIER(35) WELL(36) BARREL(37), plus the Keep upgrade — CORNER_TURRET(52)
 * GATEHOUSE(49) PORTCULLIS(50) DRAWBRIDGE(51) KNIGHT_STATUE(53) QUINTAIN(54)
 * SHRINE(55). Keys are `vx-decor-${DecorKind.NAME}` so they resolve to the
 * numeric decor texture keys the renderer expects. All colors from PALETTE.
 *
 * Scale calibration (player rig ≈ 15 z tall): the curtain wall overtops the
 * player (z 0–15), the drum tower is tallest (z 0–22), banner pole z 0–18,
 * brazier ≈ 9, well ≈ 10, barrel ≈ 6. Bases sit at z=0. The wall footprint is
 * a single tile (x −2..2, y −2..2) so a row of segments tiles seamlessly.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry } from '../model-types';
import { propBuilder, dapple, vhash, staticEntry } from './props-temperate';
import { DecorKind } from '../../../sim/ids';

// ─── Material mixes shared across the castle props ──────────────────────────

/** Warm dressed-sandstone ashlar (the dominant castle stone). */
const ashlar = dapple(P.STONE_M, P.STONE_D, { light: P.STONE_L, lightOdds: 2, salt: 30 });
/** Cooler grey course stone, for footings / merlons / accents. */
const greyStone = dapple(P.STONE_ORE_M, P.STONE_ORE_D, { light: P.STONE_ORE_L, lightOdds: 1, salt: 31 });
/** Dark base footing course. */
const footing = dapple(P.STONE_BASE, P.STONE_D, { salt: 32 });
/** Weathered roof terracotta for tower cap / well roof. */
const roofTile = dapple(P.ROOF_M, P.ROOF_D, { light: P.ROOF_L, lightOdds: 2, salt: 33 });
/** Weathered wood (posts, barrel staves, banner pole). */
const woodPlank = dapple(P.WOOD_M, P.WOOD_D, { salt: 34 });

// ─── 1. CASTLE_WALL — DIRECTIONAL curtain-wall panels ───────────────────────
//
// A per-tile CUBE can never read as a continuous iso wall: cubes placed along a
// screen diagonal staircase, and the transparent corners of each cube's diamond
// top show the background through the notches between them. The fix every iso
// engine uses is a wall PANEL that runs LONG in its own direction so consecutive
// tiles' tops form ONE unbroken ridge (no diamond notch to see through). A wall
// running E–W (world +x, screen down-right) and one running N–S (world +y,
// screen down-left) therefore need DIFFERENT panels. The renderer (MapVisuals)
// picks `vx-decor-32` (E–W) or `vx-decor-32-ns` (N–S) per tile from its
// neighbours; towers cap the corners where the two meet.

const WALL_LEN = 8; // half-length along the run — long enough that panels overlap
const WALL_HALF = 2; // half-thickness across the wall (≈5 voxels → solid, not a fence)
const WALL_TOP = 15; // crown height (overtops the ~15-tall player)

/** Lay the shared courses for a wall panel whose run axis is `along`. */
function wallPanel(along: 'x' | 'y'): Voxel[] {
  const b = propBuilder();
  const L = WALL_LEN;
  const T = WALL_HALF;
  // Extents: long (±L) along the run axis, thin (±T) across it.
  const x0 = along === 'x' ? -L : -T;
  const x1 = along === 'x' ? L : T;
  const y0 = along === 'y' ? -L : -T;
  const y1 = along === 'y' ? L : T;
  // Solid dressed-sandstone body.
  b.box(x0, y0, 0, x1, y1, WALL_TOP - 2, ashlar);
  // Battered base: one voxel proud across the wall at the foot (z0-1) so the
  // base reads as a plinth and overlapping panels leave no ground seam.
  const bx0 = along === 'x' ? x0 : x0 - 1;
  const bx1 = along === 'x' ? x1 : x1 + 1;
  const by0 = along === 'y' ? y0 : y0 - 1;
  const by1 = along === 'y' ? y1 : y1 + 1;
  b.box(bx0, by0, 0, bx1, by1, 1, footing);
  // Continuous grey parapet ridge (top 2 courses) running the WHOLE length —
  // this is the single unbroken battlement line that makes the wall read as one.
  b.box(x0, y0, WALL_TOP - 1, x1, y1, WALL_TOP, greyStone);
  // String-course belt + lit/shaded parapet edges, walked along the run axis.
  if (along === 'x') {
    for (let x = x0; x <= x1; x++) {
      b.put(x, y0, 2, P.STONE_L);
      b.put(x, y0, WALL_TOP, P.STONE_ORE_L); // sunlit outer crown edge
      b.put(x, y1, WALL_TOP, P.STONE_ORE_D); // shaded inner crown edge
      if (vhash(x, 7, 5, 39) % 9 === 0) b.put(x, y0, 5 + (vhash(x, 1, 1, 41) % 5), P.STONE_D);
    }
  } else {
    for (let y = y0; y <= y1; y++) {
      b.put(x0, y, 2, P.STONE_L);
      b.put(x0, y, WALL_TOP, P.STONE_ORE_L);
      b.put(x1, y, WALL_TOP, P.STONE_ORE_D);
      if (vhash(7, y, 5, 39) % 9 === 0) b.put(x0, y, 5 + (vhash(1, y, 1, 41) % 5), P.STONE_D);
    }
  }
  return b.done();
}

/** E–W curtain wall (runs world +x / screen down-right). */
function buildCastleWallEW(): Voxel[] {
  return wallPanel('x');
}

/** N–S curtain wall (runs world +y / screen down-left). */
function buildCastleWallNS(): Voxel[] {
  return wallPanel('y');
}

// ─── 2. CASTLE_TOWER — round drum tower (tallest) ───────────────────────────

function buildCastleTower(): Voxel[] {
  const b = propBuilder();
  // Stack stone discs into a cylindrical drum, radius ~3, z 0..18.
  for (let z = 0; z <= 18; z++) {
    const skin = z <= 1 ? footing : ashlar;
    b.disc(0, 0, z, 3, skin);
  }
  // Battered base: a slightly wider plinth disc at the very bottom.
  b.disc(0, 0, 0, 3.4, footing);
  b.disc(0, 0, 1, 3.2, footing);
  // String-course belt rings where the batter ends + below the parapet.
  b.disc(0, 0, 2, 3, P.STONE_L, 2.6);
  b.disc(0, 0, 16, 3, P.STONE_L, 2.6);
  // Two arrow-slits on opposite faces (−y and +x), vertical loopholes.
  for (let z = 8; z <= 11; z++) {
    b.clear(0, -3, z);
    b.clear(3, 0, z);
  }
  b.put(0, -2, 9, P.IRON); // dark interior behind each slit
  b.put(2, 0, 9, P.IRON);
  // Crenellated parapet ring at the top (z 17..19): merlons around the rim
  // with regular crenel gaps. Place 8 merlons evenly; gaps fall between them.
  const merlons: ReadonlyArray<readonly [number, number]> = [
    [3, 0], [2, 2], [0, 3], [-2, 2], [-3, 0], [-2, -2], [0, -3], [2, -2],
  ];
  // Parapet wall-walk ring first (a low ring all around at z 17).
  b.disc(0, 0, 17, 3, greyStone, 2.4);
  for (const [mx, my] of merlons) {
    b.put(mx, my, 18, greyStone);
    b.put(mx, my, 19, greyStone);
    b.put(mx, my, 19, P.STONE_ORE_L); // sunlit merlon cap
  }
  // Inner hollow at the parapet so it reads as a fighting platform, not solid.
  b.disc(0, 0, 18, 1.6, P.STONE_ORE_D);
  // Conical terracotta roof cap rising above the parapet, z 20..22.
  for (let z = 20; z <= 22; z++) {
    const r = 2.6 - (z - 20) * 0.9;
    b.disc(0, 0, z, r, roofTile);
  }
  b.put(0, 0, 22, P.GOLD); // small gilded finial atop the cap
  // A weathered light facet + damp moss near the foot.
  b.put(3, 1, 5, P.STONE_L);
  b.put(-3, -1, 2, P.GRASS_D);
  return b.done();
}

// ─── 3. CASTLE_BANNER — tall heraldic banner on a pole ──────────────────────

function buildCastleBanner(): Voxel[] {
  const b = propBuilder();
  // Stone socket footing the pole sits in.
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]] as const) b.put(x, y, 0, greyStone);
  b.put(1, 1, 0, P.STONE_D);
  b.put(-1, -1, 0, P.STONE_D);
  // Tall wooden pole, z 0..18, with iron reinforcing bands.
  b.box(0, 0, 0, 0, 0, 18, woodPlank);
  b.put(0, 0, 4, P.IRON);
  b.put(0, 0, 10, P.IRON);
  // Gold finial crowning the pole.
  b.put(0, 0, 19, P.GOLD);
  b.put(0, 0, 18, P.GOLD);
  // Crossbar near the top the banner hangs from (along +x), z 17.
  b.line(0, 0, 17, 6, 0, 17, P.WOOD_D);
  b.put(6, 0, 17, P.IRON); // iron tip cap on the crossbar
  // Long heraldic banner hanging down from the crossbar: a TUNIC_RED field,
  // columns x = 1..6, hanging z ≈ 9..17. The free end ripples slightly.
  const field = dapple(P.TUNIC_RED, P.ROOF_D, { darkOdds: 2, salt: 35 });
  const cols: ReadonlyArray<readonly [number, number, number]> = [
    // [x, topZ, bottomZ]
    [1, 17, 9],
    [2, 17, 9],
    [3, 17, 9],
    [4, 17, 10], // outer columns curl up a touch (cloth ripple)
    [5, 16, 10],
    [6, 16, 11],
  ];
  for (const [cx, top, bottom] of cols)
    for (let z = bottom; z <= top; z++) b.put(cx, 0, z, field);
  // Gold heraldic device: a chevron pointing up, centered on the field.
  b.put(3, 0, 14, P.GOLD);
  b.put(2, 0, 13, P.GOLD);
  b.put(4, 0, 13, P.GOLD);
  b.put(1, 0, 12, P.GOLD);
  b.put(5, 0, 12, P.GOLD);
  // A small gold lion-pip above the chevron for a touch of charge.
  b.put(3, 0, 16, P.GOLD);
  // Gold fringe along the bottom edge of the banner.
  for (const [cx, , bottom] of cols) b.put(cx, 0, bottom, P.GOLD);
  return b.done();
}

// ─── 4. BRAZIER — iron tripod fire-bowl ─────────────────────────────────────

function buildBrazier(): Voxel[] {
  const b = propBuilder();
  // Three splayed iron legs meeting under the bowl at z ~4.
  const feet: ReadonlyArray<readonly [number, number]> = [[2, 1], [-2, 1], [0, -2]];
  for (const [fx, fy] of feet) {
    b.line(fx, fy, 0, 0, 0, 4, P.IRON);
    b.put(fx, fy, 0, P.IRON); // foot pad on the ground
  }
  // Cross-brace ring tying the legs together mid-height.
  b.line(2, 1, 2, -2, 1, 2, P.IRON);
  b.line(-2, 1, 2, 0, -2, 2, P.IRON);
  b.line(0, -2, 2, 2, 1, 2, P.IRON);
  // Shallow iron fire-bowl at z ~5 (a ring with a base disc).
  b.disc(0, 0, 4, 2.4, P.IRON);
  b.disc(0, 0, 5, 2.6, P.IRON, 1.6); // upturned rim
  b.put(2, 2, 5, P.STEEL); // a worn steel highlight on the rim
  b.put(-2, -1, 5, P.STEEL);
  // Glowing coals filling the bowl at z 5..6.
  const coals = dapple(P.LAVA_D, P.EMBER, { light: P.LAVA_M, lightOdds: 2, salt: 36 });
  b.disc(0, 0, 5, 1.8, coals);
  b.put(0, 0, 6, P.EMBER);
  b.put(1, 0, 6, P.LAVA_D);
  b.put(-1, 1, 6, P.EMBER);
  // Flame tongues licking up to z ~9, narrowing and brightening.
  b.box(-1, -1, 7, 1, 1, 7, dapple(P.LAVA_M, P.EMBER, { salt: 37 }));
  b.put(0, 0, 7, P.LAVA_L);
  b.put(1, 0, 8, P.LAVA_L);
  b.put(0, -1, 8, P.LAVA_M);
  b.put(-1, 0, 8, P.LAVA_L);
  b.put(0, 1, 8, P.LAVA_M);
  b.put(0, 0, 8, P.LAVA_BRIGHT); // hot spots
  b.put(0, 0, 9, P.LAVA_BRIGHT);
  b.put(1, 0, 9, P.LAVA_L);
  b.put(0, 0, 10, P.LAVA_BRIGHT);
  return b.done();
}

// ─── 5. WELL — round stone well with pitched roof ───────────────────────────

function buildWell(): Voxel[] {
  const b = propBuilder();
  // Round dappled-stone well wall (a ring), radius ~2.5, z 0..3.
  for (let z = 0; z <= 3; z++) {
    const skin = z === 0 ? footing : ashlar;
    b.disc(0, 0, z, 2.5, skin, 1.5);
  }
  // Worn coping stones on the rim.
  b.put(2, 0, 3, P.STONE_L);
  b.put(-2, 0, 3, P.STONE_L);
  b.put(0, 2, 3, P.STONE_L);
  b.put(0, -2, 3, P.STONE_D);
  b.put(2, 2, 3, P.GRASS_D); // damp moss tuft on the coping
  // Dark water surface sunk inside the shaft.
  b.disc(0, 0, 1, 1.4, dapple(P.WATER_D, P.WATER_M, { salt: 38 }));
  b.put(0, 0, 1, P.WATER_FOAM); // a glint on the water
  // Two upright wooden posts (on +y and −y) carrying the roof + windlass.
  b.box(0, 2, 3, 0, 2, 9, P.WOOD_D);
  b.box(0, -2, 3, 0, -2, 9, P.WOOD_D);
  // Iron-detailed windlass crossbar between the posts at z 8.
  b.line(0, 2, 8, 0, -2, 8, P.WOOD_M);
  b.put(0, 2, 8, P.IRON); // iron axle journals
  b.put(0, -2, 8, P.IRON);
  b.put(0, 1, 8, P.IRON); // crank handle detail
  // Small pitched roof over the top, z 8..10, ridge along the y axis.
  for (let z = 8; z <= 10; z++) {
    const half = 10 - z + 1; // 3 wide at eaves, narrowing to ridge
    for (let x = -half; x <= half; x++)
      for (let y = -3; y <= 3; y++) b.put(x, y, z, roofTile);
  }
  // Thatch-toned ridge cap line + eave shadow for the medieval read.
  for (let y = -3; y <= 3; y++) b.put(0, y, 10, P.THATCH_M);
  for (let y = -3; y <= 3; y++) {
    b.put(2, y, 8, P.ROOF_D);
    b.put(-2, y, 8, P.ROOF_D);
  }
  // Wooden bucket hanging on the crossbar over the shaft.
  b.box(-1, -1, 5, 1, 1, 6, woodPlank);
  b.put(0, 0, 7, P.IRON); // bucket bail / rope hook
  b.line(0, 0, 7, 0, 1, 8, P.IRON); // rope up to the windlass
  b.put(-1, -1, 5, P.WOOD_D); // bucket iron-banded base hint
  b.put(1, 1, 6, P.IRON);
  return b.done();
}

// ─── 6. BARREL — wooden supply barrel ───────────────────────────────────────

function buildBarrel(): Voxel[] {
  const b = propBuilder();
  // Bulging cylinder of vertical staves: radius swells to ~2 at the belly
  // (z 2..3) and pinches in toward the ends.
  const staves = dapple(P.WOOD_M, P.WOOD_D, { light: P.WOOD_L, lightOdds: 1, salt: 39 });
  const radii: ReadonlyArray<readonly [number, number]> = [
    // [z, radius]
    [0, 1.6],
    [1, 1.9],
    [2, 2.1],
    [3, 2.1],
    [4, 1.9],
    [5, 1.6],
  ];
  for (const [z, r] of radii) b.disc(0, 0, z, r, staves);
  // Vertical stave seams (darker lines) at the four cardinal faces of the belly.
  for (let z = 1; z <= 4; z++) {
    b.put(2, 0, z, P.WOOD_D);
    b.put(-2, 0, z, P.WOOD_D);
    b.put(0, 2, z, P.WOOD_D);
    b.put(0, -2, z, P.WOOD_D);
  }
  // Three iron hoops: bottom (z 1), middle (z 3 belly), top (z 4).
  b.disc(0, 0, 1, 1.9, P.IRON, 1.3);
  b.disc(0, 0, 3, 2.1, P.IRON, 1.5);
  b.disc(0, 0, 4, 1.9, P.IRON, 1.3);
  // Wooden lid on top (z 5), a touch lighter, with a center bung.
  b.disc(0, 0, 5, 1.6, P.WOOD_L);
  b.put(0, 0, 5, P.WOOD_D); // bung hole
  b.put(1, 1, 5, P.WOOD_M); // plank seam on the lid
  b.put(-1, -1, 5, P.WOOD_M);
  return b.done();
}

// ─── 7. CORNER_TURRET — square crenellated junction pier ────────────────────
//
// The wall-overflow fix. Long curtain PANELS overhang past any termination
// (corner / T-junction / doorway jamb / dead end). The renderer (MapVisuals)
// renders THIS square pier instead of a panel at every such tile, and genCastle
// can also place it deliberately. Its body is a touch wider than the wall cross
// (±2) and its parapet machicolates one voxel wider still (±3), so the long
// panels of the runs meeting it tuck UNDER the pier and no battlement pokes out
// into empty grass. Slightly taller than the curtain so it caps the joint.

function buildCornerTurret(): Voxel[] {
  const b = propBuilder();
  const T = WALL_HALF; // ±2 body — matches the wall thickness
  const M = T + 1; // ±3 machicolated parapet (wider, masks adjoining panel ends)
  const TOP = WALL_TOP; // 15, same crown line as the curtain
  // Solid dressed body + battered plinth.
  b.box(-T, -T, 0, T, T, TOP - 1, ashlar);
  b.box(-M, -M, 0, M, M, 1, footing);
  // String course belt around all four faces.
  for (let x = -T; x <= T; x++) {
    b.put(x, -T, 2, P.STONE_L);
    b.put(x, T, 2, P.STONE_L);
  }
  for (let y = -T; y <= T; y++) {
    b.put(-T, y, 2, P.STONE_L);
    b.put(T, y, 2, P.STONE_L);
  }
  // Overhanging (machicolated) grey parapet ring one voxel proud of the body.
  b.box(-M, -M, TOP, M, M, TOP, greyStone);
  // Corbel course just under it so the overhang reads as supported masonry.
  for (const [cx, cy] of [[-M, -M], [M, -M], [-M, M], [M, M]] as const) b.put(cx, cy, TOP - 1, footing);
  // Eight merlons around the wider rim with crenel gaps between them.
  const merlons: ReadonlyArray<readonly [number, number]> = [
    [-M, -M], [0, -M], [M, -M], [M, 0], [M, M], [0, M], [-M, M], [-M, 0],
  ];
  for (const [mx, my] of merlons) {
    b.put(mx, my, TOP + 1, greyStone);
    b.put(mx, my, TOP + 2, P.STONE_ORE_L);
  }
  // Hollow fighting platform inside the merlons.
  b.box(-T, -T, TOP + 1, T, T, TOP + 1, P.STONE_ORE_D);
  // A small pennant on a short staff at one corner for a touch of life.
  b.box(M, M, TOP + 1, M, M, TOP + 4, P.WOOD_D);
  b.put(M, M, TOP + 5, P.GOLD);
  const pennant = dapple(P.TUNIC_RED, P.ROOF_D, { salt: 40 });
  b.put(M - 1, M, TOP + 4, pennant);
  b.put(M - 2, M, TOP + 4, pennant);
  b.put(M - 1, M, TOP + 3, pennant);
  // An arrow-slit on the outward (−y) face.
  for (let z = 7; z <= 10; z++) b.clear(0, -T, z);
  b.put(0, -T + 1, 8, P.IRON);
  return b.done();
}

// ─── 8. GATEHOUSE — twin-pier battlemented gate arch (walk-through) ──────────
//
// Sits ON the south curtain at the 3-wide gate gap (runs E–W). Two tall solid
// jamb piers flank a battlemented wall-walk bridging the opening; the road
// passes UNDER the arch (z 0..11 left clear), so the kind stays walk-over and
// the flanking curtain tiles carry the actual collision.

function buildGatehouse(): Voxel[] {
  const b = propBuilder();
  const TOP = WALL_TOP; // 15
  const J = 7; // jamb-pier centre offset from the gate centre
  for (const sx of [-1, 1] as const) {
    const cx = sx * J;
    // Solid jamb pier, a little taller than the curtain.
    b.box(cx - 2, -2, 0, cx + 2, 2, TOP + 2, ashlar);
    b.box(cx - 3, -3, 0, cx + 3, 3, 1, footing);
    // String course + merlon crown on each pier.
    for (const [mx, my] of [[-2, -2], [0, -2], [2, -2], [-2, 2], [2, 2]] as const) {
      b.put(cx + mx, my, TOP + 3, greyStone);
      b.put(cx + mx, my, TOP + 4, P.STONE_ORE_L);
    }
    b.box(cx - 1, -1, TOP + 3, cx + 1, 1, TOP + 3, P.STONE_ORE_D); // hollow top
    // Arrow-slit facing out (−y).
    for (let z = 8; z <= 11; z++) b.clear(cx, -2, z);
    b.put(cx, -1, 9, P.IRON);
  }
  // Battlemented wall-walk spanning the gap over the road (z 11..TOP).
  b.box(-J, -2, 11, J, 2, TOP, ashlar);
  b.box(-J, -2, TOP, J, 2, TOP, greyStone);
  for (let x = -J; x <= J; x += 2) {
    b.put(x, -2, TOP + 1, greyStone);
    b.put(x, -2, TOP + 2, P.STONE_ORE_L);
  }
  // Corbelled arch springing into the opening so the underside reads as an arch.
  b.put(-5, 0, 11, ashlar);
  b.put(5, 0, 11, ashlar);
  b.put(-4, 0, 12, ashlar);
  b.put(4, 0, 12, ashlar);
  b.put(-3, 0, 13, ashlar);
  b.put(3, 0, 13, ashlar);
  // Murder-hole + a heraldic banner hung over the arch.
  b.put(0, -1, 11, P.IRON);
  const field = dapple(P.TUNIC_RED, P.ROOF_D, { darkOdds: 2, salt: 41 });
  for (let z = 6; z <= 10; z++) for (let x = -1; x <= 1; x++) b.put(x, -2, z, field);
  b.put(0, -2, 8, P.GOLD); // device
  b.put(0, -2, 9, P.GOLD);
  return b.done();
}

// ─── 9. PORTCULLIS — raised iron grille in the gate arch (walk-through) ──────

function buildPortcullis(): Voxel[] {
  const b = propBuilder();
  // Iron grille raised up under the arch (z 11..15), clear of the road below.
  for (let x = -4; x <= 4; x += 2) for (let z = 11; z <= 15; z++) b.put(x, 0, z, P.IRON);
  for (const z of [11, 13, 15]) for (let x = -4; x <= 4; x++) b.put(x, 0, z, P.IRON);
  // A few hardened steel teeth on the raised bottom edge.
  for (let x = -4; x <= 4; x += 2) b.put(x, 0, 10, P.STEEL);
  // Winch chains running up the jambs to the gatehouse.
  b.line(-5, 0, 11, -5, 0, 15, P.IRON);
  b.line(5, 0, 11, 5, 0, 15, P.IRON);
  b.put(-5, 0, 15, P.STEEL);
  b.put(5, 0, 15, P.STEEL);
  return b.done();
}

// ─── 10. DRAWBRIDGE — timber span across the moat (walkable) ─────────────────
//
// One walkable plank-deck tile; place a run of them across the moat crossing and
// they tile into ONE continuous bridge. The deck is OVERSIZED (±4) and FLAT — a
// single low course with NO per-tile rails, because rails on every tile read as
// a grid of separate rafts. The overlap of neighbouring decks hides the tile
// seams (and overhangs the moat edge like real bridge planking).

function buildDrawbridge(): Voxel[] {
  const b = propBuilder();
  const plank = dapple(P.WOOD_M, P.WOOD_D, { light: P.WOOD_L, lightOdds: 1, salt: 42 });
  // Oversized flat deck so adjoining tiles overlap into a seamless span.
  b.box(-4, -4, 0, 4, 4, 0, plank);
  // Plank seams running along the span (dark grooves) + iron binding straps.
  for (let y = -4; y <= 4; y++) {
    b.put(-2, y, 0, P.WOOD_D);
    b.put(1, y, 0, P.WOOD_D);
    b.put(4, y, 0, P.WOOD_D);
  }
  for (let x = -4; x <= 4; x++) {
    b.put(x, -3, 0, P.IRON);
    b.put(x, 3, 0, P.IRON);
  }
  return b.done();
}

// ─── 11. KNIGHT_STATUE — heraldic stone knight on a plinth (solid) ───────────

function buildKnightStatue(): Voxel[] {
  const b = propBuilder();
  // Two-step plinth.
  b.box(-3, -3, 0, 3, 3, 1, footing);
  b.box(-2, -2, 1, 2, 2, 1, greyStone);
  b.box(-2, -2, 2, 2, 2, 2, ashlar);
  // Legs + surcoat (lit folds on the front face).
  b.box(-1, -1, 3, 1, 1, 8, ashlar);
  b.put(0, -1, 4, P.STONE_L);
  b.put(0, -1, 6, P.STONE_L);
  // Tapered torso.
  b.box(-1, -1, 9, 1, 1, 12, ashlar);
  // Broad pauldrons.
  b.box(-2, -1, 12, -2, 1, 12, greyStone);
  b.box(2, -1, 12, 2, 1, 12, greyStone);
  // Neck + crested great-helm.
  b.put(0, 0, 13, ashlar);
  b.box(0, -1, 14, 0, 1, 14, greyStone);
  b.put(0, -1, 14, P.STEEL); // visor slit
  b.put(0, 0, 15, P.STONE_L); // crest
  // Greatsword held point-down the front centre-line, both hands on the grip.
  b.line(0, -2, 2, 0, -2, 12, P.STEEL); // blade
  b.box(-1, -2, 11, 1, -2, 11, P.IRON); // crossguard
  b.put(0, -2, 12, greyStone); // pommel
  b.put(0, -2, 5, P.STONE_L); // gauntleted grip highlight
  b.put(0, -2, 6, P.STONE_L);
  // Heater shield with a gold device on the left arm.
  b.box(-2, -2, 6, -2, 0, 10, greyStone);
  b.put(-2, -2, 8, P.GOLD);
  b.put(-2, -1, 9, P.GOLD);
  // Weathering: damp moss creeping the plinth.
  b.put(2, 2, 2, P.GRASS_D);
  b.put(-2, -2, 1, P.GRASS_D);
  return b.done();
}

// ─── 12. QUINTAIN — training pell with a rotating arm (solid) ────────────────

function buildQuintain(): Voxel[] {
  const b = propBuilder();
  // Stone-footed wooden post.
  b.disc(0, 0, 0, 1.6, footing);
  b.box(0, 0, 1, 0, 0, 9, woodPlank);
  b.put(0, 0, 5, P.IRON); // pivot collar
  // Rotating crossarm along x at z9.
  b.line(-5, 0, 9, 5, 0, 9, P.WOOD_D);
  // A battered practice shield on one end.
  const shield = dapple(P.WOOD_M, P.WOOD_D, { salt: 43 });
  b.box(-6, -1, 8, -5, 1, 10, shield);
  b.put(-6, 0, 9, P.GOLD); // boss
  b.put(-5, -1, 10, P.STEEL); // sword-cut gouge
  // A weighted sandbag swinging on the other end.
  const sack = dapple(P.WOOD_L, P.WOOD_M, { salt: 44 });
  b.blob(5, 0, 8, 1.3, 1.3, 1.6, sack);
  b.line(4, 0, 9, 5, 0, 9, P.WOOD_D); // hanging rope arm
  // A practice sword leaning at the base.
  b.line(2, 1, 0, 2, 1, 4, P.STEEL);
  b.put(2, 1, 4, P.WOOD_D);
  return b.done();
}

// ─── 13. SHRINE — small stone wayshrine with a votive candle (solid) ─────────

function buildShrine(): Voxel[] {
  const b = propBuilder();
  // Altar block on a footing.
  b.box(-2, -1, 0, 2, 1, 0, footing);
  b.box(-2, -1, 1, 2, 1, 2, ashlar);
  b.put(-2, 1, 2, P.STONE_L);
  b.put(2, 1, 2, P.STONE_L);
  // Niche: two side pillars + lintel + a little gable behind the altar.
  b.box(-2, -1, 3, -2, 1, 6, greyStone);
  b.box(2, -1, 3, 2, 1, 6, greyStone);
  b.box(-2, -1, 7, 2, 1, 7, greyStone); // lintel
  b.put(-1, -1, 8, greyStone);
  b.put(0, -1, 9, greyStone); // gable apex
  b.put(1, -1, 8, greyStone);
  // A small carved idol standing in the niche.
  b.box(0, 0, 3, 0, 0, 5, P.STONE_L);
  b.put(0, 0, 6, P.GOLD); // gilded halo
  // A votive candle on the altar with a live flame.
  b.put(-1, 0, 3, P.STONE_L);
  b.put(-1, 0, 4, P.EMBER);
  b.put(-1, 0, 5, P.LAVA_L);
  // Offerings: a coin + a wilted moss tuft.
  b.put(1, 0, 3, P.GOLD);
  b.put(1, 1, 2, P.GRASS_D);
  return b.done();
}

// ─── Manifest ───────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry(`vx-decor-${DecorKind.CASTLE_WALL}`, 5, buildCastleWallEW, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.CASTLE_WALL}-ns`, 5, buildCastleWallNS, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.CASTLE_TOWER}`, 5, buildCastleTower, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.CASTLE_BANNER}`, 4, buildCastleBanner, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.BRAZIER}`, 4, buildBrazier, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.WELL}`, 5, buildWell, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.BARREL}`, 4, buildBarrel, { originY: 0.85 }),
  // Greycairn Keep upgrade — junction cap + gate works + courtyard detail.
  staticEntry(`vx-decor-${DecorKind.CORNER_TURRET}`, 5, buildCornerTurret, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.GATEHOUSE}`, 5, buildGatehouse, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.PORTCULLIS}`, 5, buildPortcullis, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.DRAWBRIDGE}`, 5, buildDrawbridge, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.KNIGHT_STATUE}`, 4, buildKnightStatue, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.QUINTAIN}`, 4, buildQuintain, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.SHRINE}`, 4, buildShrine, { originY: 0.85 }),
];
