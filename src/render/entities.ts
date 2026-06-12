/**
 * Per-frame entity sprite sync: player / enemies / projectiles (interpolated
 * Position↔PrevPosition), ground items with rarity glows, hurt flashes and
 * enemy HP micro-bars. Owned by render-scene (phase 2).
 */

import Phaser from 'phaser';
import {
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  ProjectileC,
  enemyQuery,
  projectileQuery,
} from '@sim/components';
import { EnemyState } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { ITEM_TABLE, RARITY_COLORS } from '@sim/defs/item-defs';
import { ISO } from '../config';
import { tileToScreen } from './iso';
import { FACINGS_8 } from './voxel/model-types';
import { enemyEntry, playerEntry } from './voxel/manifest';
import { ensureFxTextures, FX_COIN_KEY, FX_GLOW_KEY } from './fx';
import { terrainLiftAt, terrainLiftSmooth } from './terrain';

export interface PlayerAnimState {
  moving: boolean;
  slashing: boolean;
  shooting: boolean;
}

/** Screen-space angle of tile +x — projectile models point voxel +x. */
const TILE_X_SCREEN_ANGLE = Math.atan2(ISO.TILE_H / 2, ISO.TILE_W / 2);

function rarityTint(rarity: number): number {
  const hex = RARITY_COLORS[rarity as keyof typeof RARITY_COLORS] ?? '#c8c8c8';
  return parseInt(hex.slice(1), 16);
}

interface GroundSprites {
  glow: Phaser.GameObjects.Image | null;
  sprite: Phaser.GameObjects.Image;
}

export class EntitySync {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private readonly sprites = new Map<number, Phaser.GameObjects.Image>();
  private readonly ground = new Map<number, GroundSprites>();
  private readonly hpBars: Phaser.GameObjects.Graphics;
  private readonly seen = new Set<number>();

  constructor(scene: Phaser.Scene, container: Phaser.GameObjects.Container) {
    this.scene = scene;
    this.container = container;
    ensureFxTextures(scene);
    this.hpBars = scene.add.graphics();
    this.hpBars.setDepth(4_000_000);
    container.add(this.hpBars);
  }

  /**
   * Interpolated screen position of an entity, lifted by smooth terrain
   * elevation (entities glide up ramps; camera follow rides along).
   */
  screenPos(eid: number, alpha: number): { x: number; y: number } {
    const x = PrevPosition.x[eid] + (Position.x[eid] - PrevPosition.x[eid]) * alpha;
    const y = PrevPosition.y[eid] + (Position.y[eid] - PrevPosition.y[eid]) * alpha;
    const s = tileToScreen(x, y);
    return { x: s.x, y: s.y - terrainLiftSmooth(x, y) };
  }

  /** Ground-plane screen y (no elevation lift) — used for depth sorting. */
  private groundDepth(eid: number, alpha: number): number {
    const x = PrevPosition.x[eid] + (Position.x[eid] - PrevPosition.x[eid]) * alpha;
    const y = PrevPosition.y[eid] + (Position.y[eid] - PrevPosition.y[eid]) * alpha;
    return tileToScreen(x, y).y;
  }

  sync(world: SimWorld, alpha: number, player: PlayerAnimState): void {
    this.seen.clear();
    this.hpBars.clear();
    this.syncPlayer(world, alpha, player);
    this.syncEnemies(world, alpha);
    this.syncProjectiles(world, alpha);
    // Remove sprites for despawned eids.
    for (const [eid, sprite] of this.sprites) {
      if (!this.seen.has(eid)) {
        sprite.destroy();
        this.sprites.delete(eid);
      }
    }
    this.syncGroundItems(world);
  }

  private getSprite(eid: number, key: string): Phaser.GameObjects.Image {
    let sprite = this.sprites.get(eid);
    if (!sprite) {
      sprite = this.scene.add.image(0, 0, key);
      this.container.add(sprite);
      this.sprites.set(eid, sprite);
    }
    return sprite;
  }

  private syncPlayer(world: SimWorld, alpha: number, anim: PlayerAnimState): void {
    const eid = world.player.eid;
    this.seen.add(eid);
    const entry = playerEntry;
    const animName = anim.slashing ? 'slash' : anim.shooting ? 'shoot' : anim.moving ? 'move' : 'idle';
    const frames = entry.anims[animName] ?? 1;
    const frame = Math.floor(world.tick / 4) % frames;
    const facing = FACINGS_8[Facing.dir[eid] % 8];
    const key = `${entry.keyPrefix}-${facing}-${animName}-${frame}`;
    const sprite = this.getSprite(eid, key);
    if (sprite.texture.key !== key && this.scene.textures.exists(key)) sprite.setTexture(key);
    sprite.setOrigin(0.5, entry.originY);
    const s = this.screenPos(eid, alpha);
    sprite.setPosition(s.x, s.y);
    sprite.setDepth(this.groundDepth(eid, alpha));
    sprite.setVisible(world.player.respawnTicks <= 0);
    this.applyHurtFlash(sprite, eid, 0xff6060);
  }

