/**
 * Combat: player slash (Q) + shoot (E), projectile flight/impact, damage,
 * deaths, XP/levels, loot drops. Owned by the `sim-combat` agent.
 *
 * Contract: docs/CONTRACTS.md §combat. world.ts and enemies.ts call these.
 */

import { addComponent, addEntity, hasComponent, removeEntity } from 'bitecs';
import { ECONOMY, EFFECTS, PLAYER, POTIONS, SIM, secondsToTicks, xpForLevel } from '../config';
import {
  EnemyC,
  Facing,
  Health,
  HurtFlash,
  Position,
  PrevPosition,
  ProjectileC,
  StatusEffect,
  dirFromVector,
  enemyQuery,
  projectileQuery,
  statusQuery,
} from './components';
import {
  DecorKind,
  EnemyState,
  NODE_RESOURCE,
  NodeKind,
  ProjectileKind,
  Rarity,
  SlotId,
  TierId,
  TileKind,
  type EnemyKindIdValue,
  type ProjectileKindValue,
  type RarityValue,
  type SoundCueKind,
  type TierIdValue,
} from './ids';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { ITEM_TABLE } from './defs/item-defs';
import { addPotion, potionCount, potionDef } from './defs/potion-defs';
import { DECOR_BLOCKS, MAP_TABLE, WOOD_DECOR } from './defs/map-defs';
import { computeDerivedStats, rollItem } from './inventory';
import { currentMap, distSq, elevAtPos, isWalkableTile, moveCircle } from './world';
import {
  pushEcho,
  pushEvent,
  pushSoundCue,
  type EnemyDef,
  type GroundHazard,
  type HazardFlavor,
  type ItemInstance,
  type MeleeStyle,
  type SimWorld,
} from './types';

export interface SpawnProjectileOpts {
  speed: number;
  damage: number;
  /** Max range in tiles (converted to ticksLeft internally). */
  range: number;
  /** 0 = player-owned, 1 = enemy-owned. */
  source: 0 | 1;
  kind: ProjectileKindValue;
  crit?: boolean;
  /** On-hit chill: move multiplier (<1) for slowTicks ticks. */
  slowMul?: number;
  slowTicks?: number;
  /** On-hit burn: dps for burnTicks ticks. */
  burnDps?: number;
  burnTicks?: number;
  /** On-hit curse (enemy → player): weaken the player's outgoing damage. */
  curseMul?: number;
  curseTicks?: number;
  /** Blast radius (tiles, 0 = none) and damage dealt to splash targets. */
  splashRadius?: number;
  splashDamage?: number;
  /** Player projectiles: extra enemies pierced. */
  pierce?: number;
}

const NODE_RESPAWN_S = 45;
const KNOCKBACK_TILES = 0.3;
const HURT_FLASH_TICKS = 6;
const PROJECTILE_HIT_PAD = 0.25;
const CONTAINER_REACH_PAD = 0.5;
const NODE_REACH_PAD = 0.5;
const DEFAULT_ENEMY_RADIUS = 0.4;
/** No-hit window (ticks) after a pierce so an arrow can't re-hit one target. */
const PIERCE_COOLDOWN_TICKS = 2;
/** Burn damage numbers float every Nth tick so the DoT doesn't spam them. */
const BURN_NUMBER_INTERVAL = 4;

/** Melee swing sound per attack style (advanced weapons swing differently). */
const SLASH_CUE: Record<MeleeStyle, SoundCueKind> = {
  slash: 'slash',
  cleave: 'slash_heavy',
  thrust: 'slash_thrust',
  spin: 'slash_spin',
};
/** Bow shot sound per projectile look (advanced bows fire differently). */
const SHOOT_CUE: Partial<Record<ProjectileKindValue, SoundCueKind>> = {
  [ProjectileKind.PLASMA_BOLT]: 'bow_plasma',
  [ProjectileKind.FROST_ARROW]: 'bow_frost',
  [ProjectileKind.EMBER_ARROW]: 'bow_fire',
  [ProjectileKind.BOMB]: 'bow_bomb',
  [ProjectileKind.SPEAR_BOLT]: 'bow_rail',
};

// ── Internal helpers ────────────────────────────────────────────────────────

function enemyDefOf(eid: number): EnemyDef | undefined {
  return ENEMY_TABLE[EnemyC.kind[eid]] as EnemyDef | undefined;
}

function dropGround(
  world: SimWorld,
  x: number,
  y: number,
  gold: number,
  item: ItemInstance | null
): void {
  world.groundItems.push({
    uid: world.nextUid++,
    x,
    y,
    gold,
    item,
    ttlTicks: secondsToTicks(ECONOMY.LOOT_TTL_S),
  });
}

/** Small deterministic scatter so stacked drops don't overlap exactly. */
function scatter(world: SimWorld, v: number): number {
  return v + (world.rng.next() - 0.5) * 0.8;
}

/** Loot rarity weights shifted up by the current map's difficulty. */
function rollDropRarity(world: SimWorld): RarityValue {
  const d = MAP_TABLE[world.mapId]?.difficulty ?? 0;
  const weights = [Math.max(0, 70 - 2 * d), 20, 8 + d, 2 + d];
  let r = world.rng.next() * (weights[0] + weights[1] + weights[2] + weights[3]);
  for (let i = 0; i < 4; i++) {
    r -= weights[i];
    if (r < 0) return i as RarityValue;
  }
  return Rarity.LEGENDARY;
}

/** Uniform non-unique def of the wanted tier; walks tiers down when empty. */
function pickDefIdForTier(world: SimWorld, tier: TierIdValue): number {
  for (let t = tier; t >= 0; t--) {
    const candidates: number[] = [];
    for (const def of ITEM_TABLE) {
      if (!def.unique && !def.shopOnly && def.tier === t) candidates.push(def.id);
    }
    if (candidates.length > 0) return candidates[world.rng.int(candidates.length)];
  }
  return -1;
}

function cooldownTicks(world: SimWorld, seconds: number): number {
  const aspd = Math.max(0.05, world.stats.attackSpeed);
  return Math.max(1, Math.round(secondsToTicks(seconds) / aspd));
}

// ── Status effects (slow + burn) ──────────────────────────────────────────────

function ensureStatus(world: SimWorld, eid: number): void {
  if (hasComponent(world.ecs, StatusEffect, eid)) return;
  addComponent(world.ecs, StatusEffect, eid);
  StatusEffect.slowTicks[eid] = 0;
  StatusEffect.slowMul[eid] = 1;
  StatusEffect.burnTicks[eid] = 0;
  StatusEffect.burnDps[eid] = 0;
  StatusEffect.slowDrTicks[eid] = 0;
}

/**
 * Chill a target. Anti-perma-slow (rewards kiting): the first chill lands full,
 * but a RE-application within the diminishing-returns window lands weakened, and
 * a weaker slow never prolongs a stronger active one — so one deep hit punishes,
 * then you can pull away instead of being locked in place. Player slows emit a
 * cue (enemy slows would spam it under multishot/splash).
 */
