/**
 * Always-on HUD: player plate (HP/XP/level/potions), 8-resource bar + era
 * chip, boss bar, contextual interaction hint, hotkey chips. Pure read-only —
 * updated every render frame from the SimWorld snapshot. Owned by the ui agent.
 */

import { Health } from '@sim/components';
import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { MAP_TABLE } from '@sim/defs/map-defs';
import { beltPotions, potionCount, potionDef } from '@sim/defs/potion-defs';
import { ERA_NAMES, RESOURCE_COUNT, RESOURCE_NAMES, type ResourceIdValue } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { PLAYER, SIM, xpForLevel } from '../config';
import { getPlacementMode, isBossVisible } from '../state';
import { el, keyChip, resourceDot } from './dom';
import { contextualHint } from './interact';

/** Belt hotkeys 2–6 map to owned utility potions in catalog order. */
const BELT_KEYS = ['2', '3', '4', '5', '6'];

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function setWidth(node: HTMLElement, frac: number): void {
  const w = `${(Math.max(0, Math.min(1, frac)) * 100).toFixed(1)}%`;
  if (node.style.width !== w) node.style.width = w;
}

export class Hud {
  private readonly root: HTMLElement;
  private resIconsUpgraded = false;
  private readonly hpFill: HTMLElement;
  private readonly hpText: HTMLElement;
  private readonly stamFill: HTMLElement;
  private readonly xpFill: HTMLElement;
  private readonly levelEl: HTMLElement;
  private readonly potionCount: HTMLElement;
  private readonly greaterWrap: HTMLElement;
  private readonly greaterCount: HTMLElement;
  private readonly beltEl: HTMLElement;
  private readonly buffsEl: HTMLElement;
  private beltSig = '';
  private buffSig = '';
  private readonly resCounts: HTMLElement[] = [];
  private readonly eraEl: HTMLElement;
  private readonly bossWrap: HTMLElement;
  private readonly bossName: HTMLElement;
  private readonly bossFill: HTMLElement;
  private readonly hintEl: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    // Top-left player plate.
    const plate = el('div', 'hud-plate sf-scanlines');
    const nameRow = el('div', 'hud-name-row');
    nameRow.appendChild(el('span', 'hud-name', 'KAEL VEYRA'));
    this.levelEl = el('span', 'hud-level', 'LV 1');
    nameRow.appendChild(this.levelEl);
    plate.appendChild(nameRow);

    const hpBar = el('div', 'sf-bar hp');
    this.hpFill = el('div', 'sf-bar-fill hp');
    this.hpText = el('span', 'sf-bar-text');
    hpBar.append(this.hpFill, this.hpText);
    plate.appendChild(hpBar);

    // Stamina (dash) bar — yellow, directly under the health bar.
    const staminaBar = el('div', 'sf-bar stamina');
    this.stamFill = el('div', 'sf-bar-fill stamina');
    staminaBar.appendChild(this.stamFill);
    plate.appendChild(staminaBar);

    const xpBar = el('div', 'sf-bar xp');
    this.xpFill = el('div', 'sf-bar-fill xp');
    xpBar.appendChild(this.xpFill);
    plate.appendChild(xpBar);

    const potions = el('div', 'hud-potions');
    potions.appendChild(el('span', 'sf-key', '1'));
    potions.appendChild(el('span', 'hud-potion-flask'));
    this.potionCount = el('span', '', '×1');
    potions.appendChild(this.potionCount);
    this.greaterWrap = el('span', 'hud-potions hidden');
    this.greaterWrap.appendChild(el('span', 'hud-potion-flask greater'));
    this.greaterCount = el('span', '', '×0');
    this.greaterWrap.appendChild(this.greaterCount);
    potions.appendChild(this.greaterWrap);
    plate.appendChild(potions);

    // Active drink-buff timers + the throw/buff belt (keys 2–6).
    this.buffsEl = el('div', 'hud-buffs hidden');
    plate.appendChild(this.buffsEl);
    this.beltEl = el('div', 'hud-belt hidden');
    plate.appendChild(this.beltEl);

    root.appendChild(plate);

