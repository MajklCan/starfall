/**
 * Terrain baker — renders a whole MapData grid (tiles + elevation) into one
 * texture (one draw call per frame for the ground). Kingdoms-style elevation:
 * each tile's diamond is raised by elevation * ISO.VPER and draws vertical
 * cliff faces down to ground level — painter order (back-to-front by tx+ty)
 * makes partial drops resolve automatically. Faces get a biome-tinted body,
 * an earth lip, strata bands and (on the lava map) an ember seam; cliff tops
 * get a 1px dark rim and ground tiles at a cliff foot get a soft AO band.
 * Tile tops are detailed with deterministic per-kind speckles (grass blades,
 * sand ripples, snow sparkle, leaf litter, ash flecks…) plus cross-kind edge
 * stippling so biome patches blend instead of ending in hard squares.
 *
 * The bake also aligns diamonds with sim space: sim tile (tx,ty) spans
 * [tx,tx+1)², so its diamond is centered at tileToScreen(tx+0.5, ty+0.5) —
 * entities standing at continuous coords land on the tile they collide with.
 *
 * Exports elevation lift samplers (snap + bilinear) used by entities / fx /
 * map-visuals so everything placed on the map rides the terrain height.
 * Owned by terrain-render (phase 3).
 */

import Phaser from 'phaser';
import { ISO } from '../config';
import { MapId, TileKind, type TileKindValue } from '@sim/ids';
import { elevationAt, type MapData } from '@sim/types';
import { tileToScreen } from './iso';
import { PALETTE as P } from './voxel/palette';

export const TERRAIN_KEY = 'terrain-current';
export const TERRAIN_LAVA_KEY = 'terrain-current-lava';
const DAPPLE_BLOB_KEY = 'terrain-dapple-blob';
const DAPPLE_BLOB_R = 130;

const HW = ISO.TILE_W / 2;
const HH = ISO.TILE_H / 2;

/**
 * Bake one SOFT radial cloud-shadow blob (map-independent). The drifting-light
 * effect is made of a handful of these plain Image sprites, NOT a scrolling
 * TileSprite: a TileSprite scrolls its texture in screen space, so under
 * roundPixels it jitters against the baked terrain whenever the camera pans
 * ("the whole field shakes when I move"). Plain Images move 1:1 with the world
 * container exactly like trees/rocks do, so they never jitter.
 */
function ensureDappleBlobTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(DAPPLE_BLOB_KEY)) return;
  const g = scene.add.graphics();
  g.setVisible(false);
  const R = DAPPLE_BLOB_R;
  // Many faint concentric rings → very soft radial falloff (transparent edge),
  // a desaturated green-gray so MULTIPLY only gently dims the ground.
  for (let ring = 14; ring >= 1; ring--) {
    g.fillStyle(0x707a5e, 0.022);
    g.fillCircle(R, R, (R * ring) / 14);
  }
  g.generateTexture(DAPPLE_BLOB_KEY, R * 2, R * 2);
  g.destroy();
}

// ── Elevation sampling (shared by entities / fx / map-visuals) ──────────────

let activeMap: MapData | null = null;

/** Remember the rendered map so other render modules can sample lift. */
export function setActiveTerrainMap(map: MapData | null): void {
  activeMap = map;
}

/**
 * Pixel lift (≥ 0; subtract from screen y) at a continuous tile position,
 * snapped to the tile the position is on. Use for static props.
 */
export function terrainLiftAt(x: number, y: number): number {
  if (!activeMap) return 0;
  return elevationAt(activeMap, Math.floor(x), Math.floor(y)) * ISO.VPER;
}

/**
 * Smooth pixel lift for MOVING entities: bilinear over the 4 nearest tile
 * centers so units glide up ramps instead of popping per tile. Samples that
 * fall on unwalkable tiles (cliff rims) are clamped to the standing tile's
 * level so feet never sink below a ledge they stand on.
 */
export function terrainLiftSmooth(x: number, y: number): number {
  const map = activeMap;
  if (!map) return 0;
  const base = elevationAt(map, Math.floor(x), Math.floor(y));
  const u = x - 0.5;
  const v = y - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const fx = u - x0;
  const fy = v - y0;
  const e00 = walkElev(map, x0, y0, base);
  const e10 = walkElev(map, x0 + 1, y0, base);
  const e01 = walkElev(map, x0, y0 + 1, base);
  const e11 = walkElev(map, x0 + 1, y0 + 1, base);
  const top = e00 + (e10 - e00) * fx;
  const bot = e01 + (e11 - e01) * fx;
  return (top + (bot - top) * fy) * ISO.VPER;
}

function walkElev(map: MapData, tx: number, ty: number, fallback: number): number {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return fallback;
  const i = ty * map.width + tx;
  if (map.walkability[i] !== 1) return fallback;
  return map.elevation[i];
}

