/**
 * Item icons + projectile voxel models (model-items agent).
 *
 * (a) 42 inventory icons `vx-item-<modelKind>-<tier>` — 7 modelKinds
 *     (sword/bow/helmet/armor/boots/ring/amulet) × 6 tiers (Crude → Iron →
 *     Steel → Crystal → Obsidian → Plasma). ONE parametric builder per
 *     modelKind takes a per-tier material set, so the silhouette stays
 *     constant while materials + flourishes escalate:
 *       0 CRUDE    lashed wood, chipped-stone edges, hide wraps
 *       1 IRON     dark iron, copper rivets, wooden grips
 *       2 STEEL    bright steel, leather, brass fittings, ruby stone
 *       3 CRYSTAL  crystal blades/inlays on steel frames, glowing tips
 *       4 OBSIDIAN obsidian with violet sheen edges + gold fittings
 *       5 PLASMA   ship-hull frames, plasma-core energy parts, glow halos
 *     Icons bake at voxelW 6 / originY 0.5 with FIXED per-kind bounds so all
 *     six tiers of a kind render at identical scale + centering in the UI.
 *
 * (b) 6 projectiles `vx-proj-<ProjectileKind>` — tiny (≤6 voxels long),
 *     voxelW 4 / originY 0.5, canonical flight direction +x.
 *
 * Colors come exclusively from PALETTE (global rule).
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';
import { ProjectileKind } from '../../../sim/ids';

// ── Voxel-cell helpers (Map keyed by coordinate for dedup/overwrite) ─────────

type Cells = Map<string, Voxel>;

function mk(): Cells {
  return new Map();
}

function put(c: Cells, x: number, y: number, z: number, color: number): void {
  c.set(`${x},${y},${z}`, { x, y, z, color });
}

function box(
  c: Cells,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  color: number
): void {
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) put(c, x, y, z, color);
    }
  }
}

function line(
  c: Cells,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  color: number
): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    put(
      c,
      Math.round(x0 + (x1 - x0) * t),
      Math.round(y0 + (y1 - y0) * t),
      Math.round(z0 + (z1 - z0) * t),
      color
    );
  }
}

/** Filled disc in the x/y plane at height z (helmet domes, fireball layers). */
function disc(c: Cells, cx: number, cy: number, z: number, r: number, color: number): void {
  const ri = Math.ceil(r);
  for (let dx = -ri; dx <= ri; dx++) {
    for (let dy = -ri; dy <= ri; dy++) {
      if (dx * dx + dy * dy <= r * r) put(c, cx + dx, cy + dy, z, color);
    }
  }
}

function voxels(c: Cells): Voxel[] {
  return Array.from(c.values());
}

// ── Tier material sets ───────────────────────────────────────────────────────

interface TierMats {
  /** TierId 0–5. Builders key tier-specific flourishes off this. */
  tier: number;
  /** Plate material: helm shell, cuirass body, ring band. */
  plate: number;
  /** Cutting / energy material: sword blade, arrowhead, greave fronts. */
  blade: number;
  /** Edge highlight / sheen on blade + plate rims. */
  edge: number;
  /** Structural haft (sword grip core, arrow shafts on display rigs). */
  haft: number;
  /** Bow limbs. */
  limb: number;
  /** Wraps, lashings, straps. */
  grip: number;
  /** Boot leather / shell body. */
  boot: number;
  /** Fittings: crossguard, rivets, buckles, trim, crests, chain studs. */
  accent: number;
  /** Bowstring / amulet cord-chain. */
  string: number;
  /** Stones: ring gem, amulet medallion, inlays, chest emblems. */
  gem: number;
  /** Emissive halo color; null = tier does not glow. */
  glow: number | null;
}

