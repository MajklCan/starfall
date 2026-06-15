/**
 * Inventory panel: paper-doll (7 slots), 24-slot backpack grid, derived-stats
 * sheet, rich item tooltips with equipped-item diffs. Click = equip/unequip,
 * right-click = drop. Owned by the ui agent.
 */

import { ITEM_TABLE, RARITY_COLORS, TIER_COLORS, sellValue } from '@sim/defs/item-defs';
import {
  RARITY_NAMES,
  SLOT_COUNT,
  SLOT_NAMES,
  TIER_NAMES,
  type SlotIdValue,
} from '@sim/ids';
import type { ItemDef, ItemInstance, ItemStats, SimWorld } from '@sim/types';
import { enqueueInput } from '../state';
import {
  STAT_LABELS,
  STAT_ORDER,
  bindTooltip,
  el,
  fmtStat,
  fmtStatDiff,
  itemIcon,
} from './dom';
import type { PanelDef } from './panels';

// ── Tooltip (shared with the market panel) ──────────────────────────────────

export interface ItemTipOpts {
  /** Diff stats vs the currently-equipped item in the same slot. */
  compare: boolean;
  hint?: string;
}

/** Human-readable summary of an advanced weapon's special mechanic, or null. */
const MELEE_STYLE_TEXT: Record<string, string> = {
  cleave: 'Wide cleave sweep',
  thrust: 'Long thrust lunge',
  spin: '360° whirl',
};

export function weaponEffectText(def: ItemDef): string | null {
  const w = def.weapon;
  if (!w) return null;
  const parts: string[] = [];
  if (w.comboLength && w.comboLength > 1) parts.push(`${w.comboLength}-hit combo chain`);
  if (w.attackStyle && MELEE_STYLE_TEXT[w.attackStyle]) parts.push(MELEE_STYLE_TEXT[w.attackStyle]);
  if (w.slow) parts.push(`Chill ${Math.round((1 - w.slow.mul) * 100)}% for ${w.slow.durationS}s`);
  if (w.burn) parts.push(`Burn ${Math.round(w.burn.dpsFrac * 100)}% dmg/s for ${w.burn.durationS}s`);
  if (w.splashRadius) parts.push(`Splash blast ${w.splashRadius} tiles`);
  if (w.pierce) parts.push(`Pierces ${w.pierce} foes`);
  if (w.multishot && w.multishot > 1) parts.push(`Fires ${w.multishot} arrows`);
  return parts.length ? parts.join(' · ') : null;
}

/** Append the cyan "✦ <effect>" line to a tooltip when the def has a mechanic. */
function appendEffectLine(tip: HTMLElement, def: ItemDef): void {
  const fx = weaponEffectText(def);
  if (!fx) return;
  const row = el('div', 'sf-tip-effect', `✦ ${fx}`);
  row.style.color = '#7fd4ff';
  row.style.fontWeight = '600';
  tip.appendChild(row);
}

export function itemTooltip(
  world: SimWorld,
  item: ItemInstance,
  opts: ItemTipOpts
): HTMLElement | null {
  const def = ITEM_TABLE[item.defId];
  if (!def) return null;
  const tip = el('div', '');

  const name = el('div', 'sf-tip-name', def.name);
  name.style.color = TIER_COLORS[def.tier]; // name = tier color (consistent with the icon frame)
  tip.appendChild(name);
  // Sub-line names the rolled rarity (colored) then the tier + slot.
  const sub = el('div', 'sf-tip-sub');
  const rar = el('span', '', RARITY_NAMES[item.rarity]);
  rar.style.color = RARITY_COLORS[item.rarity];
  rar.style.fontWeight = '600';
  sub.append(rar, document.createTextNode(` · ${TIER_NAMES[def.tier]} ${SLOT_NAMES[def.slot]}`));
  tip.appendChild(sub);

  const equipped = opts.compare ? world.player.equipment[def.slot] : null;
  const compareTo = equipped && equipped.uid !== item.uid ? equipped : null;
  for (const key of STAT_ORDER) {
    const own = item.stats[key];
    const other = compareTo?.stats[key];
    if (own === undefined && other === undefined) continue;
    const v = own ?? 0;
    const row = el('div', 'sf-tip-stat');
    row.appendChild(el('span', '', STAT_LABELS[key as keyof ItemStats]));
    const right = el('span', '', fmtStat(key, v));
    row.appendChild(right);
    if (compareTo) {
      const d = v - (other ?? 0);
      if (Math.abs(d) > 1e-9) {
        const diff = el(
          'span',
          `sf-tip-diff ${d > 0 ? 'up' : 'down'}`,
          ` ${d > 0 ? '▲' : '▼'}${fmtStatDiff(key, d)}`
        );
        right.appendChild(diff);
      }
    }
    tip.appendChild(row);
  }

  appendEffectLine(tip, def);
  tip.appendChild(el('div', 'sf-tip-sell', `Sell value: ${sellValue(def, item.rarity)} gold`));
  tip.appendChild(el('div', 'sf-tip-desc', def.desc));
  if (opts.hint) tip.appendChild(el('div', 'sf-tip-hint', opts.hint));
  return tip;
}

// ── Panel ───────────────────────────────────────────────────────────────────