// ── Colors ───────────────────────────────────────────────────────────────────

/** 4 deterministic top-color variants per TileKind. */
const TILE_VARIANTS: Record<TileKindValue, [number, number, number, number]> = {
  [TileKind.GRASS]: [0x6a8c40, 0x628437, 0x71944b, 0x67884a],
  [TileKind.GRASS_DARK]: [0x547034, 0x4c682e, 0x5a763a, 0x506c36],
  [TileKind.DIRT]: [0x9c7848, 0x8f6c40, 0xa37f50, 0x957244],
  [TileKind.FOREST_FLOOR]: [0x4c6630, 0x445e2a, 0x536d36, 0x49642f],
  [TileKind.SAND]: [0xe6cf94, 0xdcc488, 0xeed7a0, 0xe2ca8e],
  [TileKind.SAND_DARK]: [0xc4ab70, 0xb9a066, 0xcdb47a, 0xbfa56c],
  [TileKind.SNOW]: [0xf4fbff, 0xeaf3f8, 0xfcffff, 0xf0f7fc],
  [TileKind.SNOW_DARK]: [0xdcecf4, 0xd0e2ec, 0xe4f2f8, 0xd6e7f0],
  [TileKind.ICE]: [0xbde8f0, 0xb0dfe9, 0xc8f0f6, 0xb6e3ed],
  [TileKind.STONE_GROUND]: [0x8c8a82, 0x82807a, 0x96948c, 0x888680],
  [TileKind.ASH]: [0x4e4844, 0x46403d, 0x56504c, 0x4a4541],
  [TileKind.BASALT]: [0x3e383e, 0x363138, 0x464046, 0x3a353b],
  [TileKind.LAVA]: [0xe04f10, 0xd44508, 0xee5e18, 0xda4a0c],
  [TileKind.WATER]: [0x346e98, 0x2e6690, 0x3a76a0, 0x316a94],
  [TileKind.SCORCHED]: [0x3a2e24, 0x342a20, 0x42342a, 0x382c22],
  // Castle: warm-grey cobbled bailey + paler dressed-flagstone keep floor.
  [TileKind.COBBLE]: [0x807a72, 0x767066, 0x8a847b, 0x7b756c],
  [TileKind.FLAGSTONE]: [0x9e998f, 0x938e84, 0xa8a399, 0x979289],
  // Mawgrove: humid canopy floor — deeper, mossier and more saturated than
  // FOREST_FLOOR, with a damp blue-green undertone (shaded by the canopy).
  [TileKind.JUNGLE_FLOOR]: [0x33522a, 0x2c4a24, 0x3b5d30, 0x2f4d28],
};

/** Tiny deterministic int hash (no RNG needed — bake-time texture detail). */
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = (h * 1274126177) | 0;
  return (h ^ (h >> 16)) >>> 0;
}

function shade(color: number, f: number): number {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * f));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * f));
  const b = Math.min(255, Math.round((color & 0xff) * f));
  return (r << 16) | (g << 8) | b;
}

/** Per-channel additive jitter, clamped. */
function nudge(color: number, delta: number): number {
  const cl = (v: number): number => Math.max(0, Math.min(255, v + delta));
  return (cl((color >> 16) & 0xff) << 16) | (cl((color >> 8) & 0xff) << 8) | cl(color & 0xff);
}

interface CliffStyle {
  lip: number;
  right: number;
  left: number;
  strata: number;
  strataAlpha: number;
  /** Ember seam color at the very bottom of faces (lava map). */
  seam?: number;
}

const CLIFF_EARTH: CliffStyle = {
  lip: P.DIRT_D,
  right: P.STONE_BASE,
  left: shade(P.STONE_BASE, 0.68),
  strata: shade(P.STONE_BASE, 0.78),
  strataAlpha: 0.35,
};
const CLIFF_ICE: CliffStyle = {
  lip: P.SNOW_SHADOW,
  right: P.ICE_D,
  left: shade(P.ICE_D, 0.66),
  strata: shade(P.ICE_D, 0.74),
  strataAlpha: 0.4,
};
const CLIFF_SAND: CliffStyle = {
  lip: P.SAND_M,
  right: P.SAND_D,
  left: shade(P.SAND_D, 0.72),
  strata: P.DIRT_M,
  strataAlpha: 0.45,
};
const CLIFF_BASALT: CliffStyle = {
  lip: P.ASH_D,
  right: P.BASALT_M,
  left: P.BASALT_D,
  strata: shade(P.BASALT_D, 0.78),
  strataAlpha: 0.5,
  seam: P.EMBER,
};
// Mawgrove banks — wet earth faces with a moss-green top lip and mossy strata
// streaks (overgrown ruins, root-bound soil).
const CLIFF_JUNGLE: CliffStyle = {
  lip: P.TREE_CANOPY_M,
  right: P.DIRT_M,
  left: shade(P.DIRT_D, 0.86),
  strata: shade(P.TREE_CANOPY_D, 0.9),
  strataAlpha: 0.42,
};

