/**
 * Building defs (production / utility / tech keystones), era multipliers,
 * rocket stage costs, and the shared afford/spend helpers.
 *
 * ⚠ PARTIAL STUB — owned by the `sim-economy` agent (phase 1); replace the
 * table + constants wholesale but KEEP canAfford/spend signatures.
 * Contract: docs/CONTRACTS.md §economy. Index == BuildingDefIdValue.
 */

import { BuildingDefId, EraId, ResourceId, type EraIdValue, type ResourceIdValue } from '../ids';
import type { BuildingDef, SimWorld } from '../types';

export const BUILDING_TABLE: BuildingDef[] = [
  {
    id: BuildingDefId.SHIP_WRECK,
    name: 'Prométheus Wreck',
    kind: 'wreck',
    eraRequired: EraId.MEDIEVAL,
    cost: {},
    footprint: { w: 6, h: 4 },
    uniquePerSave: true,
    desc: 'Home, such as it is. ECHO lives here.',
  },
  {
    id: BuildingDefId.LUMBER_MILL,
    name: 'Lumber Mill',
    kind: 'production',
    eraRequired: EraId.MEDIEVAL,
    cost: { [ResourceId.WOOD]: 30, [ResourceId.STONE]: 10 },
    produces: { resource: ResourceId.WOOD, perMinute: 6 },
    footprint: { w: 2, h: 2 },
    desc: 'Drone-assisted sawmill.',
  },
];

/** Production rate multiplier per unlocked era. */
export const ERA_PRODUCTION_MULT: Record<EraIdValue, number> = {
  0: 1, 1: 1.5, 2: 2, 3: 3, 4: 4, 5: 5,
};

export interface RocketStage {
  name: string;
  cost: Partial<Record<ResourceIdValue, number>>;
}
export const ROCKET_STAGES: RocketStage[] = [
  { name: 'Hull', cost: { [ResourceId.IRON]: 200, [ResourceId.OBSIDIAN]: 80, [ResourceId.SCRAP]: 120 } },
  { name: 'Guidance', cost: { [ResourceId.CRYSTAL]: 150, [ResourceId.SCRAP]: 150, [ResourceId.GOLD]: 800 } },
  { name: 'Fuel', cost: { [ResourceId.SULFUR]: 200, [ResourceId.CRYSTAL]: 100, [ResourceId.OBSIDIAN]: 120 } },
];

// ── Shared helpers (stable API — other modules already use these) ──────────

export function canAfford(world: SimWorld, cost: Partial<Record<ResourceIdValue, number>>): boolean {
  for (const [res, amount] of Object.entries(cost)) {
    if (world.bank[Number(res)] < (amount ?? 0)) return false;
  }
  return true;
}

/** Deduct cost. Caller must canAfford() first. */
export function spend(world: SimWorld, cost: Partial<Record<ResourceIdValue, number>>): void {
  for (const [res, amount] of Object.entries(cost)) {
    world.bank[Number(res)] -= amount ?? 0;
  }
}
