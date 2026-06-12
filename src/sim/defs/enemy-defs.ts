/**
 * The 16 enemy defs (4 wild maps × 3 regulars + 1 boss).
 *
 * ⚠ STUB — owned by the `sim-enemies-defs` agent (phase 1). Replace wholesale.
 * Contract: docs/CONTRACTS.md §enemies. Index == EnemyKindIdValue.
 */

import { EnemyKindId, MapId } from '../ids';
import type { EnemyDef } from '../types';

export const ENEMY_TABLE: EnemyDef[] = [
  {
    id: EnemyKindId.WOLF,
    name: 'Wolf',
    map: MapId.WOODS,
    boss: false,
    maxHp: 30,
    damage: 6,
    attackKind: 'melee',
    attackRange: 0.9,
    attackCooldownTicks: 20,
    moveSpeed: 3.6,
    aggroRadius: 6,
    leashRadius: 14,
    xp: 12,
    goldMin: 2,
    goldMax: 6,
    dropChance: 0.08,
    dropTiers: [0, 1],
    radius: 0.4,
    scale: 1,
  },
];
