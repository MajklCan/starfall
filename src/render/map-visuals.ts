/**
 * Static map visuals: terrain sprite, decorations (with crate/chest open
 * swaps), resource nodes (depleted swaps), BASE buildings (rocket stage
 * swaps), the Prométheus wreck and the waystone beacon. Rebuilt on travel,
 * cheaply updated each frame. Owned by render-scene (phase 2).
 */

import Phaser from 'phaser';
import { BuildingDefId, DecorKind, MapId, NodeKind } from '@sim/ids';

/** Tree decor (and the wood node) render 1.5× scale to tower over the player. */
const TREE_SCALE = 1.5;
const TREE_DECOR: ReadonlySet<number> = new Set([
  DecorKind.OAK,
  DecorKind.BIRCH,
  DecorKind.PINE_SNOWY,
  DecorKind.DEAD_TREE,
  DecorKind.CHARRED_TREE,
  DecorKind.PALM,
]);
import type { Building, Decoration, MapData, ResourceNode, SimWorld } from '@sim/types';
import { BUILDING_TABLE } from '@sim/defs/building-defs';
import { tileToScreen } from './iso';
import { buildTerrain, terrainLiftAt, type TerrainHandle } from './terrain';
import { staticOriginY } from './voxel/manifest';
import { ensureFxTextures, FX_GLOW_KEY, FX_PAD_KEY } from './fx';
import { PALETTE as P } from './voxel/palette';

interface DecorSprite {
  dec: Decoration;
  sprite: Phaser.GameObjects.Image;
  openable: boolean;
  openShown: boolean;
}

interface NodeSprite {
  node: ResourceNode;
  sprite: Phaser.GameObjects.Image;
  depletedShown: boolean;
}

export class MapVisuals {
  private readonly scene: Phaser.Scene;
  private readonly container: Phaser.GameObjects.Container;
  private terrain: TerrainHandle | null = null;
  private decor: DecorSprite[] = [];
  private nodes: NodeSprite[] = [];
  private buildingSprites = new Map<number, Phaser.GameObjects.Image>();
  private rocketSpriteUid = -1;
  private rocketStageShown = -1;
  private waystoneGlow: Phaser.GameObjects.Image | null = null;
  private staticSprites: Phaser.GameObjects.GameObject[] = [];
  /** Trees that sway in the breeze (rotation about the trunk base). */
  private swayers: Array<{ sprite: Phaser.GameObjects.Image; amp: number; phase: number }> = [];

  constructor(scene: Phaser.Scene, container: Phaser.GameObjects.Container) {
    this.scene = scene;
    this.container = container;
    ensureFxTextures(scene);
  }

  /** Tear down + rebuild everything for the current map. */
  rebuild(world: SimWorld, map: MapData): void {
    this.destroyAll();
    this.terrain = buildTerrain(this.scene, this.container, map);

    for (const dec of map.decorations) this.addDecor(dec);
    for (const node of map.nodes) this.addNode(node);

    if (world.mapId === MapId.BASE) {
      if (map.wreck) this.addWreck(map.wreck);
      for (const b of world.buildings) this.addBuilding(b);
    }
    this.addWaystone(map.waystone);
  }

  private addDecor(dec: Decoration): void {
    const openable = dec.kind === DecorKind.CRATE || dec.kind === DecorKind.CHEST;
    const open = openable && dec.opened === true;
    const key = `vx-decor-${dec.kind}${open ? '-open' : ''}`;
    if (!this.scene.textures.exists(key)) return;
    const s = tileToScreen(dec.x, dec.y);
    const sprite = this.scene.add.image(s.x, s.y - terrainLiftAt(dec.x, dec.y), key);
    sprite.setOrigin(0.5, staticOriginY(key));
    // Trees stand 1.5× taller — scaled about the feet origin so they stay
    // grounded while towering over Kael.
    if (TREE_DECOR.has(dec.kind)) {
      sprite.setScale(TREE_SCALE);
      this.registerSwayer(sprite, dec.x, dec.y);
    }
    sprite.setDepth(s.y);
    this.container.add(sprite);
    this.decor.push({ dec, sprite, openable, openShown: open });
  }

