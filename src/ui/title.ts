/**
 * Title overlay: STARFALL wordmark, Continue / New Game (save-aware), controls
 * card. First click unlocks WebAudio and unpauses the sim.
 * Owned by the ui agent.
 */

import { getAudio } from '@render/audio';
import { readSaveMeta, type SaveMeta } from '@sim/save-load';
import { ERA_NAMES, type EraIdValue, type MapIdValue } from '@sim/ids';
import { MAP_TABLE } from '@sim/defs/map-defs';
import { fmtTime } from './dom';
import type { SimWorld } from '@sim/types';
import { getWorld } from '../state';
import { btn, controlsList, el } from './dom';

let overlay: HTMLElement | null = null;
let started = false;

export function isStarted(): boolean {
  return started;
}

/** One-line save headline: "Crash Site · Medieval Exile · Lv 1 · 19m". */
export function saveSummary(m: SaveMeta): string {
  const map = MAP_TABLE[m.mapId as MapIdValue]?.name ?? 'Aerthos';
  const era = ERA_NAMES[m.era as EraIdValue] ?? 'Medieval Exile';
  return `${map} · ${era} · Lv ${m.level} · ${fmtTime(m.playSeconds)}`;
}

export function initTitle(root: HTMLElement): void {
  overlay = el('div', 'sf-fullscreen sf-title');

  const inner = el('div', 'sf-title-inner sf-boot');

  // ECHO comes online first — diegetic frame for the whole screen.
  const status = el('div', 'sf-echo-status');
  status.appendChild(el('span', 'sf-echo-dot'));
  status.appendChild(el('span', '', 'ECHO CORE — RECONSTITUTION COMPLETE'));
  inner.appendChild(status);

  const wordmark = el('div', 'sf-wordmark', 'STARFALL');
  wordmark.setAttribute('data-text', 'STARFALL');
  inner.appendChild(wordmark);

  // The render layer boots from the save unless ?new=1 is set, so when a save
  // exists the title's CONTINUE just resumes the already-loaded world.
  const params = new URLSearchParams(location.search);
  const freshBoot = params.has('new');
  const meta = freshBoot ? null : readSaveMeta();

  const buttons = el('div', 'sf-title-buttons');
  const start = btn(meta ? 'CONTINUE' : 'BEGIN', 'primary');
  start.addEventListener('click', begin);
  buttons.appendChild(start);
  if (meta) {
    // Show what CONTINUE loads back into, so it's obviously "load my game".
    start.appendChild(el('span', 'sf-btn-sub', saveSummary(meta)));
    const fresh = btn('NEW GAME');
    fresh.addEventListener('click', () => {
      location.href = '?new=1';
    });
    buttons.appendChild(fresh);
  }
  inner.appendChild(buttons);

  const card = el('div', 'sf-title-controls sf-scanlines');
  card.appendChild(el('div', 'sf-title-controls-head', 'FIELD CONTROLS'));
  card.appendChild(controlsList());
  inner.appendChild(card);

  inner.appendChild(el('div', 'sf-title-foot', meta ? 'CLICK TO CONTINUE' : 'CLICK TO BEGIN'));

  // Print the terminal in: each block rises in sequence, like ECHO booting.
  Array.from(inner.children).forEach((child, i) => {
    (child as HTMLElement).style.animationDelay = `${0.15 + i * 0.13}s`;
  });

  overlay.appendChild(inner);
  root.appendChild(overlay);

  // The pause-menu "LOAD LAST SAVE" navigates here with ?continue=1 — the save
  // is already loaded at boot, so skip the splash and drop straight in.
  if (params.get('continue') === '1' && meta) begin();
}

function begin(): void {
  if (started) return;
  started = true;
  const audio = getAudio();
  audio.unlock();
  audio.playCue({ kind: 'ui_open', x: -1, y: -1 });
  const world = getWorld();
  if (world) {
    world.paused = false;
  } else {
    // Phaser boot still in flight — unpause as soon as the world registers.
    const timer = window.setInterval(() => {
      const w = getWorld();
      if (w) {
        w.paused = false;
        window.clearInterval(timer);
      }
    }, 50);
  }
  overlay?.classList.add('hidden');
}

/** Hold the sim paused while the title screen is up. */
export function titleFrame(world: SimWorld): void {
  if (!started && !world.paused) world.paused = true;
}
