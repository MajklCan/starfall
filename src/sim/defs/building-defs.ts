/**
 * Building defs (production / utility / tech keystones), era multipliers,
 * rocket stage costs, and the shared afford/spend helpers.
 *
 * Owned by the `sim-economy` agent. Contract: docs/CONTRACTS.md §economy.
 * Index == BuildingDefIdValue (verified by buildings.test.ts).
 */

import {
  BuildingDefId,
  EraId,
  ResourceId,
  type BuildingDefIdValue,
  type EraIdValue,
  type ResourceIdValue,
} from '../ids';
import type { BuildingDef, SimWorld } from '../types';

const R = ResourceId;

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

  // ── Production ────────────────────────────────────────────────────────────
  {
    id: BuildingDefId.LUMBER_MILL,
    name: 'Lumber Mill',
    kind: 'production',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 20 },
    produces: { resource: R.WOOD, perMinute: 6 },
    footprint: { w: 2, h: 2 },
    desc: 'Drone-assisted sawmill. A steady trickle of timber, day and night.',
  },
  {
    id: BuildingDefId.STONE_QUARRY,
    name: 'Stone Quarry',
    kind: 'production',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 25 },
    produces: { resource: R.STONE, perMinute: 5 },
    footprint: { w: 2, h: 2 },
    desc: 'Rock-cutter drones chew the hillside into clean blocks.',
  },
  {
    id: BuildingDefId.SALVAGE_YARD,
    name: 'Salvage Yard',
    kind: 'production',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 20, [R.STONE]: 20 },
    produces: { resource: R.SCRAP, perMinute: 3 },
    footprint: { w: 2, h: 2 },
    desc: 'Sorts the Prométheus into spare parts. Painful to watch, vital to have.',
  },
  {
    id: BuildingDefId.IRON_MINE,
    name: 'Iron Mine',
    kind: 'production',
    eraRequired: EraId.STEAM,
    cost: { [R.WOOD]: 60, [R.STONE]: 40, [R.SCRAP]: 10 },
    produces: { resource: R.IRON, perMinute: 4 },
    footprint: { w: 2, h: 2 },
    desc: 'Steam-driven drills bite deep into Aerthos for ore.',
  },
  {
    id: BuildingDefId.CRYSTAL_EXTRACTOR,
    name: 'Crystal Extractor',
    kind: 'production',
    eraRequired: EraId.INDUSTRIAL,
    cost: { [R.WOOD]: 80, [R.IRON]: 60, [R.SCRAP]: 20 },
    produces: { resource: R.CRYSTAL, perMinute: 3 },
    footprint: { w: 2, h: 2 },
    desc: 'A resonance rig that coaxes whole crystal out of the bedrock.',
  },
  {
    id: BuildingDefId.SULFUR_STILL,
    name: 'Sulfur Still',
    kind: 'production',
    eraRequired: EraId.INDUSTRIAL,
    cost: { [R.STONE]: 60, [R.IRON]: 50, [R.SCRAP]: 20 },
    produces: { resource: R.SULFUR, perMinute: 3 },
    footprint: { w: 2, h: 2 },
    desc: 'Condenses volcanic gases into raw industrial chemistry.',
  },
  {
    id: BuildingDefId.OBSIDIAN_BORE,
    name: 'Obsidian Bore',
    kind: 'production',
    eraRequired: EraId.ELECTRIC,
    cost: { [R.IRON]: 80, [R.CRYSTAL]: 40, [R.SCRAP]: 30 },
    produces: { resource: R.OBSIDIAN, perMinute: 2.5 },
    footprint: { w: 2, h: 2 },
    desc: 'An electric auger hot enough to core volcanic glass.',
  },

  // ── Utility ───────────────────────────────────────────────────────────────
  {
    id: BuildingDefId.BLACKSMITH,
    name: 'Blacksmith',
    kind: 'utility',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 30, [R.STONE]: 20 },
    footprint: { w: 2, h: 2 },
    desc: 'Local steel, ECHO blueprints. Arms and armor of every unlocked tier.',
  },
  {
    id: BuildingDefId.MARKET,
    name: 'Market',
    kind: 'utility',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 25, [R.STONE]: 10 },
    footprint: { w: 2, h: 2 },
    desc: 'Trade your loot for gold with some very curious locals.',
  },
  {
    id: BuildingDefId.APOTHECARY,
    name: 'Apothecary',
    kind: 'utility',
    eraRequired: EraId.MEDIEVAL,
    cost: { [R.WOOD]: 30, [R.STONE]: 15 },
    footprint: { w: 2, h: 2 },
    desc: 'Herbal brews with a nanomed kick. Stock up before you venture out.',
  },

  // ── Tech keystones (each advances world.era; one per save) ────────────────
  {
    id: BuildingDefId.STEAM_ENGINE,
    name: 'Steam Engine',
    kind: 'keystone',
    eraRequired: EraId.MEDIEVAL,
    unlocksEra: EraId.STEAM,
    cost: { [R.WOOD]: 120, [R.STONE]: 80, [R.SCRAP]: 40 },
    footprint: { w: 3, h: 3 },
    uniquePerSave: true,
    desc: 'Boiling water moves the world. The first rung of the long ladder home.',
  },
  {
    id: BuildingDefId.FACTORY,
    name: 'Factory',
    kind: 'keystone',
    eraRequired: EraId.STEAM,
    unlocksEra: EraId.INDUSTRIAL,
    cost: { [R.IRON]: 150, [R.WOOD]: 100, [R.SCRAP]: 60 },
    footprint: { w: 3, h: 3 },
    uniquePerSave: true,
    desc: 'Interchangeable parts, relentless lines. Industry comes to Aerthos.',
  },
  {
    id: BuildingDefId.POWER_PLANT,
    name: 'Power Plant',
    kind: 'keystone',
    eraRequired: EraId.INDUSTRIAL,
    unlocksEra: EraId.ELECTRIC,
    cost: { [R.IRON]: 120, [R.CRYSTAL]: 80, [R.SULFUR]: 60, [R.SCRAP]: 80 },
    footprint: { w: 3, h: 3 },
    uniquePerSave: true,
    desc: 'Lightning in a harness. The night shift begins.',
  },
  {
    id: BuildingDefId.DATACENTER,
    name: 'Datacenter',
    kind: 'keystone',
    eraRequired: EraId.ELECTRIC,
    unlocksEra: EraId.INFORMATION,
    cost: { [R.CRYSTAL]: 150, [R.OBSIDIAN]: 100, [R.SCRAP]: 120 },
    footprint: { w: 3, h: 3 },
    uniquePerSave: true,
    desc: 'Enough compute for ECHO to stretch out and think again.',
  },
  {
    id: BuildingDefId.ROCKET_ASSEMBLY,
    name: 'Rocket Assembly',
    kind: 'keystone',
    eraRequired: EraId.INFORMATION,
    unlocksEra: EraId.SPACE,
    cost: { [R.OBSIDIAN]: 150, [R.IRON]: 200, [R.CRYSTAL]: 100, [R.SCRAP]: 200 },
    footprint: { w: 4, h: 4 },
    uniquePerSave: true,
    desc: 'A gantry pointed at the wrong stars, ready to make them right.',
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
  { name: 'Hull', cost: { [R.IRON]: 200, [R.OBSIDIAN]: 80, [R.SCRAP]: 120 } },
  { name: 'Guidance', cost: { [R.CRYSTAL]: 150, [R.SCRAP]: 150, [R.GOLD]: 800 } },
  { name: 'Fuel', cost: { [R.SULFUR]: 200, [R.CRYSTAL]: 100, [R.OBSIDIAN]: 120 } },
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

/** True if at least one building of this def stands at the base. */
export function hasBuilding(world: SimWorld, defId: BuildingDefIdValue): boolean {
  return world.buildings.some((b) => b.defId === defId);
}
