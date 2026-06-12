/**
 * Shared sim types: the SimWorld shape, def-table interfaces, inputs, events.
 * This file is the contract between every sim module, the render layer, and the UI.
 * Keep it dependency-light: only ids.ts, rng.ts, and bitecs types.
 */

import type { IWorld } from 'bitecs';
import type { Rng } from './rng';
import type {
  BuildingDefIdValue,
  DecorKindValue,
  EnemyKindIdValue,
  EraIdValue,
  MapIdValue,
  NodeKindValue,
  ProjectileKindValue,
  RarityValue,
  ResourceIdValue,
  SlotIdValue,
  SoundCueKind,
  TierIdValue,
} from './ids';

// ── Items ───────────────────────────────────────────────────────────────────

/** Full stat surface. Item defs use partial subsets. */
export interface ItemStats {
  /** Weapon: melee damage. Bow: projectile damage. */
  damage: number;
  /** Attack-speed bonus, additive multiplier (0.2 = +20% faster Q). */
  attackSpeed: number;
  /** Crit chance, additive (0.08 = +8%). Crits deal ×2. */
  critChance: number;
  /** Bow only: projectile speed in tiles/s (replaces base, take max). */
  projectileSpeed: number;
  /** Flat armor. Damage reduction = armor / (armor + 50). */
  armor: number;
  /** Additive max HP. */
  maxHp: number;
  /** Additive move speed (tiles/s). */
  moveSpeed: number;
  /** Additive HP regen (hp/s). */
  hpRegen: number;
}
export type PartialItemStats = Partial<ItemStats>;

export interface ItemDef {
  /** Index into ITEM_TABLE. */
  id: number;
  name: string;
  slot: SlotIdValue;
  tier: TierIdValue;
  /** Blacksmith stock gating: sold once world.era >= era. */
  era: EraIdValue;
  baseStats: PartialItemStats;
  /** Blacksmith price. 0 = not sold (drop-only / unique). */
  goldCost: number;
  /** Boss legendaries: guaranteed LEGENDARY rarity, never sold. */
  unique?: boolean;
  /**
   * Voxel icon model key (see CONTRACTS §models): one of
   * 'sword'|'bow'|'helmet'|'armor'|'boots'|'ring'|'amulet'. Icon texture key is
   * `vx-item-<modelKind>-<tier>`.
   */
  modelKind: string;
  desc: string;
}

export interface ItemInstance {
  /** world.nextUid++ at roll time. */
  uid: number;
  defId: number;
  rarity: RarityValue;
  /** Rolled stats: baseStats × RARITY_MULT × jitter(0.9–1.1, via world.rng). */
  stats: PartialItemStats;
}

/** Aggregated player stats = base + level + equipment. Recompute on any change. */
export interface DerivedStats {
  maxHp: number;
  hpRegen: number;
  moveSpeed: number;
  meleeDamage: number;
  rangedDamage: number;
  /** Multiplier ≥ ~0.4; cooldowns divide by this. */
  attackSpeed: number;
  critChance: number;
  /** Final fraction of damage BLOCKED, 0..0.8. */
  damageReduction: number;
  projectileSpeed: number;
}

// ── Enemies ─────────────────────────────────────────────────────────────────

export interface EnemyDef {
  id: EnemyKindIdValue;
  name: string;
  map: MapIdValue;
  boss: boolean;
  maxHp: number;
  damage: number;
  attackKind: 'melee' | 'ranged';
  /** Attack reach (melee) or fire range (ranged), tiles. */
  attackRange: number;
  attackCooldownTicks: number;
  /** Ranged only. */
  projectileSpeed?: number;
  projectileKind?: ProjectileKindValue;
  moveSpeed: number; // tiles/s
  aggroRadius: number;
  leashRadius: number;
  xp: number;
  goldMin: number;
  goldMax: number;
  /** 0..1 chance to drop one item. */
  dropChance: number;
  /** Tiers this enemy can drop (uniform pick). */
  dropTiers: TierIdValue[];
  /** Boss: ITEM_TABLE id of the guaranteed unique legendary. */
  uniqueDropDefId?: number;
  /** Collision/hit radius, tiles. */
  radius: number;
  /** Render hint: bosses bake bigger (voxelW multiplier 1 or 2). */
  scale: 1 | 2;
}

// ── Buildings ───────────────────────────────────────────────────────────────