const TIER_MATS: readonly TierMats[] = [
  { // 0 — CRUDE: lashed-together scrap wood with stone-shard edges
    tier: 0, plate: P.WOOD_M, blade: P.WOOD_M, edge: P.STONE_D, haft: P.WOOD_M,
    limb: P.WOOD_M, grip: P.LEATHER_D, boot: P.LEATHER_D, accent: P.LEATHER,
    string: P.WRAP_LINEN_D, gem: P.STONE_M, glow: null,
  },
  { // 1 — IRON: dark iron, wooden grips, copper rivets
    tier: 1, plate: P.IRON, blade: P.IRON, edge: P.MAIL_D, haft: P.WOOD_M,
    limb: P.WOOD_M, grip: P.WOOD_M, boot: P.LEATHER, accent: P.COPPER,
    string: P.WRAP_LINEN_D, gem: P.COPPER, glow: null,
  },
  { // 2 — STEEL: bright steel + leather, brass fittings, ruby stone
    tier: 2, plate: P.STEEL, blade: P.STEEL, edge: P.SWORD_BLADE, haft: P.WOOD_M,
    limb: P.WOOD_M, grip: P.LEATHER, boot: P.LEATHER, accent: P.BRASS,
    string: P.WRAP_LINEN, gem: P.BERRY, glow: null,
  },
  { // 3 — CRYSTAL: crystal blades/inlays on steel frames, glowing tips
    tier: 3, plate: P.CRYSTAL_M, blade: P.CRYSTAL_M, edge: P.CRYSTAL_L, haft: P.STEEL,
    limb: P.STEEL, grip: P.LEATHER_D, boot: P.LEATHER_D, accent: P.STEEL,
    string: P.CRYSTAL_L, gem: P.CRYSTAL_M, glow: P.CRYSTAL_L,
  },
  { // 4 — OBSIDIAN: violet-sheen edges, gold fittings
    tier: 4, plate: P.OBSIDIAN_M, blade: P.OBSIDIAN_M, edge: P.OBSIDIAN_SHEEN, haft: P.OBSIDIAN_D,
    limb: P.OBSIDIAN_M, grip: P.LEATHER_D, boot: P.OBSIDIAN_M, accent: P.GOLD,
    string: P.GOLD, gem: P.OBSIDIAN_SHEEN, glow: null,
  },
  { // 5 — PLASMA: hull frames, plasma-core energy parts, glow halos
    tier: 5, plate: P.HULL_M, blade: P.PLASMA_CORE, edge: P.PLASMA_GLOW, haft: P.HULL_M,
    limb: P.HULL_M, grip: P.CABLE_DARK, boot: P.SUIT_NAVY, accent: P.SUIT_ACCENT,
    string: P.PLASMA_CORE, gem: P.PLASMA_CORE, glow: P.PLASMA_GLOW,
  },
];

// ── Icon builders (one parametric rig per modelKind) ─────────────────────────
// Icons live mostly in the x/z plane, two voxels deep (y 5–6), so they read
// like chunky display sprites under the iso bake.

/** Sword in a 45° display pose: pommel low-left, point high-right. */
function buildSwordIcon(m: TierMats): Voxel[] {
  const c = mk();
  const jagged = m.tier === 0; // crude: intermittent stone shards for an edge
  for (const y of [5, 6]) {
    put(c, 1, y, 1, m.tier >= 3 ? m.gem : m.accent); // pommel (stone at high tiers)
    put(c, 2, y, 2, m.grip);
    put(c, 3, y, 3, m.grip);
    put(c, 3, y, 5, m.accent); // crossguard, perpendicular to the blade
    put(c, 4, y, 4, m.accent);
    put(c, 5, y, 3, m.accent);
    for (let i = 5; i <= 10; i++) {
      put(c, i, y, i, m.blade);
      if (!jagged || i % 2 === 1) put(c, i, y, i + 1, m.edge);
    }
    put(c, 11, y, 11, m.blade);
    put(c, 11, y, 12, m.edge);
    put(c, 12, y, 12, m.edge); // tapered point
    if (jagged) put(c, 6, y, 6, m.grip); // leather lash holding shards on
  }
  if (m.tier === 5 && m.glow !== null) {
    // Plasma halo drifting off the energy edge.
    put(c, 5, 6, 8, m.glow);
    put(c, 7, 6, 10, m.glow);
    put(c, 9, 6, 12, m.glow);
    put(c, 13, 6, 13, m.glow);
  }
  return voxels(c);
}

/** Bow stave arc (belly right, tips left) — strung, with a nocked arrow. */
const BOW_STAVE: ReadonlyArray<readonly [number, number]> = [
  [4, 1], [5, 2], [6, 3], [7, 4], [8, 5], [8, 6], [8, 7], [7, 8], [6, 9], [5, 10], [4, 11],
];

function buildBowIcon(m: TierMats): Voxel[] {
  const c = mk();
  for (const y of [5, 6]) {
    for (const [x, z] of BOW_STAVE) put(c, x, y, z, m.limb);
    for (const z of [5, 6, 7]) put(c, 8, y, z, m.grip); // hand wrap at the belly
    put(c, 4, y, 1, m.accent); // nock caps at the tips
    put(c, 4, y, 11, m.accent);
  }
  for (let z = 2; z <= 10; z++) put(c, 4, 6, z, m.string);
  if (m.tier >= 3) {
    for (const y of [5, 6]) {
      put(c, 7, y, 4, m.gem); // crystal/plasma limb inlays
      put(c, 7, y, 8, m.gem);
    }
  }
  // Nocked arrow resting on the grip, point past the stave.
  const shaft = m.tier === 5 ? P.PLASMA_CORE : P.ARROW_SHAFT;
  const fletch = m.tier === 5 ? P.PLASMA_GLOW : P.FLETCHING;
  for (const y of [5, 6]) {
    for (let x = 4; x <= 10; x++) put(c, x, y, 6, shaft);
    put(c, 11, y, 6, m.blade); // head
  }
  put(c, 12, 6, 6, m.edge); // point
  put(c, 2, 6, 6, fletch); // nock end + fletching fins
  put(c, 3, 6, 6, fletch);
  put(c, 3, 6, 7, fletch);
  put(c, 3, 6, 5, fletch);
  if (m.tier === 5 && m.glow !== null) {
    put(c, 4, 6, 0, m.glow); // tip halos
    put(c, 4, 6, 12, m.glow);
  }
  return voxels(c);
}

