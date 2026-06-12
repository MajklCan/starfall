/**
 * Pure music math helpers for the generative music director. NO WebAudio imports —
 * this file stays unit-testable in node (see music-math.test.ts).
 */

/**
 * Tiny seeded RNG (Mulberry32). Render-layer only — used so generative musical
 * patterns are stable within a session without touching the sim RNG.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** MIDI note number → frequency in Hz (A4 = 69 = 440 Hz, equal temperament). */
export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Detune in cents → frequency ratio. */
export function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

/**
 * Resolve a scale degree (any integer, octave-wrapping, negatives allowed) against
 * a root MIDI note and a mode given as semitone intervals from the root.
 */
export function scaleNote(rootMidi: number, mode: readonly number[], degree: number): number {
  const n = mode.length;
  const octave = Math.floor(degree / n);
  const idx = ((degree % n) + n) % n;
  return rootMidi + octave * 12 + mode[idx];
}

/** Diatonic triad on a scale degree: root + two stacked scale thirds. */
export function triad(
  rootMidi: number,
  mode: readonly number[],
  degree: number,
): [number, number, number] {
  return [
    scaleNote(rootMidi, mode, degree),
    scaleNote(rootMidi, mode, degree + 2),
    scaleNote(rootMidi, mode, degree + 4),
  ];
}

/** Clamp helper used by the random-walk lead. */
export function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * One weighted random-walk step for the lead melody: mostly small moves,
 * occasional leaps, clamped to a playable degree window.
 */
export function walkDegree(current: number, rnd: number, lo = 0, hi = 13): number {
  // rnd in [0,1) → step in {-3,-2,-1,0,+1,+2,+3} with small steps favored.
  const steps = [-3, -2, -1, -1, 0, 1, 1, 2, 3] as const;
  const step = steps[Math.min(steps.length - 1, Math.floor(rnd * steps.length))];
  return clampInt(current + step, lo, hi);
}
