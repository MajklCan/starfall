/**
 * F-key shop panels: Blacksmith (era-gated stock, rarity-gamble buys),
 * Market (sell inventory loot), Apothecary (potions, greater = Electric+).
 * Owned by the ui agent.
 */

import { ITEM_TABLE, RARITY_COLORS, TIER_COLORS, sellValue, shopStock } from '@sim/defs/item-defs';
import { potionCount, shopPotions } from '@sim/defs/potion-defs';
import {
  RARITY_NAMES,
  ResourceId,
  SlotId,
  SLOT_NAMES,
  TIER_NAMES,
  type SlotIdValue,
} from '@sim/ids';
import type { ItemDef, ItemStats, PotionDef, PotionKind, SimWorld } from '@sim/types';
import { enqueueInput } from '../state';
import {
  STAT_LABELS,
  STAT_ORDER,
  bindTooltip,
  btn,
  el,
  fmtStat,
  fmtStatDiff,
  itemIcon,
  resourceDot,
} from './dom';
import { itemTooltip, weaponEffectText } from './inventory-ui';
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

function defTooltip(world: SimWorld, def: ItemDef): HTMLElement {
  const tip = el('div', '');
  const name = el('div', 'sf-tip-name', def.name);
  name.style.color = TIER_COLORS[def.tier];
  tip.appendChild(name);
  tip.appendChild(el('div', 'sf-tip-sub', `${TIER_NAMES[def.tier]} ${SLOT_NAMES[def.slot]}`));

  // Compare the shop item's BASE stats against whatever is equipped in its
  // slot, just like the inventory tooltip — ▲ green / ▼ red deltas.
  const equipped = world.player.equipment[def.slot] ?? null;
  for (const key of STAT_ORDER) {
    const own = def.baseStats[key];
    const other = equipped?.stats[key];
    if (own === undefined && other === undefined) continue;
    const v = own ?? 0;
    const row = el('div', 'sf-tip-stat');
    row.appendChild(el('span', '', STAT_LABELS[key as keyof ItemStats]));
    const right = el('span', '', fmtStat(key, v));
    row.appendChild(right);
    if (equipped) {
      const d = v - (other ?? 0);
      if (Math.abs(d) > 1e-9) {
        right.appendChild(
          el(
            'span',
            `sf-tip-diff ${d > 0 ? 'up' : 'down'}`,
            ` ${d > 0 ? '▲' : '▼'}${fmtStatDiff(key, d)}`
          )
        );
      }
    }
    tip.appendChild(row);
  }

  const fx = weaponEffectText(def);
  if (fx) {
    const row = el('div', 'sf-tip-effect', `✦ ${fx}`);
    row.style.color = '#7fd4ff';
    row.style.fontWeight = '600';
    tip.appendChild(row);
  }

  // What the deltas are measured against.
  if (equipped) {
    const eqDef = ITEM_TABLE[equipped.defId];
    tip.appendChild(
      el('div', 'sf-tip-sub', `▲▼ vs equipped: ${eqDef?.name ?? '—'} (${RARITY_NAMES[equipped.rarity]})`)
    );
  } else {
    tip.appendChild(el('div', 'sf-tip-sub', `${SLOT_NAMES[def.slot]} slot is empty — pure upgrade`));
  }

  tip.appendChild(el('div', 'sf-tip-desc', def.desc));
  tip.appendChild(
    el('div', 'sf-tip-hint', 'Base stats — every purchase rolls rarity and ±10% jitter')
  );
  return tip;
}

// ── Blacksmith ──────────────────────────────────────────────────────────────

/** Forge browsing categories (tabs). `slots: null` = everything. */
type ShopCatId = 'all' | 'weapon' | 'bow' | 'armor' | 'trinket';
interface ShopCat {
  id: ShopCatId;
  label: string;
  slots: SlotIdValue[] | null;
}
const SHOP_CATS: ShopCat[] = [
  { id: 'all', label: 'All', slots: null },
  { id: 'weapon', label: 'Weapons', slots: [SlotId.WEAPON] },
  { id: 'bow', label: 'Bows', slots: [SlotId.BOW] },
  { id: 'armor', label: 'Armor', slots: [SlotId.HELMET, SlotId.ARMOR, SlotId.BOOTS] },
  { id: 'trinket', label: 'Trinkets', slots: [SlotId.RING, SlotId.AMULET] },
];
/** Persisted across re-renders (and re-opens) so the forge remembers your tab. */
let activeShopCat: ShopCatId = 'all';