const CLIFF_BY_MAP: Record<number, CliffStyle> = {
  [MapId.BASE]: CLIFF_EARTH,
  [MapId.WOODS]: CLIFF_EARTH,
  [MapId.SNOW]: CLIFF_ICE,
  [MapId.DESERT]: CLIFF_SAND,
  [MapId.LAVA]: CLIFF_BASALT,
  [MapId.MIRE]: CLIFF_EARTH, // drowned woods — mossy earthen banks
  [MapId.SUMMIT]: CLIFF_BASALT, // volcanic summit — black basalt faces
  [MapId.CASTLE]: CLIFF_SAND, // keep — warm dressed-stone faces (sandstone-toned)
  [MapId.JUNGLE]: CLIFF_JUNGLE, // Mawgrove — wet earthen banks with mossy lips
};

// ── Geometry helpers ─────────────────────────────────────────────────────────

/** Scratch point reused by diamondPt (zero allocation in the bake loop). */
const PT = { x: 0, y: 0 };

/** Deterministic point inside the tile diamond (3px edge margin). */
function diamondPt(h: number, i: number): void {
  const a = ((h >>> ((i * 5) & 15)) ^ (Math.imul(h, i * 2 + 13) >>> 7)) >>> 0;
  const u = ((a & 1023) / 1023) * 2 - 1;
  const vMax = 1 - Math.abs(u);
  const v = ((((a >>> 10) & 1023) / 1023) * 2 - 1) * vMax;
  PT.x = u * (HW - 4);
  PT.y = v * (HH - 2);
}

function fillDiamond(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  g.beginPath();
  g.moveTo(cx, cy - HH);
  g.lineTo(cx + HW, cy);
  g.lineTo(cx, cy + HH);
  g.lineTo(cx - HW, cy);
  g.closePath();
  g.fillPath();
}

function line(g: Phaser.GameObjects.Graphics, x0: number, y0: number, x1: number, y1: number): void {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.strokePath();
}

function quad(
  g: Phaser.GameObjects.Graphics,
  x0: number, y0: number, x1: number, y1: number,
  x2: number, y2: number, x3: number, y3: number
): void {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineTo(x2, y2);
  g.lineTo(x3, y3);
  g.closePath();
  g.fillPath();
}

// ── Cliff faces ──────────────────────────────────────────────────────────────

/**
 * Vertical SE/SW faces sized PER EDGE to the actual drop toward that
 * neighbor — same-height neighbors get no face at all (the old full-height
 * skirts relied on overdraw and leaked between elevated tiles).
 */
function drawFaces(
  g: Phaser.GameObjects.Graphics,
  sx: number,
  sy: number,
  dropSE: number,
  dropSW: number,
  st: CliffStyle
): void {
  const face = (
    x0: number,
    x1: number,
    fill: number,
    hPx: number,
    strataShift: number
  ): void => {
    g.fillStyle(fill, 1);
    quad(g, x0, sy, x0, sy + hPx, x1, sy + HH + hPx, x1, sy + HH);
    // Earth lip right under the top surface.
    g.fillStyle(st.lip, 0.9);
    const lipH = Math.min(3, hPx);
    quad(g, x0, sy, x0, sy + lipH, x1, sy + HH + lipH, x1, sy + HH);
    // Strata bands.
    g.lineStyle(1, st.strata, st.strataAlpha);
    for (let k = 5; k <= hPx - 2; k += 4) {
      line(g, x0, sy + k + strataShift, x1, sy + HH + k + strataShift);
    }
    // Dark grounding band + optional ember seam at the very bottom.
    g.lineStyle(1, shade(fill, 0.6), 0.9);
    line(g, x0, sy + hPx - 1, x1, sy + HH + hPx - 1);
    if (st.seam !== undefined) {
      g.lineStyle(1, st.seam, 0.85);
      line(g, x0, sy + hPx - 2, x1, sy + HH + hPx - 2);
    }
  };
  if (dropSE > 0) face(sx + HW, sx, st.right, dropSE * ISO.VPER, 0);
  if (dropSW > 0) face(sx - HW, sx, st.left, dropSW * ISO.VPER, 1);
}

// ── Top-surface detail per TileKind ──────────────────────────────────────────

