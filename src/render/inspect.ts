/**
 * ?inspect=<keyPrefix or static key> — art-QA route. Entity prefixes show a
 * grid of all 8 facings × anims × frames with labels; static keys show one
 * sprite. Left/Right arrows cycle through every registered entity prefix.
 * Owned by render-scene (phase 2).
 */

import { RENDER } from '../config';
import { ENTITY_ENTRIES, staticOriginY } from './voxel/manifest';
import { FACINGS_8 } from './voxel/model-types';

export function inspectParam(): string | null {
  return new URLSearchParams(window.location.search).get('inspect');
}

export class InspectView {
  private readonly scene: Phaser.Scene;
  private root: Phaser.GameObjects.Container | null = null;
  private index = 0;

  constructor(scene: Phaser.Scene, key: string) {
    this.scene = scene;
    scene.cameras.main.setBackgroundColor(0x3c3c46);
    if (key === 'row' || key.startsWith('row-')) {
      this.showRow(key);
      return;
    }
    const entityIdx = ENTITY_ENTRIES.findIndex((e) => e.keyPrefix === key);
    if (entityIdx >= 0) {
      this.index = entityIdx;
      this.showEntity(this.index);
    } else if (scene.textures.exists(key)) {
      this.showStatic(key);
    } else {
      this.showMissing(key);
    }
    scene.input.keyboard?.on('keydown-LEFT', () => this.cycle(-1));
    scene.input.keyboard?.on('keydown-RIGHT', () => this.cycle(1));
  }

  cycle(dir: number): void {
    const n = ENTITY_ENTRIES.length;
    this.index = ((this.index + dir) % n + n) % n;
    this.showEntity(this.index);
  }

  private reset(): Phaser.GameObjects.Container {
    this.root?.destroy(true);
    this.root = this.scene.add.container(0, 0);
    return this.root;
  }

  private label(root: Phaser.GameObjects.Container, x: number, y: number, text: string, size = 12): void {
    const t = this.scene.add.text(x, y, text, {
      fontFamily: 'monospace',
      fontSize: `${size}px`,
      color: '#e8e8f0',
    });
    t.setOrigin(0.5, 0.5);
    root.add(t);
  }

  private showEntity(idx: number): void {
    const entry = ENTITY_ENTRIES[idx];
    const root = this.reset();
    this.label(root, RENDER.WIDTH / 2, 18, `${entry.keyPrefix}  (${idx + 1}/${ENTITY_ENTRIES.length} — arrows cycle)`, 16);

    // Columns: one per (anim, frame).
    const cols: Array<{ anim: string; frame: number }> = [];
    for (const [anim, frames] of Object.entries(entry.anims)) {
      for (let f = 0; f < frames; f++) cols.push({ anim, frame: f });
    }
    const cellW = Math.min(120, (RENDER.WIDTH - 120) / cols.length);
    const cellH = 78;
    const x0 = 110;
    const y0 = 70;

    cols.forEach((c, ci) => this.label(root, x0 + ci * cellW, y0 - 28, `${c.anim}${c.frame}`));
    FACINGS_8.forEach((facing, fi) => {
      const y = y0 + fi * cellH + cellH / 2;
      this.label(root, 40, y, facing, 14);
      cols.forEach((c, ci) => {
        const key = `${entry.keyPrefix}-${facing}-${c.anim}-${c.frame}`;
        if (!this.scene.textures.exists(key)) return;
        const img = this.scene.add.image(x0 + ci * cellW, y + cellH * 0.3, key);
        img.setOrigin(0.5, entry.originY);
        root.add(img);
      });
    });
  }

  /**
   * ?inspect=row[-N] — QA harness for per-tile decor continuity. Lays a run of
   * the decor sprite (default vx-decor-32, the curtain wall) along BOTH iso
   * screen axes (+x = down-right, +y = down-left) at real 1× scale and a zoom,
   * on a grass-green field so any seam between segments shows through. This is
   * the deterministic way to verify a wall reads as ONE continuous barrier.
   */
  private showRow(rawKey: string): void {
    const root = this.reset();
    const suffix = rawKey.replace(/^row-?/, '') || '32';
    const key = suffix.startsWith('vx-') ? suffix : `vx-decor-${suffix}`;
    this.scene.cameras.main.setBackgroundColor(0x5f8f4a); // grass so gaps are obvious
    if (!this.scene.textures.exists(key)) {
      this.showMissing(key);
      return;
    }
    // Directional decor (walls) carry a `-ns` variant for the down-left run.
    const keyNS = this.scene.textures.exists(`${key}-ns`) ? `${key}-ns` : key;
    const run = (useKey: string, cx: number, cy: number, dx: number, dy: number, n: number, scale: number): void => {
      const oy = staticOriginY(useKey);
      for (let i = 0; i < n; i++) {
        const img = this.scene.add.image(cx + i * dx * scale, cy + i * dy * scale, useKey);
        img.setOrigin(0.5, oy);
        img.setScale(scale);
        img.setDepth(i); // later (further down-screen) draws on top, as on the map
        root.add(img);
      }
    };
    this.label(root, RENDER.WIDTH * 0.27, 60, `${key}  +x run (down-right) @1×`, 14);
    run(key, RENDER.WIDTH * 0.2, 110, 32, 16, 9, 1);
    this.label(root, RENDER.WIDTH * 0.73, 60, `${keyNS}  +y run (down-left) @1×`, 14);
    run(keyNS, RENDER.WIDTH * 0.8, 110, -32, 16, 9, 1);
    this.label(root, RENDER.WIDTH * 0.27, 320, '+x run @2.4×', 14);
    run(key, RENDER.WIDTH * 0.16, 380, 32, 16, 6, 2.4);
    this.label(root, RENDER.WIDTH * 0.73, 320, '+y run @2.4×', 14);
    run(keyNS, RENDER.WIDTH * 0.84, 380, -32, 16, 6, 2.4);
  }

  private showStatic(key: string): void {
    const root = this.reset();
    this.label(root, RENDER.WIDTH / 2, 24, `${key}  (arrows cycle entity rigs)`, 16);
    const img = this.scene.add.image(RENDER.WIDTH / 2, RENDER.HEIGHT * 0.62, key);
    img.setScale(3);
    root.add(img);
  }

  private showMissing(key: string): void {
    const root = this.reset();
    this.label(root, RENDER.WIDTH / 2, RENDER.HEIGHT / 2, `No texture "${key}" — try an entity prefix (vx-wolf) or static key (vx-bld-0)`, 14);
  }
}
