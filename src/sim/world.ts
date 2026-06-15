/**
 * SimWorld lifecycle + the fixed-tick step(). Pure sim: no Phaser, no DOM, no
 * Math.random/Date — all randomness through world.rng (determinism contract
 * inherited from the kingdoms engine).
 *
 * Tick order:
 *   PrevPosition copy → drain inputs → player cooldowns/regen/respawn →
 *   enemySystem → projectileSystem → statusSystem → deathSystem →
 *   pickupSystem → spawnerSystem → nodeRespawnSystem → productionSystem → tick++
 */

import { addComponent, addEntity, createWorld } from 'bitecs';
import { PLAYER, SIM, secondsToTicks } from '../config';
import {
  Facing,
  Health,
  HurtFlash,
  PlayerTag,
  Position,
  PrevPosition,
  StatusEffect,
  dirFromVector,
  positionQuery,
} from './components';
import { ALL_MAP_IDS, MapId, RESOURCE_COUNT, ResourceId, type MapIdValue, EraId } from './ids';
import { Rng } from './rng';
import {
  pushEcho,
  pushEvent,
  pushSoundCue,
  type MapData,
  type SimInput,
  type SimWorld,
} from './types';
import {
  applyDash,
  applySlash,
  applyShoot,
  applyThrowPotion,
  deathSystem,
  environmentalHazardSystem,
  hazardSystem,
  projectileSystem,
  statusSystem,
} from './combat';
import { despawnMapEntities, enemySystem, spawnerSystem } from './enemies';
import {
  addToInventory,
  applyBuyItem,
  applyBuyPotion,
  applyBuyPotionId,
  applyDropItem,
  applyEquip,
  applySellItem,
  applyUnequip,
  applyUsePotion,
  applyUsePotionId,
  computeDerivedStats,
  grantStartingKit,
  tickBuffs,
} from './inventory';
import {
  applyBuild,
  applyBuildRocketStage,
  applyLaunchRocket,
  productionSystem,
} from './buildings';
import { generateMap } from './map-gen';
import { ITEM_TABLE } from './defs/item-defs';

/** Reset an entity's transient debuffs (used at spawn and on respawn). */
function clearStatus(eid: number): void {
  StatusEffect.slowTicks[eid] = 0;
  StatusEffect.slowMul[eid] = 1;
  StatusEffect.burnTicks[eid] = 0;
  StatusEffect.burnDps[eid] = 0;
  StatusEffect.slowDrTicks[eid] = 0;
}

// ── Creation ────────────────────────────────────────────────────────────────

export function createSimWorld(seed: number): SimWorld {
  const ecs = createWorld();
  const world: SimWorld = {
    ecs,
    tick: 0,
    paused: true,
    victory: false,
    seed,
    rng: new Rng(seed),
    mapId: MapId.BASE,
    maps: {},
    inputs: [],
    events: [],
    soundCues: [],
    bank: new Array(RESOURCE_COUNT).fill(0),
    era: EraId.MEDIEVAL,
    buildings: [],
    groundItems: [],
    hazards: [],
    thrownPotions: new Map(),
    player: {
      eid: -1,
      level: 1,
      xp: 0,
      potions: 1,
      greaterPotions: 0,
      potionCounts: {},
      activeBuffs: [],
      equipment: new Array(7).fill(null),
      inventory: new Array(PLAYER.INVENTORY_SIZE).fill(null),
      slashCd: 0,
      shootCd: 0,
      potionCd: 0,
      throwCd: 0,
      stamina: PLAYER.BASE_MAX_STAMINA,
      dashTicks: 0,
      iframeTicks: 0,
      dashDirX: 1,
      dashDirY: 0,
      aimX: 0,
      aimY: 0,
      respawnTicks: 0,
      kills: 0,
      deaths: 0,
      comboStep: 0,
      comboWindow: 0,
      curseOutMul: 1,
      curseTicks: 0,
    },
    rocket: { stage: 0, launched: false },
    bossesKilled: ALL_MAP_IDS.map(() => false),
    bossEid: -1,
    nextUid: 1,
    echoSeen: {},
    // placeholder; replaced right after the player entity exists
    stats: null as unknown as SimWorld['stats'],
  };

  const map = ensureMap(world, MapId.BASE);

  const eid = addEntity(ecs);
  addComponent(ecs, Position, eid);
  addComponent(ecs, PrevPosition, eid);
  addComponent(ecs, Facing, eid);
  addComponent(ecs, Health, eid);
  addComponent(ecs, PlayerTag, eid);
  addComponent(ecs, HurtFlash, eid);
  addComponent(ecs, StatusEffect, eid);
  clearStatus(eid);
  Position.x[eid] = map.playerSpawn.x;
  Position.y[eid] = map.playerSpawn.y;
  PrevPosition.x[eid] = map.playerSpawn.x;
  PrevPosition.y[eid] = map.playerSpawn.y;
  Facing.dir[eid] = 1;
  world.player.eid = eid;

  grantStartingKit(world);
  world.stats = computeDerivedStats(world);
  Health.max[eid] = world.stats.maxHp;
  Health.hp[eid] = world.stats.maxHp;

  pushEcho(
    world,
    'wake',
    'ECHO: Reactor cold. Hull integrity 12%. Local era... medieval. Kael — we have a long way home.'
  );
  return world;
}