export function applySlow(world: SimWorld, eid: number, mul: number, ticks: number): void {
  if (mul >= 1 || ticks <= 0) return;
  ensureStatus(world, eid);

  // Diminishing returns: rapid re-slows are weaker and shorter.
  let effMul = mul;
  let effTicks = ticks;
  if (StatusEffect.slowDrTicks[eid] > 0) {
    effMul = 1 - (1 - mul) * EFFECTS.SLOW_DR_FACTOR;
    effTicks = Math.max(1, Math.round(ticks * EFFECTS.SLOW_DR_FACTOR));
  }
  StatusEffect.slowDrTicks[eid] = secondsToTicks(EFFECTS.SLOW_DR_WINDOW_S);

  const active = StatusEffect.slowTicks[eid] > 0;
  const clamped = Math.max(EFFECTS.MIN_SLOW_MULT, effMul);
  if (!active || clamped < StatusEffect.slowMul[eid]) {
    // No active slow, or this one is stronger → it takes over.
    StatusEffect.slowMul[eid] = clamped;
    StatusEffect.slowTicks[eid] = effTicks;
  } else if (clamped <= StatusEffect.slowMul[eid] + 1e-6) {
    // Equal strength → refresh to the longer duration (normal stacking).
    StatusEffect.slowTicks[eid] = Math.max(StatusEffect.slowTicks[eid], effTicks);
  }
  // Weaker than the active slow → ignored (does not prolong the strong one).

  const isPlayer = eid === world.player.eid;
  pushEvent(world, {
    kind: 'effect',
    x: Position.x[eid],
    y: Position.y[eid],
    effect: 'slow',
    target: isPlayer ? 'player' : 'enemy',
  });
  if (isPlayer) pushSoundCue(world, 'effect_slow', Position.x[eid], Position.y[eid]);
}

/** Ignite a target (DoT). Strongest dps wins; duration refreshes. */
export function applyBurn(world: SimWorld, eid: number, dps: number, ticks: number): void {
  if (dps <= 0 || ticks <= 0) return;
  ensureStatus(world, eid);
  const activeDps = StatusEffect.burnTicks[eid] > 0 ? StatusEffect.burnDps[eid] : 0;
  StatusEffect.burnDps[eid] = Math.max(activeDps, dps);
  StatusEffect.burnTicks[eid] = Math.max(StatusEffect.burnTicks[eid], ticks);
  const isPlayer = eid === world.player.eid;
  pushEvent(world, {
    kind: 'effect',
    x: Position.x[eid],
    y: Position.y[eid],
    effect: 'burn',
    target: isPlayer ? 'player' : 'enemy',
  });
  if (isPlayer) pushSoundCue(world, 'effect_burn', Position.x[eid], Position.y[eid]);
}

/**
 * Curse the PLAYER (Mummy Guardian): weaken outgoing damage for a while.
 * Stored on world.player (transient). Strongest (lowest) mul wins; duration
 * refreshes to the longer. Decremented in world.ts playerSystem.
 */
export function applyCurse(world: SimWorld, mul: number, ticks: number): void {
  if (mul >= 1 || ticks <= 0) return;
  const p = world.player;
  const active = p.curseTicks > 0;
  if (!active || mul < p.curseOutMul) p.curseOutMul = mul;
  p.curseTicks = active ? Math.max(p.curseTicks, ticks) : ticks;
  pushEvent(world, { kind: 'effect', x: Position.x[p.eid], y: Position.y[p.eid], effect: 'curse', target: 'player' });
  pushSoundCue(world, 'curse_apply', Position.x[p.eid], Position.y[p.eid]);
}

/** The player's current outgoing-damage multiplier (1 = no curse active). */
function curseMul(world: SimWorld): number {
  return world.player.curseTicks > 0 ? world.player.curseOutMul : 1;
}

/**
 * Tick down slows and apply burn DoT to every afflicted entity (player +
 * enemies). Runs after projectiles, before deathSystem so burn can kill and be
 * reaped the same tick. Burn bypasses armor (it's a DoT, not an impact).
 */
export function statusSystem(world: SimWorld): void {
  const dt = 1 / SIM.TICK_HZ;
  const playerEid = world.player.eid;
  for (const eid of statusQuery(world.ecs)) {
    if (StatusEffect.slowDrTicks[eid] > 0) StatusEffect.slowDrTicks[eid] -= 1;
    if (StatusEffect.slowTicks[eid] > 0) {
      StatusEffect.slowTicks[eid] -= 1;
      if (StatusEffect.slowTicks[eid] === 0) StatusEffect.slowMul[eid] = 1;
    }
    if (StatusEffect.burnTicks[eid] > 0) {
      const isPlayer = eid === playerEid;
      const alive = isPlayer ? world.player.respawnTicks === 0 : Health.hp[eid] > 0;
      if (alive) {
        const dmg = StatusEffect.burnDps[eid] * dt;
        Health.hp[eid] -= dmg;
        if (!isPlayer) HurtFlash.ticks[eid] = Math.max(HurtFlash.ticks[eid], 2);
        if (StatusEffect.burnTicks[eid] % BURN_NUMBER_INTERVAL === 0) {
          pushEvent(world, {
            kind: 'damage',
            x: Position.x[eid],
            y: Position.y[eid],
            amount: Math.max(1, Math.round(dmg * BURN_NUMBER_INTERVAL)),
            crit: false,
            target: isPlayer ? 'player' : 'enemy',
          });
        }
      }
      StatusEffect.burnTicks[eid] -= 1;
    }
  }
}

/** Apply an equipped melee weapon's slow/burn to a struck enemy. */
function applyMeleeFx(world: SimWorld, eid: number): void {
  const fx = world.stats.meleeEffect;
  if (fx.slowTicks > 0) applySlow(world, eid, fx.slowMul, fx.slowTicks);
  if (fx.burnTicks > 0) applyBurn(world, eid, fx.burnDps, fx.burnTicks);
}

/** Apply a projectile's carried slow/burn/curse to whatever it struck. */
function applyProjectileFx(world: SimWorld, proj: number, target: number): void {
  if (ProjectileC.slowTicks[proj] > 0) {
    applySlow(world, target, ProjectileC.slowMul[proj], ProjectileC.slowTicks[proj]);
  }
  if (ProjectileC.burnTicks[proj] > 0) {
    applyBurn(world, target, ProjectileC.burnDps[proj], ProjectileC.burnTicks[proj]);
  }
  // Curse only weakens the PLAYER (enemy shots); harmless no-op on enemies.
  if (ProjectileC.curseTicks[proj] > 0 && target === world.player.eid) {
    applyCurse(world, ProjectileC.curseMul[proj], ProjectileC.curseTicks[proj]);
  }
}

// ── Player attacks ──────────────────────────────────────────────────────────

/** Arc width (radians) + reach (tiles) for each melee swing archetype. */
function meleeArc(style: MeleeStyle): { arcRad: number; range: number } {
  switch (style) {
    case 'cleave':
      return { arcRad: (220 * Math.PI) / 180, range: 1.9 }; // wide all-but-behind sweep
    case 'thrust':
      return { arcRad: (46 * Math.PI) / 180, range: 2.7 }; // narrow but long lunge
    case 'spin':
      return { arcRad: Math.PI * 2, range: 1.75 }; // full 360° whirl
    default:
      return { arcRad: PLAYER.SLASH_ARC_RAD, range: PLAYER.SLASH_RANGE };
  }
}