  /** Register a tall prop to sway; phase from position so neighbours differ. */
  private registerSwayer(sprite: Phaser.GameObjects.Image, x: number, y: number): void {
    const phase = ((x * 12.9898 + y * 78.233) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const amp = 0.028 + ((Math.floor(x * 7 + y * 13)) % 5) * 0.006; // ~1.6°–3.0°
    this.swayers.push({ sprite, amp, phase });
  }

  private addNode(node: ResourceNode): void {
    const depleted = node.hp <= 0;
    const key = `vx-node-${node.kind}${depleted ? '-depleted' : ''}`;
    const s = tileToScreen(node.x, node.y);
    const sprite = this.scene.add.image(s.x, s.y - terrainLiftAt(node.x, node.y), key);
    sprite.setOrigin(0.5, staticOriginY(key));
    if (node.kind === NodeKind.TREE) {
      sprite.setScale(TREE_SCALE); // match decor trees
      this.registerSwayer(sprite, node.x, node.y);
    }
    sprite.setDepth(s.y);
    this.container.add(sprite);
    this.nodes.push({ node, sprite, depletedShown: depleted });
  }

  private addWreck(wreck: { x: number; y: number }): void {
    const def = BUILDING_TABLE[BuildingDefId.SHIP_WRECK];
    const cx = wreck.x + def.footprint.w / 2;
    const cy = wreck.y + def.footprint.h / 2;
    const s = tileToScreen(cx, cy);
    const sprite = this.scene.add.image(s.x, s.y - terrainLiftAt(cx, cy), 'vx-bld-0');
    sprite.setOrigin(0.5, staticOriginY('vx-bld-0', 0.8));
    sprite.setDepth(s.y);
    this.container.add(sprite);
    this.staticSprites.push(sprite);
  }

  private addBuilding(b: Building): void {
    const def = BUILDING_TABLE[b.defId];
    if (!def) return;
    const isRocket = b.defId === BuildingDefId.ROCKET_ASSEMBLY;
    const key = isRocket ? this.rocketKey() : `vx-bld-${b.defId}`;
    if (!this.scene.textures.exists(key)) return;
    const cx = b.x + def.footprint.w / 2;
    const cy = b.y + def.footprint.h / 2;
    const s = tileToScreen(cx, cy);
    const sprite = this.scene.add.image(s.x, s.y - terrainLiftAt(cx, cy), key);
    sprite.setOrigin(0.5, staticOriginY(key, 0.8));
    sprite.setDepth(s.y);
    this.container.add(sprite);
    this.buildingSprites.set(b.uid, sprite);
    if (isRocket) this.rocketSpriteUid = b.uid;
  }

  private rocketKey(): string {
    const stage = this.rocketStageShown < 0 ? 0 : this.rocketStageShown;
    return stage === 0 ? 'vx-bld-15' : `vx-bld-15-stage${stage}`;
  }

  private addWaystone(pos: { x: number; y: number }): void {
    const s = tileToScreen(pos.x, pos.y);
    const lift = terrainLiftAt(pos.x, pos.y);
    const glow = this.scene.add.image(s.x, s.y - lift, FX_GLOW_KEY);
    glow.setTint(P.ECHO_CYAN);
    glow.setBlendMode(Phaser.BlendModes.ADD);
    glow.setScale(1.6, 1.6);
    glow.setDepth(s.y - 4);
    this.container.add(glow);
    this.waystoneGlow = glow;
    this.staticSprites.push(glow);

    const pad = this.scene.add.image(s.x, s.y - lift, FX_PAD_KEY);
    pad.setDepth(s.y - 3);
    this.container.add(pad);
    this.staticSprites.push(pad);

    const banner = this.scene.add.image(s.x + 18, s.y - 8 - lift, 'vx-decor-9');
    banner.setOrigin(0.5, staticOriginY('vx-decor-9'));
    banner.setDepth(s.y - 8 + 1);
    this.container.add(banner);
    this.staticSprites.push(banner);
  }

  /** Cheap per-frame state sync (texture swaps, pulses, new buildings). */
  update(world: SimWorld, timeMs: number): void {
    // Node depleted/respawned swaps.
    for (const n of this.nodes) {
      const depleted = n.node.hp <= 0;
      if (depleted !== n.depletedShown) {
        n.depletedShown = depleted;
        n.sprite.setTexture(`vx-node-${n.node.kind}${depleted ? '-depleted' : ''}`);
        n.sprite.setOrigin(0.5, staticOriginY(n.sprite.texture.key));
      }
    }
    // Crate/chest open swaps (covers chestOpened events without bookkeeping).
    for (const d of this.decor) {
      if (!d.openable) continue;
      const open = d.dec.opened === true;
      if (open !== d.openShown) {
        d.openShown = open;
        const key = `vx-decor-${d.dec.kind}${open ? '-open' : ''}`;
        if (this.scene.textures.exists(key)) d.sprite.setTexture(key);
      }
    }
    // BASE: pick up newly placed buildings + rocket stage swap.
    if (world.mapId === MapId.BASE) {
      if (this.buildingSprites.size !== world.buildings.length) {
        for (const b of world.buildings) {
          if (!this.buildingSprites.has(b.uid)) this.addBuilding(b);
        }
      }
      if (world.rocket.stage !== this.rocketStageShown && this.rocketSpriteUid !== -1) {
        this.rocketStageShown = world.rocket.stage;
        const sprite = this.buildingSprites.get(this.rocketSpriteUid);
        sprite?.setTexture(this.rocketKey());
      } else if (this.rocketStageShown === -1) {
        this.rocketStageShown = world.rocket.stage;
      }
    }
    // Waystone + lava pulses.
    const pulse = 0.5 + 0.5 * Math.sin(timeMs / 420);
    if (this.waystoneGlow) {
      this.waystoneGlow.setAlpha(0.5 + pulse * 0.5);
      this.waystoneGlow.setScale(1.45 + pulse * 0.35, 1.45 + pulse * 0.35);
    }
    if (this.terrain?.lavaOverlay) {
      this.terrain.lavaOverlay.setAlpha(0.35 + 0.4 * (0.5 + 0.5 * Math.sin(timeMs / 700)));
    }
    if (this.terrain?.dapple) {
      // Drift each cloud-shadow blob on a gentle uniform wind, wrapping the
      // roam window so it loops seamlessly. Plain Images = no camera jitter.
      const d = this.terrain.dapple;
      const t = timeMs * 0.001;
      for (const b of d.blobs) {
        const x = ((b.bx + d.windX * t - d.x0) % d.spanX + d.spanX) % d.spanX + d.x0;
        const y = ((b.by + d.windY * t - d.y0) % d.spanY + d.spanY) % d.spanY + d.y0;
        b.img.setPosition(x, y);
      }
    }
    // Trees sway in the breeze — a tiny rotation about the trunk base (feet
    // origin), out of phase per tree so the canopy ripples rather than ticks.
    for (const s of this.swayers) {
      s.sprite.rotation = s.amp * Math.sin(timeMs * 0.0016 + s.phase);
    }
  }

  /** Screen position of the rocket pad center (victory FX anchor). */
  rocketPadTile(world: SimWorld): { x: number; y: number } | null {
    const b = world.buildings.find((bb) => bb.defId === BuildingDefId.ROCKET_ASSEMBLY);
    if (!b) return null;
    const def = BUILDING_TABLE[b.defId];
    return { x: b.x + def.footprint.w / 2, y: b.y + def.footprint.h / 2 };
  }

  destroyAll(): void {
    this.terrain?.sprite.destroy();
    this.terrain?.lavaOverlay?.destroy();
    if (this.terrain?.dapple) for (const b of this.terrain.dapple.blobs) b.img.destroy();
    this.terrain = null;
    this.swayers = [];
    for (const d of this.decor) d.sprite.destroy();
    this.decor = [];
    for (const n of this.nodes) n.sprite.destroy();
    this.nodes = [];
    for (const s of this.buildingSprites.values()) s.destroy();
    this.buildingSprites.clear();
    this.rocketSpriteUid = -1;
    this.rocketStageShown = -1;
    for (const s of this.staticSprites) s.destroy();
    this.staticSprites = [];
    this.waystoneGlow = null;
  }
}
