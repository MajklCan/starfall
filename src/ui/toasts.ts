/**
 * Event-driven UI: ECHO terminal toasts (typewriter queue), plain/error
 * toasts, pickup ticker, level/era/boss/map banners, death overlay and the
 * victory screen. Subscribed to the GameScene event republish via
 * onSimEvents() in src/ui/index.ts. Owned by the ui agent.
 */

import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { RARITY_COLORS } from '@sim/defs/item-defs';
import { MAP_TABLE } from '@sim/defs/map-defs';
import { ROCKET_STAGES } from '@sim/defs/building-defs';
import { SAVE_KEY } from '@sim/save-load';
import { ERA_NAMES } from '@sim/ids';
import type { SimEvent, SimWorld } from '@sim/types';
import { SIM } from '../config';
import { btn, el, fmtTime, richText, stars } from './dom';

let toastWrap: HTMLElement;
let tickerWrap: HTMLElement;
let manualWrap: HTMLElement;
let echoWrap: HTMLElement;
let bannerEl: HTMLElement;
let deathEl: HTMLElement;
let deathCount: HTMLElement;
let victoryEl: HTMLElement;

export function initToasts(root: HTMLElement): void {
  toastWrap = el('div', 'sf-toasts');
  root.appendChild(toastWrap);

  const bl = el('div', 'sf-bl');
  tickerWrap = el('div', 'sf-ticker');
  manualWrap = el('div', 'sf-manual');
  echoWrap = el('div', 'sf-echo');
  bl.append(tickerWrap, manualWrap, echoWrap);
  root.appendChild(bl);

  bannerEl = el('div', 'sf-banner hidden');
  root.appendChild(bannerEl);

  deathEl = el('div', 'sf-fullscreen sf-death hidden');
  deathEl.appendChild(el('div', 'sf-death-title', 'VITALS LOST'));
  deathEl.appendChild(el('div', 'sf-death-sub', 'ECHO: Reconstituting from the nanomed bay…'));
  deathCount = el('div', 'sf-death-count', '');
  deathEl.appendChild(deathCount);
  root.appendChild(deathEl);

  victoryEl = el('div', 'sf-fullscreen sf-victory hidden');
  root.appendChild(victoryEl);
}

// ── Plain toasts (top-right) ────────────────────────────────────────────────

export function showToast(text: string, error = false): void {
  const toast = el('div', `sf-toast${error ? ' err' : ''}`, text);
  toastWrap.appendChild(toast);
  while (toastWrap.children.length > 5) toastWrap.firstElementChild?.remove();
  window.setTimeout(() => {
    toast.classList.add('out');
    window.setTimeout(() => toast.remove(), 400);
  }, 3000);
}

// ── FIELD MANUAL cards (first-session guidance, amber — distinct from ECHO) ─

/**
 * One amber "FIELD MANUAL" guidance card. The caller (hints.ts) enforces the
 * one-visible-at-a-time queue; onDone fires after the card fully leaves.
 */
export function showManualCard(text: string, onDone: () => void): void {
  const card = el('div', 'sf-manual-card sf-scanlines');
  card.appendChild(el('div', 'sf-manual-head', 'FIELD MANUAL'));
  card.appendChild(richText(text, 'sf-manual-text'));
  manualWrap.appendChild(card);
  window.setTimeout(() => {
    card.classList.add('out');
    window.setTimeout(() => {
      card.remove();
      onDone();
    }, 400);
  }, 6500);
}

// ── Pickup ticker (bottom-left, above ECHO) ─────────────────────────────────

function addTicker(text: string, color?: string): void {
  const row = el('div', 'sf-tick', text);
  if (color) row.style.color = color;
  tickerWrap.appendChild(row);
  while (tickerWrap.children.length > 6) tickerWrap.firstElementChild?.remove();
  window.setTimeout(() => {
    row.classList.add('out');
    window.setTimeout(() => row.remove(), 420);
  }, 2200);
}

// ── ECHO terminal queue (typewriter, 18 ms/char) ────────────────────────────

const echoQueue: string[] = [];
let echoBusy = false;

function queueEcho(text: string): void {
  echoQueue.push(text);
  if (!echoBusy) nextEcho();
}

function nextEcho(): void {
  const raw = echoQueue.shift();
  if (raw === undefined) {
    echoBusy = false;
    return;
  }
  echoBusy = true;
  const text = raw.startsWith('ECHO:') ? raw.slice(5).trim() : raw;
  const card = el('div', 'sf-echo-card sf-scanlines');
  card.appendChild(el('div', 'sf-echo-head', 'ECHO // SHIPBOARD AI'));
  const body = el('div', 'sf-echo-text', '');
  card.appendChild(body);
  echoWrap.appendChild(card);

  let i = 0;
  const timer = window.setInterval(() => {
    i++;
    body.textContent = text.slice(0, i) + (i < text.length ? '▌' : '');
    if (i >= text.length) {
      window.clearInterval(timer);
      window.setTimeout(() => {
        card.classList.add('out');
        window.setTimeout(() => {
          card.remove();
          nextEcho();
        }, 380);
      }, 4500);
    }
  }, 18);
}

