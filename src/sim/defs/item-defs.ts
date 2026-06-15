/**
 * The item catalog: 76 defs — 12 per tier × 6 tiers + 4 boss uniques.
 *
 * Layout (ids are stable save data — append only):
 *   Per tier t (0..5), block base = t*12, variant order:
 *     +0 weapon (budget)   +1 bow (budget)    +2 weapon (premium) +3 bow (premium)
 *     +4 helmet            +5 armor (heavy)   +6 armor (light)    +7 boots
 *     +8 ring (crit)       +9 ring (swift)    +10 amulet (vital)  +11 amulet (mend)
 *   Ids 72..75: boss uniques (see BOSS_UNIQUE_IDS).
 *
 * Contract: docs/CONTRACTS.md §items. Era gating: tier t is sold once era ≥ t.
 */

import { ECONOMY } from '../../config';
import {
  EnemyKindId,
  ProjectileKind,
  RARITY_MULT,
  SlotId,
  TierId,
  type EraIdValue,
  type RarityValue,
  type SlotIdValue,
  type TierIdValue,
} from '../ids';
import type { ItemDef, PartialItemStats, WeaponEffectDef } from '../types';

// ── Stat curves by tier (0..5). Tier roughly doubles power. ────────────────
const WPN_DMG = [4, 9, 18, 36, 70, 140];
const WPN_DMG_PREM = [5, 11, 23, 45, 88, 175]; // ≈ +25%
const WPN_CRIT_PREM = [0.02, 0.03, 0.04, 0.05, 0.06, 0.08];
const WPN_ASPD_PREM = [0.05, 0.07, 0.1, 0.12, 0.15, 0.2];
const BOW_DMG = [3, 7, 14, 28, 55, 110];
const BOW_DMG_PREM = [4, 9, 18, 35, 69, 138]; // ≈ +25%
const BOW_PSPD = [0, 9.5, 10, 11, 12, 13]; // 0 = stat omitted (base speed)
const BOW_PSPD_PREM = [9.5, 10, 11, 12, 13, 14];
const HELM_ARMOR = [1, 3, 6, 12, 24, 48];
const ARMOR_ARMOR = [2, 5, 10, 20, 40, 80];
const ARMOR_HP = [10, 22, 40, 65, 90, 120];
const ARMOR_LT_ARMOR = [1, 4, 7, 14, 28, 56];
const ARMOR_LT_HP = [8, 17, 30, 49, 68, 90];
const ARMOR_LT_MS = [0.05, 0.08, 0.12, 0.16, 0.2, 0.25];
const BOOT_ARMOR = [1, 2, 4, 8, 16, 32];
const BOOT_MS = [0.15, 0.24, 0.33, 0.42, 0.51, 0.6];
const RING_CRIT = [0.02, 0.04, 0.05, 0.07, 0.08, 0.1];
const RING_CRIT_ASPD = [0.03, 0.05, 0.07, 0.09, 0.11, 0.13];
const RING_ASPD = [0.05, 0.09, 0.13, 0.17, 0.21, 0.25];
const RING_ASPD_CRIT = [0.01, 0.02, 0.03, 0.04, 0.05, 0.06];
const AMULET_HP = [10, 20, 35, 60, 90, 130];
const AMULET_HP_REGEN = [0.2, 0.4, 0.7, 1.0, 1.4, 1.8];
const AMULET_REGEN = [0.2, 0.5, 0.9, 1.4, 1.9, 2.5];
const AMULET_REGEN_HP = [6, 12, 22, 38, 60, 85];

/** Blacksmith price ballpark per tier, scaled per slot below. */
const GOLD_BASE = [20, 120, 600, 2500, 9000, 30000];

function cost(tier: number, slotMult: number): number {
  return Math.max(10, Math.round((GOLD_BASE[tier] * slotMult) / 5) * 5);
}

// ── Catalog variants (fixed order = fixed ids) ──────────────────────────────

