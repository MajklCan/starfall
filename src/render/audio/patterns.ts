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
  /** Chord progression of scale degrees, one chord per bar (length 4 or 8 — the
   *  director loops `bar % progression.length`, so 8-bar forms feel less loopy). */
  progression: readonly number[];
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
    key: 'base', bpm: 84, root: 48, mode: MAJOR_PENT, progression: [0, 3, 4, 0, 5, 3, 4, 0],
    bassStyle: 'half', leadStyle: 'pluck', percStyle: 'tick',
    leadOctave: 2, leadRest: 0.45, padCutoff: 1200,
  },
  woods: {
    key: 'woods', bpm: 96, root: 50, mode: DORIAN, progression: [0, 3, 6, 4, 2, 5, 3, 4],
    bassStyle: 'quarter', leadStyle: 'flute', percStyle: 'hat',
    leadOctave: 2, leadRest: 0.4, padCutoff: 1400,
  },
  snow: {
    key: 'snow', bpm: 70, root: 53, mode: LYDIAN, progression: [0, 4, 1, 5, 3, 0, 4, 1],
    bassStyle: 'sustain', leadStyle: 'bell', percStyle: 'sparse',
    leadOctave: 2, leadRest: 0.65, padCutoff: 900,
  },
  desert: {
    key: 'desert', bpm: 92, root: 52, mode: PHRYGIAN, progression: [0, 1, 0, 5, 6, 1, 0, 5],
    bassStyle: 'sustain', leadStyle: 'pluck', percStyle: 'handdrum',
    leadOctave: 1, leadRest: 0.5, padCutoff: 1000,
  },
  lava: {
    key: 'lava', bpm: 104, root: 48, mode: AEOLIAN, progression: [0, 5, 3, 4, 6, 5, 3, 4],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.55, padCutoff: 800,
  },
  // Mistmoor: sunken, becalmed. Very slow A-minor with long-release bells over a
  // sustained drone and the sparsest percussion — water dripping in the dark.
  mire: {
    key: 'mire', bpm: 60, root: 45, mode: AEOLIAN, progression: [0, 5, 1, 4, 3, 5, 1, 4],
    bassStyle: 'sustain', leadStyle: 'bell', percStyle: 'sparse',
    leadOctave: 2, leadRest: 0.72, padCutoff: 700,
  },
  // Stormcrown: the climax. Fastest, lowest phrygian ostinato hammered by toms —
  // relentless and airless, the drake's own heartbeat.
  storm: {
    key: 'storm', bpm: 116, root: 45, mode: PHRYGIAN, progression: [0, 1, 5, 0, 6, 1, 5, 0],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.5, padCutoff: 760,
  },
  // Greycairn Keep: a stately, martial dorian march — a walking quarter-note
  // bass under a noble flute line and a steady drum, grand but watchful.
  castle: {
    key: 'castle', bpm: 88, root: 50, mode: DORIAN, progression: [0, 5, 3, 4, 2, 5, 6, 4],
    bassStyle: 'quarter', leadStyle: 'flute', percStyle: 'toms',
    leadOctave: 2, leadRest: 0.42, padCutoff: 1100,
  },
  // Mawgrove: humid and alive — a driving D-dorian ostinato under a pan-flute
  // line and tribal hand-drums, the canopy breathing around you.
  jungle: {
    key: 'jungle', bpm: 100, root: 50, mode: DORIAN, progression: [0, 3, 6, 4, 5, 3, 1, 4],
    bassStyle: 'ostinato', leadStyle: 'flute', percStyle: 'handdrum',
    leadOctave: 2, leadRest: 0.46, padCutoff: 1300,
  },

  // ── Boss battle themes ──────────────────────────────────────────────────────
  // Dramatic, driving arrangements that REPLACE the map theme while a boss lives
  // (see BOSS_THEME_BY_MAP). Low roots, dark modes, pounding ostinato + toms, and
  // 8-bar forms so the fight doesn't feel like a 4-bar loop. The director keeps
  // the lead audible here (unlike ambient combat, which ducks it).

  // Verdant wrath — Treant / Mire Warden / Korrgax. Primal A-minor stampede.
  'boss-verdant': {
    key: 'boss-verdant', bpm: 126, root: 45, mode: AEOLIAN, progression: [0, 5, 3, 6, 0, 5, 1, 4],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.4, padCutoff: 720,
  },
  // Frost Giant Jarl — a looming, heavy F-phrygian dirge, slower but crushing.
  'boss-frost': {
    key: 'boss-frost', bpm: 108, root: 41, mode: PHRYGIAN, progression: [0, 1, 0, 5, 0, 1, 6, 5],
    bassStyle: 'ostinato', leadStyle: 'bell', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.5, padCutoff: 680,
  },
  // Tomb Colossus — ancient E-phrygian menace over tribal hand-drums.
  'boss-tomb': {
    key: 'boss-tomb', bpm: 114, root: 40, mode: PHRYGIAN, progression: [0, 1, 5, 1, 0, 6, 1, 5],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'handdrum',
    leadOctave: 1, leadRest: 0.48, padCutoff: 700,
  },
  // Infernal Drake (Cinderdeep + Stormcrown) — fastest, hellish low C-phrygian.
  'boss-infernal': {
    key: 'boss-infernal', bpm: 140, root: 36, mode: PHRYGIAN, progression: [0, 1, 5, 0, 6, 1, 5, 0],
    bassStyle: 'ostinato', leadStyle: 'pluck', percStyle: 'toms',
    leadOctave: 1, leadRest: 0.36, padCutoff: 660,
  },
  // The Black Castellan — a martial A-dorian war-march, grand and relentless.
  'boss-keep': {
    key: 'boss-keep', bpm: 122, root: 45, mode: DORIAN, progression: [0, 5, 3, 4, 0, 5, 6, 4],
    bassStyle: 'quarter', leadStyle: 'flute', percStyle: 'toms',
    leadOctave: 2, leadRest: 0.4, padCutoff: 880,
  },
};

/** MapId → theme key (mirrors MAP_TABLE.musicTheme; kept local so audio is self-contained). */
export const THEME_BY_MAP: Record<MapIdValue, string> = {
  0: 'base',
  1: 'woods',
  2: 'snow',
  3: 'desert',
  4: 'lava',
  5: 'mire',
  6: 'storm',
  7: 'castle',
  8: 'jungle',
};

/**
 * MapId → BOSS theme key. While a boss is alive on the map, the director plays
 * this instead of THEME_BY_MAP[mapId] (and swaps back when it dies / you leave).
 * Shared per boss family so each fight has its own identity without 9 near-dupes.
 */
export const BOSS_THEME_BY_MAP: Record<MapIdValue, string> = {
  0: 'boss-verdant', // BASE has no boss; mapped for completeness
  1: 'boss-verdant', // Greenwood — Elderwood Treant
  2: 'boss-frost', //   Frostpeak — Frost Giant Jarl
  3: 'boss-tomb', //    Sunscorch — Tomb Colossus
  4: 'boss-infernal', // Cinderdeep — Infernal Drake
  5: 'boss-verdant', // Mistmoor — Mire Warden
  6: 'boss-infernal', // Stormcrown — Infernal Drake (eyrie)
  7: 'boss-keep', //    Greycairn Keep — The Black Castellan
  8: 'boss-verdant', // Mawgrove — Korrgax the Greatfist
};