// ── Center banner ───────────────────────────────────────────────────────────

let bannerTimer = 0;

function showBanner(title: string, sub: string | null, ms: number, cls = ''): void {
  bannerEl.className = `sf-banner ${cls}`.trim();
  bannerEl.replaceChildren(el('div', 'sf-banner-title', title));
  if (sub) bannerEl.appendChild(el('div', 'sf-banner-sub', sub));
  bannerEl.classList.add('show');
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => {
    bannerEl.classList.remove('show');
    bannerEl.classList.add('hidden');
  }, ms);
}

// ── Victory screen ──────────────────────────────────────────────────────────

function statRow(label: string, value: string): HTMLElement {
  const row = el('div', 'sf-stat-row');
  row.appendChild(el('span', '', label));
  row.appendChild(el('span', '', value));
  return row;
}

function showVictory(world: SimWorld): void {
  victoryEl.replaceChildren(el('div', 'sf-stars-a'), el('div', 'sf-stars-b'));
  const inner = el('div', 'sf-victory-inner');
  inner.appendChild(el('div', 'sf-victory-title', 'AERTHOS RELINQUISHED'));
  inner.appendChild(el('div', 'sf-victory-sub', 'Kael goes home.'));

  const statsBox = el('div', 'sf-victory-stats sf-scanlines');
  const bosses = world.bossesKilled.filter(Boolean).length;
  const bossTotal = MAP_TABLE.filter((m) => m.boss !== undefined).length;
  statsBox.appendChild(statRow('Level', `${world.player.level}`));
  statsBox.appendChild(statRow('Kills', `${world.player.kills}`));
  statsBox.appendChild(statRow('Deaths', `${world.player.deaths}`));
  statsBox.appendChild(statRow('Bosses defeated', `${bosses} / ${bossTotal}`));
  statsBox.appendChild(statRow('Playtime', fmtTime(world.tick / SIM.TICK_HZ)));
  inner.appendChild(statsBox);

  const again = btn('NEW GAME', 'gold');
  again.addEventListener('click', () => {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      /* private mode — navigation still resets */
    }
    location.href = '?new=1';
  });
  inner.appendChild(el('div', '', ''));
  inner.appendChild(again);
  victoryEl.appendChild(inner);
  victoryEl.classList.remove('hidden');
}

// ── Sim event fan-in ────────────────────────────────────────────────────────

export function handleSimEvents(events: SimEvent[], world: SimWorld): void {
  for (const ev of events) {
    switch (ev.kind) {
      case 'echo':
        queueEcho(ev.text);
        break;
      case 'toast':
        showToast(ev.text);
        break;
      case 'error':
        showToast(ev.text, true);
        break;
      case 'pickup':
        if (ev.gold > 0) addTicker(`+${ev.gold} gold`, 'var(--gold)');
        else if (ev.itemName) addTicker(`+ ${ev.itemName}`, RARITY_COLORS[ev.rarity ?? 0]);
        break;
      case 'levelUp':
        showBanner(`LEVEL ${ev.level}`, 'Fully restored', 2000, 'level');
        break;
      case 'eraAdvanced':
        showBanner(`${ERA_NAMES[ev.era].toUpperCase()} UNLOCKED`,
          'New blueprints, gear and production rates', 3000, 'era');
        break;
      case 'bossKilled': {
        const kind = MAP_TABLE[ev.mapId]?.boss;
        const name = kind !== undefined ? ENEMY_TABLE[kind].name : 'Boss';
        showBanner(`${name.toUpperCase()} DEFEATED`, 'Unique legendary secured', 2600, 'boss');
        break;
      }
      case 'mapChanged': {
        const def = MAP_TABLE[ev.mapId];
        if (def) {
          showBanner(def.name.toUpperCase(),
            def.safe ? 'Safe haven' : `Difficulty ${stars(def.difficulty)}`, 2000, 'map');
        }
        break;
      }
      case 'rocketStage': {
        const stage = ROCKET_STAGES[ev.stage - 1];
        showBanner(`ROCKET ${ev.stage} / 3`, stage ? `${stage.name} complete` : null, 2400, 'era');
        break;
      }
      case 'victory':
        showVictory(world);
        break;
      case 'playerDied':
      case 'respawned':
        // Death overlay is frame-driven from player.respawnTicks (robust on load).
        break;
      case 'damage':
      case 'slashFx':
      case 'enemyDied':
      case 'bossSpawned':
      case 'nodeBroken':
      case 'chestOpened':
        // Render-side FX — handled by GameScene, consciously ignored here.
        break;
    }
  }
}

/** Per-frame: death overlay + respawn countdown. */
export function toastsFrame(world: SimWorld): void {
  const dead = world.player.respawnTicks > 0 && !world.victory;
  deathEl.classList.toggle('hidden', !dead);
  if (dead) {
    const secs = world.player.respawnTicks / SIM.TICK_HZ;
    const text = `${secs.toFixed(1)}s`;
    if (deathCount.textContent !== text) deathCount.textContent = text;
  }
}
