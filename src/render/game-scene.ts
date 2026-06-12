/**
 * GameScene: drives the fixed-tick sim with an accumulator, bakes all voxel
 * textures at boot, syncs sprites to sim entities with 60 fps interpolation,
 * renders terrain/decor/FX, forwards sound cues to audio + events to the UI.
 *
 * ⚠ BOOT STUB — owned by the `render-scene` agent (phase 2). Replace
 * wholesale. This stub only steps the sim and draws nothing, so the project
 * boots end-to-end before the real renderer lands.
 * Contract: docs/CONTRACTS.md §render.
 */

import Phaser from 'phaser';
import { SIM } from '../config';
import { createSimWorld, step } from '@sim/world';
import type { SimWorld } from '@sim/types';
import { emitSimEvents, setWorld } from '../state';
import { getAudio } from './audio';
import { installWindowApi } from '@debug/window-api';

export class GameScene extends Phaser.Scene {
  world!: SimWorld;
  private accumulatorMs = 0;

  constructor() {
    super('game');
  }

  create(): void {
    this.world = createSimWorld(0xfa11);
    this.world.paused = false;
    setWorld(this.world);
    installWindowApi(this.world);
  }

  override update(_time: number, deltaMs: number): void {
    this.accumulatorMs += Math.min(deltaMs, 250);
    while (this.accumulatorMs >= SIM.TICK_MS) {
      step(this.world);
      this.accumulatorMs -= SIM.TICK_MS;
    }
    // Drain sim outputs.
    const events = this.world.events.splice(0);
    emitSimEvents(events);
    const cues = this.world.soundCues.splice(0);
    const audio = getAudio();
    for (const cue of cues) audio.playCue(cue);
    audio.frame(deltaMs);
  }
}