/** Q pressed: melee arc toward cursor tile. Hits enemies, nodes, crates/chests. */
export function applySlash(world: SimWorld, tx: number, ty: number): void {
  const p = world.player;
  if (p.slashCd > 0) return;
  const eid = p.eid;
  const px = Position.x[eid];
  const py = Position.y[eid];

  let dx = tx - px;
  let dy = ty - py;
  const aimLen = Math.hypot(dx, dy);
  if (aimLen < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= aimLen;
    dy /= aimLen;
  }

  const meleeFx = world.stats.meleeEffect;
  const { arcRad, range } = meleeArc(meleeFx.attackStyle);

  p.aimX = tx;
  p.aimY = ty;
  Facing.dir[eid] = dirFromVector(dx, dy);

  // Combo chaining: chain swords land several fast swings before the full
  // recovery. `step` advances while the window is open, then resets after the
  // finisher (or when the window lapses, in playerSystem).
  const comboLen = Math.max(1, meleeFx.comboLength);
  const chaining = p.comboWindow > 0 && p.comboStep > 0 && p.comboStep < comboLen;
  const step = chaining ? p.comboStep + 1 : 1;
  if (step >= comboLen) {
    p.slashCd = cooldownTicks(world, PLAYER.SLASH_COOLDOWN_S); // full recovery after the finisher
    p.comboStep = 0;
    p.comboWindow = 0;
  } else {
    p.slashCd = cooldownTicks(world, PLAYER.COMBO_STEP_COOLDOWN_S); // quick mid-combo recovery
    p.comboStep = step;
    p.comboWindow = secondsToTicks(PLAYER.COMBO_WINDOW_S);
  }

  pushEvent(world, {
    kind: 'slashFx',
    x: px,
    y: py,
    dirX: dx,
    dirY: dy,
    style: meleeFx.attackStyle,
    step,
  });

  const map = currentMap(world);
  const cosHalfArc = Math.cos(arcRad / 2);
  let hitSomething = false;
  const arcHit = new Set<number>();

  const inArc = (x: number, y: number, pad: number): boolean => {
    const ex = x - px;
    const ey = y - py;
    const d = Math.hypot(ex, ey);
    if (d > range + pad) return false;
    if (d < 1e-6) return true;
    return (ex / d) * dx + (ey / d) * dy >= cosHalfArc - 1e-9;
  };

  // Enemies: damage + knockback away from the player + weapon on-hit fx.
  for (const e of enemyQuery(world.ecs)) {
    if (Health.hp[e] <= 0) continue;
    const radius = enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS;
    const ex = Position.x[e];
    const ey = Position.y[e];
    if (!inArc(ex, ey, radius)) continue;
    const crit = world.rng.next() < world.stats.critChance;
    damageEnemy(world, e, world.stats.meleeDamage * curseMul(world) * (crit ? 2 : 1), crit, px, py);
    applyMeleeFx(world, e);
    arcHit.add(e);
    hitSomething = true;

    let kx = ex - px;
    let ky = ey - py;
    const kLen = Math.hypot(kx, ky);
    if (kLen < 1e-6) {
      kx = dx;
      ky = dy;
    } else {
      kx /= kLen;
      ky /= kLen;
    }
    const moved = moveCircle(map, ex, ey, kx * KNOCKBACK_TILES, ky * KNOCKBACK_TILES, radius);
    Position.x[e] = moved.x;
    Position.y[e] = moved.y;
  }

  // Cleave/maul weapons: a ground shockwave that also hits enemies OUTSIDE the
  // arc (all-around), for a fraction of melee damage — "greater splash". The
  // shockwave FX/cue only fire when the swing actually connects (arc or splash)
  // so whiffing into empty air doesn't spam explosions + camera shake.
  if (meleeFx.splashRadius > 0) {
    const splashDmg = world.stats.meleeDamage * curseMul(world) * meleeFx.splashDamageFrac;
    let splashHit = false;
    for (const e of enemyQuery(world.ecs)) {
      if (Health.hp[e] <= 0 || arcHit.has(e)) continue;
      const radius = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + meleeFx.splashRadius;
      if (distSq(Position.x[e], Position.y[e], px, py) > radius * radius) continue;
      damageEnemy(world, e, splashDmg, false, px, py);
      applyMeleeFx(world, e);
      hitSomething = true;
      splashHit = true;
    }
    if (splashHit || arcHit.size > 0) {
      const flavor = meleeFx.burnTicks > 0 ? 'fire' : meleeFx.slowTicks > 0 ? 'frost' : 'impact';
      pushEvent(world, { kind: 'explode', x: px, y: py, radius: meleeFx.splashRadius, flavor });
      pushSoundCue(world, 'explosion', px, py);
    }
  }

  // Resource nodes: yield per hit, deplete with bonus + respawn timer.
  for (const node of map.nodes) {
    if (node.respawnTicks > 0 || node.hp <= 0) continue;
    if (!inArc(node.x, node.y, NODE_REACH_PAD)) continue;
    const resource = NODE_RESOURCE[node.kind];
    const yielded = 1 + world.rng.int(3);
    world.bank[resource] += yielded;
    node.hp -= 1;
    hitSomething = true;
    pushEvent(world, {
      kind: 'damage',
      x: node.x,
      y: node.y,
      amount: yielded,
      crit: false,
      target: 'node',
    });
    pushSoundCue(world, node.kind === NodeKind.TREE ? 'harvest_wood' : 'harvest_stone', node.x, node.y);
    if (node.hp <= 0) {
      node.hp = 0;
      node.respawnTicks = secondsToTicks(NODE_RESPAWN_S);
      world.bank[resource] += 3 + world.rng.int(3);
      pushEvent(world, { kind: 'nodeBroken', x: node.x, y: node.y, nodeKind: node.kind });
      pushSoundCue(world, 'node_break', node.x, node.y);
    }
  }

  // Wood decorations: any tree / snag / stump / log fells with Q for WOOD, not
  // just the dedicated TREE nodes — so anything tree-shaped harvests like one.
  // Felled props are marked `opened` (one-shot; render leaves a stump / clears
  // small props) and never re-harvest.
  for (const dec of map.decorations) {
    if (dec.opened || !WOOD_DECOR.has(dec.kind)) continue;
    if (!inArc(dec.x, dec.y, NODE_REACH_PAD)) continue;
    dec.opened = true;
    hitSomething = true;
    // Big standing trees (the blocking ones) drop a full haul; stumps/loose logs less.
    const yielded = DECOR_BLOCKS.has(dec.kind) ? 4 + world.rng.int(3) : 1 + world.rng.int(2);
    world.bank[NODE_RESOURCE[NodeKind.TREE]] += yielded;
    pushEvent(world, { kind: 'damage', x: dec.x, y: dec.y, amount: yielded, crit: false, target: 'node' });
    pushEvent(world, { kind: 'nodeBroken', x: dec.x, y: dec.y, nodeKind: NodeKind.TREE });
    pushSoundCue(world, 'harvest_wood', dec.x, dec.y);
  }

  // Loot containers: smash open, drop gold + chance of an item.
  const difficulty = MAP_TABLE[world.mapId]?.difficulty ?? 0;
  const reachSq = (range + CONTAINER_REACH_PAD) ** 2;
  for (const dec of map.decorations) {
    if (dec.kind !== DecorKind.CRATE && dec.kind !== DecorKind.CHEST) continue;
    if (dec.opened) continue;
    if (distSq(dec.x, dec.y, px, py) > reachSq) continue;
    dec.opened = true;
    hitSomething = true;
    const gold = (10 + world.rng.int(21)) * (1 + difficulty);
    dropGround(world, scatter(world, dec.x), scatter(world, dec.y), gold, null);
    if (world.rng.next() < 0.4) {
      const usualTier = Math.min(TierId.PLASMA, difficulty) as TierIdValue;
      const tier =
        dec.kind === DecorKind.CHEST
          ? (Math.min(TierId.PLASMA, usualTier + world.rng.int(2)) as TierIdValue)
          : usualTier;
      const defId = pickDefIdForTier(world, tier);
      if (defId >= 0) {
        const item = rollItem(world, defId, rollDropRarity(world));
        dropGround(world, scatter(world, dec.x), scatter(world, dec.y), 0, item);
      }
    }
    pushEvent(world, { kind: 'chestOpened', x: dec.x, y: dec.y });
    pushSoundCue(world, 'chest_open', dec.x, dec.y);
  }

  // The swing sound is the weapon's "attack sound" (heavy cleave / thrust whip /
  // spin whirl / plain slash); a connecting hit adds the impact cue on top.
  pushSoundCue(world, SLASH_CUE[meleeFx.attackStyle] ?? 'slash', px, py);
  if (hitSomething) pushSoundCue(world, 'slash_hit', px, py);
}