/** Lazily generate + cache a map. Deterministic from world.seed + mapId. */
export function ensureMap(world: SimWorld, mapId: MapIdValue): MapData {
  let map = world.maps[mapId];
  if (!map) {
    map = generateMap(mapId, world.seed);
    world.maps[mapId] = map;
  }
  return map;
}

export function currentMap(world: SimWorld): MapData {
  return ensureMap(world, world.mapId);
}

// ── Walkability / movement helpers (shared with enemies.ts) ────────────────

export function isWalkableTile(map: MapData, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.walkability[ty * map.width + tx] === 1;
}

/**
 * True if a circle at (x,y) with radius r is a legal standing position.
 *
 * Two DISTINCT rules, because they want different geometry:
 *  - Solid tiles (water/lava/border/under solid props + buildings): circle vs
 *    tile AABB with the full radius buffer — you cannot overlap a rock.
 *  - Elevation edges (with `refElev` set): a CENTER-POINT test only. A cliff
 *    is a line you stand at the lip of, not a body you bump into, so the
 *    radius buffer must NOT apply or you stop ~⅓ tile short of every edge
 *    (the "blocked too far from the top of the cliff" bug). You're blocked
 *    only when your center would cross into a tile ≥2 levels from where you
 *    stand — i.e. you can walk your feet right onto the very edge.
 */
export function circleFree(
  map: MapData,
  x: number,
  y: number,
  r: number,
  refElev?: number
): boolean {
  const minTx = Math.floor(x - r);
  const maxTx = Math.floor(x + r);
  const minTy = Math.floor(y - r);
  const maxTy = Math.floor(y + r);
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      if (isWalkableTile(map, tx, ty)) continue;
      // circle vs tile AABB
      const cx = Math.max(tx, Math.min(x, tx + 1));
      const cy = Math.max(ty, Math.min(y, ty + 1));
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < r * r) return false;
    }
  }
  if (refElev !== undefined) {
    const cTx = Math.floor(x);
    const cTy = Math.floor(y);
    if (cTx >= 0 && cTy >= 0 && cTx < map.width && cTy < map.height) {
      if (Math.abs(map.elevation[cTy * map.width + cTx] - refElev) >= 2) return false;
    }
  }
  return true;
}