function drawDetail(
  g: Phaser.GameObjects.Graphics,
  kind: TileKindValue,
  sx: number,
  sy: number,
  h: number,
  top: number
): void {
  switch (kind) {
    case TileKind.GRASS:
    case TileKind.GRASS_DARK: {
      const light = shade(top, 1.18);
      const dark = shade(top, 0.76);
      for (let i = 0; i < 9; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 3 === 0 ? dark : light, 0.85);
        g.fillRect(sx + PT.x, sy + PT.y - 1, 1, 2); // grass blade tick
      }
      if (h % 11 === 0) {
        diamondPt(h, 10);
        g.fillStyle(0xd8d0a0, 0.8); // stray seedhead
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1);
      }
      break;
    }
    case TileKind.FOREST_FLOOR: {
      const light = shade(top, 1.16);
      for (let i = 0; i < 5; i++) {
        diamondPt(h, i);
        g.fillStyle(light, 0.8);
        g.fillRect(sx + PT.x, sy + PT.y - 1, 1, 2);
      }
      for (let i = 5; i < 10; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? P.TREE_CANOPY_D : P.DIRT_M, 0.7); // leaf litter
        g.fillRect(sx + PT.x, sy + PT.y, 2, 1);
      }
      break;
    }
    case TileKind.JUNGLE_FLOOR: {
      // Dense, humid floor: dark fallen-leaf litter scattered widely, with a
      // few bright moss highlights catching the canopy light. Deterministic
      // hashes only (diamondPt over h, h%N gating) — mirrors FOREST_FLOOR.
      for (let i = 0; i < 7; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? P.TREE_CANOPY_D : shade(top, 0.6), 0.72); // dark leaf litter
        g.fillRect(sx + PT.x, sy + PT.y, 2, 1);
      }
      for (let i = 7; i < 11; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? P.TREE_CANOPY_L : shade(top, 1.32), 0.75); // bright moss highlight
        g.fillRect(sx + PT.x, sy + PT.y - 1, 1, 2);
      }
      if (h % 6 === 0) {
        diamondPt(h, 11);
        g.fillStyle(P.SULFUR_M, 0.45); // stray spore / decaying fleck
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1);
      }
      break;
    }
    case TileKind.DIRT: {
      const dark = shade(top, 0.78);
      const light = shade(top, 1.14);
      for (let i = 0; i < 6; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 3 === 0 ? light : dark, 0.7);
        g.fillRect(sx + PT.x, sy + PT.y, 2, 1); // clods + pebbles
      }
      break;
    }
    case TileKind.SAND:
    case TileKind.SAND_DARK: {
      // Ripple dashes aligned to the diamond axis.
      for (let i = 0; i < 6; i++) {
        diamondPt(h, i);
        g.lineStyle(1, i % 2 === 0 ? shade(top, 0.88) : shade(top, 1.1), 0.7);
        line(g, sx + PT.x - 3, sy + PT.y - 1.5, sx + PT.x + 3, sy + PT.y + 1.5);
      }
      break;
    }
    case TileKind.SNOW:
    case TileKind.SNOW_DARK: {
      for (let i = 0; i < 4; i++) {
        diamondPt(h, i);
        g.fillStyle(0xffffff, 0.9);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1); // sparkle
      }
      for (let i = 4; i < 7; i++) {
        diamondPt(h, i);
        g.fillStyle(0xc4dcec, 0.55);
        g.fillRect(sx + PT.x, sy + PT.y, 2, 1); // soft blue shadow fleck
      }
      break;
    }
    case TileKind.ICE: {
      diamondPt(h, 1);
      g.lineStyle(1, 0xe9fbff, 0.35);
      line(g, sx + PT.x - 6, sy + PT.y + 1, sx + PT.x + 5, sy + PT.y - 2);
      diamondPt(h, 2);
      g.lineStyle(1, 0x4f8aa0, 0.3);
      line(g, sx + PT.x - 4, sy + PT.y + 2, sx + PT.x + 6, sy + PT.y - 1);
      diamondPt(h, 3);
      g.fillStyle(0xffffff, 0.3);
      g.fillRect(sx + PT.x, sy + PT.y, 2, 1); // sheen
      break;
    }
    case TileKind.STONE_GROUND: {
      const dark = shade(top, 0.72);
      g.lineStyle(1, dark, 0.6);
      diamondPt(h, 1);
      line(g, sx + PT.x - 4, sy + PT.y, sx + PT.x + 3, sy + PT.y + 2); // crack
      for (let i = 2; i < 7; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? shade(top, 1.12) : dark, 0.7);
        g.fillRect(sx + PT.x, sy + PT.y, i % 3 === 0 ? 2 : 1, 1); // chips
      }
      break;
    }
    case TileKind.ASH: {
      for (let i = 0; i < 7; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? shade(top, 1.3) : shade(top, 0.65), 0.7);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1); // ash flecks
      }
      if (h % 9 === 0) {
        diamondPt(h, 8);
        g.fillStyle(P.EMBER, 0.5);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1); // faint buried ember
      }
      break;
    }
    case TileKind.SCORCHED: {
      for (let i = 0; i < 6; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 3 === 0 ? shade(top, 1.35) : shade(top, 0.6), 0.75);
        g.fillRect(sx + PT.x, sy + PT.y, i % 2 === 0 ? 2 : 1, 1); // charcoal
      }
      if (h % 7 === 0) {
        diamondPt(h, 7);
        g.fillStyle(P.EMBER, 0.6);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1);
      }
      break;
    }
    case TileKind.BASALT: {
      for (let i = 0; i < 5; i++) {
        diamondPt(h, i);
        g.fillStyle(i % 2 === 0 ? shade(top, 1.2) : shade(top, 0.6), 0.7);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1);
      }
      g.lineStyle(1, shade(top, 0.55), 0.5);
      diamondPt(h, 5);
      line(g, sx + PT.x - 4, sy + PT.y - 1, sx + PT.x + 4, sy + PT.y + 1); // fissure
      if (h % 8 === 0) {
        diamondPt(h, 6);
        g.fillStyle(P.OBSIDIAN_SHEEN, 0.5);
        g.fillRect(sx + PT.x, sy + PT.y, 1, 1);
      }
      break;
    }
    default:
      break; // WATER / LAVA handled by their banded passes
  }
}