/** E pressed: spawn a player projectile toward the cursor tile. */
export function applyShoot(world: SimWorld, tx: number, ty: number): void {
  const p = world.player;
  if (p.shootCd > 0) return;
  const eid = p.eid;
  const px = Position.x[eid];
  const py = Position.y[eid];

  let dx = tx - px;
  let dy = ty - py;
  const aimLen = Math.hypot(dx, dy);
  if (aimLen < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= aimLen;
    dy /= aimLen;
  }

  p.shootCd = cooldownTicks(world, PLAYER.SHOOT_COOLDOWN_S);
  p.aimX = tx;
  p.aimY = ty;
  Facing.dir[eid] = dirFromVector(dx, dy);

  const bow = p.equipment[SlotId.BOW];
  const bowDef = bow ? ITEM_TABLE[bow.defId] : undefined;
  const crit = world.rng.next() < world.stats.critChance;
  const fx = world.stats.rangedEffect;
  // Per-bow projectile look: an explicit kind from the bow, else the tier
  // default (plasma bows fire bolts, everything else arrows).
  const kind: ProjectileKindValue =
    fx.projectileKind >= 0
      ? (fx.projectileKind as ProjectileKindValue)
      : bowDef && bowDef.tier === TierId.PLASMA
        ? ProjectileKind.PLASMA_BOLT
        : ProjectileKind.ARROW;
  // Per-bow shot speed: an absolute override (slow lobs / hypersonic rails) or
  // the derived projectile-speed stat.
  const speed = fx.shotSpeed > 0 ? fx.shotSpeed : world.stats.projectileSpeed;
  const damage = world.stats.rangedDamage * curseMul(world) * (crit ? 2 : 1);
  const splashDamage = fx.splashRadius > 0 ? damage * fx.splashDamageFrac : 0;

  // Scattershot bows fan `multishot` arrows over `spreadRad`; otherwise one.
  const n = Math.max(1, fx.multishot);
  const baseAngle = Math.atan2(dy, dx);
  for (let i = 0; i < n; i++) {
    const offset = n === 1 ? 0 : (i / (n - 1) - 0.5) * fx.spreadRad;
    const a = baseAngle + offset;
    const adx = Math.cos(a);
    const ady = Math.sin(a);
    spawnProjectile(world, px + adx * 0.3, py + ady * 0.3, adx, ady, {
      speed,
      damage,
      range: PLAYER.PROJECTILE_RANGE,
      source: 0,
      kind,
      crit,
      slowMul: fx.slowMul,
      slowTicks: fx.slowTicks,
      burnDps: fx.burnDps,
      burnTicks: fx.burnTicks,
      splashRadius: fx.splashRadius,
      splashDamage,
      pierce: fx.pierce,
    });
  }
  pushSoundCue(world, SHOOT_CUE[kind] ?? 'bow_shoot', px, py);
}

/**
 * Space pressed: dash in (dx,dy) — or the way we're facing if none given —
 * spending a chunk of stamina and granting brief invulnerability (i-frames).
 * The actual movement runs in playerSystem while dashTicks > 0. Gated by
 * stamina, not a cooldown: an empty bar simply can't dash (the HUD shows why).
 */
export function applyDash(world: SimWorld, dx: number, dy: number): void {
  const p = world.player;
  if (p.respawnTicks > 0 || p.dashTicks > 0) return; // dead or already mid-dash
  if (p.stamina < PLAYER.DASH_STAMINA_COST) return; // not enough stamina
  const eid = p.eid;
  let nx = dx;
  let ny = dy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    const a = (Facing.dir[eid] * Math.PI) / 4; // dash toward current facing
    nx = Math.cos(a);
    ny = Math.sin(a);
  } else {
    nx = dx / len;
    ny = dy / len;
  }
  p.stamina -= PLAYER.DASH_STAMINA_COST;
  p.dashDirX = nx;
  p.dashDirY = ny;
  p.dashTicks = PLAYER.DASH_TICKS;
  p.iframeTicks = PLAYER.DASH_IFRAME_TICKS;
  Facing.dir[eid] = dirFromVector(nx, ny);
  pushEvent(world, { kind: 'dash', x: Position.x[eid], y: Position.y[eid], dirX: nx, dirY: ny });
  pushSoundCue(world, 'dodge', Position.x[eid], Position.y[eid]);
}

// ── Projectiles ─────────────────────────────────────────────────────────────

