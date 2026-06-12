/**
 * window.__GAME__ — agent/QA introspection API (kingdoms pattern). Installed
 * by GameScene.create(). Dev affordance only; safe to ship (read-mostly).
 * Phase-2 (render-scene) extensions: spawnEnemyAt / killBoss / setHp /
 * giveItem / listGroundItems / getMusicState.
 */

import { EnemyC, Health, Position, enemyQuery } from '@sim/components';
import type { EnemyKindIdValue, MapIdValue, RarityValue, ResourceIdValue } from '@sim/ids';
import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { ITEM_TABLE } from '@sim/defs/item-defs';
import { switchMap } from '@sim/world';
import { spawnEnemy } from '@sim/enemies';
import { damageEnemy } from '@sim/combat';
import { addToInventory, rollItem } from '@sim/inventory';
import type { SimWorld } from '@sim/types';

export interface DebugMusicState {
  mapId: number;
  combat: boolean;
  boss: boolean;
  victory?: boolean;
}

export interface GameDebugApi {
  getTick(): number;
  getState(): {
    mapId: number;
    era: number;
    hp: number;
    maxHp: number;
    level: number;
    xp: number;
    gold: number;
    bank: number[];
    bossesKilled: boolean[];
    rocketStage: number;
    victory: boolean;
    enemies: number;
    buildings: number;
  };
  listEnemies(): Array<{ eid: number; kind: string; hp: number; x: number; y: number }>;
  grantResources(resource: ResourceIdValue, amount: number): void;
  teleport(x: number, y: number): void;
  travel(mapId: MapIdValue): void;
  setGodMode(on: boolean): void;
  pause(): void;
  resume(): void;
  /** Spawn an enemy of `kind` at tile (x, y). Returns the new eid. */
  spawnEnemyAt(kind: EnemyKindIdValue, x: number, y: number): number;
  /** Lethally damage the current map's boss. False when no boss is alive. */
  killBoss(): boolean;
  /** Set player HP directly (clamped to [0, maxHp]). */
  setHp(n: number): void;
  /** Roll an item (optionally forced rarity) into the inventory. */
  giveItem(defId: number, rarity?: RarityValue): boolean;
  listGroundItems(): Array<{
    uid: number;
    x: number;
    y: number;
    gold: number;
    defId: number | null;
    name: string | null;
    rarity: number | null;
  }>;
  /** Current music-director context (null before the scene wires it). */
  getMusicState?(): DebugMusicState | null;
}

declare global {
  interface Window {
    __GAME__?: GameDebugApi;
  }
}

export interface WindowApiExtras {
  getMusicState?: () => DebugMusicState | null;
}

export function installWindowApi(world: SimWorld, extras?: WindowApiExtras): void {
  const api: GameDebugApi = {
    getTick: () => world.tick,
    getState: () => ({
      mapId: world.mapId,
      era: world.era,
      hp: Health.hp[world.player.eid],
      maxHp: Health.max[world.player.eid],
      level: world.player.level,
      xp: world.player.xp,
      gold: world.bank[0],
      bank: [...world.bank],
      bossesKilled: [...world.bossesKilled],
      rocketStage: world.rocket.stage,
      victory: world.victory,
      enemies: enemyQuery(world.ecs).length,
      buildings: world.buildings.length,
    }),
    listEnemies: () =>
      Array.from(enemyQuery(world.ecs)).map((eid) => ({
        eid,
        kind: ENEMY_TABLE[EnemyC.kind[eid]]?.name ?? `kind#${EnemyC.kind[eid]}`,
        hp: Health.hp[eid],
        x: Position.x[eid],
        y: Position.y[eid],
      })),
    grantResources: (resource, amount) => {
      world.inputs.push({ kind: 'cheatGrant', resource, amount });
    },
    teleport: (x, y) => {
      Position.x[world.player.eid] = x;
      Position.y[world.player.eid] = y;
    },
    travel: (mapId) => switchMap(world, mapId),
    setGodMode: (on) => {
      godMode = on;
    },
    pause: () => {
      world.paused = true;
    },
    resume: () => {
      world.paused = false;
    },
    spawnEnemyAt: (kind, x, y) => spawnEnemy(world, kind, x, y),
    killBoss: () => {
      if (world.bossEid === -1) return false;
      damageEnemy(world, world.bossEid, Health.hp[world.bossEid] + 1e9, false);
      return true;
    },
    setHp: (n) => {
      const eid = world.player.eid;
      Health.hp[eid] = Math.max(0, Math.min(world.stats.maxHp, n));
    },
    giveItem: (defId, rarity) => {
      if (!ITEM_TABLE[defId]) return false;
      const item = rollItem(world, defId, rarity);
      return addToInventory(world, item);
    },
    listGroundItems: () =>
      world.groundItems.map((g) => ({
        uid: g.uid,
        x: g.x,
        y: g.y,
        gold: g.gold,
        defId: g.item?.defId ?? null,
        name: g.item ? ITEM_TABLE[g.item.defId]?.name ?? null : null,
        rarity: g.item?.rarity ?? null,
      })),
  };
  if (extras?.getMusicState) api.getMusicState = extras.getMusicState;
  window.__GAME__ = api;
}

export let godMode = false;
