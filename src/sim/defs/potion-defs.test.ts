import { describe, expect, it } from 'vitest';
import { EraId } from '../ids';
import type { PlayerState } from '../types';
import {
  POTION_GREATER_HEALTH_ID,
  POTION_HEALTH_ID,
  POTION_TABLE,
  addPotion,
  beltPotions,
  potionCount,
  shopPotions,
} from './potion-defs';

/** Minimal player stub for the count/belt helpers. */
function stubPlayer(): PlayerState {
  return {
    potions: 0,
    greaterPotions: 0,
    potionCounts: {},
  } as unknown as PlayerState;
}

describe('POTION_TABLE catalog invariants', () => {
  it('ids equal indices and the two heals are stable at 0/1', () => {
    POTION_TABLE.forEach((d, i) => expect(d.id).toBe(i));
    expect(POTION_HEALTH_ID).toBe(0);
    expect(POTION_GREATER_HEALTH_ID).toBe(1);
    expect(POTION_TABLE[0].kind).toBe('heal');
    expect(POTION_TABLE[0].legacy).toBe('potions');
    expect(POTION_TABLE[1].legacy).toBe('greaterPotions');
  });

  it('has heals, buffs and thrown flasks, each with a name/desc/cost/colour', () => {
    const kinds = new Set(POTION_TABLE.map((d) => d.kind));
    expect(kinds.has('heal')).toBe(true);
    expect(kinds.has('buff')).toBe(true);
    expect(kinds.has('throw')).toBe(true);
    for (const d of POTION_TABLE) {
      expect(d.name.length, d.name).toBeGreaterThan(2);
      expect(d.desc.length, d.name).toBeGreaterThan(5);
      expect(d.goldCost, d.name).toBeGreaterThan(0);
      expect(d.color, d.name).toMatch(/^#/);
    }
  });

  it('every kind carries the matching effect payload', () => {
    for (const d of POTION_TABLE) {
      if (d.kind === 'heal') expect(d.heal, d.name).toBeGreaterThan(0);
      if (d.kind === 'buff') expect(d.buff, d.name).toBeDefined();
      if (d.kind === 'throw') {
        expect(d.throw, d.name).toBeDefined();
        expect(d.throw!.radius, d.name).toBeGreaterThan(0);
        expect(d.throw!.projectileKind, d.name).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('at least one throwable leaves a lingering hazard cloud', () => {
    const lingering = POTION_TABLE.filter((d) => d.throw?.linger);
    expect(lingering.length).toBeGreaterThanOrEqual(3);
  });
});

describe('count helpers (legacy bridge)', () => {
  it('routes the two heals to potions / greaterPotions', () => {
    const p = stubPlayer();
    addPotion(p, POTION_HEALTH_ID, 3);
    addPotion(p, POTION_GREATER_HEALTH_ID, 2);
    expect(p.potions).toBe(3);
    expect(p.greaterPotions).toBe(2);
    expect(potionCount(p, POTION_HEALTH_ID)).toBe(3);
    expect(potionCount(p, POTION_GREATER_HEALTH_ID)).toBe(2);
    expect(p.potionCounts[POTION_HEALTH_ID]).toBeUndefined(); // not double-stored
  });

  it('stores non-legacy potions in potionCounts and clamps/prunes at 0', () => {
    const p = stubPlayer();
    addPotion(p, 7, 2); // Firebomb
    expect(potionCount(p, 7)).toBe(2);
    addPotion(p, 7, -5); // over-spend clamps to 0 and prunes the key
    expect(potionCount(p, 7)).toBe(0);
    expect(p.potionCounts[7]).toBeUndefined();
  });
});

describe('shop + belt selection', () => {
  it('shopPotions grows with era and respects gating', () => {
    const medieval = shopPotions(EraId.MEDIEVAL);
    expect(medieval.every((d) => d.eraRequired <= EraId.MEDIEVAL)).toBe(true);
    expect(shopPotions(EraId.SPACE).length).toBeGreaterThan(medieval.length);
    expect(shopPotions(EraId.SPACE).length).toBe(POTION_TABLE.length);
  });

  it('belt lists owned non-heal potions only, in catalog order', () => {
    const p = stubPlayer();
    addPotion(p, POTION_HEALTH_ID, 5); // a heal — must NOT appear on the belt
    addPotion(p, 8, 1); // Cryo
    addPotion(p, 2, 1); // Rage
    const belt = beltPotions(p);
    expect(belt.map((d) => d.id)).toEqual([2, 8]); // catalog order, heals excluded
  });
});