export interface BuildingDef {
  id: BuildingDefIdValue;
  name: string;
  kind: 'production' | 'utility' | 'keystone' | 'wreck';
  eraRequired: EraIdValue;
  cost: Partial<Record<ResourceIdValue, number>>;
  /** Production buildings: passive trickle. */
  produces?: { resource: ResourceIdValue; perMinute: number };
  /** Keystones: building it advances world.era to this. */
  unlocksEra?: EraIdValue;
  /** Footprint in tiles. */
  footprint: { w: number; h: number };
  /** Keystones true: only one per save. */
  uniquePerSave?: boolean;
  desc: string;
}

export interface Building {
  uid: number;
  defId: BuildingDefIdValue;
  /** Tile anchor = top-left of footprint. */
  x: number;
  y: number;
}

// ── Maps ────────────────────────────────────────────────────────────────────

export interface MapDef {
  id: MapIdValue;
  name: string;
  biome: 'meadow' | 'forest' | 'snow' | 'desert' | 'volcanic';
  width: number;
  height: number;
  /** 0 (safe) .. 4. Scales loot rarity weights. */
  difficulty: number;
  safe: boolean;
  /** The 3 regular enemy kinds. Empty for BASE. */
  enemies: EnemyKindIdValue[];
  boss?: EnemyKindIdValue;
  /** Music director theme key. */
  musicTheme: string;
}

export interface ResourceNode {
  id: number; // stable per map (index order from generation) — used by save diffs
  kind: NodeKindValue;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  /** 0 = alive; >0 = ticks until respawn. */
  respawnTicks: number;
}

export interface SpawnerZone {
  x: number;
  y: number;
  radius: number;
  enemyKind: EnemyKindIdValue;
  maxAlive: number;
  respawnTicks: number;
  /** Runtime countdown until next spawn attempt. */
  cooldown: number;
  /** Runtime: eids of alive spawned enemies. */
  alive: number[];
}

export interface Decoration {
  kind: DecorKindValue;
  x: number;
  y: number;
  /** CRATE/CHEST: true once smashed open (persisted). */
  opened?: boolean;
}

export interface MapData {
  id: MapIdValue;
  width: number;
  height: number;
  /** TileKindValue per cell, row-major y*width+x. */
  tiles: Uint8Array;
  /** 1 = walkable. Mutated in place when buildings are placed. */
  walkability: Uint8Array;
  /**
   * Elevation step per cell (0..7, render offsets y by ISO.VPER px/step).
   * Cliff edges (|Δ| ≥ 2 between neighbors) must be baked unwalkable by
   * map-gen; ramps are 1-step transitions. Buildable areas stay flat.
   */
  elevation: Uint8Array;
  /** BASE only: 1 = building placement allowed. */
  buildable?: Uint8Array;
  decorations: Decoration[];
  nodes: ResourceNode[];
  spawners: SpawnerZone[];
  waystone: { x: number; y: number };
  playerSpawn: { x: number; y: number };
  /** Wild maps: boss spawn point. */
  bossArena?: { x: number; y: number };
  /** BASE only: the Prométheus wreck anchor (footprint blocked in walkability). */
  wreck?: { x: number; y: number };
}

// ── Inputs (render/UI → sim) ────────────────────────────────────────────────

export type SimInput =
  | { kind: 'move'; dx: number; dy: number } // tile-space unit vector, len ≤ 1
  | { kind: 'aim'; tx: number; ty: number } // cursor tile pos, updates facing only
  | { kind: 'slash'; tx: number; ty: number }
  | { kind: 'shoot'; tx: number; ty: number }
  | { kind: 'usePotion' }
  | { kind: 'travel'; mapId: MapIdValue }
  | { kind: 'build'; defId: BuildingDefIdValue; x: number; y: number }
  | { kind: 'buyItem'; defId: number }
  | { kind: 'sellItem'; invIdx: number }
  | { kind: 'buyPotion'; greater: boolean }
  | { kind: 'equip'; invIdx: number }
  | { kind: 'unequip'; slot: SlotIdValue }
  | { kind: 'dropItem'; invIdx: number }
  | { kind: 'buildRocketStage' }
  | { kind: 'launchRocket' }
  | { kind: 'cheatGrant'; resource: ResourceIdValue; amount: number };

// ── Events (sim → render/UI, append-only, drained each frame) ──────────────