/** Helmet in 3/4 view (face toward +x); crest evolves leather cap → visor helm. */
function buildHelmetIcon(m: TierMats): Voxel[] {
  const c = mk();
  const shell = m.tier === 0 ? P.LEATHER : m.plate;
  const rim = m.tier === 0 ? P.LEATHER_D : m.edge;
  // Dome: rim flare at the bottom, tapering to a crown.
  disc(c, 6, 6, 2, 3.7, rim);
  disc(c, 6, 6, 3, 3.7, shell);
  disc(c, 6, 6, 4, 3.5, shell);
  disc(c, 6, 6, 5, 3.5, shell);
  disc(c, 6, 6, 6, 3.5, shell);
  disc(c, 6, 6, 7, 3.1, shell);
  disc(c, 6, 6, 8, 2.5, shell);
  disc(c, 6, 6, 9, 1.6, shell);

  if (m.tier === 0) {
    // Crude leather cap: crown stitch seam + hanging ear flaps.
    put(c, 4, 6, 8, P.WRAP_LINEN_D);
    put(c, 5, 6, 9, P.WRAP_LINEN_D);
    put(c, 6, 6, 10, P.WRAP_LINEN_D);
    put(c, 7, 6, 9, P.WRAP_LINEN_D);
    put(c, 8, 6, 8, P.WRAP_LINEN_D);
    box(c, 5, 2, 1, 6, 2, 3, P.LEATHER);
    box(c, 5, 10, 1, 6, 10, 3, P.LEATHER);
    return voxels(c);
  }

  // Face opening (dark) on the +x front, z 4–6.
  for (let z = 4; z <= 6; z++) {
    for (let y = 5; y <= 7; y++) {
      put(c, 8, y, z, P.IRON);
      put(c, 9, y, z, P.IRON);
    }
  }
  if (m.tier <= 4) {
    for (let z = 4; z <= 6; z++) put(c, 9, 6, z, shell); // nasal bar splits the eyes
  } else {
    // Plasma: wraparound energy visor instead of an open face.
    for (const z of [5, 6]) {
      for (let y = 4; y <= 8; y++) put(c, 9, y, z, P.PLASMA_CORE);
    }
  }

  if (m.tier === 1) {
    // Copper rivets around the rim.
    put(c, 9, 6, 3, m.accent);
    put(c, 3, 6, 3, m.accent);
    put(c, 6, 9, 3, m.accent);
    put(c, 6, 3, 3, m.accent);
  }
  if (m.tier === 2 || m.tier === 3) {
    // Low fin crest along the crown.
    put(c, 5, 6, 10, m.plate);
    put(c, 6, 6, 10, m.plate);
    put(c, 7, 6, 10, m.plate);
    put(c, 6, 6, 11, m.edge);
  }
  if (m.tier === 3 && m.glow !== null) {
    put(c, 9, 6, 7, m.gem); // brow gem + floating sparkle
    put(c, 10, 6, 7, m.glow);
  }
  if (m.tier === 4) {
    // Tall gold-based crest + gold rim trim at the cardinals.
    put(c, 5, 6, 10, m.accent);
    put(c, 6, 6, 10, m.accent);
    put(c, 7, 6, 10, m.accent);
    put(c, 5, 6, 11, m.plate);
    put(c, 6, 6, 11, m.plate);
    put(c, 7, 6, 11, m.plate);
    put(c, 6, 6, 12, m.edge);
    put(c, 9, 6, 2, m.accent);
    put(c, 3, 6, 2, m.accent);
    put(c, 6, 9, 2, m.accent);
    put(c, 6, 3, 2, m.accent);
  }
  if (m.tier === 5 && m.glow !== null) {
    // Comm antenna at the back + cyan side vents.
    put(c, 4, 6, 9, P.HULL_D);
    put(c, 4, 6, 10, P.HULL_D);
    put(c, 4, 6, 11, m.glow);
    put(c, 8, 3, 5, m.accent);
    put(c, 8, 9, 5, m.accent);
  }
  return voxels(c);
}

