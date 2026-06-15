/**
 * Save/load: versioned JSON round-trip of the full SimWorld (player, inventory/
 * equipment, bank, era, buildings, rocket, bosses killed, per-map node/chest
 * diffs, RNG state). Maps regenerate deterministically from the seed; only the
 * diffs (node hp/respawn, opened containers) are persisted and re-applied.
 * Enemies, projectiles and ground items are intentionally NOT saved — they
 * respawn naturally on load.
 *
 * Contract: docs/CONTRACTS.md §save. Render calls serializeWorld /
 * deserializeWorld plus the localStorage helpers (guarded with a
 * `typeof localStorage` check so the sim test-suite runs under plain node).
 */

import { PLAYER, SIM } from '../config';
import { Health, Position, PrevPosition } from './components';
import { BUILDING_TABLE } from './defs/building-defs';
import {
  ALL_MAP_IDS,
  MapId,
  RESOURCE_COUNT,
  SLOT_COUNT,
  type EraIdValue,
  type MapIdValue,
} from './ids';
import { computeDerivedStats } from './inventory';
import type { Building, ItemInstance, RocketState, SimWorld } from './types';
import { circleFree, createSimWorld, ensureMap, switchMap } from './world';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'starfall.save.v1';

// ── Save-file shape ─────────────────────────────────────────────────────────

interface SavedNode {
  id: number;
  hp: number;
  respawnTicks: number;
}

interface SavedMapDiff {
  /** Only nodes that differ from their freshly-generated state. */
  nodes: SavedNode[];
  /** Indices into MapData.decorations with opened === true. */
  opened: number[];
}

interface SavedPlayer {
  level: number;
  xp: number;
  potions: number;
  greaterPotions: number;
  /** Optional (added with the alchemy update) — old saves omit it. */
  potionCounts?: Record<number, number>;
  kills: number;
  deaths: number;
  equipment: (ItemInstance | null)[];
  inventory: (ItemInstance | null)[];
  x: number;
  y: number;
  hp: number;
}

interface SaveFile {
  version: number;
  seed: number;
  tick: number;
  era: EraIdValue;
  bank: number[];
  buildings: Building[];
  rocket: RocketState;
  bossesKilled: boolean[];
  echoSeen: Record<string, boolean>;
  nextUid: number;
  rngState: number;
  mapId: MapIdValue;
  player: SavedPlayer;
  /** Keyed by String(mapId), only for visited (generated) maps. */
  maps: Record<string, SavedMapDiff>;
}

function cloneItem(item: ItemInstance | null): ItemInstance | null {
  if (!item) return null;
  return { uid: item.uid, defId: item.defId, rarity: item.rarity, stats: { ...item.stats } };
}

// ── Serialize ───────────────────────────────────────────────────────────────

/** Serialize the world to a versioned JSON string. */
export function serializeWorld(world: SimWorld): string {
  const p = world.player;

  const maps: Record<string, SavedMapDiff> = {};
  for (const mapId of ALL_MAP_IDS) {
    const map = world.maps[mapId];
    if (!map) continue; // never visited — regenerates pristine from the seed
    const nodes: SavedNode[] = [];
    for (const node of map.nodes) {
      if (node.hp !== node.maxHp || node.respawnTicks > 0) {
        nodes.push({ id: node.id, hp: node.hp, respawnTicks: node.respawnTicks });
      }
    }
    const opened: number[] = [];
    for (let i = 0; i < map.decorations.length; i++) {
      if (map.decorations[i].opened === true) opened.push(i);
    }
    maps[String(mapId)] = { nodes, opened };
  }

  const save: SaveFile = {
    version: SAVE_VERSION,
    seed: world.seed,
    tick: world.tick,
    era: world.era,
    bank: [...world.bank],
    buildings: world.buildings.map((b) => ({ uid: b.uid, defId: b.defId, x: b.x, y: b.y })),
    rocket: { stage: world.rocket.stage, launched: world.rocket.launched },
    bossesKilled: [...world.bossesKilled],
    echoSeen: { ...world.echoSeen },
    nextUid: world.nextUid,
    rngState: world.rng.getState(),
    mapId: world.mapId,
    player: {
      level: p.level,
      xp: p.xp,
      potions: p.potions,
      greaterPotions: p.greaterPotions,
      potionCounts: { ...p.potionCounts },
      kills: p.kills,
      deaths: p.deaths,
      equipment: p.equipment.map(cloneItem),
      inventory: p.inventory.map(cloneItem),
      x: Position.x[p.eid],
      y: Position.y[p.eid],
      hp: Health.hp[p.eid],
    },
    maps,
  };
  return JSON.stringify(save);
}

