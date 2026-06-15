/**
 * Shared DOM helpers for the STARFALL HUD/panels: element factory, resource
 * colors, key chips, cost chips, item icons (via the GameScene icon provider),
 * stat formatting and the global hover tooltip. Owned by the ui agent.
 */

import { RESOURCE_NAMES, type ResourceIdValue } from '@sim/ids';
import type { ItemDef, ItemStats, SimWorld } from '@sim/types';
import { getItemIcon, getTextureIcon } from '../state';

/** UI accent per resource (emoji-free colored squares). */
export const RESOURCE_COLORS: Record<ResourceIdValue, string> = {
  0: '#f5c542', // gold
  1: '#b07b3e', // wood
  2: '#9aa3ad', // stone
  3: '#d4d9e0', // iron
  4: '#7fd4ff', // crystal
  5: '#e8e26a', // sulfur
  6: '#8a5fd6', // obsidian
  7: '#e0824f', // scrap
};

export function el(tag: string, className = '', text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function btn(label: string, className = ''): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `sf-btn ${className}`.trim();
  b.textContent = label;
  return b;
}

/**
 * Render text with [Q]-style hotkey tokens as styled key chips, e.g.
 * "Slash [Q] the trees" → text, <span class=sf-key>Q</span>, text.
 */
export function richText(text: string, className = ''): HTMLElement {
  const wrap = el('span', className);
  const parts = text.split(/\[([A-Za-z0-9?]{1,4})\]/g);
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '') continue;
    if (i % 2 === 1) wrap.appendChild(el('span', 'sf-key', parts[i]));
    else wrap.appendChild(document.createTextNode(parts[i]));
  }
  return wrap;
}

export function keyChip(key: string, label: string): HTMLElement {
  const chip = el('span', 'sf-chip');
  chip.appendChild(el('span', 'sf-key', key));
  chip.appendChild(el('span', '', label));
  return chip;
}

const resIconCache = new Map<number, string | null>();

/** Voxel resource icon (vx-res-<id>), falling back to a colored dot until
 *  textures are baked. Data URLs are memoized once resolved. */
export function resourceDot(res: ResourceIdValue): HTMLElement {
  let url = resIconCache.get(res);
  if (url === undefined) {
    url = getTextureIcon(`vx-res-${res}`);
    if (url !== null) resIconCache.set(res, url);
  }
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.className = 'sf-res-icon';
    img.alt = RESOURCE_NAMES[res];
    return img;
  }
  const dot = el('span', 'sf-dot');
  dot.style.background = RESOURCE_COLORS[res];
  return dot;
}

/** Cost chips, each tinted per resource and reddened when unaffordable. */
export function costChips(
  cost: Partial<Record<ResourceIdValue, number>>,
  world: SimWorld
): HTMLElement {
  const wrap = el('div', 'sf-costs');
  for (const [key, value] of Object.entries(cost)) {
    const res = Number(key) as ResourceIdValue;
    const amount = value ?? 0;
    const chip = el('span', 'sf-cost');
    chip.appendChild(resourceDot(res));
    chip.appendChild(document.createTextNode(`${amount} ${RESOURCE_NAMES[res]}`));
    if (world.bank[res] < amount) chip.classList.add('lack');
    wrap.appendChild(chip);
  }
  return wrap;
}

export function stars(difficulty: number): string {
  return difficulty <= 0 ? 'SAFE' : '★'.repeat(Math.min(5, difficulty));
}

export function fmtTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
}

// ── Item stats formatting ───────────────────────────────────────────────────

/** Fixed display order for item stats (mirrors the sim's roll order). */
export const STAT_ORDER: readonly (keyof ItemStats)[] = [
  'damage', 'attackSpeed', 'critChance', 'projectileSpeed',
  'armor', 'maxHp', 'moveSpeed', 'hpRegen',
  'maxStamina', 'staminaRegen',
];

export const STAT_LABELS: Record<keyof ItemStats, string> = {
  damage: 'Damage',
  attackSpeed: 'Attack speed',
  critChance: 'Crit chance',
  projectileSpeed: 'Projectile speed',
  armor: 'Armor',
  maxHp: 'Max HP',
  moveSpeed: 'Move speed',
  hpRegen: 'HP regen',
  maxStamina: 'Dash stamina',
  staminaRegen: 'Dash recovery',
};

const PCT_STATS = new Set<keyof ItemStats>(['attackSpeed', 'critChance', 'staminaRegen']);