/** Cuirass front: tapered chest plate, pauldrons, sternum ridge, belt. */
function buildArmorIcon(m: TierMats): Voxel[] {
  const c = mk();
  box(c, 5, 3, 3, 7, 9, 8, m.plate); // chest
  box(c, 5, 4, 2, 7, 8, 2, m.plate); // waist taper
  box(c, 5, 2, 7, 7, 2, 8, m.plate); // pauldrons
  box(c, 5, 10, 7, 7, 10, 8, m.plate);
  put(c, 6, 2, 9, m.edge); // pauldron caps
  put(c, 6, 10, 9, m.edge);
  put(c, 5, 6, 9, m.edge); // collar ring around a dark neck hole
  put(c, 7, 6, 9, m.edge);
  put(c, 6, 5, 9, m.edge);
  put(c, 6, 7, 9, m.edge);
  put(c, 6, 6, 9, P.IRON);
  put(c, 6, 4, 9, m.grip); // shoulder straps
  put(c, 6, 8, 9, m.grip);
  for (let z = 3; z <= 8; z++) put(c, 8, 6, z, m.edge); // proud sternum ridge
  for (let y = 4; y <= 8; y++) put(c, 8, y, 2, m.grip); // belt
  put(c, 8, 6, 2, m.accent); // buckle
  if (m.tier === 0) {
    // Lashed wooden slats: hide cords straight across the chest.
    for (let y = 3; y <= 9; y++) {
      put(c, 8, y, 4, m.grip);
      put(c, 8, y, 6, m.grip);
    }
  }
  if (m.tier >= 3) {
    put(c, 8, 6, 5, m.gem); // chest emblem / power core
    put(c, 8, 6, 6, m.gem);
  }
  if (m.tier === 4) {
    put(c, 8, 4, 7, m.accent); // gold rosettes
    put(c, 8, 8, 7, m.accent);
  }
  if (m.tier === 5 && m.glow !== null) {
    put(c, 8, 4, 6, m.glow); // core shimmer beside the emblem
    put(c, 8, 8, 6, m.glow);
  }
  return voxels(c);
}

/** One boot: shaft + cuff + foot + toecap (+ tier flourishes). */
function bootOne(c: Cells, m: TierMats, bx: number, by: number): void {
  const cuff = m.tier === 0 ? P.WRAP_LINEN_D : m.accent;
  const toe = m.tier === 0 ? m.grip : m.blade;
  box(c, bx, by, 2, bx + 1, by + 1, 6, m.boot); // shaft
  box(c, bx, by, 7, bx + 1, by + 1, 7, cuff); // cuff trim
  box(c, bx, by, 0, bx + 2, by + 1, 1, m.boot); // foot
  box(c, bx + 3, by, 0, bx + 3, by + 1, 1, toe); // toecap
  if (m.tier >= 2) {
    box(c, bx + 2, by, 2, bx + 2, by + 1, 4, m.blade); // greave front
  } else {
    box(c, bx + 2, by, 2, bx + 2, by + 1, 2, m.grip); // ankle lash wraps
    box(c, bx + 2, by, 4, bx + 2, by + 1, 4, m.grip);
  }
  if (m.tier >= 3) box(c, bx + 2, by, 3, bx + 2, by + 1, 3, m.gem); // shin gem
  if (m.tier === 5 && m.glow !== null) {
    put(c, bx - 1, by, 0, m.glow); // heel thruster shimmer
    put(c, bx - 1, by + 1, 0, m.glow);
  }
}

/** Boots pair, staggered for depth. */
function buildBootsIcon(m: TierMats): Voxel[] {
  const c = mk();
  bootOne(c, m, 4, 3);
  bootOne(c, m, 3, 7);
  return voxels(c);
}

/** Ring: vertical band in the x/z plane with a big camera-facing stone on top. */
function buildRingIcon(m: TierMats): Voxel[] {
  const c = mk();
  for (const y of [5, 6]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const x = 6 + Math.round(3 * Math.cos(a));
      const z = 4 + Math.round(3 * Math.sin(a));
      put(c, x, y, z, z >= 6 ? m.edge : m.plate); // shoulders catch the light
    }
    put(c, 5, y, 7, m.accent); // prongs holding the stone
    put(c, 7, y, 7, m.accent);
    // The stone: 3-wide faceted block with a bright top-left facet.
    put(c, 5, y, 8, m.gem);
    put(c, 6, y, 8, m.gem);
    put(c, 7, y, 8, m.gem);
    put(c, 5, y, 9, m.edge);
    put(c, 6, y, 9, m.gem);
    put(c, 7, y, 9, m.gem);
    put(c, 6, y, 10, m.edge);
    if (m.tier >= 4) {
      put(c, 3, y, 4, m.accent); // gold filigree studs on the band
      put(c, 9, y, 4, m.accent);
    }
  }
  if (m.glow !== null) {
    put(c, 4, 6, 10, m.glow); // sparkles drifting off the stone
    put(c, 8, 6, 10, m.glow);
    put(c, 6, 6, 11, m.glow);
  }
  return voxels(c);
}

/** Amulet: diamond medallion hanging from a short V chain arc. */
function buildAmuletIcon(m: TierMats): Voxel[] {
  const c = mk();
  line(c, 2, 6, 11, 6, 6, 7, m.string); // chain
  line(c, 10, 6, 11, 6, 6, 7, m.string);
  put(c, 2, 6, 11, m.accent); // clasp studs at the chain ends
  put(c, 10, 6, 11, m.accent);
  put(c, 6, 5, 7, m.accent); // bail
  put(c, 6, 6, 7, m.accent);
  // Diamond medallion: metal frame, gem interior, one bright facet.
  const frame: ReadonlyArray<readonly [number, number]> = [
    [6, 6], [5, 5], [7, 5], [4, 4], [8, 4], [5, 3], [7, 3], [6, 2],
  ];
  for (const y of [5, 6]) {
    for (const [x, z] of frame) put(c, x, y, z, m.plate);
    put(c, 6, y, 5, m.gem);
    put(c, 5, y, 4, m.edge); // facet highlight
    put(c, 6, y, 4, m.gem);
    put(c, 7, y, 4, m.gem);
    put(c, 6, y, 3, m.gem);
  }
  if (m.glow !== null) {
    put(c, 3, 6, 2, m.glow); // sparkles around the medallion
    put(c, 9, 6, 2, m.glow);
    put(c, 6, 6, 0, m.glow);
  }
  return voxels(c);
}