interface VariantSpec {
  slot: SlotIdValue;
  modelKind: string;
  costMult: number;
  names: string[];
  descs: string[];
  stats: (t: number) => PartialItemStats;
}

const VARIANTS: VariantSpec[] = [
  {
    slot: SlotId.WEAPON,
    modelKind: 'sword',
    costMult: 1.0,
    names: [
      'Crude Sword', 'Iron Arming Sword', 'Steel Sabre',
      'Crystal-Edged Blade', 'Obsidian Cleaver', 'Plasma Cutter',
    ],
    descs: [
      'Hammered from a hull strut. It cuts, mostly.',
      'Local ironwork. The wobble is, I am assured, a feature.',
      'Uniform grain, honest temper. Progress you can swing.',
      'Quenched in charged crystal slurry. Mind the static.',
      'Volcanic glass on a steel spine. Sharper than my sarcasm. Almost.',
      'Technically a hull-repair tool. Technically.',
    ],
    stats: (t) => ({ damage: WPN_DMG[t] }),
  },
  {
    slot: SlotId.BOW,
    modelKind: 'bow',
    costMult: 0.95,
    names: [
      'Crude Bow', 'Ironwood Longbow', 'Spring-Steel Recurve',
      'Resonant Crystal Bow', 'Obsidian Arc', 'Pulsar Bow',
    ],
    descs: [
      'Sapling wood and parachute cord.',
      'Stiff draw, honest arc. The arrows do the negotiating.',
      'Coiled spring steel. The factory called it excessive. I logged a compliment.',
      'The string hums in E flat. Lethally.',
      'Black glass limbs. The arrow arrives before the apology.',
      'Fires coherent light shaped like an arrow. Tradition matters.',
    ],
    stats: (t) => {
      const s: PartialItemStats = { damage: BOW_DMG[t] };
      if (BOW_PSPD[t] > 0) s.projectileSpeed = BOW_PSPD[t];
      return s;
    },
  },
  {
    slot: SlotId.WEAPON,
    modelKind: 'sword',
    costMult: 1.35,
    names: [
      'Whetted Falchion', "Knight's Longsword", "Forgemaster's Claymore",
      'Stormlit Warblade', 'Blackglass Executioner', 'Starfall Blade',
    ],
    descs: [
      'An actual edge. On this planet, that counts as luxury.',
      'Its former owner no longer requires it. Balanced, storied, lightly haunted.',
      'The forgemaster wept when he sold it. I logged the moment.',
      'Holds a standing charge. Your foes will be thunderstruck. I am allowed one pun.',
      'Monomolecular obsidian edge. It ends arguments mid-sentence.',
      'Forged from our own hull plating. Take us home one swing at a time.',
    ],
    stats: (t) => ({ damage: WPN_DMG_PREM[t], critChance: WPN_CRIT_PREM[t], attackSpeed: WPN_ASPD_PREM[t] }),
  },
  {
    slot: SlotId.BOW,
    modelKind: 'bow',
    costMult: 1.28,
    names: [
      "Hunter's Shortbow", 'Composite Warbow', 'Geared Arbalest',
      'Capacitor Bow', 'Railstring Bow', 'Photon Lance',
    ],
    descs: [
      'Traded from a local hunter. The wolves remember it.',
      'Horn, sinew, iron. Three materials, one opinion.',
      'Clockwork draw assist. Point, loose, regret nothing.',
      'Stores a charge between shots. Do not lick the string.',
      'Magnetic acceleration on a wooden frame. The ancestors approve, loudly.',
      'The bolt outruns its own sound. The scream arrives secondhand.',
    ],
    stats: (t) => ({ damage: BOW_DMG_PREM[t], projectileSpeed: BOW_PSPD_PREM[t] }),
  },
  {
    slot: SlotId.HELMET,
    modelKind: 'helmet',
    costMult: 0.7,
    names: [
      'Leather Hood', 'Iron Sallet', 'Steel Burgonet',
      'Crystal Visor Helm', 'Obsidian Faceplate', 'Zero-G Flight Helm',
    ],
    descs: [
      'Keeps the rain off. Briefly negotiates with axes.',
      'Visibility: reduced. Skull integrity: improved. Net positive.',
      'Pressed steel with padded lining. Your thoughts deserve walls.',
      'The visor displays nothing. It simply looks magnificent.',
      'Expressionless black glass. Excellent for negotiations.',
      'Rated for vacuum, re-entry, and headbutts. In that order.',
    ],
    stats: (t) => ({ armor: HELM_ARMOR[t] }),
  },
  {
    slot: SlotId.ARMOR,
    modelKind: 'armor',
    costMult: 0.9,
    names: [
      'Padded Jerkin', 'Iron Brigandine', 'Steel Cuirass',
      'Crystalweave Plate', 'Obsidian Composite Plate', 'Hullplate Exosuit',
    ],
    descs: [
      'Layered cloth. Muffles blows and, regrettably, dignity.',
      'Riveted plates over leather. Heavy, honest, loud.',
      'Rolled steel chestpiece. Warranty terms: "probably".',
      'Woven crystal lattice. Disperses force and flattery alike.',
      'Layered glass and alloy. Geology, weaponized defensively.',
      'Cut from the Prométheus herself. She still protects her crew.',
    ],
    stats: (t) => ({ armor: ARMOR_ARMOR[t], maxHp: ARMOR_HP[t] }),
  },
  {
    slot: SlotId.ARMOR,
    modelKind: 'armor',
    costMult: 0.85,
    names: [
      "Scavenger's Wraps", 'Riveted Mail Shirt', 'Boilerplate Vest',
      'Conductive Mesh Suit', 'Ablative Nanoweave', 'Aegis Field Suit',
    ],
    descs: [
      'Belts, straps, optimism.',
      'Forty thousand rings. I counted. You are welcome.',
      'A repurposed pressure vessel. Certified for steam, fists, and falls.',
      'Carries a mild deterrent charge. Hug at your own risk.',
      'It sacrifices itself so you do not have to. Very noble fabric.',
      'A thin energy field, light as a grudge. Wear the future.',
    ],
    stats: (t) => ({ armor: ARMOR_LT_ARMOR[t], maxHp: ARMOR_LT_HP[t], moveSpeed: ARMOR_LT_MS[t] }),
  },
  {
    slot: SlotId.BOOTS,
    modelKind: 'boots',
    costMult: 0.65,
    names: [
      'Trodden Boots', 'Iron-Shod Boots', 'Steel Greaves',
      'Voltaic Striders', 'Graphene Striders', 'Mag-Lock Boots',
    ],
    descs: [
      'Pre-owned. The previous owner stopped needing them abruptly.',
      'Steel toes for doors, rocks, and destiny.',
      'Shin armor: the most underrated plating, until it is not.',
      'A mild current keeps the legs eager. Allegedly legal.',
      'One atom thick in places. Walk lightly. Or do not — it holds.',
      'Designed for hull walks. Overqualified for dirt.',
    ],
    stats: (t) => ({ armor: BOOT_ARMOR[t], moveSpeed: BOOT_MS[t] }),
  },
  {
    slot: SlotId.RING,
    modelKind: 'ring',
    costMult: 0.75,
    names: [
      'Bent Copper Ring', 'Iron Signet', 'Machined Band',
      'Charged Crystal Ring', 'Logic Ring', 'Fusion Core Ring',
    ],
    descs: [
      'Slightly bent. Are we not all.',
      "Stamped with someone's crest. They will not miss it.",
      'Tolerance: 0.01 millimetres. Sentimentality: zero.',
      'Tingles when you aim true. Or when it rains. Calibration pending.',
      'Computes optimal strike angles. Take the hint.',
      'A tiny star on your finger. Best not to think about it.',
    ],
    stats: (t) => ({ critChance: RING_CRIT[t], attackSpeed: RING_CRIT_ASPD[t] }),
  },
  {
    slot: SlotId.RING,
    modelKind: 'ring',
    costMult: 0.75,
    names: [
      'Knotted Cord Ring', 'Quickfinger Band', 'Pistonwork Band',
      'Tesla Loop', 'Overclock Band', 'Tachyon Band',
    ],
    descs: [
      "A sailor's knot. It remembers being useful.",
      'Recovered from a pickpocket. Karma, redistributed.',
      'Micro-pistons assist the wrist. The factory floor sends regards.',
      'Shaves milliseconds off every swing. Milliseconds add up. I would know.',
      'Runs your reflexes hot. Warranty void if exhilarated.',
      'Arrives at the swing slightly before you do.',
    ],
    stats: (t) => ({ attackSpeed: RING_ASPD[t], critChance: RING_ASPD_CRIT[t] }),
  },
  {
    slot: SlotId.AMULET,
    modelKind: 'amulet',
    costMult: 0.8,
    names: [
      'Boar Tooth Charm', "Pilgrim's Locket", 'Steamheart Pendant',
      'Dynamo Amulet', 'Biofeedback Idol', 'Stasis Heart',
    ],
    descs: [
      'The boar was tough. Now you are, transitively.',
      'Holds a portrait of someone braver. Aspire.',
      'Ticks like a tiny engine. Comforting, if you do not overthink it.',
      'Trickle-charges your vitals. You are the battery now.',
      'Monitors your pulse and judges it gently upward.',
      'Convinces your cells it is still yesterday, back when you were fine.',
    ],
    stats: (t) => ({ maxHp: AMULET_HP[t], hpRegen: AMULET_HP_REGEN[t] }),
  },
  {
    slot: SlotId.AMULET,
    modelKind: 'amulet',
    costMult: 0.8,
    names: [
      'River Stone Pendant', "Healer's Phial", 'Chronometer Charm',
      'Galvanic Charm', 'Nanofiber Talisman', 'Nanomed Pendant',
    ],
    descs: [
      'Smooth, calm, patient. Be the stone.',
      'Refills itself. Do not ask the herbalist how.',
      'Time heals. This merely meters the dosage.',
      'Mild current, knitting flesh. Medicine, eventually.',
      'Microscopic weavers patch you as you bleed. Teamwork.',
      'A shard of the med-bay. I keep the best parts close to you.',
    ],
    stats: (t) => ({ maxHp: AMULET_REGEN_HP[t], hpRegen: AMULET_REGEN[t] }),
  },
];

