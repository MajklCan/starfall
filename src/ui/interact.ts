/**
 * Nearest-interactable detection for the [F] key and the contextual HUD hint:
 * waystone (travel), Blacksmith/Market/Apothecary/Rocket Assembly (shops &
 * rocket), the Prométheus wreck (tech tree). Owned by the ui agent.
 */

import { Position } from '@sim/components';
import { BUILDING_TABLE } from '@sim/defs/building-defs';
import { BuildingDefId, MapId } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { currentMap, distSq } from '@sim/world';

export interface Interactable {
  panelId: string;
  label: string;
}

const BUILDING_PANELS: Partial<Record<number, { panel: string; verb: string }>> = {
  [BuildingDefId.BLACKSMITH]: { panel: 'shop', verb: 'Shop' },
  [BuildingDefId.MARKET]: { panel: 'market', verb: 'Trade' },
  [BuildingDefId.APOTHECARY]: { panel: 'apothecary', verb: 'Potions' },
  [BuildingDefId.ROCKET_ASSEMBLY]: { panel: 'rocket', verb: 'Rocket' },
};

/** Closest interactable in range of the player, or null. */
export function nearestInteractable(world: SimWorld): Interactable | null {
  const p = world.player;
  if (p.eid < 0 || p.respawnTicks > 0) return null;
  const px = Position.x[p.eid];
  const py = Position.y[p.eid];
  const map = currentMap(world);

  let best: Interactable | null = null;
  let bestD = Infinity;
  const consider = (x: number, y: number, range: number, hit: Interactable): void => {
    const d = distSq(px, py, x, y);
    if (d <= range * range && d < bestD) {
      bestD = d;
      best = hit;
    }
  };

  consider(map.waystone.x + 0.5, map.waystone.y + 0.5, 2.5, {
    panelId: 'travel',
    label: '[F] Travel — Waystone',
  });

  if (world.mapId === MapId.BASE) {
    if (map.wreck) {
      // Wreck footprint is 6×4 — interact from its center.
      consider(map.wreck.x + 3, map.wreck.y + 2, 3, {
        panelId: 'tech',
        label: '[F] Tech Tree — Prométheus Wreck',
      });
    }
    for (const b of world.buildings) {
      const route = BUILDING_PANELS[b.defId];
      if (!route) continue;
      const def = BUILDING_TABLE[b.defId];
      consider(b.x + def.footprint.w / 2, b.y + def.footprint.h / 2, 2.5, {
        panelId: route.panel,
        label: `[F] ${route.verb} — ${def.name}`,
      });
    }
  }

  return best;
}