/** Spawn any projectile (player or enemy). Returns the eid. */
export function spawnProjectile(
  world: SimWorld,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  opts: SpawnProjectileOpts
): number {
  let nx = 1;
  let ny = 0;
  const len = Math.hypot(dirX, dirY);
  if (len > 1e-6) {
    nx = dirX / len;
    ny = dirY / len;
  }
  const eid = addEntity(world.ecs);
  addComponent(world.ecs, Position, eid);
  addComponent(world.ecs, PrevPosition, eid);
  addComponent(world.ecs, ProjectileC, eid);
  Position.x[eid] = x;
  Position.y[eid] = y;
  PrevPosition.x[eid] = x;
  PrevPosition.y[eid] = y;
  ProjectileC.dirX[eid] = nx;
  ProjectileC.dirY[eid] = ny;
  ProjectileC.speed[eid] = opts.speed;
  ProjectileC.damage[eid] = opts.damage;
  ProjectileC.ticksLeft[eid] = Math.max(
    1,
    Math.ceil((opts.range / Math.max(0.001, opts.speed)) * SIM.TICK_HZ)
  );
  ProjectileC.source[eid] = opts.source;
  ProjectileC.kindOf[eid] = opts.kind;
  ProjectileC.crit[eid] = opts.crit ? 1 : 0;
  ProjectileC.elev0[eid] = elevAtPos(currentMap(world), x, y);
  ProjectileC.slowMul[eid] = opts.slowMul ?? 1;
  ProjectileC.slowTicks[eid] = opts.slowTicks ?? 0;
  ProjectileC.burnDps[eid] = opts.burnDps ?? 0;
  ProjectileC.burnTicks[eid] = opts.burnTicks ?? 0;
  ProjectileC.curseMul[eid] = opts.curseMul ?? 1;
  ProjectileC.curseTicks[eid] = opts.curseTicks ?? 0;
  ProjectileC.splashR[eid] = opts.splashRadius ?? 0;
  ProjectileC.splashDmg[eid] = opts.splashDamage ?? 0;
  ProjectileC.pierce[eid] = opts.pierce ?? 0;
  ProjectileC.pierceCd[eid] = 0;
  return eid;
}

/**
 * Detonate a splash projectile at (x,y): area damage + carried slow/burn to
 * everything in radius (enemies for player shots, the player for enemy lobs).
 */
function explodeProjectile(world: SimWorld, eid: number, x: number, y: number): void {
  const r = ProjectileC.splashR[eid];
  const dmg = ProjectileC.splashDmg[eid];
  const flavor: 'fire' | 'frost' | 'impact' =
    ProjectileC.burnTicks[eid] > 0 ? 'fire' : ProjectileC.slowTicks[eid] > 0 ? 'frost' : 'impact';
  if (ProjectileC.source[eid] === 0) {
    for (const e of enemyQuery(world.ecs)) {
      if (Health.hp[e] <= 0) continue;
      const er = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + r;
      if (distSq(x, y, Position.x[e], Position.y[e]) > er * er) continue;
      if (dmg > 0) damageEnemy(world, e, dmg, false, x, y);
      applyProjectileFx(world, eid, e);
    }
  } else {
    const p = world.player;
    if (p.respawnTicks === 0) {
      const pr = PLAYER.COLLISION_RADIUS + r;
      if (distSq(x, y, Position.x[p.eid], Position.y[p.eid]) <= pr * pr) {
        if (dmg > 0) damagePlayer(world, dmg, x, y);
        applyProjectileFx(world, eid, p.eid);
      }
    }
  }
  pushEvent(world, { kind: 'explode', x, y, radius: r, flavor });
  pushSoundCue(world, 'explosion', x, y);
}

/** Remove a projectile, detonating first if it carries a splash radius. */
function despawnProjectile(world: SimWorld, eid: number, x: number, y: number): void {
  if (ProjectileC.splashR[eid] > 0) explodeProjectile(world, eid, x, y);
  // Thrown flask: drop its aftermath (knockback + lingering cloud) at the burst.
  const potionId = world.thrownPotions.get(eid);
  if (potionId !== undefined) {
    world.thrownPotions.delete(eid);
    potionAftermath(world, potionId, x, y);
  }
  removeEntity(world.ecs, eid);
}

/**
 * Swept projectile-vs-circle test: does the flight segment (ox,oy)→(nx,ny) pass
 * within `r` of target (ex,ey) THIS tick? Testing the whole segment (not just the
 * post-step point) stops a fast arrow tunnelling through a small enemy's hit band
 * between two 20 Hz samples.
 *
 * The `t > 0` guard means we only count a target whose closest approach lies on
 * the segment itself — i.e. one the projectile is passing THROUGH this tick — not
 * one it is already receding from (closest approach at the trailing start point).
 * That keeps a piercing arrow from re-hitting an enemy it just pierced as its
 * swept tail lingers over the trailing edge of that enemy's circle.
 */
function sweptHit(
  ox: number,
  oy: number,
  nx: number,
  ny: number,
  ex: number,
  ey: number,
  r: number
): boolean {
  const abx = nx - ox;
  const aby = ny - oy;
  const len2 = abx * abx + aby * aby;
  if (len2 <= 1e-12) return distSq(ox, oy, ex, ey) <= r * r; // not moving — point test
  const t = Math.max(0, Math.min(1, ((ex - ox) * abx + (ey - oy) * aby) / len2));
  if (t <= 0) return false; // receding from an already-passed target — skip
  const cx = ox + abx * t;
  const cy = oy + aby * t;
  return distSq(cx, cy, ex, ey) <= r * r;
}

/** Advance projectiles, resolve impacts (player↔enemy by source), apply fx. */
export function projectileSystem(world: SimWorld): void {
  const map = currentMap(world);
  const p = world.player;
  const playerAlive = p.respawnTicks === 0;

  for (const eid of projectileQuery(world.ecs)) {
    const stepDist = ProjectileC.speed[eid] / SIM.TICK_HZ;
    // Pre-step point: hit tests sweep the WHOLE segment ox,oy → nx,ny this tick
    // (continuous collision), so a fast arrow can't tunnel through a small
    // enemy's hit band between two 20 Hz samples.
    const ox = Position.x[eid];
    const oy = Position.y[eid];
    const nx = ox + ProjectileC.dirX[eid] * stepDist;
    const ny = oy + ProjectileC.dirY[eid] * stepDist;
    Position.x[eid] = nx;
    Position.y[eid] = ny;

    // Flight obstruction. Arrows fly OVER liquids (water/lava are flat — you
    // can shoot across a river), but a solid prop/building/border or a cliff
    // wall ≥2 levels above the firing line stops them.
    const ftx = Math.floor(nx);
    const fty = Math.floor(ny);
    const inBounds = ftx >= 0 && fty >= 0 && ftx < map.width && fty < map.height;
    const tile = inBounds ? map.tiles[fty * map.width + ftx] : -1;
    const overLiquid = tile === TileKind.WATER || tile === TileKind.LAVA;
    const solidBlock = !inBounds || (!isWalkableTile(map, ftx, fty) && !overLiquid);
    const wallBlock = inBounds && map.elevation[fty * map.width + ftx] - ProjectileC.elev0[eid] >= 2;
    if (solidBlock || wallBlock) {
      despawnProjectile(world, eid, nx, ny);
      continue;
    }

    if (ProjectileC.pierceCd[eid] > 0) {
      // Just pierced a target — hold fire briefly so it doesn't re-hit it.
      ProjectileC.pierceCd[eid] -= 1;
    } else if (ProjectileC.source[eid] === 0) {
      // Player projectile: first live enemy within radius + pad. Never nodes.
      let struck = -1;
      for (const e of enemyQuery(world.ecs)) {
        if (Health.hp[e] <= 0) continue;
        const r = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + PROJECTILE_HIT_PAD;
        if (sweptHit(ox, oy, nx, ny, Position.x[e], Position.y[e], r)) {
          struck = e;
          break;
        }
      }
      if (struck !== -1) {
        if (ProjectileC.splashR[eid] > 0) {
          // Bomb arrow: the blast (explodeProjectile) is the whole attack.
          despawnProjectile(world, eid, nx, ny);
          continue;
        }
        damageEnemy(world, struck, ProjectileC.damage[eid], ProjectileC.crit[eid] === 1, Position.x[eid], Position.y[eid]);
        applyProjectileFx(world, eid, struck);
        pushSoundCue(world, 'arrow_hit', nx, ny);
        if (ProjectileC.pierce[eid] > 0) {
          ProjectileC.pierce[eid] -= 1;
          ProjectileC.pierceCd[eid] = PIERCE_COOLDOWN_TICKS;
        } else {
          removeEntity(world.ecs, eid);
          continue;
        }
      }
    } else if (playerAlive && ProjectileC.splashR[eid] === 0) {
      // Direct-hit enemy projectile.
      const r = PLAYER.COLLISION_RADIUS + PROJECTILE_HIT_PAD;
      if (sweptHit(ox, oy, nx, ny, Position.x[p.eid], Position.y[p.eid], r)) {
        damagePlayer(world, ProjectileC.damage[eid], nx, ny);
        applyProjectileFx(world, eid, p.eid);
        removeEntity(world.ecs, eid);
        continue;
      }
    }
    // Enemy SPLASH projectiles (mortar lobs) ignore mid-flight contact — they
    // detonate at the end of their range / on a wall, so they're dodgeable.

    if (ProjectileC.ticksLeft[eid] <= 1) {
      despawnProjectile(world, eid, nx, ny);
      continue;
    }
    ProjectileC.ticksLeft[eid] -= 1;
  }
}

