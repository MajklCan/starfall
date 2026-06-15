/**
 * SFX synthesis: one designed preset per SoundCueKind — pure WebAudio primitives
 * (oscillators with frequency ramps, generated white/pink noise buffers, biquad
 * sweeps, gain-node ADSR envelopes, light FM for growls/blips). Owns per-kind
 * interval throttling, the global concurrent-voice cap, and stereo panning.
 */

import type { SoundCueKind } from '@sim/ids';

const DEFAULT_MIN_INTERVAL_MS = 90;
/** Per-kind retrigger throttle overrides (ms). */
const MIN_INTERVAL_MS: Partial<Record<SoundCueKind, number>> = {
  ui_click: 35, slash: 110, enemy_hit: 55, arrow_hit: 60, slash_hit: 60,
  pickup_gold: 65, harvest_wood: 80, harvest_stone: 80,
  boss_roar: 1200, boss_die: 800, player_die: 500,
  level_up: 400, era_advance: 800, rocket_stage: 500, rocket_launch: 3500,
  potion: 250, travel: 400, respawn: 400, echo_blip: 250, error: 180,
  effect_slow: 220, effect_burn: 260, explosion: 70, boss_summon: 700,
  slash_heavy: 120, slash_thrust: 90, slash_spin: 150,
  bow_plasma: 90, bow_frost: 90, bow_fire: 90, bow_bomb: 110, bow_rail: 90,
  dodge: 180,
};
const MAX_VOICES = 12;

interface ToneOpts {
  type: OscillatorType;
  f0: number;
  /** Exponential frequency ramp target over `dur`. */
  f1?: number;
  dur: number;
  gain: number;
  attack?: number;
  detune?: number;
  at?: number; // offset from voice start
}

interface NoiseOpts {
  dur: number;
  gain: number;
  attack?: number;
  pink?: boolean;
  filter?: BiquadFilterType;
  f0?: number;
  f1?: number;
  q?: number;
  at?: number;
}

interface FmOpts {
  f0: number;
  f1?: number;
  /** Modulator frequency = carrier f0 × ratio. */
  ratio: number;
  /** Modulation depth in Hz. */
  depth: number;
  dur: number;
  gain: number;
  type?: OscillatorType;
  attack?: number;
  at?: number;
}

type Preset = (out: AudioNode, t: number) => number;

export class SfxSynth {
  private readonly ctx: AudioContext;
  private readonly out: AudioNode;
  private readonly whiteBuf: AudioBuffer;
  private readonly pinkBuf: AudioBuffer;
  private readonly lastPlayMs = new Map<SoundCueKind, number>();
  private voiceEnds: number[] = [];
  private readonly presets: Record<SoundCueKind, Preset>;

  constructor(ctx: AudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.out = out;
    this.whiteBuf = this.makeNoise(false);
    this.pinkBuf = this.makeNoise(true);
    this.presets = this.buildPresets();
  }

