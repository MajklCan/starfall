/**
 * Generative music theme configs — one per map biome (GDD §11). Consumed by
 * music-director.ts. Pure data, no WebAudio.
 */

import type { MapIdValue } from '@sim/ids';

export type BassStyle = 'sustain' | 'half' | 'quarter' | 'ostinato';
export type LeadStyle = 'pluck' | 'flute' | 'bell';
export type PercStyle = 'tick' | 'hat' | 'sparse' | 'handdrum' | 'toms';

export interface ThemeConfig {
  key: string;
  bpm: number;
  /** Tonal center as a MIDI note (pad register; bass plays an octave below). */
  root: number;
  /** Mode as semitone intervals from the root. */
  mode: readonly number[];
  /** 4-chord progression of scale degrees, one chord per bar. */
  progression: readonly [number, number, number, number];
  bassStyle: BassStyle;
  leadStyle: LeadStyle;
  percStyle: PercStyle;
  /** Lead register, octaves above root. */
  leadOctave: 1 | 2;
  /** Probability that an 8th-note lead step is a rest. */
  leadRest: number;
  /** Pad mellowness: lowpass cutoff in Hz. */
  padCutoff: number;
}

const MAJOR_PENT = [0, 2, 4, 7, 9] as const;
const DORIAN = [0, 2, 3, 5, 7, 9, 10] as const;
const LYDIAN = [0, 2, 4, 6, 7, 9, 11] as const;
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10] as const;
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10] as const;

/**
 * base   — Crash Site: warm C major-pentatonic "workshop" theme, gentle half-note
 *          bass, plucky lead, occasional mechanical tick percussion.
 * woods  — Greenwood: D dorian folk, walking quarter bass, flutey vibrato lead.
 * snow   — Frostpeak: F lydian, slow, sparse sine bells with long release.
 * desert — Sunscorch: E phrygian drone bass + bandpassed-noise hand drum.
 * lava   — Cinderdeep: C minor low 8th-note ostinato + toms, fastest tempo.
 */
export const THEMES: Record<string, ThemeConfig> = {
  base: {
    key: 'base', bpm: 84, root: 48, mode: MAJOR_PENT, progression: [0, 3, 4, 0],
    bassStyle: 'half', leadStyle: 'pluck', percStyle: 'tick',
    leadOctave: 2, leadRest: 0.45, padCutoff: 1200,
  },
  woods: {
    key: 'woods', bpm: 96, root: 50, mode: DORIAN, progression: [0, 3, 6, 4],
    bassStyle: 'quarter', leadStyle: 'flute', percStyle: 'hat',
    leadOctave: 2, leadRest: 0.4, padCutoff: 1400,
  },
  snow: {
    key: 'snow', bpm: 70, root: 53, mode: LYDIAN, progression: [0, 4, 1, 5],
    bassStyle: 'sustain', leadStyle: 'bell', percStyle: 'sparse',
    leadOctave: 2, leadRest: 0.65, padCutoff: 900,
  },
  desert: {
    key: 'desert', bpm: 92, root: 52, mode: PHRYGIAN, progression: [0, 1, 0, 5],
    bassStyle: 'sustain', leadStyle: 'pluck', percStyle: 'handdrum',
    leadOctave: 1, leadRest: 0.5, padCutoff: 1000,
  },
  lava: {
    key: 'lava', bpm: 104, root: 48, mode: AEOLIAN, progression: [0, 5, 3, 4],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.55, padCutoff: 800,
  },
};

/** MapId → theme key (mirrors MAP_TABLE.musicTheme; kept local so audio is self-contained). */
export const THEME_BY_MAP: Record<MapIdValue, string> = {
  0: 'base',
  1: 'woods',
  2: 'snow',
  3: 'desert',
  4: 'lava',
};