// ── Thrown potions + lingering hazards ──────────────────────────────────────

/**
 * Lob a flask at (tx, ty). The flask is a normal splash projectile, so it
 * flies, renders and bursts on the first enemy (or at the aimed tile) through
 * the existing projectile machinery. We register it in world.thrownPotions so
 * the burst can drop the right aftermath — knockback + a lingering cloud — at
 * the exact impact point. Shares POTIONS.THROW_COOLDOWN_S across all flasks.
 */
export function applyThrowPotion(world: SimWorld, id: number, tx: number, ty: number): void {
  const p = world.player;
  if (p.respawnTicks > 0) return;
  const def = potionDef(id);
  const t = def?.throw;
  if (!def || !t) {
    pushEvent(world, { kind: 'error', text: 'Nothing to throw.' });
    pushSoundCue(world, 'error');
    return;
  }
  if (p.throwCd > 0) {
    pushEvent(world, { kind: 'error', text: 'Still winding up.' });
    pushSoundCue(world, 'error');
    return;
  }
  if (potionCount(p, id) <= 0) {
    pushEvent(world, { kind: 'error', text: `No ${def.name} left.` });
    pushSoundCue(world, 'error');
    return;
  }

  addPotion(p, id, -1);
  p.throwCd = secondsToTicks(POTIONS.THROW_COOLDOWN_S);

  const px = Position.x[p.eid];
  const py = Position.y[p.eid];
  let dx = tx - px;
  let dy = ty - py;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= dist;
    dy /= dist;
  }
  const range = Math.max(POTIONS.THROW_MIN_RANGE, Math.min(POTIONS.THROW_MAX_RANGE, dist));

  const eid = spawnProjectile(world, px + dx * 0.3, py + dy * 0.3, dx, dy, {
    speed: t.shotSpeed,
    damage: 0, // the blast (splashDamage) is the whole hit
    range,
    source: 0,
    kind: t.projectileKind,
    splashRadius: t.radius,
    splashDamage: t.damage,
    burnDps: t.burn ? t.damage * t.burn.dpsFrac : 0,
    burnTicks: t.burn ? secondsToTicks(t.burn.durationS) : 0,
    slowMul: t.slow ? t.slow.mul : 1,
    slowTicks: t.slow ? secondsToTicks(t.slow.durationS) : 0,
  });
  world.thrownPotions.set(eid, id);
  Facing.dir[p.eid] = dirFromVector(dx, dy);
  p.aimX = tx;
  p.aimY = ty;
  pushSoundCue(world, 'bow_bomb', px, py); // glassy lob (reuses the bomb-shot cue)
}

/** Knockback + lingering cloud dropped where a thrown flask burst. */
function potionAftermath(world: SimWorld, id: number, x: number, y: number): void {
  const t = potionDef(id)?.throw;
  if (!t) return;
  const map = currentMap(world);

  // Concussive shove away from the blast centre (Thunderclap & friends).
  if (t.knockback && t.knockback > 0) {
    for (const e of enemyQuery(world.ecs)) {
      if (Health.hp[e] <= 0) continue;
      const er = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + t.radius;
      const ex = Position.x[e];
      const ey = Position.y[e];
      if (distSq(x, y, ex, ey) > er * er) continue;
      let kx = ex - x;
      let ky = ey - y;
      const kLen = Math.hypot(kx, ky) || 1;
      kx /= kLen;
      ky /= kLen;
      const r = enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS;
      const moved = moveCircle(map, ex, ey, kx * t.knockback, ky * t.knockback, r);
      Position.x[e] = moved.x;
      Position.y[e] = moved.y;
    }
  }

  // Lingering ground cloud (wildfire / frost field / toxin / tar well).
  const l = t.linger;
  if (l) {
    const reapplyS = l.reapplySlow && t.slow ? secondsToTicks(0.6) : 0;
    const reapplyB = l.reapplyBurn && t.burn ? secondsToTicks(0.6) : 0;
    spawnHazard(world, {
      x,
      y,
      radius: l.radius ?? t.radius,
      durationTicks: secondsToTicks(l.durationS),
      tickDamage: l.tickDamage ?? 0,
      slowMul: reapplyS > 0 && t.slow ? t.slow.mul : 1,
      slowTicks: reapplyS,
      burnDps: reapplyB > 0 && t.burn ? t.damage * t.burn.dpsFrac : 0,
      burnTicks: reapplyB,
      flavor: t.flavor,
      source: 0,
    });
  }
}

export interface SpawnHazardOpts {
  x: number;
  y: number;
  radius: number;
  durationTicks: number;
  /** Ticks before the cloud blooms (≈ flask flight). 0 = immediate. */
  delayTicks?: number;
  tickDamage?: number;
  slowMul?: number;
  slowTicks?: number;
  burnDps?: number;
  burnTicks?: number;
  flavor: HazardFlavor;
  source?: 0 | 1;
}

/** Register a lingering area hazard (thrown-potion clouds). Returns it. */
export function spawnHazard(world: SimWorld, opts: SpawnHazardOpts): GroundHazard {
  const h: GroundHazard = {
    x: opts.x,
    y: opts.y,
    radius: opts.radius,
    delayTicks: opts.delayTicks ?? 0,
    ticksLeft: Math.max(1, opts.durationTicks),
    tickDamage: opts.tickDamage ?? 0,
    slowMul: opts.slowMul ?? 1,
    slowTicks: opts.slowTicks ?? 0,
    burnDps: opts.burnDps ?? 0,
    burnTicks: opts.burnTicks ?? 0,
    flavor: opts.flavor,
    source: opts.source ?? 0,
  };
  world.hazards.push(h);
  // Bloom puff so the cloud announces itself the instant it lands.
  if (h.delayTicks === 0) {
    pushEvent(world, { kind: 'explode', x: h.x, y: h.y, radius: h.radius, flavor: h.flavor });
  }
  return h;
}

