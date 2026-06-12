/**
 * Procedural WebAudio engine: synthesized SFX presets + generative per-map
 * music director. NO audio assets, NO network, NO API keys — pure synthesis.
 *
 * Facade + singleton. Graph: [sfx, music] → master → limiter → destination.
 * Volumes persist to localStorage ('starfall.audio') and are settable before
 * unlock(); every play path no-ops safely until the first user gesture.
 */

import type { MapIdValue } from '@sim/ids';
import type { SoundCue } from '@sim/types';
import { MusicDirector } from './music-director';
import { SfxSynth } from './synth';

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

const STORAGE_KEY = 'starfall.audio';
const DEFAULT_VOLUMES: Record<AudioChannel, number> = { master: 0.8, music: 0.7, sfx: 0.9 };

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function loadVolumes(): Record<AudioChannel, number> {
  const vols = { ...DEFAULT_VOLUMES };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Record<AudioChannel, unknown>>;
      for (const ch of ['master', 'music', 'sfx'] as const) {
        const v = parsed[ch];
        if (typeof v === 'number' && Number.isFinite(v)) vols[ch] = clamp01(v);
      }
    }
  } catch {
    /* private mode / corrupt JSON — keep defaults */
  }
  return vols;
}

function saveVolumes(vols: Record<AudioChannel, number>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vols));
  } catch {
    /* best-effort persistence */
  }
}

class AudioEngine implements AudioApi {
  private ctx: AudioContext | null = null;
  private gains: Partial<Record<AudioChannel, GainNode>> = {};
  private readonly volumes = loadVolumes();
  private synth: SfxSynth | null = null;
  private director: MusicDirector | null = null;
  /** setMusicContext is valid before unlock — remember the latest target. */
  private pendingMusic: MusicContext | null = null;

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
    } catch {
      return; // no WebAudio (tests / ancient browser) — engine stays silent
    }
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor(); // safety limiter on destination
    limiter.threshold.value = -10;
    limiter.knee.value = 24;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;
    limiter.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.volumes.master;
    master.connect(limiter);
    const music = ctx.createGain();
    music.gain.value = this.volumes.music;
    music.connect(master);
    const sfx = ctx.createGain();
    sfx.gain.value = this.volumes.sfx;
    sfx.connect(master);
    this.gains = { master, music, sfx };

    this.synth = new SfxSynth(ctx, sfx);
    this.director = new MusicDirector(ctx, music);
    if (this.pendingMusic) {
      this.director.setContext(this.pendingMusic);
      this.pendingMusic = null;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  }

  playCue(cue: SoundCue, panX = 0): void {
    if (!this.synth || !this.ctx || this.ctx.state !== 'running') return;
    this.synth.play(cue.kind, cue.x < 0 ? 0 : panX); // x = -1 → UI/global, centered
  }

  setMusicContext(ctx: MusicContext): void {
    if (this.director) this.director.setContext(ctx);
    else this.pendingMusic = ctx;
  }

  frame(_dtMs: number): void {
    this.director?.frame();
  }

  setVolume(channel: AudioChannel, v: number): void {
    const c = clamp01(v);
    this.volumes[channel] = c;
    saveVolumes(this.volumes);
    const g = this.gains[channel];
    if (g && this.ctx) g.gain.setTargetAtTime(c, this.ctx.currentTime, 0.03);
  }

  getVolume(channel: AudioChannel): number {
    return this.volumes[channel];
  }
}

let instance: AudioApi | null = null;

export function getAudio(): AudioApi {
  if (!instance) instance = new AudioEngine();
  return instance;
}