// ── Projectiles (tiny, fly toward +x) ────────────────────────────────────────

function buildArrowProjectile(): Voxel[] {
  const c = mk();
  line(c, 1, 1, 1, 4, 1, 1, P.ARROW_SHAFT);
  put(c, 5, 1, 1, P.STEEL); // head
  put(c, 0, 1, 1, P.FLETCHING); // tail + fletching cross
  put(c, 0, 1, 2, P.FLETCHING);
  put(c, 0, 1, 0, P.FLETCHING);
  put(c, 0, 0, 1, P.FLETCHING);
  put(c, 0, 2, 1, P.FLETCHING);
  return voxels(c);
}

function buildPlasmaBoltProjectile(): Voxel[] {
  const c = mk();
  line(c, 1, 1, 1, 4, 1, 1, P.PLASMA_CORE);
  put(c, 5, 1, 1, P.PLASMA_GLOW); // hot leading tip
  put(c, 0, 1, 1, P.PLASMA_GLOW); // dissipating tail
  put(c, 2, 0, 1, P.PLASMA_GLOW); // crackle sparks
  put(c, 3, 2, 1, P.PLASMA_GLOW);
  put(c, 2, 1, 2, P.PLASMA_GLOW);
  return voxels(c);
}

function buildFireballProjectile(): Voxel[] {
  const c = mk();
  box(c, 1, 1, 0, 2, 2, 0, P.LAVA_M); // shadowed underside
  for (const z of [1, 2]) {
    for (let x = 0; x <= 3; x++) {
      for (let y = 0; y <= 3; y++) {
        const corner = (x === 0 || x === 3) && (y === 0 || y === 3);
        if (!corner) put(c, x, y, z, P.LAVA_L); // corona
      }
    }
    box(c, 1, 1, z, 2, 2, z, P.LAVA_BRIGHT); // core
  }
  box(c, 1, 1, 3, 2, 2, 3, P.LAVA_BRIGHT); // boiling top
  put(c, 0, 1, 2, P.EMBER); // ember flecks
  put(c, 3, 2, 1, P.EMBER);
  return voxels(c);
}

function buildIceShardProjectile(): Voxel[] {
  const c = mk();
  line(c, 1, 1, 1, 4, 1, 1, P.ICE_L);
  put(c, 5, 1, 1, P.SNOW_L); // needle point
  put(c, 0, 1, 1, P.ICE_D); // dark butt
  put(c, 2, 1, 2, P.ICE_M); // diamond cross-section facets
  put(c, 2, 1, 0, P.ICE_M);
  put(c, 2, 0, 1, P.ICE_M);
  put(c, 2, 2, 1, P.ICE_M);
  put(c, 3, 1, 2, P.SNOW_L); // glint
  return voxels(c);
}

function buildAxeProjectile(): Voxel[] {
  const c = mk();
  line(c, 0, 1, 0, 2, 1, 2, P.WOOD_M); // handle, diagonal mid-spin
  put(c, 0, 1, 0, P.WOOD_D); // butt
  put(c, 1, 1, 1, P.LEATHER_D); // grip lash
  put(c, 3, 1, 3, P.IRON); // eye
  box(c, 4, 1, 2, 4, 1, 4, P.STEEL); // bit
  box(c, 5, 1, 2, 5, 1, 4, P.SWORD_BLADE); // cutting edge
  return voxels(c);
}

function buildRockProjectile(): Voxel[] {
  const c = mk();
  for (let x = 0; x <= 2; x++) {
    for (let y = 0; y <= 2; y++) {
      if (!(x === 0 && y === 0)) put(c, x, y, 0, P.BASALT_D);
      if (!(x === 0 && y === 2)) put(c, x, y, 1, P.BASALT_M);
    }
  }
  put(c, 1, 1, 2, P.BASALT_L); // chipped top
  put(c, 2, 1, 2, P.BASALT_L);
  put(c, 1, 2, 2, P.BASALT_M);
  return voxels(c);
}

// ── Advanced player-bow projectiles (distinct per archetype) ─────────────────

/** Rimewood Bow — pale icy arrow that drags foes to a crawl. */
function buildFrostArrowProjectile(): Voxel[] {
  const c = mk();
  line(c, 1, 1, 1, 4, 1, 1, P.ICE_M); // frozen shaft
  put(c, 5, 1, 1, P.SNOW_L); // bright frozen point
  put(c, 0, 1, 1, P.ICE_L); // tail + rime fletching
  put(c, 0, 1, 2, P.ICE_L);
  put(c, 0, 1, 0, P.ICE_L);
  put(c, 0, 0, 1, P.ICE_L);
  put(c, 0, 2, 1, P.ICE_L);
  put(c, 2, 0, 1, P.ICE_D); // icy facet
  put(c, 3, 1, 2, P.SNOW_L); // frost glint
  return voxels(c);
}

