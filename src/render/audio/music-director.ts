/**
 * Generative music director: lookahead scheduler (8th-note grid, ~0.12 s ahead,
 * pumped by frame()) playing per-map themes from patterns.ts. Layers (bass / pad /
 * lead / perc / kick) sit on their own GainNodes so combat & boss states crossfade
 * (~1.5 s) without touching the note generators. Victory plays a bright major
 * sting, then settles into the base theme. Seeded RNG keeps patterns stable
 * within a session.
 */

import { centsToRatio, midiToFreq, mulberry32, scaleNote, triad, walkDegree } from './music-math';
import { BOSS_THEME_BY_MAP, THEMES, THEME_BY_MAP, type ThemeConfig } from './patterns';
import type { MusicContext } from './index';

const LOOKAHEAD_S = 0.12;
const STEPS_PER_BAR = 8; // 8th notes in 4/4
const XFADE_S = 1.5;

export class MusicDirector {
  private readonly ctx: AudioContext;
  /** Music bus from the engine (volume-controlled). Sting voices go here directly. */
  private readonly bus: GainNode;
  /** Theme bus — ducked during theme switches; layers hang off it. */
  private readonly out: GainNode;
  private readonly bassGain: GainNode;
  private readonly padGain: GainNode;
  private readonly leadGain: GainNode;
  private readonly percGain: GainNode;
  private readonly kickGain: GainNode;
  private readonly noiseBuf: AudioBuffer;
  private readonly rng = mulberry32(0xfa11_5eed);

  private theme: ThemeConfig = THEMES['base'];
  private targetKey = 'base';
  private pendingKey: string | null = null;
  private combat = false;
  private boss = false;
  private victoryDone = false;
  private stingUntil = 0;
  private lastMapId = -1; // to tell a boss KILL (same map) from FLEEING the map

  private nextStepTime = -1;
  private step = 0;
  private bar = 0;
  private leadDegree = 7;

  constructor(ctx: AudioContext, musicBus: GainNode) {
    this.ctx = ctx;
    this.bus = musicBus;
    this.out = ctx.createGain();
    this.out.connect(musicBus);
    const layer = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(this.out);
      return g;
    };
    this.bassGain = layer(0.6);
    this.padGain = layer(0.5);
    this.leadGain = layer(0.75);
    this.percGain = layer(0.5);
    this.kickGain = layer(0); // combat-only layer
    const len = Math.floor(ctx.sampleRate * 0.5);
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Cheap & idempotent: diffs target, swaps theme at the bar, crossfades mix. */
  setContext(mc: MusicContext): void {
    if (mc.victory && !this.victoryDone) {
      this.victoryDone = true;
      this.playVictorySting();
    }
    // A live boss swaps the map theme for its own dramatic boss theme.
    const key = (mc.boss ? BOSS_THEME_BY_MAP[mc.mapId] : THEME_BY_MAP[mc.mapId]) ?? 'base';
    if (key !== this.targetKey) {
      this.targetKey = key;
      this.pendingKey = key;
      this.ramp(this.out.gain, 0.12, 0.5); // duck until the bar-boundary swap
    }
    // Boss edges (read BEFORE updating state): a sting when the fight begins, a
    // brief flourish on a KILL — but not when you flee (that moves mapId).
    const bossRose = mc.boss && !this.boss;
    const bossFell = !mc.boss && this.boss;
    const sameMap = mc.mapId === this.lastMapId;
    this.lastMapId = mc.mapId;
    if (mc.combat !== this.combat || mc.boss !== this.boss) {
      this.combat = mc.combat;
      this.boss = mc.boss;
      this.applyMix();
    }
    if (bossRose) this.playBossIntro();
    else if (bossFell && sameMap) this.playBossDefeat();
  }

