/**
 * Render FX: floating damage numbers (pooled), slash arcs, level-up rings,
 * pickup sparkles, boss-death burst, node-break puffs, era flash, and the
 * rocket-launch victory sequence. All world-space FX live in the world
 * container and use depth = screen y + bias. Owned by render-scene (phase 2).
 */

import Phaser from 'phaser';
import { ISO } from '../config';
import type { HazardFlavor, MeleeStyle } from '@sim/types';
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

/** Blast/cloud ring tint per flavor (fire/frost/impact + alchemy toxic/void). */
const FLAVOR_COLOR: Record<HazardFlavor, number> = {
  fire: 0xff8a3d,
  frost: 0x9fe8ff,
  impact: 0xe8dcc0,
  toxic: 0x9bd84a,
  void: 0xb07cff,
};
/** Min gap between explosion-driven camera shakes (fast cleave weapons spam). */
const SHAKE_THROTTLE_MS = 320;

export class FxManager {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly pool: Phaser.GameObjects.Text[] = [];
  private readonly active: FloatingNumber[] = [];
  private lastShakeMs = -1e9;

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

  /**
   * Attack swing FX, shaped by weapon style and combo step:
   *  - slash  : a 120° sweep; combo steps alternate the lead side + grow.
   *  - cleave : a wide, heavy warm-tinted sweep.
   *  - thrust : a forward lunge streak (long reach).
   *  - spin   : a full 360° ring whirl.
   */
  slashArc(
    tx: number,
    ty: number,
    dirX: number,
    dirY: number,
    style: MeleeStyle = 'slash',
    step = 1
  ): void {
    const s = tileToScreen(tx, ty);
    const d = tileToScreen(tx + dirX, ty + dirY);
    const angle = Math.atan2(d.y - s.y, d.x - s.x);
    const lifted = fxScreen(tx, ty);
    const ox = lifted.x;
    const oy = lifted.y - 10;
    const depth = s.y + 10;

    if (style === 'thrust') {
      this.thrustStreak(ox, oy, angle, depth);
      return;
    }
    if (style === 'spin') {
      this.spinRing(ox, oy, depth);
      return;
    }

    // slash / cleave arc sweep.
    const wide = style === 'cleave';
    const half = wide ? 1.65 : 0.9;
    const radius = (wide ? 46 : 34) * (1 + (step - 1) * 0.12);
    const bias = step % 2 === 0 ? 0.35 : -0.35; // alternate lead side per combo step
    const center = angle + bias;
    const g = this.scene.add.graphics({ x: ox, y: oy });
    g.setDepth(depth);
    this.container.add(g);
    g.lineStyle(wide ? 4 : 3, wide ? 0xfff0d0 : 0xf2f6ff, 0.9);
    g.beginPath();
    g.arc(0, 0, radius, center - half, center + half);
    g.strokePath();
    g.lineStyle(1.5, P.ECHO_CYAN, 0.7);
    g.beginPath();
    g.arc(0, 0, radius - 6, center - half * 0.78, center + half * 0.78);
    g.strokePath();
    g.scaleY = 0.55; // squash to iso
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.25,
      scaleY: 0.7,
      duration: wide ? 220 : 150,
      onComplete: () => g.destroy(),
    });
  }

  /** Forward lunge streak for thrust weapons (long, narrow stab). */
  private thrustStreak(ox: number, oy: number, angle: number, depth: number): void {
    const g = this.scene.add.graphics({ x: ox, y: oy });
    g.setDepth(depth);
    this.container.add(g);
    const len = 48;
    const w = 7;
    const fx2 = Math.cos(angle);
    const fy2 = Math.sin(angle) * 0.55; // iso squash
    const px2 = -Math.sin(angle);
    const py2 = Math.cos(angle) * 0.55;
    g.fillStyle(0xf2f6ff, 0.85);
    g.beginPath();
    g.moveTo(fx2 * len, fy2 * len); // tip
    g.lineTo(px2 * w, py2 * w);
    g.lineTo(-px2 * w, -py2 * w);
    g.closePath();
    g.fillPath();
    g.fillStyle(P.ECHO_CYAN, 0.8);
    g.fillCircle(fx2 * len, fy2 * len, 3); // gleam at the point
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.2,
      scaleY: 1.2,
      duration: 150,
      onComplete: () => g.destroy(),
    });
  }

  /** Full 360° whirl ring for spin weapons. */
  private spinRing(ox: number, oy: number, depth: number): void {
    const g = this.scene.add.graphics({ x: ox, y: oy });
    g.setDepth(depth);
    this.container.add(g);
    g.lineStyle(3, 0xf2f6ff, 0.9);
    g.strokeEllipse(0, 0, 80, 44);
    g.lineStyle(1.5, P.ECHO_CYAN, 0.6);
    g.strokeEllipse(0, 0, 58, 32);
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.5,
      scaleY: 1.5,
      duration: 220,
      onComplete: () => g.destroy(),
    });
  }

  /** Dash dodge: a cyan comet-streak trailing behind the player's burst. */
  dashStreak(tx: number, ty: number, dirX: number, dirY: number): void {
    const s = fxScreen(tx, ty);
    const flat = tileToScreen(tx, ty);
    const d = tileToScreen(tx + dirX, ty + dirY);
    const angle = Math.atan2(d.y - flat.y, d.x - flat.x); // iso-projected travel dir
    const g = this.scene.add.graphics({ x: s.x, y: s.y - 12 });
    g.setDepth(flat.y + 8);
    this.container.add(g);
    const len = 50;
    const w = 6;
    const fx2 = Math.cos(angle);
    const fy2 = Math.sin(angle);
    const px2 = -Math.sin(angle);
    const py2 = Math.cos(angle);
    g.fillStyle(0xbfeaff, 0.7);
    g.beginPath();
    g.moveTo(fx2 * 8, fy2 * 8); // tip, slightly ahead
    g.lineTo(px2 * w - fx2 * len, py2 * w - fy2 * len); // tapered trail behind
    g.lineTo(-px2 * w - fx2 * len, -py2 * w - fy2 * len);
    g.closePath();
    g.fillPath();
    g.fillStyle(0xffffff, 0.6);
    g.fillCircle(0, 0, 3);
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.1,
      scaleY: 1.1,
      duration: 200,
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

  /** Directional dash tell — a fading streak the enemy will lunge along. */
  telegraph(tx: number, ty: number, dirX: number, dirY: number, variant: 'lunge' | 'charge' | 'thrust', ticks: number): void {
    const s = fxScreen(tx, ty);
    const color = variant === 'thrust' ? 0xffd24a : variant === 'charge' ? 0xff8a3a : 0xffe08a;
    // Project the tile-space direction into screen space (iso).
    const sdx = (dirX - dirY) * 18;
    const sdy = (dirX + dirY) * 9;
    const g = this.scene.add.graphics({ x: s.x, y: s.y - 10 });
    g.setDepth(FX_DEPTH);
    g.lineStyle(3, color, 0.85);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(sdx, sdy);
    g.strokePath();
    g.fillStyle(color, 0.9);
    g.fillCircle(sdx, sdy, 3);
    this.container.add(g);
    this.scene.tweens.add({
      targets: g,
      alpha: 0,
      scaleX: 1.6,
      scaleY: 1.6,
      duration: Math.max(150, ticks * 50),
      onComplete: () => g.destroy(),
    });
  }

  /** Spark/clang ring when a frontal hit is blocked/deflected. */
  blockFlash(tx: number, ty: number): void {
    const s = fxScreen(tx, ty);
    this.ring(s.x, s.y - 6, 0xffffff, 24, 240);
  }

  /** Growing green heal-channel rune under a casting support enemy. */
  channelRune(tx: number, ty: number, progress: number): void {
    if (progress < 0.04) this.ring(fxScreen(tx, ty).x, fxScreen(tx, ty).y, 0x6cf06a, 30, 320);
    const s = fxScreen(tx, ty);
    const dot = this.scene.add.image(s.x + (Math.random() - 0.5) * 14, s.y, FX_GLOW_KEY);
    dot.setScale(0.18);
    dot.setTint(0x6cf06a);
    dot.setBlendMode(Phaser.BlendModes.ADD);
    dot.setDepth(FX_DEPTH);
    this.container.add(dot);
    this.scene.tweens.add({ targets: dot, y: s.y - 16, alpha: 0, duration: 360, onComplete: () => dot.destroy() });
  }

  /** Sand dust ring when the scarab dives (or erupts). */
  burrowRing(tx: number, ty: number, surfacing: boolean): void {
    const s = fxScreen(tx, ty);
    this.ring(s.x, s.y, surfacing ? 0xe6cf94 : 0xc4ab70, surfacing ? 48 : 34, surfacing ? 420 : 320);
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

  /** Small puff when a status lands: blue=slow, orange=burn, green=heal, purple=curse. */
  statusPuff(tx: number, ty: number, effect: 'slow' | 'burn' | 'heal' | 'curse'): void {
    const s = fxScreen(tx, ty);
    const color =
      effect === 'slow' ? 0x9fe8ff : effect === 'burn' ? 0xff7a2a : effect === 'heal' ? 0x6cf06a : 0xb060e0;
    for (let i = 0; i < 4; i++) {
      const a = Math.random() * Math.PI * 2;
      const dot = this.scene.add.image(s.x, s.y - 14, FX_GLOW_KEY);
      dot.setScale(effect === 'slow' ? 0.2 : 0.24);
      dot.setTint(color);
      dot.setBlendMode(Phaser.BlendModes.ADD);
      dot.setDepth(FX_DEPTH);
      this.container.add(dot);
      this.scene.tweens.add({
        targets: dot,
        x: s.x + Math.cos(a) * 12,
        y: s.y - 14 + Math.sin(a) * 6 - 10,
        alpha: 0,
        duration: 320 + Math.random() * 160,
        onComplete: () => dot.destroy(),
      });
    }
  }

  /** Splash/blast ring sized to a tile radius, colored by flavor. */
  explosion(tx: number, ty: number, tileRadius: number, flavor: HazardFlavor): void {
    const s = fxScreen(tx, ty);
    const color = FLAVOR_COLOR[flavor] ?? 0xe8dcc0;
    const px = Math.max(20, tileRadius * (ISO.TILE_W / 2));
    this.ring(s.x, s.y, color, px, 420);
    this.ring(s.x, s.y, 0xffffff, px * 0.6, 300);
    const glow = this.scene.add.image(s.x, s.y - 8, FX_GLOW_KEY);
    glow.setScale(tileRadius * 1.3);
    glow.setTint(color);
    glow.setBlendMode(Phaser.BlendModes.ADD);
    glow.setDepth(FX_DEPTH);
    this.container.add(glow);
    this.scene.tweens.add({
      targets: glow,
      alpha: 0,
      scale: tileRadius * 2,
      duration: 360,
      onComplete: () => glow.destroy(),
    });
    if (tileRadius >= 1.8) {
      const now = this.scene.time.now;
      if (now - this.lastShakeMs >= SHAKE_THROTTLE_MS) {
        this.lastShakeMs = now;
        this.scene.cameras.main.shake(160, 0.004);
      }
    }
  }

  /** Arcane flash where a boss summons a helper unit. */
  summonFlash(tx: number, ty: number): void {
    const s = fxScreen(tx, ty);
    this.ring(s.x, s.y, 0xb06bff, 44, 420);
    for (let i = 0; i < 5; i++) {
      const dot = this.scene.add.image(s.x + Math.random() * 14 - 7, s.y - 2, FX_GLOW_KEY);
      dot.setScale(0.16);
      dot.setTint(0xc488ff);
      dot.setBlendMode(Phaser.BlendModes.ADD);
      dot.setDepth(FX_DEPTH);
      this.container.add(dot);
      this.scene.tweens.add({
        targets: dot,
        y: dot.y - 18 - Math.random() * 10,
        alpha: 0,
        duration: 420,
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
