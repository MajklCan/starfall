/**
 * GameScene: drives the fixed-tick sim with an accumulator, bakes all voxel
 * textures at boot, syncs sprites to sim entities with 60 fps interpolation,
 * renders terrain/decor/FX, forwards sound cues to audio + events to the UI.
 * Owned by render-scene (phase 2). Contract: docs/CONTRACTS.md §render.
 *
 * Boot: ?seed=N (default 0xfa11), ?new=1 forces a fresh world, otherwise the
 * localStorage save is loaded. ?inspect=<key> switches to the art-QA route.
 * The world starts PAUSED — the UI's title overlay unpauses it.
 */

import Phaser from 'phaser';
import { ECONOMY, ISO, RENDER, SIM } from '../config';
import { createSimWorld, currentMap, step } from '@sim/world';
import type { SimEvent, SimWorld, SoundCue } from '@sim/types';
import type { BuildingDefIdValue, SoundCueKind } from '@sim/ids';
import { EnemyState, MapId } from '@sim/ids';
import { EnemyC, Position, enemyQuery } from '@sim/components';
import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { BUILDING_TABLE } from '@sim/defs/building-defs';
import { beltPotions } from '@sim/defs/potion-defs';
import { canPlaceBuilding } from '@sim/buildings';
import { RARITY_COLORS } from '@sim/defs/item-defs';
import { loadFromLocalStorage, saveToLocalStorage } from '@sim/save-load';
import {
  emitSimEvents,
  enqueueInput,
  getPlacementMode,
  registerIconProvider,
  registerTextureIconProvider,
  setBossVisible,
  setPlacementMode,
  setWorld,
} from '../state';
import { getAudio, type MusicContext } from './audio';
import { installWindowApi } from '@debug/window-api';
import { screenToTile, tileToScreen } from './iso';
import { bakeAll, staticOriginY } from './voxel/manifest';
import { terrainLiftAt } from './terrain';
import { FxManager } from './fx';
import { MapVisuals } from './map-visuals';
import { EntitySync } from './entities';
import { InspectView, inspectParam } from './inspect';

type MoveKeys = Record<'W' | 'A' | 'S' | 'D' | 'Q' | 'E', Phaser.Input.Keyboard.Key>;

const ATTACK_ANIM_HOLD_MS = 250;

/** Any bow-shot cue (incl. advanced-bow variants) holds the shoot animation. */
const SHOOT_CUES: ReadonlySet<SoundCueKind> = new Set<SoundCueKind>([
  'bow_shoot', 'bow_plasma', 'bow_frost', 'bow_fire', 'bow_bomb', 'bow_rail',
]);