/** Pyroclast Lance — smouldering ember bolt that clings and burns. */
function buildEmberArrowProjectile(): Voxel[] {
  const c = mk();
  line(c, 1, 1, 1, 4, 1, 1, P.LAVA_M); // smouldering shaft
  put(c, 5, 1, 1, P.LAVA_BRIGHT); // white-hot tip
  put(c, 0, 1, 1, P.EMBER); // ember tail
  put(c, 0, 1, 2, P.EMBER);
  put(c, 0, 1, 0, P.EMBER);
  put(c, 1, 2, 1, P.LAVA_L); // flame lick
  put(c, 2, 0, 1, P.EMBER); // trailing spark
  put(c, 3, 2, 1, P.LAVA_BRIGHT);
  return voxels(c);
}

/** Bombard Bow — a chunky lobbed charge that bursts on landing. */
function buildBombProjectile(): Voxel[] {
  const c = mk();
  for (let x = 1; x <= 3; x++) {
    for (let y = 0; y <= 2; y++) {
      for (let z = 0; z <= 2; z++) {
        const corner = (x === 1 || x === 3) && (y === 0 || y === 2) && (z === 0 || z === 2);
        if (!corner) put(c, x, y, z, P.BASALT_M);
      }
    }
  }
  box(c, 1, 0, 0, 3, 0, 2, P.BASALT_D); // shadowed underside
  put(c, 2, 2, 1, P.BASALT_L); // casing highlight
  put(c, 2, 1, 2, P.ECHO_CYAN); // charge rune glint
  put(c, 4, 2, 1, P.EMBER); // glowing fuse spark (leading top)
  return voxels(c);
}

/** Railstring Piercer — long sleek metal bolt that punches through ranks. */
function buildSpearBoltProjectile(): Voxel[] {
  const c = mk();
  line(c, 0, 1, 1, 4, 1, 1, P.IRON); // long heavy shaft
  put(c, 5, 1, 1, P.SWORD_BLADE); // honed point
  put(c, 4, 1, 1, P.STEEL); // bright neck
  put(c, 0, 1, 1, P.STEEL); // tail cap
  put(c, 1, 1, 2, P.STEEL); // stabilizer fins
  put(c, 1, 1, 0, P.STEEL);
  put(c, 3, 1, 1, P.ECHO_CYAN); // energized rail core
  return voxels(c);
}

// ── Thrown alchemy flasks (corked bottles, cork leads the tumble) ────────────

/**
 * A small corked bottle: a rounded liquid body, a glass glint, a glass neck and
 * a wooden cork at the leading tip. `liquid` colours the brew, `accent` is the
 * bright bubble/glow inside it — so each potion reads at a glance even mid-air.
 * (Fire/frost flasks also pick up the projectile burn/frost tint in flight.)
 */
function buildFlaskProjectile(liquid: number, accent: number): Voxel[] {
  const c = mk();
  const glass = P.ICE_L;
  for (let x = 1; x <= 3; x++) {
    for (let y = 0; y <= 2; y++) {
      for (let z = 0; z <= 2; z++) {
        const corner = (x === 1 || x === 3) && (y === 0 || y === 2) && (z === 0 || z === 2);
        if (!corner) put(c, x, y, z, liquid); // rounded glass body, liquid-filled
      }
    }
  }
  put(c, 0, 1, 1, liquid); // rounded back
  put(c, 2, 0, 2, glass); // glass glint on the shoulder
  put(c, 2, 1, 2, accent); // bright bubble in the brew
  put(c, 4, 1, 1, glass); // glass neck
  put(c, 5, 1, 1, P.WOOD_M); // cork (leading tip)
  return voxels(c);
}

const buildFireFlask = (): Voxel[] => buildFlaskProjectile(P.LAVA_L, P.LAVA_BRIGHT);
const buildFrostFlask = (): Voxel[] => buildFlaskProjectile(P.WATER_L, P.SNOW_L);
const buildToxicFlask = (): Voxel[] => buildFlaskProjectile(P.SKIN_GREEN, P.NAV_LIGHT_GREEN);
const buildShockFlask = (): Voxel[] => buildFlaskProjectile(P.SOLAR_BLUE, P.WATER_FOAM);
const buildVoidFlask = (): Voxel[] => buildFlaskProjectile(P.OBSIDIAN_M, P.OBSIDIAN_SHEEN);

/** Storm Titan forked lightning — a jagged cyan bolt with a near-white hot core. */
function buildLightningBolt(): Voxel[] {
  const c = mk();
  // Jagged main shaft zig-zagging forward (+x); core hot, edges cyan.
  put(c, 0, 1, 1, P.CRYSTAL_M); // trailing tail
  put(c, 1, 1, 2, P.PLASMA_CORE);
  put(c, 2, 1, 1, P.PLASMA_GLOW);
  put(c, 3, 1, 0, P.PLASMA_CORE);
  put(c, 4, 1, 1, P.PLASMA_GLOW);
  put(c, 5, 1, 1, P.PLASMA_GLOW); // leading tip (hottest)
  // A short fork crackling off the midpoint.
  put(c, 3, 0, 1, P.PLASMA_CORE);
  put(c, 4, 2, 2, P.CRYSTAL_L);
  return voxels(c);
}

