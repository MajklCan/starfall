/** Tests for the pure music helpers (no WebAudio imports — node-safe). */

import { describe, expect, it } from 'vitest';
import { centsToRatio, clampInt, midiToFreq, mulberry32, scaleNote, triad, walkDegree } from './music-math';

const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;
const MAJOR_PENT = [0, 2, 4, 7, 9] as const;

describe('midiToFreq', () => {
  it('maps A4 (69) to 440 Hz', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
  });
  it('octaves double the frequency', () => {
    expect(midiToFreq(81)).toBeCloseTo(880, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
  });
  it('middle C (60) is ~261.63 Hz', () => {
    expect(midiToFreq(60)).toBeCloseTo(261.6256, 3);
  });
});

describe('centsToRatio', () => {
  it('0 cents = unison, ±1200 cents = ±1 octave', () => {
    expect(centsToRatio(0)).toBe(1);
    expect(centsToRatio(1200)).toBeCloseTo(2, 9);
    expect(centsToRatio(-1200)).toBeCloseTo(0.5, 9);
  });
});

describe('scaleNote', () => {
  it('resolves in-octave degrees of C major from C4 (60)', () => {
    expect(scaleNote(60, MAJOR, 0)).toBe(60); // C
    expect(scaleNote(60, MAJOR, 2)).toBe(64); // E
    expect(scaleNote(60, MAJOR, 4)).toBe(67); // G
    expect(scaleNote(60, MAJOR, 6)).toBe(71); // B
  });
  it('wraps degrees past the mode length into the next octave', () => {
    expect(scaleNote(60, MAJOR, 7)).toBe(72); // C5
    expect(scaleNote(60, MAJOR, 9)).toBe(76); // E5
    expect(scaleNote(60, MAJOR_PENT, 5)).toBe(72); // pentatonic wraps at 5
  });
  it('handles negative degrees (below the root)', () => {
    expect(scaleNote(60, MAJOR, -1)).toBe(59); // B3
    expect(scaleNote(60, MAJOR, -7)).toBe(48); // C3
  });
});

describe('triad', () => {
  it('builds I and V chords of C major', () => {
    expect(triad(60, MAJOR, 0)).toEqual([60, 64, 67]); // C E G
    expect(triad(60, MAJOR, 4)).toEqual([67, 71, 74]); // G B D
  });
  it('stacks open voicings in pentatonic modes', () => {
    const [a, b, c] = triad(48, MAJOR_PENT, 0);
    expect(a).toBe(48);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
});

describe('mulberry32', () => {
  it('is deterministic for a given seed', () => {
    const a = mulberry32(0xfa11);
    const b = mulberry32(0xfa11);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });
  it('differs across seeds and stays in [0, 1)', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    let same = 0;
    for (let i = 0; i < 50; i++) {
      const va = a();
      const vb = b();
      if (va === vb) same++;
      expect(va).toBeGreaterThanOrEqual(0);
      expect(va).toBeLessThan(1);
    }
    expect(same).toBeLessThan(5);
  });
});

describe('walkDegree / clampInt', () => {
  it('clampInt clamps to the inclusive range', () => {
    expect(clampInt(5, 0, 13)).toBe(5);
    expect(clampInt(-2, 0, 13)).toBe(0);
    expect(clampInt(99, 0, 13)).toBe(13);
  });
  it('walkDegree stays within [lo, hi] for any rnd', () => {
    const rng = mulberry32(7);
    let deg = 7;
    for (let i = 0; i < 500; i++) {
      deg = walkDegree(deg, rng());
      expect(deg).toBeGreaterThanOrEqual(0);
      expect(deg).toBeLessThanOrEqual(13);
    }
  });
  it('walkDegree moves at most ±3 per step', () => {
    for (const rnd of [0, 0.2, 0.45, 0.5, 0.7, 0.95, 0.999]) {
      const next = walkDegree(7, rnd);
      expect(Math.abs(next - 7)).toBeLessThanOrEqual(3);
    }
  });
});
