import { describe, expect, it } from 'vitest';
import { ENEMY_KIND_COUNT, EnemyKindId, MapId, ProjectileKind } from '../ids';
import type { MapIdValue, TierIdValue } from '../ids';
import { PLAYER } from '../../config';
import { ENEMY_TABLE } from './enemy-defs';
import { MAP_TABLE } from './map-defs';

// Ascending difficulty order (the xp/gold progression test iterates unsorted).
const WILD_MAP_IDS: MapIdValue[] = [
  MapId.WOODS, MapId.SNOW, MapId.CASTLE, MapId.DESERT, MapId.LAVA,
];

const EXPECTED_DROP_TIERS: Record<number, TierIdValue[]> = {
  [MapId.WOODS]: [0, 1],
  [MapId.MIRE]: [1, 2], // only the Mire Warden has map === MIRE (regulars are WOODS)
  [MapId.SNOW]: [1, 2],
  [MapId.CASTLE]: [2, 3],
  [MapId.DESERT]: [2, 3],
  [MapId.LAVA]: [3, 4],
  [MapId.SUMMIT]: [4, 5], // Stormcrown — only the Storm Titan has map === SUMMIT (regulars are LAVA)
  [MapId.JUNGLE]: [1, 2], // Mawgrove — diff 3, parallel to Frostpeak (kept off the WILD ladder)
};

