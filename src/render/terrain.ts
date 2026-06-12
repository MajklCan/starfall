/**
 * Terrain baker — renders a whole MapData.tiles grid into one texture (one
 * draw call per frame for the ground). Deterministic per-tile color variants
 * via an int hash; darker SE/SW diamond edges for depth read; lava gets baked
 * bright speckles plus a separate additive overlay texture the scene pulses.
 * Owned by render-scene (phase 2).
 */

import Phaser from 'phaser';
import { ISO } from '../config';
import { TileKind, type TileKindValue } from '@sim/ids';
import type { MapData } from '@sim/types';
import { tileToScreen } from './iso';
import { PALETTE as P } from './voxel/palette';

export const TERRAIN_KEY = 'terrain-current';
export const TERRAIN_LAVA_KEY = 'terrain-current-lava';

/** 3 deterministic top-color variants per TileKind. */
const TILE_VARIANTS: Record<TileKindValue, [number, number, number]> = {
  [TileKind.GRASS]: [0x6a8c40, 0x648438, 0x70924a],
  [TileKind.GRASS_DARK]: [0x547034, 0x4c682e, 0x5a763a],
  [TileKind.DIRT]: [0x9c7848, 0x8f6c40, 0xa37f50],
  [TileKind.FOREST_FLOOR]: [0x4c6630, 0x445e2a, 0x536d36],
  [TileKind.SAND]: [0xe6cf94, 0xdcc488, 0xeed7a0],
  [TileKind.SAND_DARK]: [0xc4ab70, 0xb9a066, 0xcdb47a],
  [TileKind.SNOW]: [0xf4fbff, 0xeaf3f8, 0xfcffff],
  [TileKind.SNOW_DARK]: [0xdcecf4, 0xd0e2ec, 0xe4f2f8],
  [TileKind.ICE]: [0xbde8f0, 0xb0dfe9, 0xc8f0f6],
  [TileKind.STONE_GROUND]: [0x8c8a82, 0x82807a, 0x96948c],
  [TileKind.ASH]: [0x4e4844, 0x46403d, 0x56504c],
  [TileKind.BASALT]: [0x3e383e, 0x363138, 0x464046],
  [TileKind.LAVA]: [0xe04f10, 0xd44508, 0xee5e18],
  [TileKind.WATER]: [0x346e98, 0x2e6690, 0x3a76a0],
  [TileKind.SCORCHED]: [0x3a2e24, 0x342a20, 0x42342a],
};

/** Tiny deterministic int hash (no RNG needed). */
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = (h * 1274126177) | 0;
  return (h ^ (h >> 16)) >>> 0;
}

export interface TerrainHandle {
  sprite: Phaser.GameObjects.Image;
  /** Additive lava-glow overlay (null when the map has no lava). */
  lavaOverlay: Phaser.GameObjects.Image | null;
}

/**
 * Bake the map terrain into TERRAIN_KEY (removing any previous bake) and add
 * an image to the container so tile (0,0)'s center lands at its tileToScreen
 * point in container-local space.
 */
export function buildTerrain(
  scene: Phaser.Scene,
  container: Phaser.GameObjects.Container,
  map: MapData
): TerrainHandle {
  const halfW = ISO.TILE_W / 2;
  const halfH = ISO.TILE_H / 2;

  // Bounds across the diamond-shaped projected map.
  const corners = [
    tileToScreen(0, 0),
    tileToScreen(map.width - 1, 0),
    tileToScreen(0, map.height - 1),
    tileToScreen(map.width - 1, map.height - 1),
  ];
  let minSx = Infinity;
  let maxSx = -Infinity;
  let minSy = Infinity;
  let maxSy = -Infinity;
  for (const c of corners) {
    minSx = Math.min(minSx, c.x - halfW);
    maxSx = Math.max(maxSx, c.x + halfW);
    minSy = Math.min(minSy, c.y - halfH);
    maxSy = Math.max(maxSy, c.y + halfH);
  }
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

  const isWater = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
    return map.tiles[ty * map.width + tx] === TileKind.WATER;
  };

  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const kind = map.tiles[ty * map.width + tx] as TileKindValue;
      const variants = TILE_VARIANTS[kind] ?? TILE_VARIANTS[TileKind.GRASS];
      const h = hash2(tx, ty);
      const top = variants[h % 3];
      const c = tileToScreen(tx, ty);
      const sx = c.x + offX;
      const sy = c.y + offY;

      // Top diamond.
      g.fillStyle(top, 1);
      g.beginPath();
      g.moveTo(sx, sy - halfH);
      g.lineTo(sx + halfW, sy);
      g.lineTo(sx, sy + halfH);
      g.lineTo(sx - halfW, sy);
      g.closePath();
      g.fillPath();

      // Darker SE/SW edges for read.
      g.lineStyle(1, 0x000000, 0.2);
      g.beginPath();
      g.moveTo(sx + halfW, sy);
      g.lineTo(sx, sy + halfH);
      g.lineTo(sx - halfW, sy);
      g.strokePath();

      if (kind === TileKind.LAVA) {
        lavaTiles++;
        // Baked bright speckles.
        g.fillStyle(P.LAVA_BRIGHT, 0.85);
        g.fillCircle(sx + ((h >> 3) % 17) - 8, sy + ((h >> 7) % 9) - 4, 1.5);
        g.fillStyle(P.LAVA_L, 0.7);
        g.fillCircle(sx + ((h >> 11) % 21) - 10, sy + ((h >> 5) % 11) - 5, 1);
        // Overlay glow diamond (pulsed by the scene, additive).
        lavaG.fillStyle(P.LAVA_BRIGHT, 0.35);
        lavaG.beginPath();
        lavaG.moveTo(sx, sy - halfH);
        lavaG.lineTo(sx + halfW, sy);
        lavaG.lineTo(sx, sy + halfH);
        lavaG.lineTo(sx - halfW, sy);
        lavaG.closePath();
        lavaG.fillPath();
      }

      if (kind === TileKind.WATER) {
        // Foam edge along sides bordering land. Diamond corners:
        // top (0,-halfH), right (+halfW,0), bottom (0,+halfH), left (-halfW,0).
        g.lineStyle(1, P.WATER_FOAM, 0.45);
        if (!isWater(tx - 1, ty)) edge(g, sx, sy - halfH, sx - halfW, sy); // NW
        if (!isWater(tx, ty - 1)) edge(g, sx, sy - halfH, sx + halfW, sy); // NE
        if (!isWater(tx + 1, ty)) edge(g, sx + halfW, sy, sx, sy + halfH); // SE
        if (!isWater(tx, ty + 1)) edge(g, sx - halfW, sy, sx, sy + halfH); // SW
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

  return { sprite, lavaOverlay };
}

function edge(g: Phaser.GameObjects.Graphics, x0: number, y0: number, x1: number, y1: number): void {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.strokePath();
}