// ── Manifest ─────────────────────────────────────────────────────────────────

const ITEM_ICON_KINDS = ['sword', 'bow', 'helmet', 'armor', 'boots', 'ring', 'amulet'] as const;
type ItemIconKind = (typeof ITEM_ICON_KINDS)[number];

const ICON_BUILDERS: Record<ItemIconKind, (m: TierMats) => Voxel[]> = {
  sword: buildSwordIcon,
  bow: buildBowIcon,
  helmet: buildHelmetIcon,
  armor: buildArmorIcon,
  boots: buildBootsIcon,
  ring: buildRingIcon,
  amulet: buildAmuletIcon,
};

/** Fixed per-kind bounds covering every tier's flourishes → identical bake size. */
const ICON_BOUNDS: Record<ItemIconKind, VoxelBounds> = {
  sword: { minX: 0, maxX: 13, minY: 4, maxY: 7, minZ: 0, maxZ: 13 },
  bow: { minX: 1, maxX: 13, minY: 4, maxY: 7, minZ: 0, maxZ: 12 },
  helmet: { minX: 2, maxX: 10, minY: 2, maxY: 10, minZ: 0, maxZ: 13 },
  armor: { minX: 4, maxX: 9, minY: 1, maxY: 11, minZ: 1, maxZ: 10 },
  boots: { minX: 1, maxX: 8, minY: 2, maxY: 9, minZ: 0, maxZ: 8 },
  ring: { minX: 2, maxX: 10, minY: 4, maxY: 7, minZ: 0, maxZ: 12 },
  amulet: { minX: 1, maxX: 11, minY: 4, maxY: 7, minZ: 0, maxZ: 12 },
};

function makeIconEntries(): StaticModelEntry[] {
  const entries: StaticModelEntry[] = [];
  for (const kind of ITEM_ICON_KINDS) {
    for (const m of TIER_MATS) {
      entries.push({
        key: `vx-item-${kind}-${m.tier}`,
        voxelW: 6,
        originY: 0.5,
        bounds: ICON_BOUNDS[kind],
        build: () => ICON_BUILDERS[kind](m),
      });
    }
  }
  return entries;
}

const PROJECTILE_ENTRIES: StaticModelEntry[] = [
  { key: `vx-proj-${ProjectileKind.ARROW}`, voxelW: 4, originY: 0.5, build: buildArrowProjectile },
  { key: `vx-proj-${ProjectileKind.PLASMA_BOLT}`, voxelW: 4, originY: 0.5, build: buildPlasmaBoltProjectile },
  { key: `vx-proj-${ProjectileKind.FIREBALL}`, voxelW: 4, originY: 0.5, build: buildFireballProjectile },
  { key: `vx-proj-${ProjectileKind.ICE_SHARD}`, voxelW: 4, originY: 0.5, build: buildIceShardProjectile },
  { key: `vx-proj-${ProjectileKind.AXE}`, voxelW: 4, originY: 0.5, build: buildAxeProjectile },
  { key: `vx-proj-${ProjectileKind.ROCK}`, voxelW: 4, originY: 0.5, build: buildRockProjectile },
  { key: `vx-proj-${ProjectileKind.FROST_ARROW}`, voxelW: 4, originY: 0.5, build: buildFrostArrowProjectile },
  { key: `vx-proj-${ProjectileKind.EMBER_ARROW}`, voxelW: 4, originY: 0.5, build: buildEmberArrowProjectile },
  { key: `vx-proj-${ProjectileKind.BOMB}`, voxelW: 4, originY: 0.5, build: buildBombProjectile },
  { key: `vx-proj-${ProjectileKind.SPEAR_BOLT}`, voxelW: 4, originY: 0.5, build: buildSpearBoltProjectile },
  // Thrown alchemy flasks.
  { key: `vx-proj-${ProjectileKind.FLASK_FIRE}`, voxelW: 4, originY: 0.5, build: buildFireFlask },
  { key: `vx-proj-${ProjectileKind.FLASK_FROST}`, voxelW: 4, originY: 0.5, build: buildFrostFlask },
  { key: `vx-proj-${ProjectileKind.FLASK_TOXIC}`, voxelW: 4, originY: 0.5, build: buildToxicFlask },
  { key: `vx-proj-${ProjectileKind.FLASK_SHOCK}`, voxelW: 4, originY: 0.5, build: buildShockFlask },
  { key: `vx-proj-${ProjectileKind.FLASK_VOID}`, voxelW: 4, originY: 0.5, build: buildVoidFlask },
  // Boss elemental.
  { key: `vx-proj-${ProjectileKind.LIGHTNING}`, voxelW: 4, originY: 0.5, build: buildLightningBolt },
];