  /** Crossfade every layer gain from the current combat/boss state. */
  private applyMix(): void {
    const c = this.combat;
    const b = this.boss;
    this.ramp(this.kickGain.gain, c || b ? 1 : 0, XFADE_S);
    this.ramp(this.bassGain.gain, c || b ? 0.9 : 0.6, XFADE_S);
    // Boss keeps its battle melody up front; ambient combat ducks the lead.
    this.ramp(this.leadGain.gain, b ? 0.72 : c ? 0.1 : 0.75, XFADE_S);
    this.ramp(this.percGain.gain, b ? 0.85 : c ? 0.62 : 0.5, XFADE_S);
    this.ramp(this.padGain.gain, b ? 0.34 : 0.5, XFADE_S);
  }

  /** Pump the lookahead scheduler. Call every render frame. */
  frame(): void {
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (this.nextStepTime < 0 || this.nextStepTime < now - 0.3) {
      this.nextStepTime = now + 0.05; // first frame / tab-hidden gap: re-anchor
    }
    while (this.nextStepTime < now + LOOKAHEAD_S) {
      this.scheduleStep(this.nextStepTime);
      this.nextStepTime += this.stepDur();
      this.advance();
    }
  }

  // ── scheduling ─────────────────────────────────────────────────────────────

  private stepDur(): number {
    return 60 / this.theme.bpm / 2; // boss intensity now lives in the boss theme itself
  }

  private advance(): void {
    this.step++;
    if (this.step < STEPS_PER_BAR) return;
    this.step = 0;
    this.bar++;
    if (this.pendingKey !== null) {
      this.theme = THEMES[this.pendingKey] ?? THEMES['base'];
      this.pendingKey = null;
      this.bar = 0;
      this.leadDegree = 7;
      this.ramp(this.out.gain, 1, 0.8);
    }
  }

  private scheduleStep(t: number): void {
    if (t < this.stingUntil) return; // band holds for a sting
    const root = this.theme.root;
    const prog = this.theme.progression;
    const chordDeg = prog[this.bar % prog.length]; // 8-bar forms loop less obviously
    const stepDur = this.stepDur();
    const barDur = stepDur * STEPS_PER_BAR;
    this.scheduleBass(t, root, chordDeg, stepDur, barDur);
    if (this.step === 0) this.schedulePad(t, root, chordDeg, barDur);
    this.scheduleLead(t, root, chordDeg, stepDur);
    this.schedulePerc(t);
  }

  private scheduleBass(t: number, root: number, chordDeg: number, stepDur: number, barDur: number): void {
    const midi = scaleNote(root - 12, this.theme.mode, chordDeg);
    switch (this.theme.bassStyle) {
      case 'sustain': // drone
        if (this.step === 0) this.bassNote(t, midi, barDur * 0.98);
        break;
      case 'half':
        if (this.step === 0 || this.step === 4) this.bassNote(t, midi, stepDur * 3.6);
        break;
      case 'quarter':
        if (this.step % 2 === 0) this.bassNote(t, this.step === 6 ? midi + 7 : midi, stepDur * 1.7);
        break;
      case 'ostinato':
        this.bassNote(t, this.step % 4 === 2 ? midi + 7 : midi, stepDur * 0.9);
        break;
    }
  }