// ── Edge blending (cross-kind stipple) ───────────────────────────────────────

/** Edge table: neighbor (dx,dy) → shared-edge endpoints + inward step vector. */
const EDGES: ReadonlyArray<{
  dx: number; dy: number;
  ax: number; ay: number; bx: number; by: number;
  inx: number; iny: number;
}> = [
  { dx: -1, dy: 0, ax: -HW, ay: 0, bx: 0, by: -HH, inx: 1, iny: 0.5 }, // NW edge
  { dx: 0, dy: -1, ax: 0, ay: -HH, bx: HW, by: 0, inx: -1, iny: 0.5 }, // NE edge
  { dx: 1, dy: 0, ax: HW, ay: 0, bx: 0, by: HH, inx: -1, iny: -0.5 }, // SE edge
  { dx: 0, dy: 1, ax: 0, ay: HH, bx: -HW, by: 0, inx: 1, iny: -0.5 }, // SW edge
];

function isLiquid(kind: number): boolean {
  return kind === TileKind.WATER || kind === TileKind.LAVA;
}

// ── Main bake ────────────────────────────────────────────────────────────────

export interface DappleField {
  blobs: Array<{ img: Phaser.GameObjects.Image; bx: number; by: number }>;
  /** Wrap window (container-local) the blobs roam within. */
  x0: number;
  y0: number;
  spanX: number;
  spanY: number;
  /** Wind drift in px/sec. */
  windX: number;
  windY: number;
}

export interface TerrainHandle {
  sprite: Phaser.GameObjects.Image;
  /** Additive lava-glow overlay (null when the map has no lava). */
  lavaOverlay: Phaser.GameObjects.Image | null;
  /** Drifting cloud-shadow blobs (meadow/woodland only; null else). */
  dapple: DappleField | null;
}

/**
 * Bake the map terrain into TERRAIN_KEY (removing any previous bake) and add
 * an image to the container so sim tile (tx,ty)'s center lands at
 * tileToScreen(tx+0.5, ty+0.5) in container-local space.
 */
