/**
 * Tech-tree panel (F at the wreck) — the era ladder doubles as the quest log,
 * with ECHO mission-log flavor per era and the rocket stages once SPACE is
 * reached. Plus the Rocket Assembly panel (staged builds + LAUNCH).
 * Owned by the ui agent.
 */

import {
  BUILDING_TABLE,
  ROCKET_STAGES,
  canAfford,
  hasBuilding,
} from '@sim/defs/building-defs';
import { ERA_NAMES, EraId, type EraIdValue } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { enqueueInput } from '../state';
import { btn, costChips, el } from './dom';
import type { PanelDef } from './panels';

const ERA_LOGS: Record<EraIdValue, string> = {
  0: 'LOG 001 // Crash confirmed. Assets: one engineer, one data-slate, a planet of iron and superstition. Objective: everything.',
  1: 'LOG 014 // Boil water, move the world. The locals call it dragon-breath. I call it phase one.',
  2: 'LOG 042 // Assembly lines among the meadows. The blacksmith guild filed a complaint. Output doubled anyway.',
  3: 'LOG 077 // Current flowing. Aerthos gets its first night shift — and I stop running on borrowed power.',
  4: 'LOG 102 // Compute at last. Star charts uploading. There you are, Earth. You moved.',
  5: 'LOG 130 // A gantry under wrong stars. Three stages between us and home: Hull, Guidance, Fuel.',
};

function keystoneFor(era: EraIdValue) {
  return BUILDING_TABLE.find((d) => d.kind === 'keystone' && d.unlocksEra === era);
}

function rocketStagesEl(world: SimWorld, withActions: boolean): HTMLElement {
  const wrap = el('div', 'sf-rocket');
  ROCKET_STAGES.forEach((stage, i) => {
    const done = world.rocket.stage > i;
    const current = world.rocket.stage === i;
    const row = el('div', `sf-rocket-row ${done ? 'done' : current ? 'now' : 'locked'}`);
    row.appendChild(el('div', 'sf-rocket-name', `${i + 1}. ${stage.name}`));
    if (done) {
      row.appendChild(el('div', 'sf-rocket-status', '✓ COMPLETE'));
    } else {
      row.appendChild(costChips(stage.cost, world));
      if (current && withActions) {
        const build = btn('BUILD STAGE', 'sm gold');
        build.disabled = !canAfford(world, stage.cost);
        build.addEventListener('click', () => enqueueInput({ kind: 'buildRocketStage' }));
        row.appendChild(build);
      } else if (!current) {
        row.appendChild(el('div', 'sf-rocket-status dim', 'awaiting previous stage'));
      }
    }
    wrap.appendChild(row);
  });
  return wrap;
}

function eraSignature(world: SimWorld): string {
  return [
    world.era,
    world.buildings.map((b) => b.defId).join(','),
    world.rocket.stage,
    world.rocket.launched ? 1 : 0,
    world.bank.map((v) => Math.floor(v)).join(','),
  ].join('|');
}

export const techPanel: PanelDef = {
  id: 'tech',
  title: 'Prométheus — Tech Tree & Mission Log',
  className: 'sf-w-tech',
  signature: eraSignature,
  render(body, world) {
    for (let e = 0; e <= 5; e++) {
      const era = e as EraIdValue;
      const row = el('div', 'sf-era-row');
      if (world.era >= era) row.classList.add('lit');
      if (world.era === era) row.classList.add('now');

      const head = el('div', 'sf-era-head');
      head.appendChild(el('span', 'sf-era-name', ERA_NAMES[era]));
      if (world.era === era) head.appendChild(el('span', 'sf-era-tag', 'CURRENT'));
      row.appendChild(head);
      row.appendChild(el('div', 'sf-era-log', ERA_LOGS[era]));

      if (era > 0) {
        const ks = keystoneFor(era);
        if (ks) {
          const line = el('div', 'sf-keystone');
          if (hasBuilding(world, ks.id)) {
            line.classList.add('done');
            line.textContent = `✓ ${ks.name} — built`;
          } else if (world.era >= ks.eraRequired) {
            line.classList.add('avail');
            line.appendChild(el('span', '', `◆ ${ks.name} — ready to build ([B] menu)`));
            line.appendChild(costChips(ks.cost, world));
          } else {
            line.classList.add('locked');
            line.textContent = `◇ ${ks.name} — requires the ${ERA_NAMES[ks.eraRequired]}`;
          }
          row.appendChild(line);
        }
      }
      body.appendChild(row);
    }

    if (world.era >= EraId.SPACE) {
      body.appendChild(el('div', 'sf-col-head', 'Rocket — final ascent'));
      body.appendChild(rocketStagesEl(world, false));
      body.appendChild(
        el('div', 'sf-shop-note', 'Build stages at the Rocket Assembly gantry (F nearby).')
      );
    }
  },
};

export const rocketPanel: PanelDef = {
  id: 'rocket',
  title: 'Rocket Assembly — Gantry',
  signature: eraSignature,
  render(body, world) {
    body.appendChild(
      el('div', 'sf-shop-note', 'Three staged builds: Hull → Guidance → Fuel. Then we light it.')
    );
    body.appendChild(rocketStagesEl(world, true));
    if (world.rocket.stage >= 3 && !world.rocket.launched) {
      const launch = btn('· LAUNCH ·', 'gold launch');
      launch.addEventListener('click', () => enqueueInput({ kind: 'launchRocket' }));
      body.appendChild(launch);
    }
    if (world.rocket.launched) {
      body.appendChild(el('div', 'sf-rocket-status', 'LAUNCHED — mission complete'));
    }
  },
};