function catMatches(cat: ShopCat, def: ItemDef): boolean {
  return cat.slots === null || cat.slots.includes(def.slot);
}

/** A gear card: icon, name + effect badge, tier/slot, key stats, price + BUY. */
function shopCard(world: SimWorld, def: ItemDef): HTMLElement {
  const gold = world.bank[ResourceId.GOLD];
  const affordable = gold >= def.goldCost;
  const card = el('div', 'sf-shop-card');
  if (def.weapon) card.classList.add('special');
  if (!affordable) card.classList.add('cant');

  const top = el('div', 'sf-shop-card-top');
  top.appendChild(itemIcon(def, TIER_COLORS[def.tier]));
  const titles = el('div', 'sf-shop-card-titles');
  const name = el('div', 'sf-shop-card-name', def.name);
  name.style.color = TIER_COLORS[def.tier];
  titles.appendChild(name);
  const tierLine = el('div', 'sf-shop-card-tier');
  const dot = el('span', 'sf-tier-dot');
  dot.style.background = TIER_COLORS[def.tier];
  tierLine.append(dot, el('span', '', `${TIER_NAMES[def.tier]} ${SLOT_NAMES[def.slot]}`));
  titles.appendChild(tierLine);
  top.appendChild(titles);
  card.appendChild(top);

  if (def.weapon?.label) {
    card.appendChild(el('div', 'sf-shop-card-fx', `✦ ${def.weapon.label}`));
  }
  card.appendChild(el('div', 'sf-shop-card-stats', shortStats(def)));

  const foot = el('div', 'sf-shop-card-foot');
  const price = el('span', 'sf-price');
  price.appendChild(resourceDot(ResourceId.GOLD));
  price.appendChild(el('span', '', `${def.goldCost}`));
  if (!affordable) price.classList.add('lack');
  const buy = btn('BUY', 'sm gold');
  buy.disabled = !affordable;
  buy.addEventListener('click', () => enqueueInput({ kind: 'buyItem', defId: def.id }));
  foot.append(price, buy);
  card.appendChild(foot);

  bindTooltip(card, () => defTooltip(world, def));
  return card;
}