  private bassNote(t: number, midi: number, dur: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = midiToFreq(midi);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    const g = this.envGain(t, dur, 0.5, 0.015);
    osc.connect(lp).connect(g).connect(this.bassGain);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private schedulePad(t: number, root: number, chordDeg: number, barDur: number): void {
    const notes = triad(root, this.theme.mode, chordDeg);
    for (const midi of notes) {
      for (const cents of [-4, 4]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = midiToFreq(midi) * centsToRatio(cents);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = this.theme.padCutoff;
        const g = this.envGain(t, barDur * 1.05, 0.07, barDur * 0.3);
        osc.connect(lp).connect(g).connect(this.padGain);
        osc.start(t);
        osc.stop(t + barDur * 1.05 + 0.05);
      }
    }
  }

  private scheduleLead(t: number, root: number, chordDeg: number, stepDur: number): void {
    // A/A′ phrasing across the 8-bar form: the back half is a touch busier so a
    // looping theme evolves instead of repeating note-for-note.
    const rest = this.theme.leadRest * (this.bar % 8 >= 4 ? 0.82 : 1);
    if (this.rng() < rest) return;
    // Random walk on the scale; snap to a chord tone on strong beats half the time.
    this.leadDegree = walkDegree(this.leadDegree, this.rng());
    if (this.step % 4 === 0 && this.rng() < 0.5) {
      this.leadDegree = chordDeg + [0, 2, 4][Math.floor(this.rng() * 3)] + this.theme.mode.length;
    }
    const midi = scaleNote(root + 12 * this.theme.leadOctave, this.theme.mode, this.leadDegree);
    const f = midiToFreq(midi);
    const osc = this.ctx.createOscillator();
    let dur: number;
    let peak: number;
    switch (this.theme.leadStyle) {
      case 'flute': {
        osc.type = 'triangle';
        dur = stepDur * 1.8;
        peak = 0.16;
        const lfo = this.ctx.createOscillator();
        lfo.frequency.value = 5.2;
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.value = 9; // cents of vibrato
        lfo.connect(lfoGain).connect(osc.detune);
        lfo.start(t);
        lfo.stop(t + dur + 0.05);
        break;
      }
      case 'bell': {
        osc.type = 'sine';
        dur = 1.5;
        peak = 0.18;
        const partial = this.ctx.createOscillator();
        partial.type = 'sine';
        partial.frequency.value = f * 3;
        const pg = this.envGain(t, dur * 0.5, 0.04, 0.002);
        partial.connect(pg).connect(this.leadGain);
        partial.start(t);
        partial.stop(t + dur * 0.5 + 0.05);
        break;
      }
      case 'pluck':
        osc.type = 'triangle';
        dur = stepDur * 0.9;
        peak = 0.2;
        break;
    }
    osc.frequency.value = f;
    const attack = this.theme.leadStyle === 'flute' ? 0.04 : 0.004;
    const g = this.envGain(t, dur, peak, attack);
    osc.connect(g).connect(this.leadGain);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private schedulePerc(t: number): void {
    // Kick layer (combat/boss crossfade): beats 1 & 3.
    if (this.step === 0 || this.step === 4) this.kick(t);
    switch (this.theme.percStyle) {
      case 'tick': // occasional workshop tick on off-beats
        if (this.step % 2 === 1 && this.rng() < 0.3) this.tick(t);
        break;
      case 'hat':
        this.hat(t, this.step % 4 === 0 ? 0.1 : 0.06);
        break;
      case 'sparse':
        if (this.step === 4 && this.bar % 2 === 1) this.hat(t, 0.04);
        break;
      case 'handdrum': {
        const hit = this.step === 0 || this.step === 3 || this.step === 5 ||
          (this.step === 7 && this.rng() < 0.4);
        if (hit) this.handDrum(t, this.step === 0);
        break;
      }
      case 'toms':
        if (this.step === 0) this.tom(t, 170);
        if (this.step === 6) this.tom(t, 130);
        this.hat(t, 0.04);
        break;
    }
  }

  private hat(t: number, gain: number): void {
    this.noiseHit(t, this.percGain, { dur: 0.04, gain, filter: 'highpass', f: 6500 });
  }

  private tick(t: number): void {
    this.noiseHit(t, this.percGain, { dur: 0.015, gain: 0.07, filter: 'bandpass', f: 2200, q: 4 });
  }

  private handDrum(t: number, accent: boolean): void {
    this.noiseHit(t, this.percGain, {
      dur: 0.09, gain: accent ? 0.22 : 0.13, filter: 'bandpass', f: accent ? 160 : 240, q: 2.5,
    });
  }

  private tom(t: number, f0: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.45, t + 0.16);
    const g = this.envGain(t, 0.18, 0.22, 0.002);
    osc.connect(g).connect(this.percGain);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  private kick(t: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    const g = this.envGain(t, 0.14, 0.5, 0.002);
    osc.connect(g).connect(this.kickGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  private playVictorySting(): void {
    const t = this.ctx.currentTime + 0.03;
    this.stingUntil = t + 2.8;
    // Bright C-major arpeggio + sustained chord, routed straight to the music bus.
    const arp = [523.25, 659.25, 784, 1046.5, 1318.5]; // C5 E5 G5 C6 E6
    arp.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.envGain(t + i * 0.1, 0.5, 0.22, 0.005);
      osc.connect(g).connect(this.bus);
      osc.start(t + i * 0.1);
      osc.stop(t + i * 0.1 + 0.55);
    });
    for (const f of [261.63, 329.63, 392, 523.25]) {
      for (const cents of [-4, 4]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = f * centsToRatio(cents);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1800;
        const g = this.envGain(t + 0.4, 2.2, 0.045, 0.3);
        osc.connect(lp).connect(g).connect(this.bus);
        osc.start(t + 0.4);
        osc.stop(t + 0.4 + 2.3);
      }
    }
    // …then settle into the base theme.
    this.targetKey = 'base';
    this.pendingKey = 'base';
  }

  /** A dread low-brass swell + a downbeat impact as a boss fight begins. */
  private playBossIntro(): void {
    const t = this.ctx.currentTime + 0.02;
    this.stingUntil = t + 0.55; // a held beat of dread before the battle theme drops
    for (const base of [55, 82.5]) { // ~A1 + E2, a menacing fifth
      for (const cents of [-7, 7]) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(base * centsToRatio(cents) * 0.94, t);
        osc.frequency.exponentialRampToValueAtTime(base * centsToRatio(cents), t + 0.5);
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(280, t);
        lp.frequency.linearRampToValueAtTime(950, t + 0.6);
        const g = this.envGain(t, 1.3, 0.16, 0.06);
        osc.connect(lp).connect(g).connect(this.bus);
        osc.start(t);
        osc.stop(t + 1.35);
      }
    }
    const hit = this.ctx.createOscillator(); // sharp downbeat thud
    hit.type = 'sine';
    hit.frequency.setValueAtTime(180, t);
    hit.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    const hg = this.envGain(t, 0.2, 0.5, 0.002);
    hit.connect(hg).connect(this.bus);
    hit.start(t);
    hit.stop(t + 0.24);
  }

  /** A short, bright rising triad of relief when the boss falls. */
  private playBossDefeat(): void {
    const t = this.ctx.currentTime + 0.02;
    this.stingUntil = t + 0.35;
    [392, 523.25, 659.25, 784].forEach((f, i) => { // G4 C5 E5 G5
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.envGain(t + i * 0.08, 0.4, 0.2, 0.004);
      osc.connect(g).connect(this.bus);
      osc.start(t + i * 0.08);
      osc.stop(t + i * 0.08 + 0.45);
    });
  }

  // ── small node helpers ─────────────────────────────────────────────────────

  private envGain(t: number, dur: number, peak: number, attack: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + Math.min(attack, dur * 0.8));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }

  private noiseHit(
    t: number, dest: AudioNode,
    o: { dur: number; gain: number; filter: BiquadFilterType; f: number; q?: number },
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = o.filter;
    filt.frequency.value = o.f;
    filt.Q.value = o.q ?? 1;
    const g = this.envGain(t, o.dur, o.gain, 0.002);
    src.connect(filt).connect(g).connect(dest);
    src.start(t, this.rng() * 0.4);
    src.stop(t + o.dur + 0.03);
  }

  private ramp(param: AudioParam, target: number, seconds: number): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(target, now, seconds / 3);
  }
}
