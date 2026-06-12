/**
 * window.__GAME__ — agent/QA introspection API (kingdoms pattern). Installed
 * by GameScene.create(). Dev affordance only; safe to ship (read-mostly).
 */

import { EnemyC, Health, Position, enemyQuery } from '@sim/components';
import type { MapIdValue, ResourceIdValue } from '@sim/ids';
import { ENEMY_TABLE } from '@sim/defs/enemy-defs';
import { switchMap } from '@sim/world';
import type { SimWorld } from '@sim/types';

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
}

declare global {
  interface Window {
    __GAME__?: GameDebugApi;
  }
}

export function installWindowApi(world: SimWorld): void {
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
  };
  window.__GAME__ = api;
}

export let godMode = false;