export function buildTerrain(
  scene: Phaser.Scene,
  container: Phaser.GameObjects.Container,
  map: MapData
): TerrainHandle {
  setActiveTerrainMap(map);
  const w = map.width;
  const hgt = map.height;

  let maxElev = 0;
  for (let i = 0; i < map.elevation.length; i++) {
    if (map.elevation[i] > maxElev) maxElev = map.elevation[i];
  }

  // Bounds across the diamond-projected map (+0.5 tile centers), with
  // headroom for raised tiles at the top.
  const corners = [
    tileToScreen(0.5, 0.5),
    tileToScreen(w - 0.5, 0.5),
    tileToScreen(0.5, hgt - 0.5),
    tileToScreen(w - 0.5, hgt - 0.5),
  ];
  let minSx = Infinity;
  let maxSx = -Infinity;
  let minSy = Infinity;
  let maxSy = -Infinity;
  for (const c of corners) {
    minSx = Math.min(minSx, c.x - HW);
    maxSx = Math.max(maxSx, c.x + HW);
    minSy = Math.min(minSy, c.y - HH);
    maxSy = Math.max(maxSy, c.y + HH);
  }
  minSy -= maxElev * ISO.VPER;
  const PAD = 4;
  const texW = Math.ceil(maxSx - minSx) + PAD * 2;
  const texH = Math.ceil(maxSy - minSy) + PAD * 2;
  const offX = -minSx + PAD;
  const offY = -minSy + PAD;

  const g = scene.add.graphics();
  g.setVisible(false);
  const lavaG = scene.add.graphics();
  lavaG.setVisible(false);
  let lavaTiles = 0;

  const cliff = CLIFF_BY_MAP[map.id] ?? CLIFF_EARTH;
  const kindAt = (tx: number, ty: number): number => {
    if (tx < 0 || ty < 0 || tx >= w || ty >= hgt) return -1;
    return map.tiles[ty * w + tx];
  };
  const elevAt = (tx: number, ty: number): number => elevationAt(map, tx, ty);
  const isWaterAt = (tx: number, ty: number): boolean => {
    const k = kindAt(tx, ty);
    return k === TileKind.WATER || k === -1;
  };
  const isLandNear = (tx: number, ty: number, r: number): boolean => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx === 0 && dy === 0) continue;
        const k = kindAt(tx + dx, ty + dy);
        if (k !== TileKind.WATER && k !== -1) return true;
      }
    }
    return false;
  };

  // Painter order: back-to-front diagonals so raised tiles and their faces
  // occlude correctly.
  for (let d = 0; d <= w + hgt - 2; d++) {
    const x0 = Math.max(0, d - hgt + 1);
    const x1 = Math.min(w - 1, d);
    for (let tx = x0; tx <= x1; tx++) {
      const ty = d - tx;
      const idx = ty * w + tx;
      const kind = map.tiles[idx] as TileKindValue;
      const e = map.elevation[idx];
      const c = tileToScreen(tx + 0.5, ty + 0.5);
      const sx = c.x + offX;
      const sy = c.y + offY - e * ISO.VPER; // raised diamond center
      const h = hash2(tx, ty);

      // 1. Cliff faces — per-edge, sized to the actual drop. Liquids sit at
      // their own level; land above them gets a bank face automatically.
      if (e > 0) {
        const dropSE = e - Math.max(0, elevAt(tx + 1, ty));
        const dropSW = e - Math.max(0, elevAt(tx, ty + 1));
        if (dropSE > 0 || dropSW > 0) drawFaces(g, sx, sy, dropSE, dropSW, cliff);
      }

      // 2. Top diamond: variant + 2-scale micro-variation (kills banding).
      const variants = TILE_VARIANTS[kind] ?? TILE_VARIANTS[TileKind.GRASS];
      let top = variants[h & 3];
      const fine = ((h >>> 9) % 5) - 2;
      const coarse = ((hash2(tx >> 2, (ty >> 2) ^ 0x9e37) >>> 7) % 9) - 4;
      top = nudge(top, fine + coarse + e * 2);
      if (kind === TileKind.WATER) {
        // Banded depth shades: bright shore, mid shelf, dark open water.
        top = isLandNear(tx, ty, 1) ? shade(top, 1.22) : isLandNear(tx, ty, 2) ? top : shade(top, 0.82);
      } else if (kind === TileKind.LAVA) {
        const nearShore =
          !isLiquid(kindAt(tx - 1, ty)) || !isLiquid(kindAt(tx + 1, ty)) ||
          !isLiquid(kindAt(tx, ty - 1)) || !isLiquid(kindAt(tx, ty + 1));
        top = nearShore ? shade(top, 1.16) : shade(top, 0.9);
      }
      g.fillStyle(top, 1);
      fillDiamond(g, sx, sy);

      // 3. Hairline SE/SW edges (subtle depth read). Skipped on the soft green
      // biomes (grass/forest/path) — there the line reads as a hard tile grid
      // and fights the "less pixelated, smoother" look; the drifting dapple
      // gives those tiles their depth instead.
      const softGround =
        kind === TileKind.GRASS ||
        kind === TileKind.GRASS_DARK ||
        kind === TileKind.FOREST_FLOOR ||
        kind === TileKind.DIRT;
      if (!softGround) {
        g.lineStyle(1, 0x000000, 0.1);
        g.beginPath();
        g.moveTo(sx + HW, sy);
        g.lineTo(sx, sy + HH);
        g.lineTo(sx - HW, sy);
        g.strokePath();
      }

      // 4. Per-kind speckle detail.
      drawDetail(g, kind, sx, sy, h, top);

      // 5. Liquid extras.
      if (kind === TileKind.LAVA) {
        lavaTiles++;
        g.fillStyle(P.LAVA_BRIGHT, 0.85);
        g.fillCircle(sx + ((h >> 3) % 17) - 8, sy + ((h >> 7) % 9) - 4, 1.5);
        g.fillStyle(P.LAVA_L, 0.7);
        g.fillCircle(sx + ((h >> 11) % 21) - 10, sy + ((h >> 5) % 11) - 5, 1);
        g.fillStyle(P.LAVA_D, 0.5); // floating crust patch
        g.fillRect(sx + ((h >> 13) % 15) - 7, sy + ((h >> 9) % 7) - 3, 3, 2);
        // Additive glow diamond (pulsed by the scene).
        lavaG.fillStyle(P.LAVA_BRIGHT, 0.35);
        fillLavaDiamond(lavaG, sx, sy);
      } else if (kind === TileKind.WATER) {
        if (h % 5 === 0) {
          g.fillStyle(P.WATER_FOAM, 0.25);
          g.fillRect(sx + ((h >> 6) % 19) - 9, sy + ((h >> 4) % 9) - 4, 2, 1); // glint
        }
        // Foam edges along sides bordering land.
        g.lineStyle(1, P.WATER_FOAM, 0.45);
        if (!isWaterAt(tx - 1, ty)) line(g, sx, sy - HH, sx - HW, sy);
        if (!isWaterAt(tx, ty - 1)) line(g, sx, sy - HH, sx + HW, sy);
        if (!isWaterAt(tx + 1, ty)) line(g, sx + HW, sy, sx, sy + HH);
        if (!isWaterAt(tx, ty + 1)) line(g, sx - HW, sy, sx, sy + HH);
      }

      // 6. Edge blending: stipple neighbor color along shared edges where the
      // ground kind changes (same level only — cliffs separate naturally).
      if (!isLiquid(kind)) {
        for (let dEdge = 0; dEdge < 4; dEdge++) {
          const ed = EDGES[dEdge];
          const nx = tx + ed.dx;
          const ny = ty + ed.dy;
          const nk = kindAt(nx, ny);
          if (nk === -1 || nk === kind || isLiquid(nk)) continue;
          if (elevAt(nx, ny) !== e) continue;
          const nTop = (TILE_VARIANTS[nk as TileKindValue] ?? TILE_VARIANTS[TileKind.GRASS])[hash2(nx, ny) & 3];
          const hb = hash2(tx * 4 + dEdge, ty + 31);
          const count = 5 + (hb & 3);
          g.fillStyle(nTop, 0.55);
          for (let i = 0; i < count; i++) {
            const t = (i + 0.3 + (((hb >>> (i * 3)) & 7) / 7) * 0.5) / count;
            const k = 1 + (((hb >>> (i * 2 + 1)) & 3) * 0.8);
            const px = sx + ed.ax + (ed.bx - ed.ax) * t + ed.inx * k;
            const py = sy + ed.ay + (ed.by - ed.ay) * t + ed.iny * k;
            g.fillRect(px - 1, py - 0.5, 2, 1);
          }
        }
      }

      // 7. Cliff readability. Front (SE/SW) drop edges: bold dark rim + a
      // bright catch-light inside. Back (NW/NE) drop edges get a strong dark
      // outline too — no vertical face is visible from behind, so without it
      // those cliffs read far weaker (codex review finding).
      const eE = elevAt(tx + 1, ty);
      const eS = elevAt(tx, ty + 1);
      const eW = elevAt(tx - 1, ty);
      const eN = elevAt(tx, ty - 1);
      if (e > eE || e > eS) {
        g.lineStyle(2, shade(top, 0.45), 0.95);
        if (e > eE) line(g, sx + HW, sy, sx, sy + HH);
        if (e > eS) line(g, sx - HW, sy, sx, sy + HH);
        g.lineStyle(1, shade(top, 1.3), 0.55); // catch-light just inside
        if (e > eE) line(g, sx + HW - 2, sy, sx, sy + HH - 1.5);
        if (e > eS) line(g, sx - HW + 2, sy, sx, sy + HH - 1.5);
      }
      if (e > eW || e > eN) {
        g.lineStyle(1.5, shade(top, 0.42), 0.9);
        if (e > eW) line(g, sx - HW, sy, sx, sy - HH);
        if (e > eN) line(g, sx, sy - HH, sx + HW, sy);
      }
      if (eW > e) aoBand(g, sx, sy, -HW, 0, 0, -HH, 1, 0.5, eW - e);
      if (eN > e) aoBand(g, sx, sy, 0, -HH, HW, 0, -1, 0.5, eN - e);

      // 8. Ramp tiles (walkable, next to a walkable ±1-level neighbor) get
      // cut-step lines parallel to the slope edge so passages read as STAIRS,
      // not as oddly-colored path tiles.
      if (!isLiquid(kind) && map.walkability[idx] === 1) {
        for (const ed of EDGES) {
          const nx = tx + ed.dx;
          const ny = ty + ed.dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= hgt) continue;
          if (map.walkability[ny * w + nx] !== 1) continue;
          if (Math.abs(elevAt(nx, ny) - e) !== 1) continue;
          for (const inset of [2.5, 5.5]) {
            g.lineStyle(1, shade(top, 0.62), 0.7);
            line(
              g,
              sx + ed.ax + ed.inx * inset,
              sy + ed.ay + ed.iny * inset,
              sx + ed.bx + ed.inx * inset,
              sy + ed.by + ed.iny * inset
            );
            g.lineStyle(1, shade(top, 1.2), 0.5);
            line(
              g,
              sx + ed.ax + ed.inx * (inset + 1.2),
              sy + ed.ay + ed.iny * (inset + 1.2),
              sx + ed.bx + ed.inx * (inset + 1.2),
              sy + ed.by + ed.iny * (inset + 1.2)
            );
          }
        }
      }
    }
  }

  if (scene.textures.exists(TERRAIN_KEY)) scene.textures.remove(TERRAIN_KEY);
  g.generateTexture(TERRAIN_KEY, texW, texH);
  g.destroy();

  const sprite = scene.add.image(-offX, -offY, TERRAIN_KEY);
  sprite.setOrigin(0, 0);
  sprite.setDepth(-1_000_000);
  container.add(sprite);

  let lavaOverlay: Phaser.GameObjects.Image | null = null;
  if (scene.textures.exists(TERRAIN_LAVA_KEY)) scene.textures.remove(TERRAIN_LAVA_KEY);
  if (lavaTiles > 0) {
    lavaG.generateTexture(TERRAIN_LAVA_KEY, texW, texH);
    lavaOverlay = scene.add.image(-offX, -offY, TERRAIN_LAVA_KEY);
    lavaOverlay.setOrigin(0, 0);
    lavaOverlay.setDepth(-999_999);
    lavaOverlay.setBlendMode(Phaser.BlendModes.ADD);
    container.add(lavaOverlay);
  }
  lavaG.destroy();

  // Soft drifting cloud-shadow on the green biomes (meadow + woodland) — a
  // scatter of plain soft-blob Images that drift on a gentle uniform wind and
  // wrap. Plain Images move with the world container (no camera jitter).
  let dapple: DappleField | null = null;
  if (map.id === MapId.BASE || map.id === MapId.WOODS) {
    ensureDappleBlobTexture(scene);
    const R = DAPPLE_BLOB_R;
    const x0 = -offX - R;
    const y0 = -offY - R;
    const spanX = texW + R * 2;
    const spanY = texH + R * 2;
    const count = Math.max(8, Math.min(40, Math.round((texW * texH) / (560 * 560))));
    let seed = 0x2f6a1b + map.id * 97;
    const rnd = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
    const blobs: DappleField['blobs'] = [];
    for (let i = 0; i < count; i++) {
      const bx = x0 + rnd() * spanX;
      const by = y0 + rnd() * spanY;
      const img = scene.add.image(bx, by, DAPPLE_BLOB_KEY);
      img.setDepth(-999_990); // above terrain, below props/entities
      img.setBlendMode(Phaser.BlendModes.MULTIPLY);
      img.setAlpha(0.18);
      img.setScale(0.7 + rnd() * 1.1);
      container.add(img);
      blobs.push({ img, bx, by });
    }
    dapple = { blobs, x0, y0, spanX, spanY, windX: 9, windY: 5 };
  }

  return { sprite, lavaOverlay, dapple };
}