// ── Table construction ──────────────────────────────────────────────────────

function buildCatalog(): { table: ItemDef[]; bossUniques: Record<number, number> } {
  const table: ItemDef[] = [];
  for (let tier = 0; tier < 6; tier++) {
    for (const v of VARIANTS) {
      table.push({
        id: table.length,
        name: v.names[tier],
        slot: v.slot,
        tier: tier as TierIdValue,
        era: tier as EraIdValue, // tier t sold once world.era ≥ t
        baseStats: v.stats(tier),
        goldCost: cost(tier, v.costMult),
        modelKind: v.modelKind,
        desc: v.descs[tier],
      });
    }
  }

  // Boss uniques — guaranteed LEGENDARY drops, never sold. Stats ≈ ×1.35 of
  // their tier's curve plus a flavor secondary.
  const bossUniques: Record<number, number> = {};
  const unique = (enemyKind: number, d: Omit<ItemDef, 'id'>): void => {
    const id = table.length;
    table.push({ id, ...d });
    bossUniques[enemyKind] = id;
  };
  unique(EnemyKindId.TREANT_BOSS, {
    name: 'Heartwood Bow',
    slot: SlotId.BOW,
    tier: TierId.STEEL,
    era: TierId.STEEL as number as EraIdValue,
    baseStats: { damage: 19, projectileSpeed: 11, hpRegen: 0.5 },
    goldCost: 0,
    unique: true,
    modelKind: 'bow',
    desc: "Cut from the Elderwood's heart. It is still growing. So is your aim.",
  });
  unique(EnemyKindId.FROST_GIANT_BOSS, {
    name: "Jarl's Frostplate",
    slot: SlotId.ARMOR,
    tier: TierId.CRYSTAL,
    era: TierId.CRYSTAL as number as EraIdValue,
    baseStats: { armor: 27, maxHp: 88, hpRegen: 0.8 },
    goldCost: 0,
    unique: true,
    modelKind: 'armor',
    desc: "The Jarl's own plate, cold as his welcome. Wears like a glacier.",
  });
  unique(EnemyKindId.TOMB_COLOSSUS_BOSS, {
    name: 'Sandglass Amulet',
    slot: SlotId.AMULET,
    tier: TierId.OBSIDIAN,
    era: TierId.OBSIDIAN as number as EraIdValue,
    baseStats: { maxHp: 122, hpRegen: 2, attackSpeed: 0.12 },
    goldCost: 0,
    unique: true,
    modelKind: 'amulet',
    desc: 'It kept time for a dead dynasty. Now it lends you a few extra seconds.',
  });
  unique(EnemyKindId.INFERNAL_DRAKE_BOSS, {
    name: 'Drakefang',
    slot: SlotId.WEAPON,
    tier: TierId.PLASMA,
    era: TierId.PLASMA as number as EraIdValue,
    baseStats: { damage: 189, critChance: 0.1, attackSpeed: 0.15 },
    goldCost: 0,
    unique: true,
    modelKind: 'sword',
    desc: 'A fang that remembers fire. It holds your grudges for you.',
  });
  unique(EnemyKindId.BLACK_CASTELLAN_BOSS, {
    name: "Castellan's Crowned Sallet",
    slot: SlotId.HELMET,
    tier: TierId.CRYSTAL,
    era: TierId.CRYSTAL as number as EraIdValue,
    baseStats: { armor: 22, maxHp: 70, critChance: 0.06 },
    goldCost: 0,
    unique: true,
    modelKind: 'helmet',
    desc: 'He held this keep against three sieges. He will not hold it against you.',
  });
  unique(EnemyKindId.MIRE_WARDEN_BOSS, {
    name: "Warden's Sigil",
    slot: SlotId.RING,
    tier: TierId.STEEL,
    era: TierId.STEEL as number as EraIdValue,
    baseStats: { critChance: 0.07, maxHp: 44, moveSpeed: 0.25 },
    goldCost: 0,
    unique: true,
    modelKind: 'ring',
    desc: 'A bandit-king ringed every causeway with stakes and called it a kingdom. The ring outlasted the king.',
  });
  unique(EnemyKindId.KORRGAX_BOSS, {
    name: 'Greatfist Maul',
    slot: SlotId.WEAPON,
    tier: TierId.CRYSTAL,
    era: TierId.CRYSTAL as number as EraIdValue,
    baseStats: { damage: 50, critChance: 0.06, maxHp: 55 },
    goldCost: 0,
    unique: true,
    modelKind: 'sword',
    desc: 'Korrgax swung this stone-knotted log like a twig. In your hands it is merely devastating.',
  });
  unique(EnemyKindId.STORM_TITAN_BOSS, {
    name: 'Stormstride Greaves',
    slot: SlotId.BOOTS,
    tier: TierId.PLASMA,
    era: TierId.PLASMA as number as EraIdValue,
    baseStats: { moveSpeed: 0.8, critChance: 0.07, armor: 12, maxHp: 48 },
    goldCost: 0,
    unique: true,
    modelKind: 'boots',
    desc: 'The Storm Titan never walked the peak — it arrived, between heartbeats, wherever the lightning struck. Now so do you.',
  });

  // ── Advanced shop weapons (ids 76+) — bought, not dropped. Each trades a
  // little raw damage for a MECHANIC: chill, burn, cleave/splash, lunge/reach,
  // multishot, pierce, or a combo chain. They are spread EARLY→late so a player
  // tastes varied combat from the opening hours: the first splash (Warcleaver),
  // chill, and 2-hit chain land at CRUDE (tier 0, available from the start), the
  // reach/lunge and multishot at IRON (tier 1), with progressively stronger
  // versions arriving each tier up to the PLASMA capstones. Each is priced above
  // its tier's budget weapon, so the catalog tests' "cheapest weapon == damage
  // curve" invariant is untouched.
  const adv = (
    tier: TierIdValue,
    slot: SlotIdValue,
    modelKind: string,
    name: string,
    desc: string,
    baseStats: PartialItemStats,
    costMult: number,
    weapon: WeaponEffectDef
  ): void => {
    table.push({
      id: table.length,
      name,
      slot,
      tier,
      era: tier as number as EraIdValue,
      baseStats,
      goldCost: cost(tier, costMult),
      modelKind,
      desc,
      weapon,
      shopOnly: true, // forged-to-order: bought at the Blacksmith, never dropped
    });
  };

  // Melee — distinct swing styles (slash / cleave / thrust / spin) + combo
  // chains (some chain 2 hits, some 3). Front-loaded: the cleave (splash) and the
  // chill 2-hit chain are CRUDE-tier (sold from the very start), the burning lunge
  // (reach) is IRON, then 3-hit flurry, frost-cleave and the PLASMA nova scale up.
  // Damage tracks each weapon's (lowered) tier — the mechanic, not raw power, is
  // the draw; cost stays above the tier's budget sword.
  adv(
    TierId.CRUDE, SlotId.WEAPON, 'sword', 'Frostbite Sabre',
    'A quick frost sabre — a chilling one-two that leaves the struck wading through deep snow.',
    { damage: 4, critChance: 0.02, attackSpeed: 0.05 }, 1.8,
    { slow: { mul: 0.6, durationS: 1.5 }, attackStyle: 'slash', comboLength: 2, label: 'Chill · 2-hit' }
  );
  adv(
    TierId.CRUDE, SlotId.WEAPON, 'sword', 'Warcleaver',
    'Too heavy to fence with — so do not. One wide swing hits the whole mob at once.',
    { damage: 5 }, 2.0,
    { splashRadius: 1.6, splashDamageFrac: 0.6, attackStyle: 'cleave', label: 'Cleave' }
  );
  adv(
    TierId.IRON, SlotId.WEAPON, 'sword', 'Cinderbrand Estoc',
    'A long burning thrust that skewers from a polite distance. What it pierces keeps cooking.',
    { damage: 9, critChance: 0.03 }, 1.9,
    { burn: { dpsFrac: 0.5, durationS: 3 }, attackStyle: 'thrust', label: 'Burn · Lunge' }
  );
  adv(
    TierId.STEEL, SlotId.WEAPON, 'sword', 'Tempest Flurry',
    'A feather-light triple blade. Three strikes land before a heavier sword finishes one.',
    { damage: 14, critChance: 0.04, attackSpeed: 0.1 }, 2.05,
    { attackStyle: 'slash', comboLength: 3, label: 'Flurry · 3-hit' }
  );
  adv(
    TierId.CRYSTAL, SlotId.WEAPON, 'sword', 'Glacius Greatblade',
    'A wall of blue glass. The cold arrives first, the wide edge a heartbeat later.',
    { damage: 30, critChance: 0.05 }, 2.3,
    { slow: { mul: 0.5, durationS: 1.8 }, splashRadius: 1.8, splashDamageFrac: 0.5, attackStyle: 'cleave', label: 'Frost Cleave' }
  );
  adv(
    TierId.PLASMA, SlotId.WEAPON, 'sword', 'Starfall Sunderer',
    'Hull-breaker repurposed: a whirling three-hit combo that ends in a contained apocalypse.',
    { damage: 120, critChance: 0.06, attackSpeed: 0.1 }, 2.6,
    { splashRadius: 2.2, splashDamageFrac: 0.7, burn: { dpsFrac: 0.4, durationS: 2.5 }, attackStyle: 'spin', comboLength: 3, label: 'Nova · 3-hit' }
  );

  // Bows — each archetype fires a distinct projectile at its own speed:
  //   frost arrow (chill), arrow fan (volley), slow bomb lob (blast),
  //   hypersonic spear-bolt (pierce), ember bolt (inferno). Front-loaded too: the
  //   chill bow is CRUDE-tier, the multishot volley is IRON, the splash lob is
  //   STEEL, with pierce and the PLASMA inferno scaling up. Damage tracks tier.
  adv(
    TierId.CRUDE, SlotId.BOW, 'bow', 'Rimewood Bow',
    'Strung with frozen sinew. Each shaft trails a breath of winter that drags foes to a crawl.',
    { damage: 3, projectileSpeed: 8 }, 1.8,
    { slow: { mul: 0.6, durationS: 1.6 }, projectileKind: ProjectileKind.FROST_ARROW, shotSpeed: 8, label: 'Chill' }
  );
  adv(
    TierId.IRON, SlotId.BOW, 'bow', 'Triple-String Bow',
    'Three strings, one loose — a fan of fast, light arrows. Subtlety was never the brief.',
    { damage: 6, projectileSpeed: 11 }, 2.0,
    { multishot: 3, spreadRad: 0.45, shotSpeed: 11, label: 'Volley' }
  );
  adv(
    TierId.STEEL, SlotId.BOW, 'bow', 'Bombard Bow',
    'Lobs a slow charge that bursts on landing. Aim at the floor; let the floor do the rest.',
    { damage: 14, projectileSpeed: 6 }, 2.1,
    { splashRadius: 1.6, splashDamageFrac: 1.0, projectileKind: ProjectileKind.BOMB, shotSpeed: 6, label: 'Blast' }
  );
  adv(
    TierId.CRYSTAL, SlotId.BOW, 'bow', 'Railstring Piercer',
    'Accelerates a heavy bolt past good manners. It does not stop at the first regret.',
    { damage: 28, projectileSpeed: 16 }, 2.2,
    { pierce: 3, projectileKind: ProjectileKind.SPEAR_BOLT, shotSpeed: 16, label: 'Pierce' }
  );
  adv(
    TierId.PLASMA, SlotId.BOW, 'bow', 'Pyroclast Lance',
    'Fires a bolt of contained sunfire that clings and burns. Bring water. A lot of water.',
    { damage: 100, projectileSpeed: 13 }, 2.5,
    {
      burn: { dpsFrac: 0.5, durationS: 3 },
      splashRadius: 1.4,
      splashDamageFrac: 0.6,
      projectileKind: ProjectileKind.EMBER_ARROW,
      shotSpeed: 13,
      label: 'Inferno',
    }
  );

  // ── Dash trinkets (ids continue after the advanced weapons) — rings/amulets
  // built around the dodge. Recovery rings refill the stamina bar faster;
  // stamina amulets enlarge the pool so it holds 2+ dash charges (DASH cost =
  // 100 stamina each), and high tiers / lucky rarity rolls push to triple-dash
  // and beyond. Droppable + Blacksmith-stocked like the rest of the catalog.
  const dashTrinket = (
    tier: TierIdValue,
    slot: SlotIdValue,
    name: string,
    desc: string,
    baseStats: PartialItemStats,
    costMult: number
  ): void => {
    table.push({
      id: table.length,
      name,
      slot,
      tier,
      era: tier as number as EraIdValue,
      baseStats,
      goldCost: cost(tier, costMult),
      modelKind: slot === SlotId.RING ? 'ring' : 'amulet',
      desc,
    });
  };

  // Recovery rings — the bar comes back sooner (one charge per ~10s base).
  dashTrinket(
    TierId.IRON, SlotId.RING, 'Quickwind Band',
    'A featherweight ring that hums when you move. The breath comes back to your legs a little quicker.',
    { staminaRegen: 0.25 }, 0.9
  );
  dashTrinket(
    TierId.STEEL, SlotId.RING, 'Kinetic Loop',
    'A clockwork gyro on a steel band — it banks the momentum of every step and pays it back as wind.',
    { staminaRegen: 0.4, moveSpeed: 0.08 }, 1.1
  );
  dashTrinket(
    TierId.OBSIDIAN, SlotId.RING, 'Flywheel Signet',
    'A spun-glass flywheel that never quite stops. Your dodges return noticeably faster.',
    { staminaRegen: 0.6 }, 1.4
  );

  // Stamina amulets — a deeper pool BANKS more dash charges (each dash = 100
  // stamina). Tuned so a second charge is a mid-late reward and a THIRD is a
  // late-late, high-rarity ceiling (a Plasma capstone, or a Legendary Obsidian).
  dashTrinket(
    TierId.STEEL, SlotId.AMULET, 'Reserve Cell Pendant',
    'A salvaged power cell on a cord. A little extra in the tank — a lucky roll buys a second dash.',
    { maxStamina: 60, staminaRegen: 0.1 }, 1.2
  );
  dashTrinket(
    TierId.CRYSTAL, SlotId.AMULET, 'Twin-Cell Amulet',
    'Two crystal cells in series. The bar runs long; a good roll earns you that second dodge.',
    { maxStamina: 80, staminaRegen: 0.15 }, 1.4
  );
  dashTrinket(
    TierId.OBSIDIAN, SlotId.AMULET, 'Capacitor Bank',
    'A bandolier of obsidian capacitors. A reliable second dash — and a third when it rolls hot.',
    { maxStamina: 115, staminaRegen: 0.2 }, 1.6
  );
  dashTrinket(
    TierId.PLASMA, SlotId.AMULET, 'Phantom Core',
    'A sliver of the drive core, still ticking. Blink across the field — twice, or thrice at its finest.',
    { maxStamina: 130, staminaRegen: 0.3, moveSpeed: 0.15 }, 1.8
  );

  return { table, bossUniques };
}