/**
 * Tick every lingering hazard: on its tick-window re-apply damage/slow/burn to
 * enemies inside the radius (cloud DoT bypasses guard/facing — gas doesn't care
 * about shields); emit a periodic puff so it reads as alive; expire when spent.
 */
export function hazardSystem(world: SimWorld): void {
  const hazards = world.hazards;
  if (hazards.length === 0) return;
  const kept: GroundHazard[] = [];
  for (const h of hazards) {
    if (h.delayTicks > 0) {
      h.delayTicks -= 1;
      kept.push(h);
      continue;
    }
    if (h.source === 0 && h.ticksLeft % POTIONS.HAZARD_TICK_INTERVAL === 0) {
      for (const e of enemyQuery(world.ecs)) {
        if (Health.hp[e] <= 0) continue;
        const er = (enemyDefOf(e)?.radius ?? DEFAULT_ENEMY_RADIUS) + h.radius;
        if (distSq(h.x, h.y, Position.x[e], Position.y[e]) > er * er) continue;
        if (h.tickDamage > 0) damageEnemy(world, e, h.tickDamage, false);
        if (h.slowTicks > 0) applySlow(world, e, h.slowMul, h.slowTicks);
        if (h.burnTicks > 0) applyBurn(world, e, h.burnDps, h.burnTicks);
      }
    }
    if (h.ticksLeft % POTIONS.HAZARD_FX_INTERVAL === 0) {
      pushEvent(world, { kind: 'explode', x: h.x, y: h.y, radius: h.radius, flavor: h.flavor });
    }
    h.ticksLeft -= 1;
    if (h.ticksLeft > 0) kept.push(h);
  }
  world.hazards = kept;
}

/**
 * Mawgrove spore clouds: STANDING environmental hazard zones (MapData.hazardZones,
 * placed by map-gen) that poison + slow the PLAYER who lingers in them — the
 * jungle's "don't stand in the green" mechanic. Distinct from the thrown-potion
 * world.hazards (which hit enemies): these are map-fixed and hit only the player.
 * Re-applies its DoT/slow on the shared HAZARD_TICK_INTERVAL cadence and puffs a
 * toxic cloud on the FX cadence so the zones read as alive.
 */
export function environmentalHazardSystem(world: SimWorld): void {
  const zones = currentMap(world).hazardZones;
  if (!zones || zones.length === 0) return;
  // Only act on the DoT cadence, and ONLY on the player who's actually standing
  // in the spores. The zones are marked on the ground by toadstool blooms — we
  // do NOT puff a map-wide cloud FX every tick (that read as constant explosions
  // + camera shake). A single soft poison puff fires only while you're inside.
  if (world.tick % POTIONS.HAZARD_TICK_INTERVAL !== 0) return;
  const p = world.player;
  if (p.respawnTicks > 0) return;
  const px = Position.x[p.eid];
  const py = Position.y[p.eid];
  for (const z of zones) {
    const r = z.radius + PLAYER.COLLISION_RADIUS;
    if (distSq(z.x, z.y, px, py) > r * r) continue;
    applyBurn(world, p.eid, 5, secondsToTicks(2)); // lingering poison
    applySlow(world, p.eid, 0.7, secondsToTicks(1.5)); // cloying, sluggish air
    pushEvent(world, { kind: 'effect', x: px, y: py, effect: 'burn', target: 'player' }); // gentle puff, no shake
    break; // one puff per tick even where zones overlap
  }
}

// ── Damage ──────────────────────────────────────────────────────────────────

/** Unit facing vector from an enemy's 8-way Facing.dir (0=E … 7=NE). */
function facingVec(eid: number): { fx: number; fy: number } {
  const a = (Facing.dir[eid] * Math.PI) / 4;
  return { fx: Math.cos(a), fy: Math.sin(a) };
}

/** True if a hit from (sx,sy) lands inside a guarding enemy's frontal arc. */
function frontBlocked(eid: number, sx: number, sy: number, arcDeg: number): boolean {
  const ex = Position.x[eid];
  const ey = Position.y[eid];
  let dx = sx - ex;
  let dy = sy - ey;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true; // on top of it → treat as frontal
  dx /= d;
  dy /= d;
  const { fx, fy } = facingVec(eid);
  return dx * fx + dy * fy >= Math.cos((arcDeg * Math.PI) / 360); // arcDeg/2 in rad
}

/** Heal an enemy (SUPPORT_CHANNEL); clamps to max + emits a heal FX. */
export function healEnemy(world: SimWorld, eid: number, amount: number): void {
  if (Health.hp[eid] <= 0) return;
  const before = Health.hp[eid];
  Health.hp[eid] = Math.min(Health.max[eid], before + amount);
  if (Health.hp[eid] > before) {
    pushEvent(world, { kind: 'effect', x: Position.x[eid], y: Position.y[eid], effect: 'heal', target: 'enemy' });
  }
}

/**
 * Apply damage to an enemy. With (sx,sy) the impact source, FRONT_GUARD enemies
 * reduce/deflect hits inside their facing arc, and BURROW enemies are
 * untargetable while hidden. Both are fail-open: callers that omit sx/sy (or
 * enemies without guard/burrow) take full damage as before.
 */
export function damageEnemy(
  world: SimWorld,
  eid: number,
  amount: number,
  crit: boolean,
  sx?: number,
  sy?: number
): void {
  if (Health.hp[eid] <= 0) return;
  const bdef = enemyDefOf(eid);
  // Burrowed enemies (hidden phase = special1Cd ticking) can't be hit.
  if (bdef?.burrow && EnemyC.special1Cd[eid] > 0) return;
  // Frontal guard: bracing flag lives in `enraged` (free for non-bosses).
  if (bdef?.guard && EnemyC.enraged[eid] === 1 && sx !== undefined && sy !== undefined) {
    if (frontBlocked(eid, sx, sy, bdef.guard.arcDeg)) {
      amount *= bdef.guard.blockMul;
      if (amount < 0.5) {
        pushEvent(world, { kind: 'block', x: Position.x[eid], y: Position.y[eid] });
        pushSoundCue(world, 'shield_block', Position.x[eid], Position.y[eid]);
        return; // fully deflected — no damage, flash, or aggro
      }
      pushSoundCue(world, 'shield_block', Position.x[eid], Position.y[eid]);
    }
  }
  Health.hp[eid] -= amount;
  HurtFlash.ticks[eid] = HURT_FLASH_TICKS;
  // Getting hit wakes a passive enemy onto the player REGARDLESS of range — a
  // ranged shot from outside its aggro radius still makes it give chase. Only
  // idle/wandering enemies are flipped: ones already chasing/attacking keep
  // their cadence, and ones leashing home are left to finish their retreat (the
  // leash check in enemySystem still caps how far a re-aggroed enemy can be
  // dragged from its anchor, so this can't be abused to pull mobs across a map).
  if (Health.hp[eid] > 0) {
    const state = EnemyC.state[eid];
    if (state === EnemyState.IDLE || state === EnemyState.WANDER) {
      EnemyC.state[eid] = EnemyState.CHASE;
      EnemyC.stateTicks[eid] = 0;
    }
    // SUPPORT_CHANNEL: any landed hit interrupts an in-progress heal channel
    // (special2Cd>0 = channeling) and starts the cooldown — rewards aggression.
    if (bdef?.heal && EnemyC.special2Cd[eid] > 0) {
      EnemyC.special2Cd[eid] = 0;
      EnemyC.special1Cd[eid] = secondsToTicks(bdef.heal.cooldownS);
      pushSoundCue(world, 'cast_interrupt', Position.x[eid], Position.y[eid]);
    }
    // BURROW_REPOSITION: the hit lands, then it dives (untargetable) and
    // tunnels to re-emerge in your face — only when off cooldown.
    if (bdef?.burrow && EnemyC.special1Cd[eid] === 0 && EnemyC.special2Cd[eid] === 0) {
      EnemyC.special1Cd[eid] = bdef.burrow.invulnTicks;
      EnemyC.special2Cd[eid] = secondsToTicks(bdef.burrow.cooldownS);
      pushEvent(world, { kind: 'burrow', x: Position.x[eid], y: Position.y[eid], surfacing: false });
      pushSoundCue(world, 'enemy_burrow', Position.x[eid], Position.y[eid]);
    }
  }
  pushEvent(world, {
    kind: 'damage',
    x: Position.x[eid],
    y: Position.y[eid],
    amount: Math.max(1, Math.round(amount)),
    crit,
    target: 'enemy',
  });
  pushSoundCue(world, 'enemy_hit', Position.x[eid], Position.y[eid]);
}

