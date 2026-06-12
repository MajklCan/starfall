/**
 * Nearest-interactable detection for the [F] key and the contextual HUD hint:
 * waystone (travel), Blacksmith/Market/Apothecary/Rocket Assembly (shops &
 * rocket), the Prométheus wreck (tech tree) — plus [Q] harvest/smash hints
 * for resource nodes and unopened crates/chests. Owned by the ui agent.
 */

import { Position } from '@sim/components';
import { BUILDING_TABLE } from '@sim/defs/building-defs';
import { BuildingDefId, DecorKind, MapId, NODE_RESOURCE, RESOURCE_NAMES } from '@sim/ids';
import type { SimWorld } from '@sim/types';
import { currentMap, distSq } from '@sim/world';

export interface Interactable {
  panelId: string;
  label: string;
}

/** Q-hint reach (tiles): resource nodes and loot containers near the player. */
const Q_HINT_RANGE = 2.2;

const BUILDING_PANELS: Partial<Record<number, { panel: string; verb: string }>> = {
  [BuildingDefId.BLACKSMITH]: { panel: 'shop', verb: 'Shop' },
  [BuildingDefId.MARKET]: { panel: 'market', verb: 'Trade' },
  [BuildingDefId.APOTHECARY]: { panel: 'apothecary', verb: 'Potions' },
  [BuildingDefId.ROCKET_ASSEMBLY]: { panel: 'rocket', verb: 'Rocket' },
};

interface RangedHit<T> {
  hit: T;
  dSq: number;
}

function playerPos(world: SimWorld): { px: number; py: number } | null {
  const p = world.player;
  if (p.eid < 0 || p.respawnTicks > 0) return null;
  return { px: Position.x[p.eid], py: Position.y[p.eid] };
}

/** Closest F-interactable in range, with its squared distance. */
function nearestInteractableHit(world: SimWorld): RangedHit<Interactable> | null {
  const pos = playerPos(world);
  if (!pos) return null;
  const { px, py } = pos;
  const map = currentMap(world);

  let best: RangedHit<Interactable> | null = null;
  const consider = (x: number, y: number, range: number, hit: Interactable): void => {
    const d = distSq(px, py, x, y);
    if (d <= range * range && (!best || d < best.dSq)) best = { hit, dSq: d };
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

/** Closest interactable in range of the player, or null. Drives the [F] key. */
export function nearestInteractable(world: SimWorld): Interactable | null {
  return nearestInteractableHit(world)?.hit ?? null;
}

/**
 * Closest Q-slashable near the player: a live resource node ("[Q] Harvest
 * Wood") or an unopened crate/chest. Same coordinate convention as
 * combat.applySlash (node/decor x,y vs player center).
 */
function nearestQHint(world: SimWorld): RangedHit<string> | null {
  const pos = playerPos(world);
  if (!pos) return null;
  const { px, py } = pos;
  const map = currentMap(world);
  const rangeSq = Q_HINT_RANGE * Q_HINT_RANGE;

  let best: RangedHit<string> | null = null;
  const consider = (x: number, y: number, label: string): void => {
    const d = distSq(px, py, x, y);
    if (d <= rangeSq && (!best || d < best.dSq)) best = { hit: label, dSq: d };
  };

  for (const node of map.nodes) {
    if (node.hp <= 0 || node.respawnTicks > 0) continue;
    consider(node.x, node.y, `[Q] Harvest ${RESOURCE_NAMES[NODE_RESOURCE[node.kind]]}`);
  }
  for (const dec of map.decorations) {
    if (dec.kind !== DecorKind.CRATE && dec.kind !== DecorKind.CHEST) continue;
    if (dec.opened) continue;
    consider(dec.x, dec.y, dec.kind === DecorKind.CRATE ? '[Q] Smash crate' : '[Q] Break open chest');
  }

  return best;
}

/**
 * HUD hint line text: the nearest F-interactable wins; a [Q] harvest/smash
 * hint shows when no F-interactable is closer. Null when nothing is in reach.
 */
export function contextualHint(world: SimWorld): string | null {
  const f = nearestInteractableHit(world);
  const q = nearestQHint(world);
  if (f && (!q || f.dSq <= q.dSq)) return f.hit.label;
  return q?.hit ?? null;
}
