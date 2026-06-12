/**
 * Title overlay: STARFALL wordmark, premise, Continue / New Game (save-aware),
 * controls card. First click unlocks WebAudio and unpauses the sim.
 * Owned by the ui agent.
 */

import { getAudio } from '@render/audio';
import { SAVE_KEY, SAVE_VERSION } from '@sim/save-load';
import type { SimWorld } from '@sim/types';
import { getWorld } from '../state';
import { btn, controlsList, el } from './dom';

let overlay: HTMLElement | null = null;
let started = false;

export function isStarted(): boolean {
  return started;
}

/** Cheap save sniff (version match) without rebuilding a whole world. */
function hasUsableSave(): boolean {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { version?: unknown }).version === SAVE_VERSION
    );
  } catch {
    return false;
  }
}

export function initTitle(root: HTMLElement): void {
  overlay = el('div', 'sf-fullscreen sf-title');
  overlay.appendChild(el('div', 'sf-stars-a'));
  overlay.appendChild(el('div', 'sf-stars-b'));

  const inner = el('div', 'sf-title-inner');
  inner.appendChild(el('div', 'sf-wordmark', 'STARFALL'));
  inner.appendChild(
    el(
      'div',
      'sf-title-premise',
      'Sole survivor of the starship Prométheus, stranded on a medieval world. ' +
        'Fight, salvage, and rebuild the entire human tech tree — then launch your way home.'
    )
  );

  // The render layer boots from the save unless ?new=1 is set.
  const freshBoot = new URLSearchParams(location.search).has('new');
  const continuing = !freshBoot && hasUsableSave();

  const buttons = el('div', 'sf-title-buttons');
  const start = btn(continuing ? 'CONTINUE' : 'BEGIN', 'primary');
  start.addEventListener('click', begin);
  buttons.appendChild(start);
  if (continuing) {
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

  inner.appendChild(el('div', 'sf-title-foot', '· CLICK TO BEGIN ·'));
  overlay.appendChild(inner);
  root.appendChild(overlay);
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
