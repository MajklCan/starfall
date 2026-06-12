import { describe, expect, it } from 'vitest';
import { ENEMY_KIND_COUNT, MapId } from '../ids';
import type { MapIdValue, TierIdValue } from '../ids';
import { ENEMY_TABLE } from './enemy-defs';
import { MAP_TABLE } from './map-defs';

const WILD_MAP_IDS: MapIdValue[] = [MapId.WOODS, MapId.SNOW, MapId.DESERT, MapId.LAVA];

const EXPECTED_DROP_TIERS: Record<number, TierIdValue[]> = {
  [MapId.WOODS]: [0, 1],
  [MapId.SNOW]: [1, 2],
  [MapId.DESERT]: [2, 3],
  [MapId.LAVA]: [3, 4],
};

describe('ENEMY_TABLE shape', () => {
  it('has all 16 defs with id matching index', () => {
    expect(ENEMY_TABLE).toHaveLength(ENEMY_KIND_COUNT);
    ENEMY_TABLE.forEach((def, i) => expect(def.id).toBe(i));
  });

  it('assigns every wild map exactly 3 regulars + 1 boss matching MAP_TABLE', () => {
    for (const mapId of WILD_MAP_IDS) {
      const mapDef = MAP_TABLE[mapId]!;
      const regulars = ENEMY_TABLE.filter((d) => d.map === mapId && !d.boss);
      const bosses = ENEMY_TABLE.filter((d) => d.map === mapId && d.boss);
      expect(regulars.map((d) => d.id).sort((a, b) => a - b)).toEqual(
        [...mapDef.enemies].sort((a, b) => a - b),
      );
      expect(bosses).toHaveLength(1);
      expect(bosses[0]!.id).toBe(mapDef.boss);
    }
  });

  it('puts no enemies on the BASE map', () => {
    expect(ENEMY_TABLE.some((d) => d.map === MapId.BASE)).toBe(false);
  });
});

describe('bosses', () => {
  const bosses = ENEMY_TABLE.filter((d) => d.boss);

  it('are flagged, scaled ×2, and guaranteed unique droppers', () => {
    expect(bosses).toHaveLength(4);
    for (const def of bosses) {
      expect(def.scale).toBe(2);
      expect(def.dropChance).toBe(1);
      expect(typeof def.uniqueDropDefId).toBe('number');
      expect(def.radius).toBeGreaterThanOrEqual(0.9);
      expect(def.radius).toBeLessThanOrEqual(1.1);
      expect(def.aggroRadius).toBe(9);
      expect(def.leashRadius).toBe(22);
      expect(def.attackCooldownTicks).toBeGreaterThanOrEqual(22);
      expect(def.attackCooldownTicks).toBeLessThanOrEqual(30);
      // Specials fire radial bursts — every boss needs a projectile config.
      expect(def.projectileKind).toBeDefined();
      expect(def.projectileSpeed).toBeGreaterThanOrEqual(6);
      expect(def.projectileSpeed).toBeLessThanOrEqual(8);
    }
  });
});

describe('regulars', () => {
  const regulars = ENEMY_TABLE.filter((d) => !d.boss);

  it('stay inside the tuning envelopes', () => {
    expect(regulars).toHaveLength(12);
    for (const def of regulars) {
      expect(def.scale).toBe(1);
      expect(def.dropChance).toBeGreaterThanOrEqual(0.07);
      expect(def.dropChance).toBeLessThanOrEqual(0.12);
      expect(def.attackCooldownTicks).toBeGreaterThanOrEqual(18);
      expect(def.attackCooldownTicks).toBeLessThanOrEqual(26);
      expect(def.aggroRadius).toBeGreaterThanOrEqual(5.5);
      expect(def.aggroRadius).toBeLessThanOrEqual(7);
      expect(def.leashRadius).toBeGreaterThanOrEqual(13);
      expect(def.leashRadius).toBeLessThanOrEqual(16);
      expect(def.radius).toBeGreaterThanOrEqual(0.35);
      expect(def.radius).toBeLessThanOrEqual(0.5);
      expect(def.uniqueDropDefId).toBeUndefined();
    }
  });

  it('gives every ranged enemy a projectile config', () => {
    for (const def of regulars.filter((d) => d.attackKind === 'ranged')) {
      expect(def.projectileKind).toBeDefined();
      expect(def.projectileSpeed).toBeGreaterThanOrEqual(6);
      expect(def.projectileSpeed).toBeLessThanOrEqual(8);
    }
  });
});

describe('progression', () => {
  it('uses the per-map drop tiers', () => {
    for (const def of ENEMY_TABLE) {
      expect(def.dropTiers).toEqual(EXPECTED_DROP_TIERS[def.map]);
    }
  });

  it('average hp strictly increases with map difficulty', () => {
    const byDifficulty = WILD_MAP_IDS
      .map((mapId) => ({
        difficulty: MAP_TABLE[mapId]!.difficulty,
        defs: ENEMY_TABLE.filter((d) => d.map === mapId),
      }))
      .sort((a, b) => a.difficulty - b.difficulty);
    const averages = byDifficulty.map(
      ({ defs }) => defs.reduce((sum, d) => sum + d.maxHp, 0) / defs.length,
    );
    for (let i = 1; i < averages.length; i++) {
      expect(averages[i]!).toBeGreaterThan(averages[i - 1]!);
    }
  });

  it('xp and gold rewards rise with difficulty too', () => {
    const regularsBy = (mapId: MapIdValue) =>
      ENEMY_TABLE.filter((d) => d.map === mapId && !d.boss);
    let prevXp = 0;
    let prevGold = 0;
    for (const mapId of WILD_MAP_IDS) {
      const defs = regularsBy(mapId);
      const avgXp = defs.reduce((s, d) => s + d.xp, 0) / defs.length;
      const avgGold = defs.reduce((s, d) => s + (d.goldMin + d.goldMax) / 2, 0) / defs.length;
      expect(avgXp).toBeGreaterThan(prevXp);
      expect(avgGold).toBeGreaterThan(prevGold);
      for (const d of defs) expect(d.goldMax).toBeGreaterThanOrEqual(d.goldMin);
      prevXp = avgXp;
      prevGold = avgGold;
    }
  });
});