    // Top-center resource bar.
    const res = el('div', 'hud-res sf-scanlines');
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      const r = i as ResourceIdValue;
      const cell = el('span', 'hud-res-cell');
      cell.title = RESOURCE_NAMES[r];
      cell.appendChild(resourceDot(r));
      const count = el('span', 'hud-res-count', '0');
      cell.appendChild(count);
      this.resCounts.push(count);
      res.appendChild(cell);
    }
    this.eraEl = el('span', 'hud-era', ERA_NAMES[0]);
    res.appendChild(this.eraEl);
    root.appendChild(res);

    // Boss bar (under the resource bar).
    this.bossWrap = el('div', 'hud-boss hidden');
    this.bossName = el('div', 'hud-boss-name');
    const bossBar = el('div', 'sf-bar');
    this.bossFill = el('div', 'sf-bar-fill boss');
    bossBar.appendChild(this.bossFill);
    this.bossWrap.append(this.bossName, bossBar);
    root.appendChild(this.bossWrap);

    // Bottom-center contextual hint.
    this.hintEl = el('div', 'hud-hint hidden');
    root.appendChild(this.hintEl);

    // Bottom-right hotkey chips.
    const keys = el('div', 'hud-keys');
    keys.appendChild(keyChip('Q', 'Slash'));
    keys.appendChild(keyChip('E', 'Shoot'));
    keys.appendChild(keyChip('1-6', 'Brews'));
    keys.appendChild(keyChip('I', 'Bag'));
    keys.appendChild(keyChip('B', 'Build'));
    keys.appendChild(keyChip('F', 'Use'));
    keys.appendChild(keyChip('?', 'Help'));
    root.appendChild(keys);
  }

  update(world: SimWorld): void {
    const p = world.player;

    // The HUD is built before Phaser bakes textures — upgrade the fallback
    // resource dots to voxel icons once the texture bridge resolves.
    if (!this.resIconsUpgraded) {
      const dots = this.root.querySelectorAll('.hud-res-cell .sf-dot');
      if (dots.length > 0) {
        let upgraded = 0;
        dots.forEach((dot, idx) => {
          const fresh = resourceDot(idx as ResourceIdValue);
          if (fresh.tagName === 'IMG') {
            dot.replaceWith(fresh);
            upgraded++;
          }
        });
        if (upgraded === dots.length) this.resIconsUpgraded = true;
      } else {
        this.resIconsUpgraded = true;
      }
    }

    // HP / level / XP.
    const maxHp = Math.max(1, world.stats.maxHp);
    const hp = Math.max(0, Math.min(maxHp, Health.hp[p.eid]));
    setWidth(this.hpFill, hp / maxHp);
    setText(this.hpText, `${Math.ceil(hp)} / ${Math.round(maxHp)}`);
    setWidth(this.stamFill, p.stamina / Math.max(1, world.stats.maxStamina));
    setText(this.levelEl, `LV ${p.level}`);
    if (p.level >= PLAYER.LEVEL_CAP) setWidth(this.xpFill, 1);
    else setWidth(this.xpFill, p.xp / Math.max(1, xpForLevel(p.level)));

    // Potions.
    setText(this.potionCount, `×${p.potions}`);
    this.greaterWrap.classList.toggle('hidden', p.greaterPotions <= 0);
    setText(this.greaterCount, `×${p.greaterPotions}`);

    // Active drink-buff timers (rebuilt only when the set or whole-second
    // countdown changes — cheap and flicker-free).
    const buffSig = p.activeBuffs.map((b) => `${b.id}:${Math.ceil(b.ticksLeft / SIM.TICK_HZ)}`).join(',');
    if (buffSig !== this.buffSig) {
      this.buffSig = buffSig;
      this.buffsEl.replaceChildren();
      for (const b of p.activeBuffs) {
        const def = potionDef(b.id);
        if (!def) continue;
        const chip = el('div', 'hud-buff', `${def.label ?? def.name} ${Math.ceil(b.ticksLeft / SIM.TICK_HZ)}s`);
        chip.style.color = def.color;
        chip.style.borderColor = def.color;
        this.buffsEl.appendChild(chip);
      }
      this.buffsEl.classList.toggle('hidden', p.activeBuffs.length === 0);
    }

    // Utility belt (keys 2–6): owned buffs + flasks, rebuilt on count change.
    const belt = beltPotions(p);
    const beltSig = belt.map((d) => `${d.id}:${potionCount(p, d.id)}`).join(',');
    if (beltSig !== this.beltSig) {
      this.beltSig = beltSig;
      this.beltEl.replaceChildren();
      belt.slice(0, BELT_KEYS.length).forEach((def, i) => {
        const slot = el('div', 'hud-belt-slot');
        const how = def.kind === 'throw' ? 'throw at cursor' : 'drink';
        slot.title = `${def.name}${def.label ? ` — ${def.label}` : ''} (${how})`;
        slot.appendChild(el('span', 'sf-key', BELT_KEYS[i]));
        const flask = el('span', 'hud-belt-flask' + (def.kind === 'throw' ? ' throw' : ''));
        flask.style.background = def.color;
        slot.appendChild(flask);
        slot.appendChild(el('span', 'hud-belt-count', `×${potionCount(p, def.id)}`));
        this.beltEl.appendChild(slot);
      });
      this.beltEl.classList.toggle('hidden', belt.length === 0);
    }

    // Resources + era.
    for (let i = 0; i < RESOURCE_COUNT; i++) {
      setText(this.resCounts[i], `${Math.floor(world.bank[i])}`);
    }
    setText(this.eraEl, ERA_NAMES[world.era]);

    // Boss bar — shown only while the boss is alive AND on screen (GameScene
    // computes visibility), so it appears when you can see the boss rather than
    // the instant it spawns across the map.
    const bossKind = MAP_TABLE[world.mapId]?.boss;
    if (world.bossEid !== -1 && bossKind !== undefined && isBossVisible()) {
      this.bossWrap.classList.remove('hidden');
      setText(this.bossName, `☠ ${ENEMY_TABLE[bossKind].name}`);
      const max = Math.max(1, Health.max[world.bossEid]);
      setWidth(this.bossFill, Health.hp[world.bossEid] / max);
    } else {
      this.bossWrap.classList.add('hidden');
    }

    // Contextual hint.
    let hint = '';
    if (getPlacementMode() !== null) {
      hint = 'Click to place — right-click to cancel';
    } else if (p.respawnTicks === 0) {
      hint = contextualHint(world) ?? '';
    }
    this.hintEl.classList.toggle('hidden', hint === '');
    setText(this.hintEl, hint);
  }
}