// ── Resource icons (vx-res-<ResourceId>, HUD bar + cost chips) ──────────────

const RES_BOUNDS: VoxelBounds = { minX: 0, maxX: 11, minY: 0, maxY: 7, minZ: 0, maxZ: 9 };

function resBuilder(
  fn: (put: (x: number, y: number, z: number, c: number) => void) => void
): () => Voxel[] {
  return () => {
    const cells = new Map<string, Voxel>();
    fn((x, y, z, color) => cells.set(`${x},${y},${z}`, { x, y, z, color }));
    return Array.from(cells.values());
  };
}

function box3(
  put: (x: number, y: number, z: number, c: number) => void,
  x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number
): void {
  for (let z = z0; z <= z1; z++) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) put(x, y, z, c);
    }
  }
}

const RESOURCE_ENTRIES: StaticModelEntry[] = [
  // 0 Gold — coin stack + leaning coin
  { key: 'vx-res-0', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 3, 2, 0, 7, 5, 0, P.GOLD_ORE_D);
    box3(put, 3, 2, 1, 7, 5, 2, P.GOLD);
    box3(put, 4, 3, 3, 6, 4, 4, P.GOLD);
    put(5, 3, 5, P.GOLD_ORE);
    box3(put, 8, 3, 0, 9, 4, 1, P.GOLD_ORE);
  }) },
  // 1 Wood — two stacked logs with pale ring ends
  { key: 'vx-res-1', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 1, 2, 0, 9, 4, 1, P.TREE_TRUNK_L);
    box3(put, 1, 2, 0, 1, 4, 1, P.ARROW_SHAFT);
    box3(put, 9, 2, 0, 9, 4, 1, P.ARROW_SHAFT);
    box3(put, 3, 2, 2, 8, 4, 3, P.WOOD_M);
    box3(put, 3, 2, 2, 3, 4, 3, P.ARROW_SHAFT);
  }) },
  // 2 Stone — block pile
  { key: 'vx-res-2', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 2, 2, 0, 6, 5, 2, P.STONE_ORE_M);
    box3(put, 6, 3, 0, 9, 5, 1, P.STONE_ORE_D);
    box3(put, 3, 2, 3, 5, 4, 4, P.STONE_ORE_L);
  }) },
  // 3 Iron — crossed ingots
  { key: 'vx-res-3', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 2, 2, 0, 8, 4, 1, P.STEEL);
    box3(put, 2, 2, 0, 2, 4, 1, P.MAIL_D);
    box3(put, 4, 3, 2, 9, 5, 3, P.MAIL);
    box3(put, 9, 3, 2, 9, 5, 3, P.MAIL_D);
  }) },
  // 4 Crystal — glowing shard cluster
  { key: 'vx-res-4', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 4, 3, 0, 6, 5, 4, P.CRYSTAL_M);
    box3(put, 5, 4, 5, 5, 4, 6, P.CRYSTAL_L);
    box3(put, 2, 3, 0, 3, 4, 2, P.CRYSTAL_D);
    put(2, 3, 3, P.CRYSTAL_L);
    box3(put, 7, 3, 0, 8, 4, 1, P.CRYSTAL_M);
    put(8, 4, 2, P.CRYSTAL_L);
  }) },
  // 5 Sulfur — crusted yellow chunks
  { key: 'vx-res-5', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 3, 2, 0, 7, 5, 1, P.SULFUR_M);
    box3(put, 4, 3, 2, 6, 4, 3, P.SULFUR_L);
    put(5, 3, 4, P.SULFUR_L);
    box3(put, 8, 3, 0, 9, 4, 0, P.SULFUR_D);
  }) },
  // 6 Obsidian — jagged dark shard with violet sheen
  { key: 'vx-res-6', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 4, 3, 0, 7, 5, 1, P.OBSIDIAN_M);
    box3(put, 5, 3, 2, 6, 4, 4, P.OBSIDIAN_M);
    put(6, 3, 5, P.OBSIDIAN_SHEEN);
    put(6, 4, 2, P.OBSIDIAN_SHEEN);
    box3(put, 2, 3, 0, 3, 4, 0, P.OBSIDIAN_D);
  }) },
  // 7 Scrap — bent hull plates, burnt edge, status blinker
  { key: 'vx-res-7', voxelW: 6, originY: 0.5, bounds: RES_BOUNDS, build: resBuilder((put) => {
    box3(put, 2, 2, 0, 8, 5, 0, P.HULL_M);
    box3(put, 7, 2, 0, 8, 5, 0, P.HULL_BURNT);
    box3(put, 3, 3, 1, 7, 4, 1, P.HULL_L);
    put(4, 3, 2, P.NAV_LIGHT_GREEN);
    box3(put, 8, 3, 1, 9, 4, 2, P.COPPER);
  }) },
];

export const STATIC_MODELS: StaticModelEntry[] = [
  ...makeIconEntries(),
  ...PROJECTILE_ENTRIES,
  ...RESOURCE_ENTRIES,
];