const CATALOG = buildCatalog();

/** Stable ids: index into this table. */
export const ITEM_TABLE: ItemDef[] = CATALOG.table;

/** EnemyKindId (the 4 bosses) → ITEM_TABLE id of their guaranteed unique. */
export const BOSS_UNIQUE_IDS: Record<number, number> = CATALOG.bossUniques;

export const START_SWORD_ID = 0;
export const START_BOW_ID = 1;

/** UI colors. */
export const TIER_COLORS: Record<TierIdValue, string> = {
  0: '#9c8a6e', 1: '#b8b8c0', 2: '#7fd4ff', 3: '#5cb8e8', 4: '#a98ee0', 5: '#6ef0ff',
};
export const RARITY_COLORS: Record<RarityValue, string> = {
  0: '#c8c8c8', 1: '#4fa8ff', 2: '#c46bff', 3: '#ffb83d',
};

/** Blacksmith stock: non-unique, goldCost > 0, def.era ≤ era. */
export function shopStock(era: number): ItemDef[] {
  return ITEM_TABLE.filter((d) => !d.unique && d.goldCost > 0 && d.era <= era);
}

/**
 * Sell price: shop items resell at goldCost × SELL_RATIO × rarity multiplier;
 * drop-only (unique) items price via tier (15 × 3^tier × rarity), floored.
 */
export function sellValue(def: ItemDef, rarity: RarityValue): number {
  const base = def.goldCost > 0 ? def.goldCost * ECONOMY.SELL_RATIO : 15 * Math.pow(3, def.tier);
  return Math.floor(base * RARITY_MULT[rarity]);
}