/** Elevation under a (fractional) position, clamped to map bounds. */
export function elevAtPos(map: MapData, x: number, y: number): number {
  const tx = Math.max(0, Math.min(map.width - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(map.height - 1, Math.floor(y)));
  return map.elevation[ty * map.width + tx];
}

/**
 * Axis-separated slide movement, elevation-aware: a mover can change at most
 * 1 level per tile (ramps), so ≥2-step cliff edges are hard walls crossed
 * only where stairs were carved.
 */
export function moveCircle(
  map: MapData,
  x: number,
  y: number,
  dx: number,
  dy: number,
  r: number
): { x: number; y: number } {
  let nx = x;
  let ny = y;
  let refElev = elevAtPos(map, x, y);
  const tryX = Math.max(r, Math.min(map.width - r, x + dx));
  if (circleFree(map, tryX, ny, r, refElev)) {
    nx = tryX;
    refElev = elevAtPos(map, nx, ny);
  }
  const tryY = Math.max(r, Math.min(map.height - r, y + dy));
  if (circleFree(map, nx, tryY, r, refElev)) ny = tryY;
  return { x: nx, y: ny };
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

// ── Step ────────────────────────────────────────────────────────────────────

export function step(world: SimWorld): void {
  if (world.paused || world.victory) return;

  // 1. PrevPosition copy (render interpolation baseline).
  for (const eid of positionQuery(world.ecs)) {
    PrevPosition.x[eid] = Position.x[eid];
    PrevPosition.y[eid] = Position.y[eid];
  }

  // 2. Inputs.
  let moveX = 0;
  let moveY = 0;
  const inputs = world.inputs;
  world.inputs = [];
  for (const input of inputs) {
    if (input.kind === 'move') {
      moveX = input.dx;
      moveY = input.dy;
    } else {
      applyInput(world, input);
    }
  }

  // 3. Player cooldowns, movement, regen, respawn.
  playerSystem(world, moveX, moveY);

  // 4..6. Enemies, projectiles, status DoT/slow decay, hazard clouds, deaths/loot.
  enemySystem(world);
  projectileSystem(world);
  statusSystem(world);
  hazardSystem(world);
  environmentalHazardSystem(world);
  deathSystem(world);

  // 7. Ground pickups.
  pickupSystem(world);

  // 8..10. Spawners, node respawn, base production.
  spawnerSystem(world);
  nodeRespawnSystem(world);
  productionSystem(world);

  world.tick += 1;
}

function applyInput(world: SimWorld, input: SimInput): void {
  const p = world.player;
  const dead = p.respawnTicks > 0;
  switch (input.kind) {
    case 'aim': {
      p.aimX = input.tx;
      p.aimY = input.ty;
      break;
    }
    case 'slash':
      if (!dead) applySlash(world, input.tx, input.ty);
      break;
    case 'shoot':
      if (!dead) applyShoot(world, input.tx, input.ty);
      break;
    case 'dash':
      if (!dead) applyDash(world, input.dx, input.dy);
      break;
    case 'usePotion':
      if (!dead) applyUsePotion(world);
      break;
    case 'usePotionId':
      if (!dead) applyUsePotionId(world, input.potionId);
      break;
    case 'throwPotion':
      if (!dead) applyThrowPotion(world, input.potionId, input.tx, input.ty);
      break;
    case 'travel':
      if (!dead) applyTravel(world, input.mapId);
      break;
    case 'build':
      applyBuild(world, input.defId, input.x, input.y);
      break;
    case 'buyItem':
      applyBuyItem(world, input.defId);
      break;
    case 'sellItem':
      applySellItem(world, input.invIdx);
      break;
    case 'buyPotion':
      applyBuyPotion(world, input.greater);
      break;
    case 'buyPotionId':
      applyBuyPotionId(world, input.potionId);
      break;
    case 'equip':
      applyEquip(world, input.invIdx);
      break;
    case 'unequip':
      applyUnequip(world, input.slot);
      break;
    case 'dropItem':
      applyDropItem(world, input.invIdx);
      break;
    case 'buildRocketStage':
      applyBuildRocketStage(world);
      break;
    case 'launchRocket':
      applyLaunchRocket(world);
      break;
    case 'cheatGrant':
      world.bank[input.resource] += input.amount;
      break;
    case 'move':
      break; // handled in step()
  }
}

function playerSystem(world: SimWorld, moveX: number, moveY: number): void {
  const p = world.player;
  const eid = p.eid;

  if (p.slashCd > 0) p.slashCd--;
  if (p.shootCd > 0) p.shootCd--;
  if (p.potionCd > 0) p.potionCd--;
  if (p.throwCd > 0) p.throwCd--;
  if (p.iframeTicks > 0) p.iframeTicks--; // dodge invulnerability
  tickBuffs(world); // count down + expire timed drink buffs
  if (p.curseTicks > 0 && --p.curseTicks === 0) p.curseOutMul = 1; // CURSE_ON_HIT expiry
  if (HurtFlash.ticks[eid] > 0) HurtFlash.ticks[eid]--;
  // Drop the melee combo if the chain window lapses before the next swing.
  if (p.comboWindow > 0) {
    p.comboWindow--;
    if (p.comboWindow === 0) p.comboStep = 0;
  }

  // Dead: count down, then respawn at base.
  if (p.respawnTicks > 0) {
    p.respawnTicks--;
    if (p.respawnTicks === 0) respawnPlayer(world);
    return;
  }

  // Movement. A dash overrides input — it shoots along the locked direction at
  // DASH_SPEED, ignoring chill (escaping the slow is the point), and still
  // collides (no dashing through walls). Otherwise normal chill-slowed input.
  if (p.dashTicks > 0) {
    const dashDist = PLAYER.DASH_SPEED / SIM.TICK_HZ;
    const map = currentMap(world);
    const moved = moveCircle(
      map,
      Position.x[eid],
      Position.y[eid],
      p.dashDirX * dashDist,
      p.dashDirY * dashDist,
      PLAYER.COLLISION_RADIUS
    );
    Position.x[eid] = moved.x;
    Position.y[eid] = moved.y;
    Facing.dir[eid] = dirFromVector(p.dashDirX, p.dashDirY);
    p.dashTicks--;
  } else if (moveX !== 0 || moveY !== 0) {
    const len = Math.hypot(moveX, moveY);
    const nx = moveX / len;
    const ny = moveY / len;
    const slowMul = StatusEffect.slowTicks[eid] > 0 ? StatusEffect.slowMul[eid] : 1;
    const dist = (world.stats.moveSpeed * slowMul) / SIM.TICK_HZ;
    const map = currentMap(world);
    const moved = moveCircle(
      map,
      Position.x[eid],
      Position.y[eid],
      nx * dist,
      ny * dist,
      PLAYER.COLLISION_RADIUS
    );
    Position.x[eid] = moved.x;
    Position.y[eid] = moved.y;
    Facing.dir[eid] = dirFromVector(nx, ny);
  }

  // Dash stamina regen — a FLAT rate: one dash-charge (DASH_STAMINA_COST) comes
  // back every PLAYER.STAMINA_RECOVER_S, sped up by staminaRegen gear. Crucially
  // this does NOT scale with the pool: a bigger bar lets you BANK more charges,
  // it does not refill them faster. So multi-dash amulets are burst capacity you
  // then have to wait out — not a faster, spammier dash.
  if (p.stamina < world.stats.maxStamina) {
    const regenPerTick =
      (PLAYER.DASH_STAMINA_COST / (PLAYER.STAMINA_RECOVER_S * SIM.TICK_HZ)) *
      (1 + world.stats.staminaRegen);
    p.stamina = Math.min(world.stats.maxStamina, p.stamina + regenPerTick);
  }

  // Regen (boosted at the Crash Site).
  const regenMult = world.mapId === MapId.BASE ? PLAYER.BASE_REGEN_MULT : 1;
  const hp = Health.hp[eid];
  const max = world.stats.maxHp;
  Health.max[eid] = max;
  if (hp < max) {
    Health.hp[eid] = Math.min(max, hp + (world.stats.hpRegen * regenMult) / SIM.TICK_HZ);
  }
  if (hp < max * 0.25) {
    pushEcho(world, 'low_hp', 'ECHO: Vitals critical, Kael. Fall back — I did not pull you from a crater to lose you to a wolf.');
  }
}

function respawnPlayer(world: SimWorld): void {
  const p = world.player;
  if (world.mapId !== MapId.BASE) switchMap(world, MapId.BASE);
  const map = currentMap(world);
  Position.x[p.eid] = map.playerSpawn.x;
  Position.y[p.eid] = map.playerSpawn.y;
  PrevPosition.x[p.eid] = map.playerSpawn.x;
  PrevPosition.y[p.eid] = map.playerSpawn.y;
  p.activeBuffs = []; // buffs fade on death
  world.stats = computeDerivedStats(world);
  Health.max[p.eid] = world.stats.maxHp;
  Health.hp[p.eid] = world.stats.maxHp;
  p.stamina = world.stats.maxStamina; // respawn with a full dash bar
  p.dashTicks = 0;
  p.iframeTicks = 0;
  clearStatus(p.eid); // don't carry chill/burn through death
  pushEvent(world, { kind: 'respawned' });
  pushSoundCue(world, 'respawn');
  pushEcho(world, 'first_death', 'ECHO: Nanomed reconstitution complete. Dying is... inefficient. Avoid it.');
}

function applyTravel(world: SimWorld, mapId: MapIdValue): void {
  if (mapId === world.mapId) return;
  switchMap(world, mapId);
  pushSoundCue(world, 'travel');
}

/**
 * Despawn current map entities, switch, and set the player down ON the
 * destination waystone — travel is teleporter-to-teleporter, so you step out of
 * the portal you see, not a few tiles off it. (Death respawn overrides this back
 * to the crash-camp playerSpawn in respawnPlayer; first landing uses playerSpawn
 * directly in createSimWorld.) The waystone tile is always walkable (cleared by
 * map-gen, asserted by the connectivity test).
 */
export function switchMap(world: SimWorld, mapId: MapIdValue): void {
  despawnMapEntities(world);
  world.groundItems = [];
  world.hazards = []; // clouds belong to the map you left
  world.thrownPotions.clear();
  world.bossEid = -1;
  world.mapId = mapId;
  const map = ensureMap(world, mapId);
  const p = world.player;
  Position.x[p.eid] = map.waystone.x;
  Position.y[p.eid] = map.waystone.y;
  PrevPosition.x[p.eid] = map.waystone.x;
  PrevPosition.y[p.eid] = map.waystone.y;
  pushEvent(world, { kind: 'mapChanged', mapId });
}

// ── Pickups ─────────────────────────────────────────────────────────────────

function pickupSystem(world: SimWorld): void {
  const p = world.player;
  if (p.respawnTicks > 0) return;
  const px = Position.x[p.eid];
  const py = Position.y[p.eid];
  const magnetSq = PLAYER.PICKUP_MAGNET_RADIUS * PLAYER.PICKUP_MAGNET_RADIUS;
  const kept: typeof world.groundItems = [];
  for (const g of world.groundItems) {
    g.ttlTicks--;
    if (g.ttlTicks <= 0) continue;
    const dSq = distSq(g.x, g.y, px, py);
    if (dSq < magnetSq) {
      // magnet pull
      const d = Math.sqrt(dSq) || 0.001;
      const pull = 6 / SIM.TICK_HZ;
      g.x += ((px - g.x) / d) * pull;
      g.y += ((py - g.y) / d) * pull;
    }
    if (distSq(g.x, g.y, px, py) < 0.16) {
      if (g.gold > 0) {
        world.bank[ResourceId.GOLD] += g.gold;
        pushEvent(world, { kind: 'pickup', gold: g.gold });
        pushSoundCue(world, 'pickup_gold', g.x, g.y);
        continue;
      }
      if (g.item && addToInventory(world, g.item)) {
        const name = ITEM_TABLE[g.item.defId]?.name ?? 'item';
        pushEvent(world, { kind: 'pickup', gold: 0, itemName: name, rarity: g.item.rarity });
        pushSoundCue(world, 'pickup_item', g.x, g.y);
        continue;
      }
      // inventory full — leave it on the ground
      g.ttlTicks = Math.max(g.ttlTicks, secondsToTicks(10));
      kept.push(g);
      continue;
    }
    kept.push(g);
  }
  world.groundItems = kept;
}

// ── Node respawn ────────────────────────────────────────────────────────────

function nodeRespawnSystem(world: SimWorld): void {
  const map = currentMap(world);
  for (const node of map.nodes) {
    if (node.respawnTicks > 0) {
      node.respawnTicks--;
      if (node.respawnTicks === 0) node.hp = node.maxHp;
    }
  }
}