  private syncEnemies(world: SimWorld, alpha: number): void {
    for (const eid of enemyQuery(world.ecs)) {
      this.seen.add(eid);
      const kind = EnemyC.kind[eid];
      const entry = enemyEntry(kind);
      if (!entry) continue;
      const state = EnemyC.state[eid];
      const moved =
        Math.abs(Position.x[eid] - PrevPosition.x[eid]) + Math.abs(Position.y[eid] - PrevPosition.y[eid]) >
        0.0005;
      let animName: string;
      if (state === EnemyState.ATTACK) animName = 'attack';
      else if (state === EnemyState.CHASE || state === EnemyState.LEASH) animName = 'move';
      else if (state === EnemyState.WANDER && moved) animName = 'move';
      else animName = 'idle';
      const frames = entry.anims[animName] ?? 1;
      const frame = Math.floor(world.tick / 4) % frames;
      const facing = FACINGS_8[Facing.dir[eid] % 8];
      const key = `${entry.keyPrefix}-${facing}-${animName}-${frame}`;
      const sprite = this.getSprite(eid, key);
      if (sprite.texture.key !== key && this.scene.textures.exists(key)) sprite.setTexture(key);
      sprite.setOrigin(0.5, entry.originY);
      const s = this.screenPos(eid, alpha);
      sprite.setPosition(s.x, s.y);
      sprite.setDepth(this.groundDepth(eid, alpha));
      this.applyHurtFlash(sprite, eid, 0xffffff);
      // HP micro-bar, only when damaged.
      const hp = Health.hp[eid];
      const max = Health.max[eid];
      if (hp > 0 && hp < max) {
        const frac = hp / max;
        const w = 26;
        const bx = s.x - w / 2;
        const by = s.y - sprite.displayHeight * 0.95;
        this.hpBars.fillStyle(0x000000, 0.6);
        this.hpBars.fillRect(bx - 1, by - 1, w + 2, 4);
        this.hpBars.fillStyle(frac > 0.5 ? 0x6fdc4a : frac > 0.25 ? 0xffc23d : 0xff5a4a, 1);
        this.hpBars.fillRect(bx, by, w * frac, 2);
      }
    }
  }

  private syncProjectiles(world: SimWorld, alpha: number): void {
    for (const eid of projectileQuery(world.ecs)) {
      this.seen.add(eid);
      const key = `vx-proj-${ProjectileC.kindOf[eid]}`;
      const sprite = this.getSprite(eid, key);
      if (sprite.texture.key !== key && this.scene.textures.exists(key)) sprite.setTexture(key);
      sprite.setOrigin(0.5, 0.5);
      const s = this.screenPos(eid, alpha);
      sprite.setPosition(s.x, s.y - 14); // fly above the (elevation-lifted) ground
      sprite.setDepth(this.groundDepth(eid, alpha) + 14);
      const dx = ProjectileC.dirX[eid];
      const dy = ProjectileC.dirY[eid];
      const sdx = (dx - dy) * (ISO.TILE_W / 2);
      const sdy = (dx + dy) * (ISO.TILE_H / 2);
      sprite.setRotation(Math.atan2(sdy, sdx) - TILE_X_SCREEN_ANGLE);
    }
  }

  private applyHurtFlash(sprite: Phaser.GameObjects.Image, eid: number, color: number): void {
    const ticks = HurtFlash.ticks[eid];
    if (ticks > 0 && ticks % 2 === 1) {
      // Phaser 4: tint-fill = setTint + FILL tint mode.
      sprite.setTint(color).setTintMode(Phaser.TintModes.FILL);
    } else {
      sprite.clearTint();
      sprite.setTintMode(Phaser.TintModes.MULTIPLY);
    }
  }

  private syncGroundItems(world: SimWorld): void {
    const live = new Set<number>();
    for (const g of world.groundItems) {
      live.add(g.uid);
      let entry = this.ground.get(g.uid);
      if (!entry) {
        if (g.gold > 0) {
          const coin = this.scene.add.image(0, 0, FX_COIN_KEY);
          coin.setOrigin(0.5, 0.8);
          this.container.add(coin);
          entry = { glow: null, sprite: coin };
        } else if (g.item) {
          const def = ITEM_TABLE[g.item.defId];
          const key = `vx-item-${def?.modelKind ?? 'sword'}-${def?.tier ?? 0}`;
          const glow = this.scene.add.image(0, 0, FX_GLOW_KEY);
          glow.setTint(rarityTint(g.item.rarity));
          glow.setBlendMode(Phaser.BlendModes.ADD);
          glow.setScale(0.9, 0.9);
          this.container.add(glow);
          const sprite = this.scene.add.image(0, 0, key);
          sprite.setOrigin(0.5, 0.7);
          sprite.setScale(0.6);
          this.container.add(sprite);
          entry = { glow, sprite };
        } else {
          continue;
        }
        this.ground.set(g.uid, entry);
      }
      const s = tileToScreen(g.x, g.y);
      // Snapped lift: dropped loot sits ON its tile's level — the smooth
      // sampler made items float halfway between levels near cliff edges.
      const lift = terrainLiftAt(g.x, g.y);
      entry.sprite.setPosition(s.x, s.y - lift);
      entry.sprite.setDepth(s.y);
      if (entry.glow) {
        entry.glow.setPosition(s.x, s.y + 2 - lift);
        entry.glow.setDepth(s.y - 2);
      }
    }
    for (const [uid, entry] of this.ground) {
      if (!live.has(uid)) {
        entry.sprite.destroy();
        entry.glow?.destroy();
        this.ground.delete(uid);
      }
    }
  }

  destroyAll(): void {
    for (const s of this.sprites.values()) s.destroy();
    this.sprites.clear();
    for (const e of this.ground.values()) {
      e.sprite.destroy();
      e.glow?.destroy();
    }
    this.ground.clear();
    this.hpBars.clear();
  }
}
