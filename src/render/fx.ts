/**
 * Render FX: floating damage numbers (pooled), slash arcs, level-up rings,
 * pickup sparkles, boss-death burst, node-break puffs, era flash, and the
 * rocket-launch victory sequence. All world-space FX live in the world
 * container and use depth = screen y + bias. Owned by render-scene (phase 2).
 */

import Phaser from 'phaser';
import { ISO } from '../config';
import { tileToScreen } from './iso';
import { terrainLiftAt, terrainLiftSmooth } from './terrain';
import { PALETTE as P } from './voxel/palette';

/** Elevation-lifted screen position for a (possibly moving) FX anchor. */
function fxScreen(tx: number, ty: number): { x: number; y: number } {
  const s = tileToScreen(tx, ty);
  return { x: s.x, y: s.y - terrainLiftSmooth(tx, ty) };
}

export const FX_COIN_KEY = 'fx-coin';
export const FX_GLOW_KEY = 'fx-glow';
export const FX_PAD_KEY = 'fx-waystone-pad';

/** Bake the tiny shared FX textures (coin, radial glow, waystone pad). */
export function ensureFxTextures(scene: Phaser.Scene): void {
  if (!scene.textures.exists(FX_COIN_KEY)) {
    const g = scene.add.graphics().setVisible(false);
    g.fillStyle(0x9c7a18, 1);
    g.fillCircle(5, 5, 4.5);
    g.fillStyle(P.GOLD_ORE, 1);
    g.fillCircle(5, 4.5, 3.6);
    g.fillStyle(0xf6dd6a, 1);
    g.fillCircle(4, 3.5, 1.4);
    g.generateTexture(FX_COIN_KEY, 10, 10);
    g.destroy();
  }
  if (!scene.textures.exists(FX_GLOW_KEY)) {
    const g = scene.add.graphics().setVisible(false);
    for (let i = 0; i < 6; i++) {
      g.fillStyle(0xffffff, 0.05 + i * 0.05);
      g.fillEllipse(24, 12, 48 - i * 7, 24 - i * 3.5);
    }
    g.generateTexture(FX_GLOW_KEY, 48, 24);
    g.destroy();
  }
  if (!scene.textures.exists(FX_PAD_KEY)) {
    const g = scene.add.graphics().setVisible(false);
    const hw = ISO.TILE_W / 2;
    const hh = ISO.TILE_H / 2;
    g.fillStyle(0x4a5a66, 1);
    diamond(g, hw, hh, hw * 0.9, hh * 0.9);
    g.fillStyle(0x39474f, 1);
    diamond(g, hw, hh + 1, hw * 0.72, hh * 0.72);
    g.lineStyle(2, P.ECHO_CYAN, 0.9);
    strokeDiamond(g, hw, hh, hw * 0.5, hh * 0.5);
    g.fillStyle(P.ECHO_CYAN, 0.8);
    g.fillCircle(hw, hh, 2.5);
    g.generateTexture(FX_PAD_KEY, ISO.TILE_W, ISO.TILE_H);
    g.destroy();
  }
}

function diamond(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number): void {
  g.beginPath();
  g.moveTo(cx, cy - hh);
  g.lineTo(cx + hw, cy);
  g.lineTo(cx, cy + hh);
  g.lineTo(cx - hw, cy);
  g.closePath();
  g.fillPath();
}

function strokeDiamond(g: Phaser.GameObjects.Graphics, cx: number, cy: number, hw: number, hh: number): void {
  g.beginPath();
  g.moveTo(cx, cy - hh);
  g.lineTo(cx + hw, cy);
  g.lineTo(cx, cy + hh);
  g.lineTo(cx - hw, cy);
  g.closePath();
  g.strokePath();
}

interface FloatingNumber {
  text: Phaser.GameObjects.Text;
  ageMs: number;
  startY: number;
}

const NUMBER_LIFE_MS = 600;
const FX_DEPTH = 5_000_000;

export class FxManager {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly pool: Phaser.GameObjects.Text[] = [];
  private readonly active: FloatingNumber[] = [];

  constructor(scene: Phaser.Scene, container: Phaser.GameObjects.Container) {
    this.scene = scene;
    this.container = container;
    ensureFxTextures(scene);
  }

