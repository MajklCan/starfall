/**
 * Mawgrove jungle props — the rainforest decoration dressing for MapId.JUNGLE.
 * Covers DecorKind:
 *   KAPOK_TREE(43) JUNGLE_FERN(44) HANGING_VINE(45) FUNGAL_BLOOM(46)
 *   MOSS_BOULDER(47) JUNGLE_IDOL(48)
 *
 * Authored with the shared prop-builder helpers (propBuilder/dapple/staticEntry/
 * vhash from props-temperate) at the same world scale (~10 voxels ≈ 1 tile at
 * voxelW 4). All colors from PALETTE; all dither is the deterministic spatial
 * hash, so re-bakes are stable (no Math.random / Date anywhere). Deep canopy
 * greens (JUNGLE_CANOPY_*), arching fern blades (JUNGLE_FERN_*), draped lianas
 * (VINE_*), sickly toadstools (FUNGAL_*) and moss-crept ruin stone (IDOL_STONE_*
 * / MOSS_*) give the biome its humid, overgrown, vine-strangled read.
 *
 * Scale: KAPOK overtops the temperate OAK (canopy top z ≈ 30); fern/bloom/boulder
 * are knee-to-hip walkable scatter; the vine curtain and idol read at chest-to-
 * head height. Bases sit at z=0.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import { DecorKind } from '../../../sim/ids';
import type { StaticModelEntry } from '../model-types';
import { propBuilder, dapple, vhash, staticEntry } from './props-temperate';

// ─── Shared palette mixes ───────────────────────────────────────────────────

const kapokBark = dapple(P.JUNGLE_BARK_M, P.JUNGLE_BARK_D, { light: P.JUNGLE_BARK_L, lightOdds: 1, salt: 50 });
const canopyDeep = dapple(P.JUNGLE_CANOPY_M, P.JUNGLE_CANOPY_D, { light: P.JUNGLE_CANOPY_L, lightOdds: 1, salt: 51 });
const canopyCrown = dapple(P.JUNGLE_CANOPY_M, P.JUNGLE_CANOPY_D, { light: P.JUNGLE_CANOPY_L, lightOdds: 3, salt: 52 });
const fernBlade = dapple(P.JUNGLE_FERN_M, P.JUNGLE_FERN_D, { light: P.JUNGLE_FERN_L, lightOdds: 3, salt: 53 });
const lianaCord = dapple(P.VINE_GREEN, P.VINE_GREEN_D, { salt: 54 });
const mossStone = dapple(P.STONE_ORE_M, P.STONE_ORE_D, { light: P.STONE_ORE_L, lightOdds: 1, salt: 55 });
const idolStone = dapple(P.IDOL_STONE_M, P.IDOL_STONE_D, { light: P.IDOL_STONE_L, lightOdds: 2, salt: 56 });

// ─── KAPOK_TREE(43) — a giant buttress-rooted rainforest emergent ───────────

function buildKapokTree(): Voxel[] {
  const b = propBuilder();
  // Eight flared buttress roots fanning out from the base — the kapok's
  // signature splayed plank-roots, taller and broader than any oak butt.
  const buttress: ReadonlyArray<readonly [number, number]> = [
    [3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2],
  ];
  for (const [dx, dy] of buttress) {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    for (let z = 0; z <= 5; z++) {
      const reach = Math.round((1 - z / 5) * 2); // root fin shrinks with height
      for (let r = 0; r <= reach; r++) {
        b.put(dx + sx * r, dy + sy * r, z, kapokBark);
      }
    }
  }
  // Tall straight 2×2 trunk rising clear above the buttresses to the crown.
  b.box(-1, -1, 0, 0, 0, 17, kapokBark);
  b.box(-2, -1, 0, 1, 0, 2, kapokBark); // thicker flared collar
  b.box(-1, -2, 0, 0, 1, 2, kapokBark);
  // A couple of dark bark seams climbing the bole.
  for (let z = 4; z <= 16; z += 3) b.put(1, 0, z, P.JUNGLE_BARK_D);
  for (let z = 6; z <= 14; z += 4) b.put(-1, -1, z, P.JUNGLE_BARK_D);
  // Major limbs forking out into the spreading layered canopy.
  b.line(0, 0, 16, 6, 4, 22, P.JUNGLE_BARK_D);
  b.line(0, 0, 16, -6, -3, 22, P.JUNGLE_BARK_D);
  b.line(-1, 0, 16, 1, -6, 21, P.JUNGLE_BARK_D);
  b.line(0, -1, 16, 4, 5, 21, P.JUNGLE_BARK_D);
  // Broad multi-deck umbrella canopy of deep jungle green — top z ≈ 30.
  b.blob(0, 0, 22, 9.2, 9.2, 4.4, canopyDeep, true);
  b.blob(0, 0, 26, 6.6, 6.6, 3.2, canopyDeep, true);
  b.blob(0, 0, 29, 3.6, 3.6, 2, canopyCrown, true);
  // Lower outrigger tufts giving the crown an uneven, layered rainforest skirt.
  b.blob(7, 5, 20, 2.6, 2.6, 1.8, canopyDeep, true);
  b.blob(-7, -4, 20, 2.4, 2.4, 1.6, canopyDeep, true);
  b.blob(-4, 7, 21, 2.2, 2.2, 1.5, canopyCrown, true);
  b.blob(5, -6, 21, 2.2, 2.2, 1.5, canopyDeep, true);
  // A few lianas trailing down off the lowest limbs for jungle character.
  for (const [vx, vy, top] of [[6, 4, 19], [-6, -3, 19], [3, -6, 18]] as const) {
    for (let z = top; z >= top - 6; z--) b.put(vx, vy, z, lianaCord);
  }
  return b.done();
}

// ─── JUNGLE_FERN(44) — a low broad cluster of arching fronds ────────────────

function buildJungleFern(): Voxel[] {
  const b = propBuilder();
  // A short woody crown the fronds spring from.
  b.put(0, 0, 0, P.JUNGLE_BARK_D);
  b.put(0, 0, 1, P.JUNGLE_BARK_D);
  // Eight arching fronds radiating out, each a stem that lifts then droops at
  // the tip — the classic fern fountain. Heights/spreads vary for an organic read.
  const fronds: ReadonlyArray<readonly [number, number, number, number]> = [
    // [dirX, dirY, reach, peakZ]
    [3, 0, 4, 5], [-3, 0, 4, 5], [0, 3, 4, 5], [0, -3, 4, 5],
    [2, 2, 3, 4], [-2, 2, 3, 4], [2, -2, 3, 4], [-2, -2, 3, 4],
  ];
  for (const [dx, dy, reach, peak] of fronds) {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    for (let i = 1; i <= reach; i++) {
      const t = i / reach;
      const x = sx * i;
      const y = sy * i;
      // rise to the peak around the middle, then droop toward the tip
      const z = Math.max(0, Math.round(peak * Math.sin(t * Math.PI) + 1));
      b.put(x, y, z, fernBlade);
      // little side-leaflets pinned along the rachis give the frond width
      if (i >= 2 && i < reach) {
        b.put(x - sy, y + sx, z, P.JUNGLE_FERN_M);
        b.put(x + sy, y - sx, z, P.JUNGLE_FERN_M);
      }
      if (i === reach) b.put(x, y, Math.max(0, z - 1), P.JUNGLE_FERN_L); // bright drooping tip
    }
  }
  // A bright unfurling fiddlehead at the centre crown.
  b.put(0, 0, 2, P.JUNGLE_FERN_L);
  b.put(1, 0, 2, P.JUNGLE_FERN_L);
  return b.done();
}

// ─── HANGING_VINE(45) — a draped curtain of lianas with a few leaves ────────

function buildHangingVine(): Voxel[] {
  const b = propBuilder();
  // A stout mossy bough up top that the lianas drape from (spans in x).
  b.box(-4, 0, 14, 4, 0, 15, dapple(P.JUNGLE_BARK_M, P.JUNGLE_BARK_D, { salt: 57 }));
  b.put(-4, 0, 16, P.MOSS_M); // moss creep on the bough
  b.put(2, 0, 16, P.MOSS_M);
  // Several strands of liana hanging at uneven lengths, each drifting a little
  // as it falls — a curtain, not a row of poles.
  const strands: ReadonlyArray<readonly [number, number]> = [
    // [x, bottomZ]
    [-4, 1], [-3, 4], [-1, 0], [0, 2], [2, 1], [3, 5], [4, 3],
  ];
  for (const [sx, bottom] of strands) {
    for (let z = 14; z >= bottom; z--) {
      const drift = Math.round((14 - z) * 0.18); // gentle sway as it descends
      b.put(sx + drift, 0, z, lianaCord);
    }
  }
  // Broad leaves and pods scattered down the curtain to break the strands up.
  const leaves: ReadonlyArray<readonly [number, number, number]> = [
    [-3, 9, P.JUNGLE_FERN_M], [0, 7, P.JUNGLE_FERN_L], [3, 10, P.JUNGLE_FERN_M],
    [-1, 4, P.JUNGLE_FERN_L], [2, 6, P.JUNGLE_FERN_M], [4, 8, P.JUNGLE_FERN_L],
  ];
  for (const [lx, lz, c] of leaves) {
    b.put(lx, 0, lz, c);
    b.put(lx, 1, lz, c); // a touch of depth so leaves read off the curtain
    b.put(lx + (vhash(lx, 0, lz, 58) % 2 === 0 ? 1 : -1), 0, lz - 1, c);
  }
  // A single fat seed-pod dangling near the bottom of one strand.
  b.put(3, 0, 4, P.VINE_GREEN_D);
  b.put(3, 0, 3, P.VINE_GREEN_D);
  b.put(3, 1, 3, P.VINE_GREEN_D);
  return b.done();
}

// ─── FUNGAL_BLOOM(46) — a cluster of oversized toxic toadstools ─────────────

function buildFungalBloom(): Voxel[] {
  const b = propBuilder();
  const capGreen = dapple(P.FUNGAL_CAP, P.FUNGAL_CAP_D, { salt: 59 });
  const capViolet = dapple(P.FUNGAL_VIOLET, P.FUNGAL_VIOLET_D, { salt: 60 });
  // Big central toadstool: pale swollen stalk + a domed sickly-green cap, spotted.
  b.box(-1, -1, 0, 0, 0, 4, P.BONE);
  b.put(0, 0, 5, P.BONE_D);
  b.disc(0, 0, 5, 3.2, capGreen);
  b.disc(0, 0, 6, 2.4, capGreen);
  b.disc(0, 0, 7, 1.2, capGreen);
  b.put(0, 0, 8, P.FUNGAL_CAP_D);
  // Spots + a faint bioluminescent glow accent ringing the crown.
  b.put(2, 0, 5, P.FUNGAL_GLOW);
  b.put(-1, 2, 5, P.FUNGAL_GLOW);
  b.put(0, -2, 6, P.FUNGAL_GLOW);
  b.put(1, 1, 7, P.FUNGAL_GLOW);
  b.put(-2, -1, 5, P.FUNGAL_CAP_D); // dark pore-spot
  b.put(1, -2, 5, P.FUNGAL_CAP_D);
  // A taller violet sibling leaning beside it.
  b.box(4, 1, 0, 4, 1, 5, P.BONE);
  b.put(4, 1, 6, P.BONE_D);
  b.disc(4, 1, 6, 2.1, capViolet);
  b.disc(4, 1, 7, 1.3, capViolet);
  b.put(4, 1, 8, P.FUNGAL_VIOLET_D);
  b.put(5, 1, 6, P.FUNGAL_GLOW); // glow speck
  b.put(4, 2, 7, P.FUNGAL_GLOW);
  // A squat green button on the other side.
  b.box(-4, 2, 0, -4, 2, 2, P.BONE);
  b.disc(-4, 2, 3, 1.6, capGreen);
  b.put(-4, 2, 4, P.FUNGAL_CAP_D);
  b.put(-3, 2, 3, P.FUNGAL_GLOW);
  // Spore-litter + glowing motes pooled on the ground marking the hazard zone.
  for (const [x, y] of [[3, -2], [-2, 3], [2, 3], [-3, -2], [5, -1], [-1, -3]] as const) {
    b.put(x, y, 0, vhash(x, y, 0, 61) % 2 === 0 ? P.FUNGAL_CAP_D : P.MOSS_D);
  }
  b.put(2, 2, 0, P.FUNGAL_GLOW);
  b.put(-3, 1, 0, P.FUNGAL_GLOW);
  return b.done();
}

// ─── MOSS_BOULDER(47) — a rounded stone furred with moss ────────────────────

function buildMossBoulder(): Voxel[] {
  const b = propBuilder();
  // Moss clings to upward-facing and shaded faces; bare grey stone elsewhere.
  const mossy = (x: number, y: number, z: number): number => {
    if (z >= 3 && vhash(x, y, z, 62) % 3 === 0) return P.MOSS_M; // moss cap
    if (z >= 2 && vhash(x, y, z, 63) % 5 === 0) return P.MOSS_D; // damp creep
    return mossStone(x, y, z);
  };
  // Hip-height rounded boulder, slightly squat, with a small leaning companion.
  b.blob(0, 0, 2.4, 4, 3.6, 3.2, mossy, true);
  b.blob(0.6, -0.6, 4.4, 2.2, 1.9, 1.4, mossy, true); // crown lobe
  b.blob(-3.2, 2.2, 1, 1.9, 1.7, 1.4, mossStone, true); // bare satellite
  // A continuous moss mat draped over the very top + a bright fresh patch.
  b.disc(0, 0, 5, 2.4, dapple(P.MOSS_M, P.MOSS_D, { light: P.MOSS_L, lightOdds: 3, salt: 64 }));
  b.put(1, -1, 6, P.MOSS_L);
  b.put(-1, 1, 6, P.MOSS_L);
  // A dry exposed facet catching the light + a dark shadow crease.
  b.put(3, -1, 2, P.STONE_ORE_L);
  b.put(2, -2, 3, P.STONE_ORE_L);
  b.put(-3, 0, 3, P.STONE_ORE_D);
  // A few mossy pebbles and a fern sprig at the foot.
  for (const [x, y] of [[4, 1], [-4, -1], [1, -4]] as const) b.put(x, y, 0, mossStone(x, y, 0));
  b.put(3, 2, 0, P.JUNGLE_FERN_M);
  b.put(3, 2, 1, P.JUNGLE_FERN_L);
  return b.done();
}

// ─── JUNGLE_IDOL(48) — a carved stone totem head on a stepped plinth ────────

function buildJungleIdol(): Voxel[] {
  const b = propBuilder();
  // Moss creeps onto shaded lower stone — weathered-ruin read.
  const ruin = (x: number, y: number, z: number): number =>
    z <= 5 && vhash(x, y, z, 65) % 4 === 0 ? P.MOSS_M : idolStone(x, y, z);
  // Stepped ziggurat plinth: three shrinking tiers.
  b.box(-4, -4, 0, 4, 4, 1, ruin);
  b.box(-3, -3, 2, 3, 3, 3, ruin);
  b.box(-2, -2, 4, 2, 2, 4, ruin);
  // The blocky carved totem head sitting on the top tier.
  b.box(-2, -1, 5, 2, 2, 12, idolStone);
  // A broad heavy brow ridge jutting over the face (front is −y).
  b.box(-2, -2, 10, 2, -2, 11, idolStone);
  b.box(-3, -1, 6, -3, 1, 11, idolStone); // flared cheek slabs
  b.box(3, -1, 6, 3, 1, 11, idolStone);
  // Deep-carved face on the front face: two sunken eye sockets, a slot mouth.
  for (const ex of [-1, 1] as const) {
    b.put(ex, -2, 9, P.IDOL_STONE_D);
    b.put(ex, -2, 8, P.IDOL_STONE_D);
  }
  b.put(0, -2, 9, P.IDOL_STONE_M); // bridge between the eyes
  for (let x = -1; x <= 1; x++) b.put(x, -2, 6, P.IDOL_STONE_D); // grim slot mouth
  b.put(0, -2, 7, P.IDOL_STONE_D); // notched nose/teeth
  // A simple carved headdress crest / horns crowning the head.
  b.put(-2, 0, 13, idolStone);
  b.put(2, 0, 13, idolStone);
  b.put(0, 0, 13, P.IDOL_STONE_L);
  b.put(0, 0, 14, P.IDOL_STONE_L);
  // Moss creep clinging across the brow, the steps and pooling at the base.
  b.put(-1, -2, 11, P.MOSS_M);
  b.put(1, -2, 11, P.MOSS_D);
  b.put(2, 1, 7, P.MOSS_M);
  b.put(-2, 2, 8, P.MOSS_D);
  for (const [x, y] of [[-3, 3], [3, -3], [4, 2], [-4, -2]] as const) b.put(x, y, 1, P.MOSS_M);
  b.put(-4, 0, 0, P.MOSS_D);
  b.put(4, -1, 0, P.MOSS_D);
  // A liana strangling one corner of the idol for overgrown jungle flavour.
  for (let z = 11; z >= 1; z--) b.put(3, -2, z, lianaCord);
  b.put(2, -2, 4, P.VINE_GREEN);
  b.put(3, -1, 8, P.VINE_GREEN);
  return b.done();
}

// ─── Exports ────────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  staticEntry(`vx-decor-${DecorKind.KAPOK_TREE}`, 4, buildKapokTree, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.JUNGLE_FERN}`, 4, buildJungleFern, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.HANGING_VINE}`, 4, buildHangingVine, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.FUNGAL_BLOOM}`, 4, buildFungalBloom, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.MOSS_BOULDER}`, 5, buildMossBoulder, { originY: 0.85 }),
  staticEntry(`vx-decor-${DecorKind.JUNGLE_IDOL}`, 4, buildJungleIdol, { originY: 0.85 }),
];