describe('ENEMY_TABLE shape', () => {
  it('has one def per enemy kind, id matching index', () => {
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
  const soldiers = bosses.filter((d) => d.soldier);
  const bruisers = bosses.filter((d) => d.lunge && !d.soldier); // mobile melee (Korrgax)
  const casters = bosses.filter((d) => !d.lunge && !d.soldier); // summon + radial bursts

  it('are all flagged, guaranteed unique droppers in the boss envelope', () => {
    expect(bosses).toHaveLength(8);
    for (const def of bosses) {
      expect(def.dropChance).toBe(1);
      expect(typeof def.uniqueDropDefId).toBe('number');
      expect(def.aggroRadius).toBe(9);
      expect(def.leashRadius).toBe(22);
      expect(def.attackCooldownTicks).toBeGreaterThanOrEqual(22);
      expect(def.attackCooldownTicks).toBeLessThanOrEqual(30);
    }
  });

  it('caster bosses are ×2, big-radius, and fire radial-burst projectiles', () => {
    expect(casters).toHaveLength(6);
    for (const def of casters) {
      expect(def.scale).toBe(2);
      expect(def.radius).toBeGreaterThanOrEqual(0.9);
      expect(def.radius).toBeLessThanOrEqual(1.1);
      expect(def.projectileKind).toBeDefined(); // specials need a projectile config
      expect(def.projectileSpeed).toBeGreaterThanOrEqual(6);
      expect(def.projectileSpeed).toBeLessThanOrEqual(8);
    }
  });

  it('the Mire Warden is a ×1.5 soldier-boss: sword + shield + charge + a lone arrow, no specials', () => {
    expect(soldiers).toHaveLength(1);
    const def = soldiers[0]!;
    expect(def.scale).toBe(1.5); // ~1.5× the Bandit Spearman, not a ×2 bruiser
    expect(def.radius).toBeGreaterThanOrEqual(0.5);
    expect(def.radius).toBeLessThanOrEqual(0.8);
    expect(def.attackKind).toBe('melee'); // sword is the basic attack
    expect(def.guard).toBeDefined(); // shield (frontal block)
    expect(def.lunge?.melee).toBe(true); // the charged attack
    expect(def.projectileKind).toBe(ProjectileKind.ARROW); // one arrow, like the player
    expect(def.summon).toBeUndefined(); // does NOT spawn soldiers
    expect(def.patterns).toBeUndefined(); // no radial-burst patterns
  });

  it('Korrgax is a mobile bruiser-boss: relentless LONG lunges, faster than the player, summons a troop but no bursts', () => {
    expect(bruisers).toHaveLength(1);
    const def = bruisers[0]!;
    expect(def.attackKind).toBe('melee'); // pure melee — no projectiles
    expect(def.lunge?.relentless).toBe(true); // runs you down, never orbits
    expect(def.lunge!.dashRange ?? 0).toBeGreaterThanOrEqual(4); // LONG leaping pounces
    expect(def.moveSpeed).toBeGreaterThan(4.2); // outruns the player → hyper-mobile
    expect(def.patterns).toBeUndefined(); // does NOT fire radial bursts
    expect(def.summon?.kinds).toContain(EnemyKindId.MAWKIN_HOWLER); // calls his monkey troop
  });
});

describe('regulars', () => {
  const regulars = ENEMY_TABLE.filter((d) => !d.boss);

  it('stay inside the tuning envelopes', () => {
    expect(regulars).toHaveLength(19);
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

  it('regulars hit hard enough to threaten the player, escalating per map', () => {
    // "Dark Souls hard": even the gentlest first-map mob drops a 100 HP player
    // in a handful of hits (no face-tanking), and average damage rises per map.
    const dmgBy = (mapId: MapIdValue) =>
      ENEMY_TABLE.filter((d) => d.map === mapId && !d.boss).map((d) => d.damage);
    expect(Math.min(...dmgBy(MapId.WOODS))).toBeGreaterThanOrEqual(15); // ≤ ~7 hits on base HP

    let prev = 0;
    for (const mapId of WILD_MAP_IDS) {
      const avg = dmgBy(mapId).reduce((s, d) => s + d, 0) / dmgBy(mapId).length;
      expect(avg).toBeGreaterThan(prev);
      prev = avg;
    }
  });

  it('wolves are relentless and outrun the player', () => {
    for (const id of [EnemyKindId.WOLF, EnemyKindId.FROST_WOLF]) {
      const wolf = ENEMY_TABLE[id]!;
      expect(wolf.lunge?.relentless).toBe(true); // pounce-then-chase, no orbit
      expect(wolf.moveSpeed).toBeGreaterThan(PLAYER.BASE_MOVE_SPEED); // runs you down
    }
  });
});

describe('Mawgrove roster', () => {
  it('has 3 signature regulars + a monkey swarm + Korrgax on the jungle map, tier 1–2', () => {
    const jungle = ENEMY_TABLE.filter((d) => d.map === MapId.JUNGLE);
    expect(jungle).toHaveLength(5);
    expect(jungle.filter((d) => !d.boss)).toHaveLength(4); // 3 regulars + Mawkin Howler
    for (const d of jungle) expect(d.dropTiers).toEqual([1, 2]);
  });

  it('Mawkin Howler: a tiny, weak swarm monkey that pounces like the lava imps', () => {
    const m = ENEMY_TABLE[EnemyKindId.MAWKIN_HOWLER]!;
    expect(m.boss).toBe(false);
    expect(m.map).toBe(MapId.JUNGLE);
    expect(m.maxHp).toBeLessThan(ENEMY_TABLE[EnemyKindId.STALKER_PANTHER]!.maxHp); // weaker than the regulars
    expect(m.lunge).toBeDefined(); // skittish imp-style pounce
    expect(m.lunge!.relentless).toBeFalsy(); // orbits + darts, not a straight run-down
    expect(m.radius).toBeLessThanOrEqual(0.4); // tiny
  });

  it('Stalker Panther: a relentless pouncer that bleeds you and outruns you', () => {
    const p = ENEMY_TABLE[EnemyKindId.STALKER_PANTHER]!;
    expect(p.lunge?.relentless).toBe(true);
    expect(p.moveSpeed).toBeGreaterThan(PLAYER.BASE_MOVE_SPEED);
    expect(p.onHitBurn).toBeDefined(); // bleed (DoT)
  });

  it('Thornkin Darter: a ranged kiter that poisons + saps your damage', () => {
    const d = ENEMY_TABLE[EnemyKindId.THORNKIN_DARTER]!;
    expect(d.attackKind).toBe('ranged');
    expect(d.kite).toBeDefined();
    expect(d.onHitBurn?.dps).toBeGreaterThan(0); // poison
    expect(d.curse?.outMul).toBeLessThan(1); // weakens player damage
  });

  it('Strangler Mawvine: a guarded brute that roots you', () => {
    const m = ENEMY_TABLE[EnemyKindId.STRANGLER_MAWVINE]!;
    expect(m.guard).toBeDefined(); // frontal block — flank it
    expect(m.lunge?.melee).toBe(true); // telegraphed long-reach lash
    expect(m.onHitSlow!.mul).toBeLessThanOrEqual(0.5); // deep root
  });

  it('Korrgax: a ×2 mobile bruiser ape — relentless long lunges + a monkey troop, NO projectile bursts', () => {
    const k = ENEMY_TABLE[EnemyKindId.KORRGAX_BOSS]!;
    expect(k.boss).toBe(true);
    expect(k.scale).toBe(2);
    expect(k.attackKind).toBe('melee'); // pure melee — no thrown boulders
    expect(k.lunge?.relentless).toBe(true); // hyper-mobile run-down + pounce
    expect(k.lunge!.dashRange ?? 0).toBeGreaterThanOrEqual(4); // long leaping pounces
    expect(k.moveSpeed).toBeGreaterThan(PLAYER.BASE_MOVE_SPEED); // outruns the player
    expect(k.patterns).toBeUndefined(); // does NOT fire radial bursts
    expect(k.summon?.kinds).toContain(EnemyKindId.MAWKIN_HOWLER); // calls his monkey troop
    expect(typeof k.uniqueDropDefId).toBe('number'); // still drops the Greatfist Maul
  });
});