export type SimEvent =
  | { kind: 'damage'; x: number; y: number; amount: number; crit: boolean; target: 'player' | 'enemy' | 'node' }
  | { kind: 'slashFx'; x: number; y: number; dirX: number; dirY: number }
  | { kind: 'enemyDied'; x: number; y: number; enemyKind: EnemyKindIdValue }
  | { kind: 'playerDied' }
  | { kind: 'respawned' }
  | { kind: 'levelUp'; level: number }
  | { kind: 'pickup'; gold: number; itemName?: string; rarity?: RarityValue }
  | { kind: 'eraAdvanced'; era: EraIdValue }
  | { kind: 'bossKilled'; mapId: MapIdValue }
  | { kind: 'bossSpawned'; enemyKind: EnemyKindIdValue; eid: number }
  | { kind: 'mapChanged'; mapId: MapIdValue }
  | { kind: 'echo'; text: string } // ECHO (ship AI) HUD toast
  | { kind: 'toast'; text: string } // neutral UI toast
  | { kind: 'error'; text: string } // "Not enough resources" etc.
  | { kind: 'nodeBroken'; x: number; y: number; nodeKind: NodeKindValue }
  | { kind: 'chestOpened'; x: number; y: number }
  | { kind: 'rocketStage'; stage: number }
  | { kind: 'victory' };

export interface SoundCue {
  kind: SoundCueKind;
  /** Tile position for spatial pan; -1 = UI/global. */
  x: number;
  y: number;
}

// ── Player / world ──────────────────────────────────────────────────────────

export interface PlayerState {
  eid: number;
  level: number;
  xp: number;
  potions: number;
  greaterPotions: number;
  /** Indexed by SlotIdValue, length 7. */
  equipment: (ItemInstance | null)[];
  /** Length PLAYER.INVENTORY_SIZE. */
  inventory: (ItemInstance | null)[];
  /** Cooldowns in remaining ticks. */
  slashCd: number;
  shootCd: number;
  potionCd: number;
  /** Last aim tile (facing + UI). */
  aimX: number;
  aimY: number;
  /** >0 while dead, counts down to respawn. */
  respawnTicks: number;
  kills: number;
  deaths: number;
}

export interface RocketState {
  /** 0 = none, 1 = Hull, 2 = Guidance, 3 = Fuel (complete). */
  stage: 0 | 1 | 2 | 3;
  launched: boolean;
}

export interface SimWorld {
  /** bitECS world — components are indexed by eid. */
  ecs: IWorld;
  tick: number;
  paused: boolean;
  victory: boolean;
  seed: number;
  rng: Rng;
  mapId: MapIdValue;
  /** Lazily generated via ensureMap(); mutated in place (nodes, walkability). */
  maps: Partial<Record<MapIdValue, MapData>>;
  inputs: SimInput[];
  events: SimEvent[];
  soundCues: SoundCue[];
  /** Indexed by ResourceIdValue, length 8. */
  bank: number[];
  era: EraIdValue;
  /** BASE-map buildings (the wreck is defs-level, not in this list). */
  buildings: Building[];
  groundItems: GroundItem[];
  player: PlayerState;
  rocket: RocketState;
  /** Indexed by MapIdValue. */
  bossesKilled: boolean[];
  /** Current map's live boss eid, or -1. */
  bossEid: number;
  /** Monotonic uid for items/buildings/ground drops. */
  nextUid: number;
  /** One-shot ECHO line keys already shown. */
  echoSeen: Record<string, boolean>;
  /** Derived stats cache; recompute via computeDerivedStats() after any equip/level change. */
  stats: DerivedStats;
}

export interface GroundItem {
  uid: number;
  x: number;
  y: number;
  /** >0 = gold pile (item null). */
  gold: number;
  item: ItemInstance | null;
  ttlTicks: number;
}

// ── Helpers shared by systems ───────────────────────────────────────────────

export function pushEvent(world: SimWorld, ev: SimEvent): void {
  if (world.events.length < 512) world.events.push(ev);
}

export function pushSoundCue(world: SimWorld, kind: SoundCueKind, x = -1, y = -1): void {
  if (world.soundCues.length < 128) world.soundCues.push({ kind, x, y });
}

/** Elevation step at integer tile coords (0 outside bounds). */
export function elevationAt(map: MapData, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 0;
  return map.elevation[ty * map.width + tx];
}

/** One-shot ECHO flavor line (deduped per save). */
export function pushEcho(world: SimWorld, key: string, text: string): void {
  if (world.echoSeen[key]) return;
  world.echoSeen[key] = true;
  pushEvent(world, { kind: 'echo', text });
  pushSoundCue(world, 'echo_blip');
}
