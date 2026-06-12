/**
 * F-key shop panels: Blacksmith (era-gated stock, rarity-gamble buys),
 * Market (sell inventory loot), Apothecary (potions, greater = Electric+).
 * Owned by the ui agent.
 */

import { ITEM_TABLE, RARITY_COLORS, TIER_COLORS, sellValue, shopStock } from '@sim/defs/item-defs';
import { EraId, ERA_NAMES, ResourceId, SLOT_NAMES, TIER_NAMES } from '@sim/ids';
import type { ItemDef, SimWorld } from '@sim/types';
import { ECONOMY, PLAYER } from '../config';
import { enqueueInput } from '../state';
import {
  STAT_LABELS,
  STAT_ORDER,
  bindTooltip,
  btn,
  el,
  fmtStat,
  itemIcon,
  resourceDot,
} from './dom';
import { itemTooltip } from './inventory-ui';
import type { PanelDef } from './panels';

function goldLine(world: SimWorld): HTMLElement {
  const line = el('div', 'sf-shop-gold');
  line.appendChild(resourceDot(ResourceId.GOLD));
  line.appendChild(el('span', '', `Gold: ${Math.floor(world.bank[ResourceId.GOLD])}`));
  return line;
}

function shortStats(def: ItemDef): string {
  const parts: string[] = [];
  for (const key of STAT_ORDER) {
    const v = def.baseStats[key];
    if (v === undefined) continue;
    parts.push(`${STAT_LABELS[key]} ${fmtStat(key, v)}`);
    if (parts.length >= 3) break;
  }
  return parts.join(' · ');
}

function defTooltip(def: ItemDef): HTMLElement {
  const tip = el('div', '');
  const name = el('div', 'sf-tip-name', def.name);
  name.style.color = TIER_COLORS[def.tier];
  tip.appendChild(name);
  tip.appendChild(el('div', 'sf-tip-sub', `${TIER_NAMES[def.tier]} ${SLOT_NAMES[def.slot]}`));
  for (const key of STAT_ORDER) {
    const v = def.baseStats[key];
    if (v === undefined) continue;
    const row = el('div', 'sf-tip-stat');
    row.appendChild(el('span', '', STAT_LABELS[key]));
    row.appendChild(el('span', '', fmtStat(key, v)));
    tip.appendChild(row);
  }
  tip.appendChild(el('div', 'sf-tip-desc', def.desc));
  tip.appendChild(
    el('div', 'sf-tip-hint', 'Base stats — every purchase rolls rarity and ±10% jitter')
  );
  return tip;
}

// ── Blacksmith ──────────────────────────────────────────────────────────────

export const shopPanel: PanelDef = {
  id: 'shop',
  title: 'Blacksmith — Forge Stock',
  className: 'sf-w-shop',
  signature(world) {
    return [
      world.era,
      Math.floor(world.bank[ResourceId.GOLD]),
      world.player.inventory.filter((i) => i === null).length,
    ].join('|');
  },
  render(body, world) {
    body.appendChild(
      el(
        'div',
        'sf-shop-note',
        'Forge luck: every purchase rolls a rarity — Common, Rare, Epic… or Legendary.'
      )
    );
    body.appendChild(goldLine(world));
    const list = el('div', 'sf-shop-list');
    const stock = shopStock(world.era)
      .slice()
      .sort((a, b) => a.tier - b.tier || a.id - b.id);
    const gold = world.bank[ResourceId.GOLD];
    for (const def of stock) {
      const row = el('div', 'sf-shop-row');
      row.appendChild(itemIcon(def, TIER_COLORS[def.tier]));
      const mid = el('div', 'sf-shop-mid');
      const name = el('div', 'sf-shop-name', def.name);
      name.style.color = TIER_COLORS[def.tier];
      mid.appendChild(name);
      mid.appendChild(
        el('div', 'sf-shop-sub', `${TIER_NAMES[def.tier]} ${SLOT_NAMES[def.slot]} · ${shortStats(def)}`)
      );
      row.appendChild(mid);
      const price = el('span', 'sf-price');
      price.appendChild(resourceDot(ResourceId.GOLD));
      price.appendChild(el('span', '', `${def.goldCost}`));
      if (gold < def.goldCost) price.classList.add('lack');
      row.appendChild(price);
      const buy = btn('BUY', 'sm');
      buy.disabled = gold < def.goldCost;
      buy.addEventListener('click', () => enqueueInput({ kind: 'buyItem', defId: def.id }));
      row.appendChild(buy);
      bindTooltip(mid, () => defTooltip(def));
      list.appendChild(row);
    }
    body.appendChild(list);
  },
};