function itemSig(item: ItemInstance | null): string {
  return item ? `${item.uid}:${item.rarity}` : '.';
}

function statRow(label: string, value: string): HTMLElement {
  const row = el('div', 'sf-stat-row');
  row.appendChild(el('span', '', label));
  row.appendChild(el('span', '', value));
  return row;
}

function renderDoll(world: SimWorld): HTMLElement {
  const col = el('div', 'sf-inv-doll');
  col.appendChild(el('div', 'sf-col-head', 'Equipped'));
  for (let s = 0; s < SLOT_COUNT; s++) {
    const slot = s as SlotIdValue;
    const item = world.player.equipment[slot];
    const row = el('div', 'sf-doll-row');
    const cell = el('div', 'sf-cell');
    const meta = el('div', 'sf-doll-meta');
    meta.appendChild(el('div', 'sf-doll-slot', SLOT_NAMES[slot]));
    if (item) {
      const def = ITEM_TABLE[item.defId];
      if (def) {
        cell.classList.add('filled');
        cell.appendChild(itemIcon(def, TIER_COLORS[def.tier], RARITY_COLORS[item.rarity]));
        const nameEl = el('div', 'sf-doll-item', def.name);
        nameEl.style.color = TIER_COLORS[def.tier];
        meta.appendChild(nameEl);
        bindTooltip(cell, () => itemTooltip(world, item, { compare: false, hint: 'Click to unequip' }));
        cell.addEventListener('click', () => enqueueInput({ kind: 'unequip', slot }));
      }
    } else {
      meta.appendChild(el('div', 'sf-doll-item empty', '— empty —'));
    }
    row.append(cell, meta);
    col.appendChild(row);
  }
  return col;
}

function renderGrid(world: SimWorld): HTMLElement {
  const col = el('div', 'sf-inv-mid');
  col.appendChild(el('div', 'sf-col-head', 'Backpack'));
  const grid = el('div', 'sf-inv-grid');
  const inv = world.player.inventory;
  for (let i = 0; i < inv.length; i++) {
    const idx = i;
    const item = inv[i];
    const cell = el('div', 'sf-cell');
    if (item) {
      const def = ITEM_TABLE[item.defId];
      if (def) {
        cell.classList.add('filled');
        cell.appendChild(itemIcon(def, TIER_COLORS[def.tier], RARITY_COLORS[item.rarity]));
        bindTooltip(cell, () =>
          itemTooltip(world, item, { compare: true, hint: 'Click: equip · Right-click: drop' })
        );
        cell.addEventListener('click', () => enqueueInput({ kind: 'equip', invIdx: idx }));
        cell.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          enqueueInput({ kind: 'dropItem', invIdx: idx });
        });
      }
    }
    grid.appendChild(cell);
  }
  col.appendChild(grid);
  col.appendChild(
    el('div', 'sf-inv-foot', 'Click: equip · Right-click: drop · Sell loot at the Market')
  );
  return col;
}

function renderStats(world: SimWorld): HTMLElement {
  const col = el('div', 'sf-inv-stats');
  col.appendChild(el('div', 'sf-col-head', 'Derived stats'));
  const s = world.stats;
  col.appendChild(statRow('Max HP', `${Math.round(s.maxHp)}`));
  col.appendChild(statRow('HP regen', `${(Math.round(s.hpRegen * 100) / 100)}/s`));
  col.appendChild(statRow('Melee dmg', `${Math.round(s.meleeDamage)}`));
  col.appendChild(statRow('Ranged dmg', `${Math.round(s.rangedDamage)}`));
  col.appendChild(statRow('Attack speed', `×${s.attackSpeed.toFixed(2)}`));
  col.appendChild(statRow('Crit chance', `${Math.round(s.critChance * 100)}%`));
  col.appendChild(statRow('Dmg reduction', `${Math.round(s.damageReduction * 100)}%`));
  col.appendChild(statRow('Move speed', `${s.moveSpeed.toFixed(2)}`));
  col.appendChild(statRow('Projectile spd', `${s.projectileSpeed.toFixed(1)}`));
  col.appendChild(el('div', 'sf-col-head', 'Supplies'));
  col.appendChild(statRow('Potions', `×${world.player.potions}`));
  col.appendChild(statRow('Greater potions', `×${world.player.greaterPotions}`));
  return col;
}

export const inventoryPanel: PanelDef = {
  id: 'inventory',
  title: 'Inventory — Kael Veyra',
  className: 'sf-w-inventory',
  signature(world) {
    const p = world.player;
    const s = world.stats;
    return [
      p.equipment.map(itemSig).join(''),
      p.inventory.map(itemSig).join(''),
      p.level,
      p.potions,
      p.greaterPotions,
      Math.round(s.maxHp),
      Math.round(s.meleeDamage),
      Math.round(s.rangedDamage),
      Math.round(s.attackSpeed * 100),
      Math.round(s.critChance * 100),
      Math.round(s.damageReduction * 100),
      Math.round(s.moveSpeed * 100),
    ].join('|');
  },
  render(body, world) {
    const wrap = el('div', 'sf-inv');
    wrap.append(renderDoll(world), renderGrid(world), renderStats(world));
    body.appendChild(wrap);
  },
};
