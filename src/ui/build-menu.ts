/**
 * Build menu (B, Crash Site only): card grid over BUILDING_TABLE with cost
 * chips, era/keystone locks and gold "ADVANCES ERA" ribbons. Picking a card
 * arms placement mode — GameScene draws the ghost and pushes the build input.
 * Owned by the ui agent.
 */

import {
  BUILDING_TABLE,
  ERA_PRODUCTION_MULT,
  canAfford,
  hasBuilding,
} from '@sim/defs/building-defs';
import { BuildingDefId, ERA_NAMES, RESOURCE_NAMES } from '@sim/ids';
import type { BuildingDef, SimWorld } from '@sim/types';
import { setPlacementMode } from '../state';
import { costChips, el } from './dom';
import { panels, type PanelDef } from './panels';
import { showToast } from './toasts';

const UTILITY_INFO: Partial<Record<number, string>> = {
  [BuildingDefId.BLACKSMITH]: 'Item shop — stock grows with each era',
  [BuildingDefId.MARKET]: 'Sell loot for gold',
  [BuildingDefId.APOTHECARY]: 'Buy potions',
};

function lockReason(world: SimWorld, def: BuildingDef): { text: string; built: boolean } | null {
  if (def.uniquePerSave && hasBuilding(world, def.id)) return { text: 'BUILT ✓', built: true };
  if (world.era < def.eraRequired) {
    return { text: `Locked — requires ${ERA_NAMES[def.eraRequired]}`, built: false };
  }
  if (def.kind === 'keystone' && def.unlocksEra !== undefined) {
    const target = def.unlocksEra - 1;
    const prev = BUILDING_TABLE.find((d) => d.kind === 'keystone' && d.unlocksEra === target);
    if (prev && !hasBuilding(world, prev.id)) {
      return { text: `Locked — build the ${prev.name} first`, built: false };
    }
  }
  return null;
}

function buildCard(world: SimWorld, def: BuildingDef): HTMLElement {
  const card = el('div', 'sf-card');
  if (def.kind === 'keystone') {
    card.classList.add('keystone');
    if (def.unlocksEra !== undefined) {
      card.appendChild(el('div', 'sf-ribbon', `ADVANCES ERA → ${ERA_NAMES[def.unlocksEra]}`));
    }
  }
  card.appendChild(el('div', 'sf-card-name', def.name));

  let info: string;
  if (def.produces) {
    const rate = def.produces.perMinute * ERA_PRODUCTION_MULT[world.era];
    info = `+${Math.round(rate * 10) / 10} ${RESOURCE_NAMES[def.produces.resource]} / min`;
  } else if (def.kind === 'keystone' && def.unlocksEra !== undefined) {
    info = `Unlocks the ${ERA_NAMES[def.unlocksEra]}`;
  } else {
    info = UTILITY_INFO[def.id] ?? '';
  }
  card.appendChild(el('div', 'sf-card-info', info));
  card.appendChild(el('div', 'sf-card-desc', def.desc));
  card.appendChild(costChips(def.cost, world));

  const lock = lockReason(world, def);
  if (lock) {
    card.classList.add('locked');
    card.appendChild(el('div', `sf-lock${lock.built ? ' built' : ''}`, lock.text));
  } else if (!canAfford(world, def.cost)) {
    card.classList.add('poor');
    card.addEventListener('click', () => showToast('Not enough resources.', true));
  } else {
    card.classList.add('ready');
    card.addEventListener('click', () => {
      setPlacementMode(def.id);
      panels.close();
      showToast(`Placing ${def.name} — click a clear spot · right-click cancels`);
    });
  }
  return card;
}

/** Armed on open/close so the lack-pulse plays once per open, not per re-render. */
let pulseArmed = true;

export const buildPanel: PanelDef = {
  id: 'build',
  title: 'Build — Crash Site',
  className: 'sf-w-build',
  signature(world) {
    return [
      world.era,
      world.buildings.map((b) => b.defId).join(','),
      world.bank.map((v) => Math.floor(v)).join(','),
    ].join('|');
  },
  render(body, world) {
    if (world.buildings.length === 0) {
      body.appendChild(
        el('div', 'sf-build-empty', 'Start with a Lumber Mill — slash trees if you are short on Wood.')
      );
    }
    const grid = el('div', 'sf-build-grid');
    if (pulseArmed) {
      // First render of this open: pulse unaffordable cost chips so the blocker pops.
      grid.classList.add('pulse-open');
      pulseArmed = false;
    }
    for (const def of BUILDING_TABLE) {
      if (def.kind === 'wreck') continue;
      grid.appendChild(buildCard(world, def));
    }
    body.appendChild(grid);
  },
  onClose() {
    pulseArmed = true;
  },
};