  /** Floating damage number at a tile pos (elevation-aware). */
  damageNumber(tx: number, ty: number, amount: number, crit: boolean, target: string): void {
    const s = fxScreen(tx, ty);
    const color = target === 'player' ? '#ff5a5a' : crit ? '#ffd84a' : '#ffffff';
    const text = this.pool.pop() ?? this.makeText();
    text.setText(`${Math.max(1, Math.round(amount))}`);
    text.setColor(color);
    text.setFontSize(crit ? 18 : 13);
    text.setPosition(s.x + (Math.random() * 16 - 8), s.y - 28);
    text.setAlpha(1);
    text.setVisible(true);
    this.active.push({ text, ageMs: 0, startY: text.y });
  }

  private makeText(): Phaser.GameObjects.Text {
    const t = this.scene.add.text(0, 0, '', {
      fontFamily: 'monospace',
      fontStyle: 'bold',
      fontSize: '13px',
      color: '#ffffff',
      stroke: '#000000',
      strokeThickness: 3,
    });
    t.setOrigin(0.5, 1);
    t.setDepth(FX_DEPTH);
    this.container.add(t);
    return t;
  }

  /** Brief arc sweep for a player slash (dir in tile space). */
  slashArc(tx: number, ty: number, dirX: number, dirY: number): void {
    const s = tileToScreen(tx, ty);
    const d = tileToScreen(tx + dirX, ty + dirY);
    const angle = Math.atan2(d.y - s.y, d.x - s.x);
    const lifted = fxScreen(tx, ty);
    const g = this.scene.add.graphics({ x: lifted.x, y: lifted.y - 10 });
    g.setDepth(s.y + 10);
    this.container.add(g);
    g.lineStyle(3, 0xf2f6ff, 0.9);
    g.beginPath();
    g.arc(0, 0, 34, angle - 0.9, angle + 0.9);
    g.strokePath();
    g.lineStyle(1, P.ECHO_CYAN, 0.7);
    g.beginPath();
    g.arc(0, 0, 28, angle - 0.7, angle + 0.7);
    g.strokePath();
    g.scaleX = 1;
    g.scaleY = 0.55; // squash to iso
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.25,
      scaleY: 0.7,
      duration: 160,
      onComplete: () => g.destroy(),
    });
  }

  /** Level-up: expanding cyan ring + white flash at the player. */
  levelUpRing(tx: number, ty: number): void {
    const s = fxScreen(tx, ty);
    this.ring(s.x, s.y, P.ECHO_CYAN, 60, 600);
    this.ring(s.x, s.y, 0xffffff, 40, 450);
    this.scene.cameras.main.flash(220, 200, 255, 245);
  }

  /** Pickup sparkle (gold or rarity-tinted) at the player. */
  pickupSparkle(tx: number, ty: number, color: number): void {
    const s = fxScreen(tx, ty);
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 10;
      const dot = this.scene.add.image(s.x, s.y - 14, FX_GLOW_KEY);
      dot.setScale(0.14);
      dot.setTint(color);
      dot.setBlendMode(Phaser.BlendModes.ADD);
      dot.setDepth(FX_DEPTH);
      this.container.add(dot);
      this.scene.tweens.add({
        targets: dot,
        x: s.x + Math.cos(a) * r,
        y: s.y - 14 + Math.sin(a) * r * 0.5 - 14,
        alpha: 0,
        duration: 350 + Math.random() * 150,
        onComplete: () => dot.destroy(),
      });
    }
  }

  /** Big burst for boss deaths. */
  bossDeathBurst(tx: number, ty: number): void {
    const s = fxScreen(tx, ty);
    this.ring(s.x, s.y, 0xffffff, 110, 700);
    this.ring(s.x, s.y, 0xffb83d, 80, 600);
    this.ring(s.x, s.y, P.EMBER, 50, 500);
    this.scene.cameras.main.shake(350, 0.008);
    const glow = this.scene.add.image(s.x, s.y - 10, FX_GLOW_KEY);
    glow.setScale(3);
    glow.setTint(0xffb83d);
    glow.setBlendMode(Phaser.BlendModes.ADD);
    glow.setDepth(FX_DEPTH);
    this.container.add(glow);
    this.scene.tweens.add({
      targets: glow,
      alpha: 0,
      scale: 5,
      duration: 650,
      onComplete: () => glow.destroy(),
    });
  }

  /** Small dust puff when a resource node breaks. */
  nodePuff(tx: number, ty: number): void {
    const flat = tileToScreen(tx, ty);
    const s = { x: flat.x, y: flat.y - terrainLiftAt(tx, ty) };
    for (let i = 0; i < 4; i++) {
      const dot = this.scene.add.image(
        s.x + Math.random() * 18 - 9,
        s.y - 6 - Math.random() * 8,
        FX_GLOW_KEY
      );
      dot.setScale(0.25);
      dot.setTint(0xb9b2a4);
      dot.setAlpha(0.8);
      dot.setDepth(s.y + 8);
      this.container.add(dot);
      this.scene.tweens.add({
        targets: dot,
        y: dot.y - 12,
        alpha: 0,
        scale: 0.45,
        duration: 380,
        onComplete: () => dot.destroy(),
      });
    }
  }

  /** Era advance: full-screen cyan flash. */
  eraFlash(): void {
    this.scene.cameras.main.flash(650, 63, 224, 208);
  }

  /**
   * Victory sequence: shake, rocket lifts off from the pad with a flame, then
   * fade slightly — the UI's victory screen takes over.
   */
  rocketLaunch(padTx: number, padTy: number): void {
    const flat = tileToScreen(padTx, padTy);
    const s = { x: flat.x, y: flat.y - terrainLiftAt(padTx, padTy) };
    const cam = this.scene.cameras.main;
    cam.shake(2500, 0.006);

    const rocket = this.scene.add.image(s.x, s.y, 'vx-rocket');
    rocket.setOrigin(0.5, 0.88);
    rocket.setDepth(FX_DEPTH + 10);
    this.container.add(rocket);

    const flame = this.scene.add.graphics({ x: s.x, y: s.y + 2 });
    flame.setDepth(FX_DEPTH + 9);
    this.container.add(flame);
    flame.fillStyle(P.LAVA_BRIGHT, 0.9);
    flame.fillEllipse(0, 8, 26, 30);
    flame.fillStyle(0xffffff, 0.8);
    flame.fillEllipse(0, 4, 12, 16);
    flame.setBlendMode(Phaser.BlendModes.ADD);

    this.scene.tweens.add({
      targets: [rocket, flame],
      y: '-=620',
      duration: 4200,
      ease: 'Quad.easeIn',
      onComplete: () => {
        rocket.destroy();
        flame.destroy();
      },
    });
    this.scene.tweens.add({ targets: flame, alpha: 0.4, yoyo: true, repeat: 20, duration: 100 });
    this.scene.time.delayedCall(3200, () => cam.fade(900, 8, 8, 14, false));
    this.scene.time.delayedCall(4400, () => cam.fadeIn(600));
  }

  private ring(x: number, y: number, color: number, radius: number, durationMs: number): void {
    const g = this.scene.add.graphics({ x, y: y - 6 });
    g.setDepth(FX_DEPTH);
    this.container.add(g);
    g.lineStyle(3, color, 0.9);
    g.strokeEllipse(0, 0, 16, 8);
    this.scene.tweens.add({
      targets: g,
      scaleX: radius / 8,
      scaleY: radius / 8,
      alpha: 0,
      duration: durationMs,
      onComplete: () => g.destroy(),
    });
  }

  /** Advance floating numbers (rise + fade). */
  update(deltaMs: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const n = this.active[i];
      n.ageMs += deltaMs;
      const t = n.ageMs / NUMBER_LIFE_MS;
      if (t >= 1) {
        n.text.setVisible(false);
        this.pool.push(n.text);
        this.active.splice(i, 1);
        continue;
      }
      n.text.y = n.startY - t * 26;
      n.text.setAlpha(t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4);
    }
  }

  /** Drop all transient FX (map travel). */
  clear(): void {
    for (const n of this.active) {
      n.text.setVisible(false);
      this.pool.push(n.text);
    }
    this.active.length = 0;
  }
}