export const shopPanel: PanelDef = {
  id: 'shop',
  title: 'Blacksmith — Forge Stock',
  className: 'sf-w-shop',
  signature(world) {
    return [
      world.era,
      Math.floor(world.bank[ResourceId.GOLD]),
      world.player.inventory.filter((i) => i === null).length,
      activeShopCat,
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

    const stock = shopStock(world.era)
      .slice()
      .sort((a, b) => a.tier - b.tier || a.slot - b.slot || a.id - b.id);

    // Category tabs (with live counts). Clicking flips activeShopCat; the
    // signature change re-renders the body on the next frame.
    const tabs = el('div', 'sf-shop-tabs');
    for (const cat of SHOP_CATS) {
      const n = stock.filter((d) => catMatches(cat, d)).length;
      const tab = el('button', 'sf-shop-tab' + (cat.id === activeShopCat ? ' active' : ''));
      tab.appendChild(el('span', '', cat.label));
      tab.appendChild(el('span', 'sf-tab-count', `${n}`));
      tab.addEventListener('click', () => {
        activeShopCat = cat.id;
      });
      tabs.appendChild(tab);
    }
    body.appendChild(tabs);

    const cat = SHOP_CATS.find((c) => c.id === activeShopCat) ?? SHOP_CATS[0];
    const shown = stock.filter((d) => catMatches(cat, d));
    const grid = el('div', 'sf-shop-grid');
    for (const def of shown) grid.appendChild(shopCard(world, def));
    body.appendChild(grid);
    if (shown.length === 0) {
      body.appendChild(el('div', 'sf-shop-note', 'Nothing in this category yet — advance an era to unlock more.'));
    }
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
          cell.appendChild(itemIcon(def, TIER_COLORS[def.tier], RARITY_COLORS[item.rarity]));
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

/** One-line effect summary for a potion card. */
function potionEffectText(def: PotionDef): string {
  if (def.kind === 'heal') return `Restores ${def.heal} HP`;
  if (def.kind === 'buff' && def.buff) {
    const b = def.buff;
    const parts: string[] = [];
    if (b.damageMul) parts.push(`+${Math.round((b.damageMul - 1) * 100)}% damage`);
    if (b.attackSpeedAdd) parts.push(`+${Math.round(b.attackSpeedAdd * 100)}% atk spd`);
    if (b.critAdd) parts.push(`+${Math.round(b.critAdd * 100)}% crit`);
    if (b.moveSpeedAdd) parts.push(`+${b.moveSpeedAdd} move spd`);
    if (b.armorAdd) parts.push(`+${b.armorAdd} armor`);
    if (b.hpRegenAdd) parts.push(`+${b.hpRegenAdd}/s regen`);
    if (b.projectileSpeedAdd) parts.push(`+${b.projectileSpeedAdd} shot spd`);
    if (b.cleanse) parts.push('cleanse');
    return `${parts.join(' · ')} · ${b.durationS}s`;
  }
  if (def.kind === 'throw' && def.throw) {
    const t = def.throw;
    const parts = [`${t.damage} blast`, `r${t.radius}`];
    if (t.burn) parts.push('ignite');
    if (t.slow) parts.push('chill');
    if (t.knockback) parts.push('knockback');
    if (t.linger) parts.push(`${t.linger.durationS}s cloud`);
    return parts.join(' · ');
  }
  return def.label ?? '';
}

function potionCard(world: SimWorld, def: PotionDef): HTMLElement {
  const card = el('div', 'sf-potion-card sf-scanlines');
  const flask = el('div', 'sf-potion-flask');
  flask.style.background = def.color; // tint the bottle to the brew
  card.appendChild(flask);

  const mid = el('div', 'sf-potion-mid');
  const name = el('div', 'sf-potion-name', def.name);
  name.style.color = def.color;
  mid.appendChild(name);
  mid.appendChild(
    el('div', 'sf-potion-sub', `${potionEffectText(def)} · owned ×${potionCount(world.player, def.id)}`)
  );
  card.appendChild(mid);

  const price = el('span', 'sf-price');
  price.appendChild(resourceDot(ResourceId.GOLD));
  price.appendChild(el('span', '', `${def.goldCost}`));
  const gold = world.bank[ResourceId.GOLD];
  if (gold < def.goldCost) price.classList.add('lack');
  card.appendChild(price);

  const buy = btn('BUY', 'sm');
  buy.disabled = gold < def.goldCost;
  buy.addEventListener('click', () => enqueueInput({ kind: 'buyPotionId', potionId: def.id }));
  card.appendChild(buy);
  return card;
}

const POTION_SECTIONS: Array<{ kind: PotionKind; title: string; hint: string }> = [
  { kind: 'heal', title: 'Healing Brews', hint: 'Drink with [1] — basic before greater.' },
  { kind: 'buff', title: 'Tonics & Elixirs', hint: 'Drink from the belt ([2]–[6]); the effect is timed.' },
  { kind: 'throw', title: 'Thrown Flasks', hint: 'On the belt ([2]–[6]); hurl at the cursor for an area effect.' },
];

export const apothecaryPanel: PanelDef = {
  id: 'apothecary',
  title: 'Apothecary — Brews & Nanomeds',
  signature(world) {
    const counts = shopPotions(world.era).map((d) => potionCount(world.player, d.id)).join(',');
    return [Math.floor(world.bank[ResourceId.GOLD]), world.era, counts].join('|');
  },
  render(body, world) {
    body.appendChild(goldLine(world));
    const stock = shopPotions(world.era);
    for (const section of POTION_SECTIONS) {
      const group = stock.filter((d) => d.kind === section.kind);
      if (group.length === 0) continue;
      body.appendChild(el('div', 'sf-potion-section', section.title));
      for (const def of group) body.appendChild(potionCard(world, def));
      body.appendChild(el('div', 'sf-shop-note', section.hint));
    }
    body.appendChild(
      el('div', 'sf-shop-note', 'Distill more potions by advancing the eras — the shelves grow with the age.')
    );
  },
};