function fillLavaDiamond(g: Phaser.GameObjects.Graphics, sx: number, sy: number): void {
  g.beginPath();
  g.moveTo(sx, sy - HH);
  g.lineTo(sx + HW, sy);
  g.lineTo(sx, sy + HH);
  g.lineTo(sx - HW, sy);
  g.closePath();
  g.fillPath();
}

/**
 * Soft AO at the foot of a cliff: two stacked translucent bands inside the
 * diamond along the edge facing the higher neighbor.
 */
function aoBand(
  g: Phaser.GameObjects.Graphics,
  sx: number, sy: number,
  ax: number, ay: number, bx: number, by: number,
  inx: number, iny: number,
  diff: number
): void {
  const boost = Math.min(diff, 3);
  g.fillStyle(0x000000, 0.07 + boost * 0.03);
  quad(
    g,
    sx + ax, sy + ay, sx + bx, sy + by,
    sx + bx + inx * 6, sy + by + iny * 6, sx + ax + inx * 6, sy + ay + iny * 6
  );
  g.fillStyle(0x000000, 0.08 + boost * 0.03);
  quad(
    g,
    sx + ax, sy + ay, sx + bx, sy + by,
    sx + bx + inx * 3, sy + by + iny * 3, sx + ax + inx * 3, sy + ay + iny * 3
  );
}