// ── Market ──────────────────────────────────────────────────────────────────

export const marketPanel: PanelDef = {
  id: 'market',
  title: 'Market — Sell Loot',
  className: 'sf-w-shop',
  signature(world) {
    return [
      world.player.inventory.map((i) => (i ? i.uid : '.')).join(','),
      Math.floor(world.bank[ResourceId.GOLD]),
    ].join('|');
  },
  render(body, world) {
    body.appendChild(
      el('div', 'sf-shop-note', 'The locals pay gold for offworld craftsmanship. Click an item to sell it.')
    );
    body.appendChild(goldLine(world));
    const grid = el('div', 'sf-market-grid');
    const inv = world.player.inventory;
    let any = false;
    for (let i = 0; i < inv.length; i++) {
      const idx = i;
      const item = inv[i];
      const slot = el('div', 'sf-market-cell');
      const cell = el('div', 'sf-cell');
      if (item) {
        const def = ITEM_TABLE[item.defId];
        if (def) {
          any = true;
          cell.classList.add('filled');
          cell.appendChild(itemIcon(def, RARITY_COLORS[item.rarity]));
          cell.addEventListener('click', () => enqueueInput({ kind: 'sellItem', invIdx: idx }));
          bindTooltip(cell, () => itemTooltip(world, item, { compare: false, hint: 'Click to sell' }));
          slot.append(cell, el('div', 'sf-market-price', `${sellValue(def, item.rarity)}g`));
          grid.appendChild(slot);
          continue;
        }
      }
      slot.appendChild(cell);
      grid.appendChild(slot);
    }
    body.appendChild(grid);
    if (!any) body.appendChild(el('div', 'sf-shop-note', 'Backpack is empty — go earn some loot.'));
  },
};

// ── Apothecary ──────────────────────────────────────────────────────────────

function potionCard(
  world: SimWorld,
  opts: { greater: boolean; name: string; heal: number; cost: number; owned: number }
): HTMLElement {
  const card = el('div', 'sf-potion-card sf-scanlines');
  card.appendChild(el('div', `sf-potion-flask ${opts.greater ? 'greater' : 'normal'}`));
  const mid = el('div', 'sf-potion-mid');
  mid.appendChild(el('div', 'sf-potion-name', opts.name));
  mid.appendChild(
    el('div', 'sf-potion-sub', `Restores ${opts.heal} HP · shared 1.5s cooldown · owned ×${opts.owned}`)
  );
  card.appendChild(mid);
  const price = el('span', 'sf-price');
  price.appendChild(resourceDot(ResourceId.GOLD));
  price.appendChild(el('span', '', `${opts.cost}`));
  const gold = world.bank[ResourceId.GOLD];
  if (gold < opts.cost) price.classList.add('lack');
  card.appendChild(price);
  const buy = btn('BUY', 'sm');
  const locked = opts.greater && world.era < EraId.ELECTRIC;
  buy.disabled = gold < opts.cost || locked;
  buy.addEventListener('click', () => enqueueInput({ kind: 'buyPotion', greater: opts.greater }));
  card.appendChild(buy);
  if (locked) {
    card.appendChild(
      el('div', 'sf-lock', `Locked — distillation requires the ${ERA_NAMES[EraId.ELECTRIC]}`)
    );
  }
  return card;
}

export const apothecaryPanel: PanelDef = {
  id: 'apothecary',
  title: 'Apothecary — Brews & Nanomeds',
  signature(world) {
    return [
      Math.floor(world.bank[ResourceId.GOLD]),
      world.player.potions,
      world.player.greaterPotions,
      world.era,
    ].join('|');
  },
  render(body, world) {
    body.appendChild(goldLine(world));
    body.appendChild(
      potionCard(world, {
        greater: false,
        name: 'Health Potion',
        heal: PLAYER.POTION_HEAL,
        cost: ECONOMY.POTION_COST,
        owned: world.player.potions,
      })
    );
    body.appendChild(
      potionCard(world, {
        greater: true,
        name: 'Greater Potion',
        heal: PLAYER.GREATER_POTION_HEAL,
        cost: ECONOMY.GREATER_POTION_COST,
        owned: world.player.greaterPotions,
      })
    );
    body.appendChild(
      el('div', 'sf-shop-note', 'Drink with [1] — normal potions are used before greater ones.')
    );
  },
};
