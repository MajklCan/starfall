/**
 * Travel panel (F at a waystone): one card per map with biome blurb,
 * difficulty stars, signature resources and boss status. Owned by the ui agent.
 */

import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { MAP_TABLE } from '@sim/defs/map-defs';
import {
  ALL_MAP_IDS,
  RESOURCE_NAMES,
  ResourceId,
  type MapIdValue,
  type ResourceIdValue,
} from '@sim/ids';
import { enqueueInput } from '../state';
import { el, resourceDot, stars } from './dom';
import { panels, type PanelDef } from './panels';

const MAP_META: Record<MapIdValue, { blurb: string; resources: ResourceIdValue[] }> = {
  0: {
    blurb: 'Temperate valley around the Prométheus wreck. Home, regen, and the build site.',
    resources: [ResourceId.WOOD, ResourceId.STONE, ResourceId.SCRAP],
  },
  1: {
    blurb: 'Dense forest and quiet glades. Wolves, bandits, and something old in the trees.',
    resources: [ResourceId.WOOD, ResourceId.STONE],
  },
  2: {
    blurb: 'Snowfields, ice spikes, a frozen lake. The Jarl does not take guests.',
    resources: [ResourceId.IRON, ResourceId.CRYSTAL],
  },
  3: {
    blurb: 'Dunes over the ruins of a dead dynasty. The tombs are not empty.',
    resources: [ResourceId.SULFUR, ResourceId.GOLD],
  },
  4: {
    blurb: 'Lava channels and black glass. Everything here wants you on fire.',
    resources: [ResourceId.OBSIDIAN],
  },
  5: {
    blurb: 'A drowned Greenwood — black meres and sunken causeways. The old things rotted, not died.',
    resources: [ResourceId.WOOD, ResourceId.STONE],
  },
  6: {
    blurb: "Stacked basalt mesas over bottomless lava chasms. The drake's eyrie. Few climb it twice.",
    resources: [ResourceId.OBSIDIAN, ResourceId.SULFUR],
  },
  7: {
    blurb: 'A walled medieval keep — moat, curtain walls, a cobbled bailey. The Black Castellan holds it, and his garrison holds the wall.',
    resources: [ResourceId.STONE, ResourceId.IRON],
  },
  8: {
    blurb: 'Mawgrove: a canopy maze strangling a lost ziggurat. Stalking cats, blow-dart kin, and the silverback Korrgax — mind the spore clouds.',
    resources: [ResourceId.WOOD, ResourceId.STONE, ResourceId.CRYSTAL],
  },
};

export const travelPanel: PanelDef = {
  id: 'travel',
  title: 'Waystone — Matter Bridge',
  className: 'sf-w-travel',
  signature(world) {
    return [world.mapId, world.bossesKilled.map((b) => (b ? 1 : 0)).join('')].join('|');
  },
  render(body, world) {
    body.appendChild(
      el('div', 'sf-shop-note', "ECHO's matter-bridge links every waystone. Travel is free; survival is not.")
    );
    const grid = el('div', 'sf-travel-grid');
    // Cards are listed in ascending difficulty (BASE = home, then 1…6).
    const ordered = [...ALL_MAP_IDS].sort(
      (a, b) => MAP_TABLE[a].difficulty - MAP_TABLE[b].difficulty
    );
    for (const mapId of ordered) {
      const def = MAP_TABLE[mapId];
      const meta = MAP_META[mapId];
      const here = world.mapId === mapId;
      const card = el('div', `sf-map-card${here ? ' here' : ''}`);

      const head = el('div', 'sf-map-head');
      head.appendChild(el('span', 'sf-map-name', def.name));
      head.appendChild(el('span', 'sf-map-stars', stars(def.difficulty)));
      card.appendChild(head);
      card.appendChild(el('div', 'sf-map-blurb', meta.blurb));

      const res = el('div', 'sf-map-res');
      for (const r of meta.resources) {
        const chip = el('span', 'sf-cost');
        chip.appendChild(resourceDot(r));
        chip.appendChild(el('span', '', RESOURCE_NAMES[r]));
        res.appendChild(chip);
      }
      card.appendChild(res);

      const bossLine = el('div', 'sf-map-boss');
      if (def.boss !== undefined) {
        const bossName = ENEMY_TABLE[def.boss].name;
        bossLine.appendChild(el('span', '', `Boss: ${bossName} — `));
        if (world.bossesKilled[mapId]) bossLine.appendChild(el('span', 'dead', 'DEFEATED ✓'));
        else bossLine.appendChild(el('span', 'alive', '☠ at large'));
      } else {
        bossLine.appendChild(el('span', '', 'No threats. Catch your breath.'));
      }
      card.appendChild(bossLine);

      if (here) {
        card.appendChild(el('div', 'sf-map-here', '· YOU ARE HERE ·'));
      } else {
        card.addEventListener('click', () => {
          enqueueInput({ kind: 'travel', mapId });
          panels.close();
        });
      }
      grid.appendChild(card);
    }
    body.appendChild(grid);
  },
};
