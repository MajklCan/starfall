/**
 * Procedural WebAudio engine: synthesized SFX presets + generative per-map
 * music director. NO audio assets, NO network, NO API keys — pure synthesis.
 *
 * ⚠ STUB — owned by the `audio` agent (phase 1). Replace wholesale (split into
 * synth.ts / music-director.ts / sfx-presets.ts as needed; keep this index API).
 * Contract: docs/CONTRACTS.md §audio. GameScene already calls getAudio().
 */

import type { MapIdValue } from '@sim/ids';
import type { SoundCue } from '@sim/types';

export type AudioChannel = 'master' | 'music' | 'sfx';

export interface MusicContext {
  mapId: MapIdValue;
  /** Any enemy currently aggro'd on the player. */
  combat: boolean;
  /** A boss is alive on the map. */
  boss: boolean;
  victory?: boolean;
}

export interface AudioApi {
  /** Call once after the first user gesture (AudioContext autoplay unlock). */
  unlock(): void;
  /** Play a synthesized SFX for a sim sound cue. panX in [-1, 1]. */
  playCue(cue: SoundCue, panX?: number): void;
  /** Music director target state; crossfades internally. */
  setMusicContext(ctx: MusicContext): void;
  /** Pump the generative scheduler. Call every render frame. */
  frame(dtMs: number): void;
  setVolume(channel: AudioChannel, v: number): void;
  getVolume(channel: AudioChannel): number;
}

class NoopAudio implements AudioApi {
  unlock(): void {}
  playCue(): void {}
  setMusicContext(): void {}
  frame(): void {}
  setVolume(): void {}
  getVolume(): number {
    return 1;
  }
}

let instance: AudioApi | null = null;

export function getAudio(): AudioApi {
  if (!instance) instance = new NoopAudio();
  return instance;
}