/** Apply damage to the player (after damageReduction). Pushes events/cues. */
export function damagePlayer(world: SimWorld, amount: number, srcX: number, srcY: number): void {
  void srcX;
  void srcY;
  const p = world.player;
  if (p.respawnTicks > 0) return;
  if (p.iframeTicks > 0) return; // dodge i-frames negate the hit entirely
  const reduced = amount * (1 - world.stats.damageReduction);
  Health.hp[p.eid] -= reduced;
  HurtFlash.ticks[p.eid] = HURT_FLASH_TICKS;
  pushEvent(world, {
    kind: 'damage',
    x: Position.x[p.eid],
    y: Position.y[p.eid],
    amount: Math.max(1, Math.round(reduced)),
    crit: false,
    target: 'player',
  });
  pushSoundCue(world, 'player_hurt', Position.x[p.eid], Position.y[p.eid]);
}

// ── Deaths, XP, loot ────────────────────────────────────────────────────────

function grantXp(world: SimWorld, xp: number): void {
  const p = world.player;
  if (p.level >= PLAYER.LEVEL_CAP) return;
  p.xp += xp;
  while (p.level < PLAYER.LEVEL_CAP && p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level += 1;
    world.stats = computeDerivedStats(world);
    Health.max[p.eid] = world.stats.maxHp;
    Health.hp[p.eid] = world.stats.maxHp; // level-up = full heal
    pushEvent(world, { kind: 'levelUp', level: p.level });
    pushSoundCue(world, 'level_up');
  }
}

function dropEnemyLoot(world: SimWorld, def: EnemyDef, x: number, y: number): void {
  const gold = def.goldMin + world.rng.int(Math.max(1, def.goldMax - def.goldMin + 1));
  if (gold > 0) dropGround(world, scatter(world, x), scatter(world, y), gold, null);
  if (def.dropTiers.length > 0 && world.rng.next() < def.dropChance) {
    const tier = def.dropTiers[world.rng.int(def.dropTiers.length)];
    const defId = pickDefIdForTier(world, tier);
    if (defId >= 0) {
      const item = rollItem(world, defId, rollDropRarity(world));
      dropGround(world, scatter(world, x), scatter(world, y), 0, item);
    }
  }
}

/**
 * Reap dead entities: enemies → XP/level-ups, gold + item drops (rarity by map
 * difficulty), boss flags + unique legendary; player → respawn timer + deaths.
 */
export function deathSystem(world: SimWorld): void {
  const p = world.player;
  const map = currentMap(world);

  for (const eid of enemyQuery(world.ecs)) {
    if (Health.hp[eid] > 0) continue;
    const kind = EnemyC.kind[eid] as EnemyKindIdValue;
    const def = ENEMY_TABLE[kind] as EnemyDef | undefined;
    const ex = Position.x[eid];
    const ey = Position.y[eid];

    if (p.kills === 0) {
      pushEcho(
        world,
        'first_blood',
        'ECHO: Hostile neutralized. Filing local fauna under "aggressively medieval". Salvage and move, Kael.'
      );
    }
    p.kills += 1;

    // EXPLODE_ON_DEATH (Fire Imp): a parting blast — kill it at range or eat it.
    if (def?.deathBlast && p.respawnTicks === 0) {
      const b = def.deathBlast;
      const reach = b.radius + PLAYER.COLLISION_RADIUS;
      if (distSq(ex, ey, Position.x[p.eid], Position.y[p.eid]) <= reach * reach) {
        damagePlayer(world, def.damage * b.damageFrac, ex, ey);
        if (b.burnDps && b.burnDurationS) {
          applyBurn(world, p.eid, b.burnDps, secondsToTicks(b.burnDurationS));
        }
      }
      pushEvent(world, { kind: 'explode', x: ex, y: ey, radius: b.radius, flavor: 'fire' });
      pushSoundCue(world, 'explosion', ex, ey);
    }

    if (def) {
      grantXp(world, def.xp);
      dropEnemyLoot(world, def, ex, ey);
    }

    pushEvent(world, { kind: 'enemyDied', x: ex, y: ey, enemyKind: kind });

    if (def?.boss) {
      world.bossesKilled[world.mapId] = true;
      world.bossEid = -1;
      pushEvent(world, { kind: 'bossKilled', mapId: world.mapId });
      pushSoundCue(world, 'boss_die', ex, ey);
      pushEcho(
        world,
        'first_boss',
        'ECHO: Apex signature eliminated. This region just became considerably more negotiable. Well fought, Kael.'
      );
      if (def.uniqueDropDefId !== undefined) {
        const unique = rollItem(world, def.uniqueDropDefId, Rarity.LEGENDARY);
        dropGround(world, scatter(world, ex), scatter(world, ey), 0, unique);
      }
    } else {
      pushSoundCue(world, 'enemy_die', ex, ey);
    }

    // Spawner alive-list cleanup.
    const sIdx = EnemyC.spawnerIdx[eid];
    if (sIdx !== 255) {
      const zone = map.spawners[sIdx];
      if (zone) zone.alive = zone.alive.filter((a) => a !== eid);
    }

    removeEntity(world.ecs, eid);
  }

  // Player death → soft respawn timer (world.ts respawns at base).
  if (p.respawnTicks === 0 && Health.hp[p.eid] <= 0) {
    p.deaths += 1;
    p.respawnTicks = secondsToTicks(PLAYER.RESPAWN_S);
    pushEvent(world, { kind: 'playerDied' });
    pushSoundCue(world, 'player_die');
  }
}