export function fmtStat(key: keyof ItemStats, v: number): string {
  if (PCT_STATS.has(key)) return `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
  const r = Math.round(v * 100) / 100;
  if (key === 'damage' || key === 'armor' || key === 'projectileSpeed') return `${r}`;
  if (key === 'hpRegen') return `+${r}/s`;
  return `+${r}`;
}

/** Signed diff text for tooltips ("+12" / "-0.05" / "+4%"). */
export function fmtStatDiff(key: keyof ItemStats, d: number): string {
  const sign = d > 0 ? '+' : '';
  if (PCT_STATS.has(key)) return `${sign}${Math.round(d * 100)}%`;
  return `${sign}${Math.round(d * 100) / 100}`;
}

// ── Item icons (GameScene-provided baked voxel textures, with fallback) ─────

const iconCache = new Map<string, string>();

/**
 * Item icon box. `borderColor` is the frame (tier color, used everywhere for a
 * consistent look). `rarityColor` (owned items only) adds a small corner gem
 * marking the rolled rarity — shop items omit it since rarity isn't rolled yet.
 */
export function itemIcon(def: ItemDef, borderColor: string, rarityColor?: string): HTMLElement {
  const box = el('div', 'sf-icon');
  box.style.borderColor = borderColor;
  const cacheKey = `${def.modelKind}/${def.tier}`;
  let url = iconCache.get(cacheKey) ?? null;
  if (!url) {
    url = getItemIcon(def.modelKind, def.tier);
    if (url) iconCache.set(cacheKey, url);
  }
  if (url) {
    const img = document.createElement('img');
    img.src = url;
    img.alt = def.name;
    img.draggable = false;
    box.appendChild(img);
  } else {
    // Provider not registered yet (or texture missing) — glyph matches the frame.
    const fb = el('span', 'sf-icon-fb', def.modelKind.slice(0, 2).toUpperCase());
    fb.style.color = borderColor;
    box.appendChild(fb);
  }
  if (rarityColor) {
    const gem = el('span', 'sf-icon-gem');
    gem.style.background = rarityColor;
    gem.style.boxShadow = `0 0 5px ${rarityColor}`;
    box.appendChild(gem);
  }
  return box;
}

// ── Controls reference (title card, pause menu, help) ──────────────────────

const CONTROLS: ReadonlyArray<readonly [string, string]> = [
  ['WASD', 'Move'],
  ['Space', 'Dash / dodge'],
  ['Q', 'Melee slash'],
  ['E', 'Shoot at cursor'],
  ['1', 'Drink heal'],
  ['2-6', 'Brews & flasks (throw at cursor)'],
  ['I / Tab', 'Inventory'],
  ['B', 'Build menu (base)'],
  ['F', 'Interact'],
  ['Esc', 'Close / pause'],
  ['?', 'Help'],
];

export function controlsList(): HTMLElement {
  const wrap = el('div', 'sf-controls');
  for (const [key, label] of CONTROLS) {
    const row = el('div', 'sf-controls-row');
    row.appendChild(el('span', 'sf-key', key));
    row.appendChild(el('span', 'sf-controls-label', label));
    wrap.appendChild(row);
  }
  return wrap;
}

// ── Global tooltip ──────────────────────────────────────────────────────────

let tip: HTMLElement | null = null;

export function initTooltip(): void {
  if (tip) return;
  tip = el('div', 'sf-tooltip hidden');
  document.body.appendChild(tip);
}

function moveTip(x: number, y: number): void {
  if (!tip) return;
  const pad = 16;
  const rect = tip.getBoundingClientRect();
  let lx = x + pad;
  let ly = y + pad;
  if (lx + rect.width > window.innerWidth - 8) lx = Math.max(8, x - rect.width - pad);
  if (ly + rect.height > window.innerHeight - 8) ly = Math.max(8, y - rect.height - pad);
  tip.style.left = `${Math.round(lx)}px`;
  tip.style.top = `${Math.round(ly)}px`;
}

/** Attach a lazy-built hover tooltip to a target element. */
export function bindTooltip(target: HTMLElement, build: () => HTMLElement | null): void {
  target.addEventListener('mouseenter', (e) => {
    if (!tip) return;
    const content = build();
    if (!content) return;
    tip.replaceChildren(content);
    tip.classList.remove('hidden');
    moveTip(e.clientX, e.clientY);
  });
  target.addEventListener('mousemove', (e) => moveTip(e.clientX, e.clientY));
  target.addEventListener('mouseleave', () => hideTooltip());
}

export function hideTooltip(): void {
  tip?.classList.add('hidden');
}