// ── Validation ──────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isItemOrNull(v: unknown): boolean {
  if (v === null) return true;
  if (!isRecord(v)) return false;
  return isNum(v.uid) && isNum(v.defId) && isNum(v.rarity) && isRecord(v.stats);
}

function isSavedNode(v: unknown): boolean {
  return isRecord(v) && isNum(v.id) && isNum(v.hp) && isNum(v.respawnTicks);
}

function isMapDiff(v: unknown): boolean {
  if (!isRecord(v)) return false;
  if (!Array.isArray(v.nodes) || !v.nodes.every(isSavedNode)) return false;
  if (!Array.isArray(v.opened) || !v.opened.every(isNum)) return false;
  return true;
}

function isValidSave(v: unknown): v is SaveFile {
  if (!isRecord(v)) return false;
  if (v.version !== SAVE_VERSION) return false;
  if (!isNum(v.seed) || !isNum(v.tick) || !isNum(v.nextUid) || !isNum(v.rngState)) return false;
  if (!isNum(v.era) || !Number.isInteger(v.era) || v.era < 0 || v.era > 5) return false;
  if (!isNum(v.mapId) || !(ALL_MAP_IDS as readonly number[]).includes(v.mapId)) return false;
  if (!Array.isArray(v.bank) || v.bank.length !== RESOURCE_COUNT || !v.bank.every(isNum)) {
    return false;
  }
  if (!Array.isArray(v.bossesKilled) || !v.bossesKilled.every((b) => typeof b === 'boolean')) {
    return false;
  }
  if (!Array.isArray(v.buildings)) return false;
  for (const b of v.buildings) {
    if (!isRecord(b) || !isNum(b.uid) || !isNum(b.defId) || !isNum(b.x) || !isNum(b.y)) {
      return false;
    }
  }
  if (!isRecord(v.rocket) || typeof v.rocket.launched !== 'boolean') return false;
  if (!isNum(v.rocket.stage) || !Number.isInteger(v.rocket.stage)) return false;
  if (v.rocket.stage < 0 || v.rocket.stage > 3) return false;
  if (!isRecord(v.echoSeen)) return false;
  const p = v.player;
  if (!isRecord(p)) return false;
  if (!isNum(p.level) || !isNum(p.xp) || !isNum(p.potions) || !isNum(p.greaterPotions)) {
    return false;
  }
  if (!isNum(p.kills) || !isNum(p.deaths) || !isNum(p.x) || !isNum(p.y) || !isNum(p.hp)) {
    return false;
  }
  if (!Array.isArray(p.equipment) || !p.equipment.every(isItemOrNull)) return false;
  if (!Array.isArray(p.inventory) || !p.inventory.every(isItemOrNull)) return false;
  if (!isRecord(v.maps)) return false;
  for (const diff of Object.values(v.maps)) {
    if (!isMapDiff(diff)) return false;
  }
  return true;
}

// ── Deserialize ─────────────────────────────────────────────────────────────

/** Pad/truncate a saved item array to the expected length, deep-copying items. */
function restoreItemArray(
  saved: (ItemInstance | null)[],
  length: number
): (ItemInstance | null)[] {
  const out: (ItemInstance | null)[] = new Array(length).fill(null);
  const n = Math.min(length, saved.length);
  for (let i = 0; i < n; i++) out[i] = cloneItem(saved[i]);
  return out;
}

/**
 * Rebuild a SimWorld from JSON: fresh world from the saved seed, then restore
 * the persisted state on top. Null on version mismatch / corrupt data.
 */
