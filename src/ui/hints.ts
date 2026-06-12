/**
 * First-session guidance: a small queue of one-shot "FIELD MANUAL" cards that
 * teach the loop without a tutorial wall (harvest with Q, build menu, wild-map
 * travel, tech tree). Pure client-side — each hint fires once EVER, persisted
 * in localStorage 'starfall.hints' (never the sim / ECHO pipeline, so saves
 * and determinism are untouched). Max one card visible; the rest queue.
 * Owned by the ui agent.
 */

import { EraId, MapId, ResourceId } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { isStarted } from './title';
import { showManualCard } from './toasts';

const STORAGE_KEY = 'starfall.hints';

interface HintDef {
  key: string;
  text: string;
  when(world: SimWorld): boolean;
}

const HINTS: readonly HintDef[] = [
  {
    key: 'harvest',
    when: (w) => w.mapId === MapId.BASE,
    text: 'Slash [Q] the trees and rocks around the crash site to gather Wood and Stone.',
  },
  {
    key: 'build',
    when: (w) => w.bank[ResourceId.WOOD] >= 20 && w.buildings.length === 0,
    text: 'Open the build menu [B] — a Lumber Mill will gather wood for you.',
  },
  {
    key: 'wild',
    when: (w) => w.mapId !== MapId.BASE,
    text: 'Enemies drop gold and gear. The Waystone [F] takes you home.',
  },
  {
    key: 'era',
    when: (w) => w.era >= EraId.STEAM,
    text: 'New era online — open the tech tree at the Prométheus wreck [F] to chart the next keystone.',
  },
];

function loadSeen(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed)) if (v === true) out[k] = true;
    return out;
  } catch {
    return {};
  }
}

function persistSeen(seen: Record<string, boolean>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seen));
  } catch {
    /* private mode — hints simply repeat next session */
  }
}

const seen = loadSeen();
/** Keys already enqueued or shown this session (prevents double-queueing). */
const handled = new Set<string>(Object.keys(seen));
const queue: HintDef[] = [];
let cardVisible = false;

function showNext(): void {
  const hint = queue.shift();
  if (!hint) {
    cardVisible = false;
    return;
  }
  cardVisible = true;
  // Mark seen at display time, so a closed tab mid-queue re-offers the rest.
  seen[hint.key] = true;
  persistSeen(seen);
  showManualCard(hint.text, showNext);
}

/** Per-frame check from the UI rAF loop. Cheap: four boolean predicates. */
export function hintsFrame(world: SimWorld): void {
  if (!isStarted() || world.paused || world.victory) return;
  if (world.player.respawnTicks > 0) return;
  for (const hint of HINTS) {
    if (handled.has(hint.key) || !hint.when(world)) continue;
    handled.add(hint.key);
    queue.push(hint);
  }
  if (!cardVisible && queue.length > 0) showNext();
}