function isTextEntryActive(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

export class GameScene extends Phaser.Scene {
  world!: SimWorld;
  private accumulatorMs = 0;
  private worldContainer!: Phaser.GameObjects.Container;
  private fx!: FxManager;
  private mapVisuals!: MapVisuals;
  private entitySync!: EntitySync;
  private keys: MoveKeys | null = null;
  /** Smoothed float camera scroll; rendered scroll is round()ed from these. */
  private camX = 0;
  private camY = 0;
  private ghost: Phaser.GameObjects.Image | null = null;
  private inspectView: InspectView | null = null;
  private slashHoldMs = 0;
  private shootHoldMs = 0;
  private autosaveMs = 0;
  private musicFrame = 0;
  private lastMusicCtx: MusicContext | null = null;

  constructor() {
    super('game');
  }

  create(): void {
    this.world = this.bootWorld();
    setWorld(this.world);
    installWindowApi(this.world, { getMusicState: () => this.lastMusicCtx });
    (window as unknown as { __SCENE__?: Phaser.Scene }).__SCENE__ = this; // QA hook

    bakeAll(this);
    registerIconProvider((modelKind, tier) => {
      const key = `vx-item-${modelKind}-${tier}`;
      return this.textures.exists(key) ? this.textures.getBase64(key) : null;
    });
    registerTextureIconProvider((key) =>
      this.textures.exists(key) ? this.textures.getBase64(key) : null
    );

    const inspectKey = inspectParam();
    if (inspectKey) {
      this.inspectView = new InspectView(this, inspectKey);
      return;
    }

    this.worldContainer = this.add.container(0, 0);
    this.fx = new FxManager(this, this.worldContainer);
    this.mapVisuals = new MapVisuals(this, this.worldContainer);
    this.entitySync = new EntitySync(this, this.worldContainer);
    this.mapVisuals.rebuild(this.world, currentMap(this.world));

    // Camera is driven manually (see updateCamera). Phaser's startFollow lerp
    // never settles exactly under roundPixels, leaving a ±1px limit-cycle that
    // makes every sprite micro-shake when the player stands still. A smoothed
    // float scroll that we round (and snap when sub-pixel close) settles dead.
    this.snapCameraToPlayer();

    this.setupInput();

    // Hidden-tab fallback: browsers stop RAF (Phaser's loop) when the tab is
    // hidden, which would freeze idle production. Step the sim on a coarse
    // timer instead; rendering catches up when the tab is visible again.
    this.lastBgMs = performance.now();
    this.bgTimer = window.setInterval(() => this.backgroundStep(), 250);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => window.clearInterval(this.bgTimer));
  }

  private bgTimer = 0;
  private lastBgMs = 0;

  /** Sim-only stepping while document.hidden (no input, no FX, no audio). */
  private backgroundStep(): void {
    const now = performance.now();
    const elapsed = now - this.lastBgMs;
    this.lastBgMs = now;
    if (!document.hidden || this.inspectView) return;
    const world = this.world;
    this.accumulatorMs += Math.min(elapsed, 2000);
    let guard = 0;
    while (this.accumulatorMs >= SIM.TICK_MS && guard++ < 200) {
      step(world);
      this.accumulatorMs -= SIM.TICK_MS;
    }
    const events = world.events.splice(0);
    if (events.length > 0) {
      this.handleEvents(events); // map rebuilds (mapChanged) must not be lost
      emitSimEvents(events); // DOM UI still updates
    }
    world.soundCues.length = 0; // no audio while hidden
  }

  /** Parse URL params and create/load the sim world (kept paused). */
  private bootWorld(): SimWorld {
    const params = new URLSearchParams(window.location.search);
    let seed = 0xfa11;
    const seedRaw = params.get('seed');
    if (seedRaw !== null) {
      const n = Number(seedRaw);
      if (Number.isFinite(n)) seed = n >>> 0;
    }
    if (params.get('new') !== '1') {
      const loaded = loadFromLocalStorage();
      if (loaded) return loaded; // loads paused per save-load contract
    }
    return createSimWorld(seed); // starts paused; UI title unpauses
  }

  private setupInput(): void {
    const kb = this.input.keyboard;
    if (kb) {
      this.keys = kb.addKeys('W,A,S,D,Q,E') as MoveKeys;
      // [1] = quick-drink the best heal. [2]–[6] = the utility belt (owned buffs
      // + thrown flasks, in catalog order); flasks lob toward the cursor.
      kb.on('keydown-ONE', () => {
        if (isTextEntryActive() || this.world.paused || this.world.victory) return;
        enqueueInput({ kind: 'usePotion' });
      });
      const BELT_KEYS = ['keydown-TWO', 'keydown-THREE', 'keydown-FOUR', 'keydown-FIVE', 'keydown-SIX'];
      BELT_KEYS.forEach((evt, slot) => kb.on(evt, () => this.useBeltSlot(slot)));
      // Space = dash/dodge. Capture it so it never scrolls the page.
      kb.addCapture('SPACE');
      kb.on('keydown-SPACE', () => this.dash());
    }
    this.input.mouse?.disableContextMenu();
    this.input.on(Phaser.Input.Events.POINTER_DOWN, (pointer: Phaser.Input.Pointer) => {
      this.onPointerDown(pointer);
    });
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    if (this.inspectView) return;
    const t = this.pointerTile(pointer);
    const placing = getPlacementMode();
    if (placing !== null) {
      if (pointer.rightButtonDown()) {
        setPlacementMode(null);
        return;
      }
      enqueueInput({
        kind: 'build',
        defId: placing as BuildingDefIdValue,
        x: Math.floor(t.x),
        y: Math.floor(t.y),
      });
      setPlacementMode(null);
      return;
    }
    if (this.world.paused || this.world.victory) return;
    const aim = this.pointerTile(pointer, true); // snap to enemy feet for combat
    if (pointer.rightButtonDown()) enqueueInput({ kind: 'shoot', tx: aim.x, ty: aim.y });
    else enqueueInput({ kind: 'slash', tx: aim.x, ty: aim.y });
  }

  /** Belt slot `index` (0–4 → keys 2–6): drink a buff, or lob a flask at the cursor. */
  private useBeltSlot(index: number): void {
    const world = this.world;
    if (isTextEntryActive() || world.paused || world.victory) return;
    if (world.player.respawnTicks > 0) return;
    const def = beltPotions(world.player)[index];
    if (!def) return;
    if (def.kind === 'throw') {
      const t = this.pointerTile();
      enqueueInput({ kind: 'throwPotion', potionId: def.id, tx: t.x, ty: t.y });
    } else {
      enqueueInput({ kind: 'usePotionId', potionId: def.id });
    }
  }

  /** Space pressed: dash in the WASD direction, or toward the cursor when still. */
  private dash(): void {
    const world = this.world;
    if (isTextEntryActive() || world.paused || world.victory) return;
    if (world.player.respawnTicks > 0) return;
    const mv = this.moveVector();
    let dx = mv.dx;
    let dy = mv.dy;
    if (dx === 0 && dy === 0) {
      const t = this.pointerTile();
      dx = t.x - Position.x[world.player.eid];
      dy = t.y - Position.y[world.player.eid];
    }
    enqueueInput({ kind: 'dash', dx, dy });
  }

  /**
   * Pointer → fractional tile coords (camera + world-container aware), with
   * elevation-aware picking: test plateau levels top-down and accept the
   * first whose terrain actually sits at that level under the cursor —
   * otherwise aiming on raised ground drifts by elevation × VPER pixels.
   */
  private pointerTile(pointer?: Phaser.Input.Pointer, snapEnemy = false): { x: number; y: number } {
    const p = pointer ?? this.input.activePointer;
    const wp = p.positionToCamera(this.cameras.main) as Phaser.Math.Vector2;
    const sx = wp.x - this.worldContainer.x;
    const sy = wp.y - this.worldContainer.y;
    // Combat aim: if the cursor is over an enemy sprite, target its FEET (the
    // ground-circle the sim hit-tests), cancelling the iso body-height offset
    // that otherwise sends arrows aimed at the visible body sailing past.
    if (snapEnemy) {
      const onEnemy = this.entitySync?.enemyTileAt(this.world, sx, sy);
      if (onEnemy) return onEnemy;
    }
    const map = currentMap(this.world);
    for (let lvl = 3; lvl >= 1; lvl--) {
      const t = screenToTile(sx, sy + lvl * ISO.VPER);
      const tx = Math.floor(t.x);
      const ty = Math.floor(t.y);
      if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
      if (map.elevation[ty * map.width + tx] === lvl) return t;
    }
    return screenToTile(sx, sy);
  }

  /** WASD screen vector → normalized tile-space vector (W = tile (-1,-1)/√2). */
  private moveVector(): { dx: number; dy: number } {
    if (!this.keys || isTextEntryActive()) return { dx: 0, dy: 0 };
    let sx = 0;
    let sy = 0;
    if (this.keys.A.isDown) sx -= 1;
    if (this.keys.D.isDown) sx += 1;
    if (this.keys.W.isDown) sy -= 1;
    if (this.keys.S.isDown) sy += 1;
    if (sx === 0 && sy === 0) return { dx: 0, dy: 0 };
    const halfW = ISO.TILE_W / 2;
    const halfH = ISO.TILE_H / 2;
    let dx = (sx / halfW + sy / halfH) / 2;
    let dy = (sy / halfH - sx / halfW) / 2;
    const len = Math.hypot(dx, dy);
    dx /= len;
    dy /= len;
    return { dx, dy };
  }

  override update(timeMs: number, deltaMs: number): void {
    if (this.inspectView) return;
    const world = this.world;
    const audio = getAudio();

    this.accumulatorMs += Math.min(deltaMs, 250);
    const aim = this.pointerTile(undefined, true);
    const move = this.moveVector();
    const acting = !world.paused && !world.victory && world.player.respawnTicks <= 0;
    while (this.accumulatorMs >= SIM.TICK_MS) {
      if (!world.paused && !world.victory) {
        enqueueInput({ kind: 'move', dx: move.dx, dy: move.dy });
        enqueueInput({ kind: 'aim', tx: aim.x, ty: aim.y });
        if (acting && !isTextEntryActive()) {
          if (this.keys?.Q.isDown) enqueueInput({ kind: 'slash', tx: aim.x, ty: aim.y });
          if (this.keys?.E.isDown) enqueueInput({ kind: 'shoot', tx: aim.x, ty: aim.y });
        }
      }
      step(world);
      this.accumulatorMs -= SIM.TICK_MS;
    }

    // Drain sim outputs — render FX first, then republish to the UI.
    const events = world.events.splice(0);
    if (events.length > 0) {
      this.handleEvents(events);
      emitSimEvents(events);
    }
    const cues = world.soundCues.splice(0);
    for (const cue of cues) {
      if (SHOOT_CUES.has(cue.kind)) this.shootHoldMs = ATTACK_ANIM_HOLD_MS;
      audio.playCue(cue, this.panFor(cue));
    }
    audio.frame(deltaMs);

    this.slashHoldMs = Math.max(0, this.slashHoldMs - deltaMs);
    this.shootHoldMs = Math.max(0, this.shootHoldMs - deltaMs);

    const alpha = Math.min(1, this.accumulatorMs / SIM.TICK_MS);
    this.entitySync.sync(world, alpha, {
      moving: acting && (move.dx !== 0 || move.dy !== 0),
      slashing: this.slashHoldMs > 0,
      shooting: this.shootHoldMs > 0,
    });
    this.mapVisuals.update(world, timeMs);
    this.fx.update(deltaMs);
    this.updateGhost();

    // Camera follows the interpolated player (manual smoothing, integer scroll).
    this.updateCamera(this.entitySync.screenPos(world.player.eid, alpha));

    // The boss HP bar shows only while the boss is actually on screen.
    this.updateBossVisibility(world, alpha);

    // Music context, recomputed cheaply every ~15 frames.
    if (++this.musicFrame >= 15) {
      this.musicFrame = 0;
      this.updateMusicContext();
    }

    // Autosave every AUTOSAVE_S (skip during victory and while paused at title).
    this.autosaveMs += deltaMs;
    if (this.autosaveMs >= ECONOMY.AUTOSAVE_S * 1000) {
      this.autosaveMs = 0;
      if (!world.victory && !world.paused) saveToLocalStorage(world);
    }

    this.worldContainer.sort('depth');
  }

  private handleEvents(events: SimEvent[]): void {
    const world = this.world;
    const playerTile = { x: Position.x[world.player.eid], y: Position.y[world.player.eid] };
    for (const ev of events) {
      switch (ev.kind) {
        case 'damage':
          this.fx.damageNumber(ev.x, ev.y, ev.amount, ev.crit, ev.target);
          break;
        case 'slashFx':
          this.slashHoldMs = ATTACK_ANIM_HOLD_MS;
          this.fx.slashArc(ev.x, ev.y, ev.dirX, ev.dirY, ev.style ?? 'slash', ev.step ?? 1);
          break;
        case 'dash':
          this.fx.dashStreak(ev.x, ev.y, ev.dirX, ev.dirY);
          break;
        case 'levelUp':
          this.fx.levelUpRing(playerTile.x, playerTile.y);
          break;
        case 'pickup': {
          const color =
            ev.gold > 0
              ? 0xf6dd6a
              : parseInt((RARITY_COLORS[ev.rarity ?? 0] ?? '#c8c8c8').slice(1), 16);
          this.fx.pickupSparkle(playerTile.x, playerTile.y, color);
          break;
        }
        case 'enemyDied':
          if (ENEMY_TABLE[ev.enemyKind]?.boss) this.fx.bossDeathBurst(ev.x, ev.y);
          break;
        case 'nodeBroken':
          this.fx.nodePuff(ev.x, ev.y);
          break;
        case 'chestOpened':
          this.fx.nodePuff(ev.x, ev.y);
          break;
        case 'effect':
          this.fx.statusPuff(ev.x, ev.y, ev.effect);
          break;
        case 'explode':
          this.fx.explosion(ev.x, ev.y, ev.radius, ev.flavor);
          break;
        case 'summon':
          this.fx.summonFlash(ev.x, ev.y);
          break;
        case 'telegraph':
          this.fx.telegraph(ev.x, ev.y, ev.dirX, ev.dirY, ev.variant, ev.ticks);
          break;
        case 'block':
          this.fx.blockFlash(ev.x, ev.y);
          break;
        case 'channel':
          this.fx.channelRune(ev.x, ev.y, ev.progress);
          break;
        case 'burrow':
          this.fx.burrowRing(ev.x, ev.y, ev.surfacing);
          break;
        case 'eraAdvanced':
          this.fx.eraFlash();
          break;
        case 'playerDied':
          this.cameras.main.shake(250, 0.006);
          this.cameras.main.flash(300, 160, 24, 24);
          break;
        case 'mapChanged':
          this.fx.clear();
          this.mapVisuals.rebuild(world, currentMap(world));
          this.snapCameraToPlayer();
          if (!world.victory) saveToLocalStorage(world);
          break;
        case 'victory': {
          const pad = this.mapVisuals.rocketPadTile(world);
          if (pad) this.fx.rocketLaunch(pad.x, pad.y);
          break;
        }
        default:
          break; // UI-only events (echo/toast/error/…)
      }
    }
  }

  /**
   * Smoothly track the camera to centre on the player's interpolated screen
   * position, then render with an INTEGER scroll. The float (camX/camY) is
   * snapped to the target when within half a pixel so a stationary player
   * yields a perfectly constant rounded scroll — no limit-cycle, no shake.
   */
  private updateCamera(ps: { x: number; y: number }): void {
    const cam = this.cameras.main;
    const tx = this.worldContainer.x + ps.x - cam.width / 2;
    const ty = this.worldContainer.y + ps.y - 24 - cam.height / 2;
    const LERP = 0.16;
    this.camX = Math.abs(tx - this.camX) < 0.5 ? tx : this.camX + (tx - this.camX) * LERP;
    this.camY = Math.abs(ty - this.camY) < 0.5 ? ty : this.camY + (ty - this.camY) * LERP;
    cam.setScroll(Math.round(this.camX), Math.round(this.camY));
  }

  /**
   * Flag the boss as on-screen when its interpolated sprite position falls
   * within the camera view (+ a margin for its tall sprite). The HUD reads this
   * to gate the boss bar, so the bar tracks visibility rather than mere spawn.
   */
  private updateBossVisibility(world: SimWorld, alpha: number): void {
    if (world.bossEid === -1) {
      setBossVisible(false);
      return;
    }
    const ps = this.entitySync.screenPos(world.bossEid, alpha);
    const cam = this.cameras.main;
    const wx = this.worldContainer.x + ps.x;
    const wy = this.worldContainer.y + ps.y;
    const zoom = cam.zoom || 1;
    const vw = cam.width / zoom;
    const vh = cam.height / zoom;
    const M = 64; // margin: the boss is tall, so reveal the bar as it edges in
    const onScreen =
      wx >= cam.scrollX - M &&
      wx <= cam.scrollX + vw + M &&
      wy >= cam.scrollY - M &&
      wy <= cam.scrollY + vh + M;
    setBossVisible(onScreen);
  }

  private snapCameraToPlayer(): void {
    const eid = this.world.player.eid;
    const s = tileToScreen(Position.x[eid], Position.y[eid]);
    const lift = terrainLiftAt(Position.x[eid], Position.y[eid]);
    const cam = this.cameras.main;
    this.camX = this.worldContainer.x + s.x - cam.width / 2;
    this.camY = this.worldContainer.y + s.y - lift - 24 - cam.height / 2;
    cam.setScroll(Math.round(this.camX), Math.round(this.camY));
  }

  /** Stereo pan for a sound cue from its camera-relative screen x. */
  private panFor(cue: SoundCue): number {
    if (cue.x < 0) return 0;
    const s = tileToScreen(cue.x, cue.y);
    const worldX = this.worldContainer.x + s.x;
    const center = this.cameras.main.midPoint.x;
    return Phaser.Math.Clamp((worldX - center) / (RENDER.WIDTH / 2), -1, 1);
  }

  private updateMusicContext(): void {
    const world = this.world;
    const px = Position.x[world.player.eid];
    const py = Position.y[world.player.eid];
    let combat = false;
    for (const eid of enemyQuery(world.ecs)) {
      const st = EnemyC.state[eid];
      if (st !== EnemyState.CHASE && st !== EnemyState.ATTACK) continue;
      const dx = Position.x[eid] - px;
      const dy = Position.y[eid] - py;
      if (dx * dx + dy * dy <= 144) {
        combat = true;
        break;
      }
    }
    const ctx: MusicContext = {
      mapId: world.mapId,
      combat,
      boss: world.bossEid !== -1,
      victory: world.victory,
    };
    this.lastMusicCtx = ctx;
    getAudio().setMusicContext(ctx);
  }

  /** Building-placement ghost (green/red via canPlaceBuilding). */
  private updateGhost(): void {
    const defId = getPlacementMode();
    if (defId === null || this.world.mapId !== MapId.BASE) {
      this.ghost?.setVisible(false);
      return;
    }
    const def = BUILDING_TABLE[defId as BuildingDefIdValue];
    const key = `vx-bld-${defId}`;
    if (!def || !this.textures.exists(key)) {
      this.ghost?.setVisible(false);
      return;
    }
    const t = this.pointerTile();
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    if (!this.ghost) {
      this.ghost = this.add.image(0, 0, key);
      this.worldContainer.add(this.ghost);
    }
    if (this.ghost.texture.key !== key) this.ghost.setTexture(key);
    this.ghost.setOrigin(0.5, staticOriginY(key, 0.8));
    const s = tileToScreen(tx + def.footprint.w / 2, ty + def.footprint.h / 2);
    const lift = terrainLiftAt(tx + def.footprint.w / 2, ty + def.footprint.h / 2);
    this.ghost.setPosition(s.x, s.y - lift);
    this.ghost.setDepth(s.y + 1);
    this.ghost.setAlpha(0.6);
    this.ghost.setVisible(true);
    const ok = canPlaceBuilding(this.world, defId as BuildingDefIdValue, tx, ty);
    this.ghost.setTint(ok ? 0x66ff66 : 0xff6666);
  }
}