export function deserializeWorld(json: string): SimWorld | null {
  let save: SaveFile;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!isValidSave(parsed)) return null;
    save = parsed;
  } catch {
    return null;
  }

  try {
    const world = createSimWorld(save.seed);

    // Global state.
    world.rng.setState(save.rngState);
    world.tick = save.tick;
    world.era = save.era;
    for (let i = 0; i < RESOURCE_COUNT; i++) world.bank[i] = save.bank[i];
    world.rocket = { stage: save.rocket.stage, launched: save.rocket.launched };
    world.bossesKilled = ALL_MAP_IDS.map((id) => save.bossesKilled[id] === true);
    world.echoSeen = { ...save.echoSeen };
    world.nextUid = save.nextUid;

    // Player block: equipment/inventory verbatim, then derived stats + health.
    const sp = save.player;
    const p = world.player;
    p.level = sp.level;
    p.xp = sp.xp;
    p.potions = sp.potions;
    p.greaterPotions = sp.greaterPotions;
    // Alchemy potion satchel (buffs + thrown flasks). Old saves omit it.
    p.potionCounts = {};
    if (isRecord(sp.potionCounts)) {
      for (const [k, v] of Object.entries(sp.potionCounts)) {
        if (isNum(v) && v > 0) p.potionCounts[Number(k)] = Math.floor(v);
      }
    }
    p.kills = sp.kills;
    p.deaths = sp.deaths;
    p.equipment = restoreItemArray(sp.equipment, SLOT_COUNT);
    p.inventory = restoreItemArray(sp.inventory, PLAYER.INVENTORY_SIZE);
    world.stats = computeDerivedStats(world);
    Health.max[p.eid] = world.stats.maxHp;
    Health.hp[p.eid] = Math.min(Math.max(sp.hp, 1), world.stats.maxHp);

    // Buildings: verbatim list + re-block walkability under each footprint.
    world.buildings = save.buildings.map((b) => ({ uid: b.uid, defId: b.defId, x: b.x, y: b.y }));
    const base = ensureMap(world, MapId.BASE);
    for (const b of world.buildings) {
      const def = BUILDING_TABLE[b.defId];
      if (!def) continue;
      for (let ty = b.y; ty < b.y + def.footprint.h; ty++) {
        for (let tx = b.x; tx < b.x + def.footprint.w; tx++) {
          if (tx < 0 || ty < 0 || tx >= base.width || ty >= base.height) continue;
          base.walkability[ty * base.width + tx] = 0;
        }
      }
    }

    // Per-visited-map diffs (maps regenerate deterministically; apply deltas).
    for (const [key, diff] of Object.entries(save.maps)) {
      const mapId = Number(key) as MapIdValue;
      if (!ALL_MAP_IDS.includes(mapId)) continue;
      const map = ensureMap(world, mapId);
      for (const sn of diff.nodes) {
        const node = map.nodes.find((n) => n.id === sn.id);
        if (!node) continue;
        node.hp = sn.hp;
        node.respawnTicks = sn.respawnTicks;
      }
      for (const idx of diff.opened) {
        const decor = map.decorations[idx];
        if (decor) decor.opened = true;
      }
    }

    // Current map + player position (switchMap resets to spawn; override after).
    if (save.mapId !== MapId.BASE) switchMap(world, save.mapId);
    // Generator changes can move terrain under an old save — never load the
    // player into a wall/cliff; fall back to the map spawn point.
    const curMap = ensureMap(world, world.mapId);
    const safe = circleFree(curMap, sp.x, sp.y, PLAYER.COLLISION_RADIUS)
      ? sp
      : curMap.playerSpawn;
    Position.x[p.eid] = safe.x;
    Position.y[p.eid] = safe.y;
    PrevPosition.x[p.eid] = safe.x;
    PrevPosition.y[p.eid] = safe.y;

    // Fresh transient queues — don't replay boot/restore events on load.
    world.inputs = [];
    world.events = [];
    world.soundCues = [];
    return world;
  } catch {
    return null;
  }
}

// ── localStorage helpers (render-facing; safe under plain node) ─────────────

export function saveToLocalStorage(world: SimWorld): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SAVE_KEY, serializeWorld(world));
  } catch {
    // Quota/security errors must never crash the game loop.
  }
}

export function loadFromLocalStorage(): SimWorld | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const json = localStorage.getItem(SAVE_KEY);
    return json ? deserializeWorld(json) : null;
  } catch {
    return null;
  }
}

export interface SaveMeta {
  era: number;
  level: number;
  mapId: number;
  /** Play time in seconds (tick / TICK_HZ). */
  playSeconds: number;
}

/**
 * Cheap headline read of the stored save WITHOUT rebuilding a whole world —
 * for the title's CONTINUE button and the pause-menu LOAD button. Null when
 * there is no usable (version-matching) save.
 */
export function readSaveMeta(): SaveMeta | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SaveFile>;
    if (!p || p.version !== SAVE_VERSION) return null;
    return {
      era: typeof p.era === 'number' ? p.era : 0,
      level: typeof p.player?.level === 'number' ? p.player.level : 1,
      mapId: typeof p.mapId === 'number' ? p.mapId : 0,
      playSeconds: typeof p.tick === 'number' ? Math.floor(p.tick / SIM.TICK_HZ) : 0,
    };
  } catch {
    return null;
  }
}