  /** Play the preset for a cue; throttled per kind, capped globally, panned. */
  play(kind: SoundCueKind, panX: number): void {
    const now = this.ctx.currentTime;
    const nowMs = now * 1000;
    const last = this.lastPlayMs.get(kind) ?? -1e9;
    if (nowMs - last < (MIN_INTERVAL_MS[kind] ?? DEFAULT_MIN_INTERVAL_MS)) return;
    this.voiceEnds = this.voiceEnds.filter((e) => e > now);
    if (this.voiceEnds.length >= MAX_VOICES) return;
    this.lastPlayMs.set(kind, nowMs);

    const pan = this.ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, panX));
    pan.connect(this.out);
    const dur = this.presets[kind](pan, now + 0.002);
    this.voiceEnds.push(now + dur);
  }

  // ── primitives ────────────────────────────────────────────────────────────

  private makeNoise(pink: boolean): AudioBuffer {
    const len = Math.floor(this.ctx.sampleRate * 1.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    if (!pink) {
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    }
    // Paul Kellet pink-noise filter.
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }

  private env(t: number, dur: number, peak: number, attack = 0.004): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(attack, dur * 0.8));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  private tone(out: AudioNode, t0: number, o: ToneOpts): void {
    const t = t0 + (o.at ?? 0);
    const osc = this.ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(Math.max(1, o.f0), t);
    if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = this.env(t, o.dur, o.gain, o.attack);
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + o.dur + 0.03);
  }

  private noise(out: AudioNode, t0: number, o: NoiseOpts): void {
    const t = t0 + (o.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = o.pink ? this.pinkBuf : this.whiteBuf;
    src.loop = true;
    let node: AudioNode = src;
    if (o.filter) {
      const f = this.ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(o.f0 ?? 1000, t);
      if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
      f.Q.value = o.q ?? 1;
      node = node.connect(f);
    }
    const g = this.env(t, o.dur, o.gain, o.attack);
    node.connect(g).connect(out);
    src.start(t, Math.random() * 1.0);
    src.stop(t + o.dur + 0.03);
  }

  private fm(out: AudioNode, t0: number, o: FmOpts): void {
    const t = t0 + (o.at ?? 0);
    const car = this.ctx.createOscillator();
    car.type = o.type ?? 'sine';
    car.frequency.setValueAtTime(Math.max(1, o.f0), t);
    if (o.f1 !== undefined) car.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    const mod = this.ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(Math.max(1, o.f0 * o.ratio), t);
    if (o.f1 !== undefined) {
      mod.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1 * o.ratio), t + o.dur);
    }
    const depth = this.ctx.createGain();
    depth.gain.setValueAtTime(o.depth, t);
    depth.gain.exponentialRampToValueAtTime(Math.max(0.01, o.depth * 0.25), t + o.dur);
    mod.connect(depth).connect(car.frequency);
    const g = this.env(t, o.dur, o.gain, o.attack);
    car.connect(g).connect(out);
    car.start(t); car.stop(t + o.dur + 0.03);
    mod.start(t); mod.stop(t + o.dur + 0.03);
  }

  private chime(
    out: AudioNode, t: number, freqs: number[],
    o: { step: number; dur: number; gain: number; type?: OscillatorType; at?: number },
  ): void {
    freqs.forEach((f, i) => {
      this.tone(out, t, { type: o.type ?? 'sine', f0: f, dur: o.dur, gain: o.gain, at: (o.at ?? 0) + i * o.step });
    });
  }

  // ── presets (one per SoundCueKind; each returns its duration in seconds) ──

  private buildPresets(): Record<SoundCueKind, Preset> {
    return {
      // combat — player
      slash: (out, t) => {
        this.noise(out, t, { dur: 0.08, gain: 0.5, filter: 'bandpass', f0: 2200, f1: 700, q: 1.2 });
        return 0.09;
      },
      slash_hit: (out, t) => {
        this.noise(out, t, { dur: 0.07, gain: 0.5, filter: 'lowpass', f0: 900, f1: 300 });
        this.tone(out, t, { type: 'square', f0: 220, f1: 120, dur: 0.06, gain: 0.22 });
        return 0.08;
      },
      bow_shoot: (out, t) => {
        this.tone(out, t, { type: 'square', f0: 1500, f1: 300, dur: 0.12, gain: 0.28 });
        this.noise(out, t, { dur: 0.03, gain: 0.25, filter: 'highpass', f0: 3000 });
        return 0.13;
      },
      arrow_hit: (out, t) => {
        this.noise(out, t, { dur: 0.05, gain: 0.45, filter: 'bandpass', f0: 1800, f1: 500, q: 1.5 });
        this.tone(out, t, { type: 'triangle', f0: 260, f1: 140, dur: 0.06, gain: 0.28 });
        return 0.07;
      },
      enemy_hit: (out, t) => {
        this.noise(out, t, { dur: 0.06, gain: 0.5, filter: 'bandpass', f0: 1000, f1: 400, q: 1 });
        this.tone(out, t, { type: 'triangle', f0: 320, f1: 160, dur: 0.05, gain: 0.28 });
        return 0.07;
      },
      enemy_die: (out, t) => {
        this.tone(out, t, { type: 'sawtooth', f0: 200, f1: 60, dur: 0.28, gain: 0.38 });
        this.noise(out, t, { dur: 0.2, gain: 0.4, filter: 'lowpass', f0: 700, f1: 150 });
        return 0.3;
      },
      player_hurt: (out, t) => {
        this.tone(out, t, { type: 'square', f0: 380, f1: 170, dur: 0.12, gain: 0.32 });
        this.noise(out, t, { dur: 0.08, gain: 0.3, filter: 'bandpass', f0: 800, q: 1 });
        return 0.13;
      },
      player_die: (out, t) => {
        this.tone(out, t, { type: 'sawtooth', f0: 320, f1: 45, dur: 0.7, gain: 0.38 });
        this.tone(out, t, { type: 'sine', f0: 160, f1: 40, dur: 0.7, gain: 0.4 });
        this.noise(out, t, { dur: 0.5, gain: 0.3, filter: 'lowpass', f0: 500, f1: 100 });
        return 0.75;
      },
      // bosses
      boss_roar: (out, t) => {
        this.fm(out, t, { f0: 55, f1: 38, ratio: 2.7, depth: 120, dur: 0.9, gain: 0.55, attack: 0.05 });
        this.tone(out, t, { type: 'sine', f0: 36, f1: 28, dur: 0.9, gain: 0.5, attack: 0.05 });
        this.noise(out, t, { dur: 0.6, gain: 0.18, filter: 'lowpass', f0: 350, attack: 0.08 });
        return 0.95;
      },
      boss_die: (out, t) => {
        this.fm(out, t, { f0: 90, f1: 28, ratio: 1.5, depth: 160, dur: 1.1, gain: 0.5, attack: 0.02 });
        this.noise(out, t, { dur: 1.0, gain: 0.45, filter: 'lowpass', f0: 1200, f1: 90 });
        this.tone(out, t, { type: 'sine', f0: 60, f1: 24, dur: 1.2, gain: 0.5 });
        return 1.3;
      },
      // loot & progression
      pickup_gold: (out, t) => {
        this.chime(out, t, [1318.5, 1975.5], { step: 0.06, dur: 0.12, gain: 0.24 }); // E6 → B6
        return 0.2;
      },
      pickup_item: (out, t) => {
        this.chime(out, t, [1046.5, 1318.5, 1568], { step: 0.05, dur: 0.15, gain: 0.2, type: 'triangle' });
        return 0.28;
      },
      potion: (out, t) => {
        this.tone(out, t, { type: 'sine', f0: 320, f1: 140, dur: 0.08, gain: 0.3 });
        this.tone(out, t, { type: 'sine', f0: 260, f1: 110, dur: 0.09, gain: 0.3, at: 0.11 });
        this.noise(out, t, { dur: 0.05, gain: 0.1, filter: 'lowpass', f0: 600, at: 0.05 });
        return 0.25;
      },
      level_up: (out, t) => {
        this.chime(out, t, [523.25, 659.25, 784, 1046.5], { step: 0.09, dur: 0.35, gain: 0.26, type: 'triangle' });
        this.tone(out, t, { type: 'sine', f0: 1568, dur: 0.5, gain: 0.14, at: 0.36 });
        return 0.9;
      },
      // harvesting
      harvest_wood: (out, t) => {
        this.noise(out, t, { dur: 0.06, gain: 0.5, filter: 'lowpass', f0: 500, f1: 200 });
        this.tone(out, t, { type: 'triangle', f0: 170, f1: 90, dur: 0.05, gain: 0.32 });
        return 0.08;
      },
      harvest_stone: (out, t) => {
        this.noise(out, t, { dur: 0.05, gain: 0.5, filter: 'bandpass', f0: 1400, q: 2 });
        this.tone(out, t, { type: 'square', f0: 900, f1: 500, dur: 0.025, gain: 0.1 });
        return 0.06;
      },
      node_break: (out, t) => {
        this.noise(out, t, { dur: 0.25, gain: 0.55, filter: 'lowpass', f0: 1000, f1: 200 });
        this.tone(out, t, { type: 'square', f0: 180, f1: 70, dur: 0.2, gain: 0.28 });
        this.noise(out, t, { dur: 0.03, gain: 0.25, filter: 'bandpass', f0: 2500, q: 2, at: 0.08 });
        return 0.28;
      },
      chest_open: (out, t) => {
        this.tone(out, t, { type: 'sawtooth', f0: 90, f1: 260, dur: 0.18, gain: 0.16 });
        this.chime(out, t, [1318.5, 1975.5], { step: 0.06, dur: 0.2, gain: 0.2, at: 0.18 });
        return 0.5;
      },
      // base building & meta
      build_place: (out, t) => {
        this.noise(out, t, { dur: 0.08, gain: 0.5, filter: 'lowpass', f0: 400 });
        this.noise(out, t, { dur: 0.08, gain: 0.4, filter: 'lowpass', f0: 350, at: 0.12 });
        this.tone(out, t, { type: 'sine', f0: 440, dur: 0.18, gain: 0.16, at: 0.2 });
        return 0.42;
      },
      era_advance: (out, t) => {
        this.chime(out, t, [523.25, 659.25, 784, 1046.5], { step: 0.12, dur: 0.4, gain: 0.28, type: 'triangle' });
        this.tone(out, t, { type: 'sawtooth', f0: 261.6, dur: 0.95, gain: 0.1, attack: 0.2 });
        this.tone(out, t, { type: 'sawtooth', f0: 392, dur: 0.95, gain: 0.08, attack: 0.2, detune: 6 });
        return 1.0;
      },
      travel: (out, t) => {
        this.noise(out, t, { dur: 0.35, gain: 0.28, filter: 'bandpass', f0: 600, f1: 2400, q: 2, attack: 0.04 });
        this.tone(out, t, { type: 'sine', f0: 300, f1: 1200, dur: 0.35, gain: 0.2, attack: 0.04 });
        return 0.4;
      },
      respawn: (out, t) => {
        this.tone(out, t, { type: 'sine', f0: 200, f1: 800, dur: 0.45, gain: 0.24, attack: 0.05 });
        this.noise(out, t, { dur: 0.3, gain: 0.1, filter: 'highpass', f0: 2500, attack: 0.06 });
        return 0.5;
      },
      // shop & inventory
      buy: (out, t) => {
        this.tone(out, t, { type: 'square', f0: 1200, dur: 0.03, gain: 0.18 });
        this.tone(out, t, { type: 'square', f0: 1600, dur: 0.03, gain: 0.18, at: 0.05 });
        this.tone(out, t, { type: 'sine', f0: 1975.5, dur: 0.12, gain: 0.2, at: 0.1 });
        return 0.25;
      },
      sell: (out, t) => {
        this.chime(out, t, [1568, 1046.5], { step: 0.07, dur: 0.12, gain: 0.22 });
        return 0.25;
      },
      equip: (out, t) => {
        this.noise(out, t, { dur: 0.04, gain: 0.32, filter: 'bandpass', f0: 3500, q: 3 });
        this.tone(out, t, { type: 'triangle', f0: 700, f1: 500, dur: 0.06, gain: 0.2 });
        return 0.08;
      },
      error: (out, t) => {
        this.tone(out, t, { type: 'square', f0: 110, dur: 0.09, gain: 0.22 });
        this.tone(out, t, { type: 'square', f0: 92, dur: 0.12, gain: 0.22, at: 0.11 });
        return 0.25;
      },
      // rocket
      rocket_stage: (out, t) => {
        this.noise(out, t, { dur: 0.12, gain: 0.55, filter: 'lowpass', f0: 350 });
        this.tone(out, t, { type: 'square', f0: 150, f1: 90, dur: 0.1, gain: 0.28 });
        this.noise(out, t, { dur: 0.6, gain: 0.22, filter: 'highpass', f0: 3000, f1: 1200, attack: 0.05, at: 0.12 });
        return 0.8;
      },
      rocket_launch: (out, t) => {
        this.noise(out, t, { dur: 4.0, gain: 0.6, pink: true, filter: 'lowpass', f0: 400, f1: 1600, attack: 2.8 });
        this.tone(out, t, { type: 'sine', f0: 45, f1: 30, dur: 4.0, gain: 0.5, attack: 2.0 });
        this.tone(out, t, { type: 'sine', f0: 52, f1: 36, dur: 4.0, gain: 0.3, attack: 2.0 });
        return 4.0;
      },
      // UI & ECHO
      ui_click: (out, t) => {
        this.noise(out, t, { dur: 0.012, gain: 0.3, filter: 'bandpass', f0: 2500, q: 1.5, attack: 0.001 });
        return 0.03;
      },
      ui_open: (out, t) => {
        this.tone(out, t, { type: 'sine', f0: 600, f1: 950, dur: 0.06, gain: 0.18 });
        return 0.07;
      },
      ui_close: (out, t) => {
        this.tone(out, t, { type: 'sine', f0: 950, f1: 600, dur: 0.06, gain: 0.18 });
        return 0.07;
      },
      echo_blip: (out, t) => {
        this.fm(out, t, { f0: 880, ratio: 1.5, depth: 220, dur: 0.05, gain: 0.18 });
        this.fm(out, t, { f0: 1175, ratio: 1.5, depth: 220, dur: 0.06, gain: 0.18, at: 0.08 });
        return 0.18;
      },
      // status effects & advanced-weapon mechanics
      effect_slow: (out, t) => {
        // Glassy descending shiver — a breath of frost settling on you.
        this.tone(out, t, { type: 'sine', f0: 1500, f1: 520, dur: 0.22, gain: 0.16, attack: 0.005 });
        this.tone(out, t, { type: 'triangle', f0: 990, f1: 360, dur: 0.2, gain: 0.1, at: 0.02 });
        this.noise(out, t, { dur: 0.16, gain: 0.1, filter: 'highpass', f0: 4200, attack: 0.03 });
        return 0.24;
      },
      effect_burn: (out, t) => {
        // Low crackle + ember hiss.
        this.noise(out, t, { dur: 0.22, gain: 0.22, filter: 'bandpass', f0: 1600, f1: 600, q: 0.8 });
        this.tone(out, t, { type: 'sawtooth', f0: 130, f1: 70, dur: 0.18, gain: 0.14 });
        return 0.24;
      },
      explosion: (out, t) => {
        // Concussive thump + debris noise sweep.
        this.tone(out, t, { type: 'sine', f0: 120, f1: 38, dur: 0.4, gain: 0.45, attack: 0.004 });
        this.noise(out, t, { dur: 0.36, gain: 0.45, pink: true, filter: 'lowpass', f0: 1400, f1: 180 });
        this.noise(out, t, { dur: 0.06, gain: 0.3, filter: 'highpass', f0: 2600 });
        return 0.42;
      },
      boss_summon: (out, t) => {
        // Dark rising swell + a beckoning chime — something arrives.
        this.fm(out, t, { f0: 70, f1: 150, ratio: 2.2, depth: 90, dur: 0.5, gain: 0.4, attack: 0.06 });
        this.tone(out, t, { type: 'sine', f0: 200, f1: 520, dur: 0.5, gain: 0.16, attack: 0.1 });
        this.chime(out, t, [392, 523.25], { step: 0.08, dur: 0.22, gain: 0.16, type: 'triangle', at: 0.24 });
        return 0.55;
      },
      // advanced-weapon attack sounds — melee swings
      slash_heavy: (out, t) => {
        // Deep, slow WHOOMP for cleaves/mauls.
        this.noise(out, t, { dur: 0.16, gain: 0.55, filter: 'lowpass', f0: 1400, f1: 280, q: 0.7 });
        this.tone(out, t, { type: 'square', f0: 160, f1: 70, dur: 0.1, gain: 0.22 });
        return 0.17;
      },
      slash_thrust: (out, t) => {
        // Sharp, fast whip-stab.
        this.noise(out, t, { dur: 0.06, gain: 0.5, filter: 'bandpass', f0: 3200, f1: 1400, q: 2.2 });
        this.tone(out, t, { type: 'triangle', f0: 900, f1: 300, dur: 0.05, gain: 0.16 });
        return 0.08;
      },
      slash_spin: (out, t) => {
        // Whirling double sweep.
        this.noise(out, t, { dur: 0.18, gain: 0.45, filter: 'bandpass', f0: 1800, f1: 900, q: 1.0 });
        this.noise(out, t, { dur: 0.16, gain: 0.3, filter: 'bandpass', f0: 2600, f1: 1200, q: 1.4, at: 0.05 });
        return 0.21;
      },
      // advanced-weapon attack sounds — bow shots
      bow_plasma: (out, t) => {
        // Energy "pew" — descending saw + square overtone.
        this.tone(out, t, { type: 'sawtooth', f0: 1800, f1: 240, dur: 0.12, gain: 0.26 });
        this.tone(out, t, { type: 'square', f0: 2600, f1: 600, dur: 0.08, gain: 0.12 });
        this.noise(out, t, { dur: 0.04, gain: 0.2, filter: 'highpass', f0: 4000 });
        return 0.14;
      },
      bow_frost: (out, t) => {
        // Crystalline icy thwip.
        this.tone(out, t, { type: 'triangle', f0: 2400, f1: 1400, dur: 0.1, gain: 0.2 });
        this.tone(out, t, { type: 'sine', f0: 3200, dur: 0.08, gain: 0.12, at: 0.02 });
        this.noise(out, t, { dur: 0.05, gain: 0.18, filter: 'highpass', f0: 5000 });
        return 0.12;
      },
      bow_fire: (out, t) => {
        // Whooshing fwoosh of contained flame.
        this.noise(out, t, { dur: 0.15, gain: 0.4, filter: 'lowpass', f0: 1200, f1: 500, attack: 0.01 });
        this.tone(out, t, { type: 'sawtooth', f0: 300, f1: 120, dur: 0.12, gain: 0.16 });
        return 0.16;
      },
      bow_bomb: (out, t) => {
        // Hollow mortar "thunk" launch.
        this.tone(out, t, { type: 'sine', f0: 220, f1: 90, dur: 0.12, gain: 0.3 });
        this.noise(out, t, { dur: 0.06, gain: 0.3, filter: 'lowpass', f0: 600 });
        return 0.14;
      },
      bow_rail: (out, t) => {
        // Sharp electric rail-crack.
        this.tone(out, t, { type: 'square', f0: 2200, f1: 500, dur: 0.07, gain: 0.22 });
        this.noise(out, t, { dur: 0.05, gain: 0.3, filter: 'highpass', f0: 3500, f1: 1500 });
        return 0.1;
      },
      // enemy behavior tells (dodge / flank / interrupt cues)
      enemy_lunge: (out, t) => {
        // Rising growl-whoosh — a beast is about to pounce.
        this.tone(out, t, { type: 'sawtooth', f0: 90, f1: 260, dur: 0.18, gain: 0.28, attack: 0.02 });
        this.noise(out, t, { dur: 0.14, gain: 0.22, filter: 'bandpass', f0: 700, f1: 1600, q: 0.8 });
        return 0.2;
      },
      spear_thrust: (out, t) => {
        // Braced shout + a metallic ready-scrape before a charge.
        this.tone(out, t, { type: 'square', f0: 180, f1: 120, dur: 0.12, gain: 0.22 });
        this.noise(out, t, { dur: 0.1, gain: 0.26, filter: 'bandpass', f0: 2400, f1: 1000, q: 2.0 });
        return 0.14;
      },
      shield_block: (out, t) => {
        // Bright metallic clang — your hit was deflected.
        this.tone(out, t, { type: 'square', f0: 1600, f1: 900, dur: 0.06, gain: 0.24 });
        this.tone(out, t, { type: 'triangle', f0: 3200, f1: 2200, dur: 0.05, gain: 0.14, at: 0.005 });
        this.noise(out, t, { dur: 0.04, gain: 0.22, filter: 'highpass', f0: 4500 });
        return 0.1;
      },
      cast_channel: (out, t) => {
        // Warm rising hum — a heal is gathering (interrupt it).
        this.tone(out, t, { type: 'sine', f0: 330, f1: 520, dur: 0.45, gain: 0.18, attack: 0.12 });
        this.chime(out, t, [392, 587.33], { step: 0.1, dur: 0.3, gain: 0.12, type: 'triangle', at: 0.05 });
        return 0.5;
      },
      cast_interrupt: (out, t) => {
        // Glassy shatter — the channel broke.
        this.noise(out, t, { dur: 0.12, gain: 0.32, filter: 'highpass', f0: 3000, f1: 800 });
        this.tone(out, t, { type: 'triangle', f0: 1400, f1: 200, dur: 0.1, gain: 0.16 });
        return 0.14;
      },
      enemy_burrow: (out, t) => {
        // Gritty sand-dive rumble.
        this.noise(out, t, { dur: 0.22, gain: 0.4, pink: true, filter: 'lowpass', f0: 900, f1: 200 });
        this.tone(out, t, { type: 'sine', f0: 90, f1: 50, dur: 0.18, gain: 0.22 });
        return 0.24;
      },
      curse_apply: (out, t) => {
        // Sickly descending FM moan — your strength wanes.
        this.fm(out, t, { f0: 320, f1: 160, ratio: 1.5, depth: 60, dur: 0.4, gain: 0.22, attack: 0.03 });
        return 0.42;
      },
      // player dash — a quick airy rising whoosh of a darting sidestep
      dodge: (out, t) => {
        this.noise(out, t, { dur: 0.14, gain: 0.34, filter: 'bandpass', f0: 900, f1: 2600, q: 0.9, attack: 0.01 });
        this.tone(out, t, { type: 'sine', f0: 480, f1: 1100, dur: 0.1, gain: 0.12, attack: 0.01 });
        return 0.16;
      },
    };
  }
}
