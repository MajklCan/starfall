/**
 * DEV TOOL — render a generated MapData as readable ASCII so the layout can be
 * reasoned about as a *level* (corridors, chambers, chokepoints, encounter
 * gating) instead of as opaque arrays. Not shipped in the game build; used by
 * `scripts/preview-map.ts` and map-design tests.
 *
 * The view encodes the ENGINE's real traversal rule: movement between two
 * walkable tiles is only legal when |Δelev| ≤ 1, so a 2-step elevation jump is
 * a wall even though both tiles are "walkable". Cells are coloured by elevation
 * digit precisely so those cliff lines are visible (a `.` floor touching a `2`
 * plateau is an impassable face), and a reachability flood from the player spawn
 * flags any tile you can SEE but cannot walk to (`?`).
 */

import type { MapData, SpawnerZone } from './types';
import { TileKind } from './ids';
import { ENEMY_TABLE } from './defs/enemy-defs';
import { DECOR_BLOCKS } from './defs/map-defs';

const FEATURE = {
  spawn: '@',
  waystone: 'W',
  boss: 'B',
  chest: '$',
  crate: 'x',
  node: 'o',
} as const;

/** Reachable-from-spawn set under the engine edge rule (walkable & |Δelev|≤1). */
function reachable(map: MapData): Uint8Array {
  const { width: w, height: h, walkability: walk, elevation: elev } = map;
  const seen = new Uint8Array(w * h);
  const start = Math.floor(map.playerSpawn.y) * w + Math.floor(map.playerSpawn.x);
  if (walk[start] !== 1) return seen;
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop() as number;
    const x = i % w;
    const y = (i / w) | 0;
    for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (n < 0 || seen[n] || walk[n] !== 1) continue;
      if (Math.abs(elev[i] - elev[n]) >= 2) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

/** Lowercase letter per enemy kind, stable across a map's 2–3 kinds. */
function zoneLetter(kind: number): string {
  return String.fromCharCode(97 + (kind % 26));
}

function inZone(z: SpawnerZone, x: number, y: number): boolean {
  const dx = x + 0.5 - z.x;
  const dy = y + 0.5 - z.y;
  return dx * dx + dy * dy <= z.radius * z.radius;
}

export interface AsciiOptions {
  /** Stamp spawner-zone footprints with the enemy letter (default true). */
  zones?: boolean;
}

export function renderMap(map: MapData, opts: AsciiOptions = {}): string {
  const showZones = opts.zones ?? true;
  const { width: w, height: h, walkability: walk, elevation: elev, tiles } = map;
  const reach = reachable(map);

  const lines: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let ch: string;
      const border = x < 2 || y < 2 || x >= w - 2 || y >= h - 2;
      if (border) {
        ch = ' ';
      } else if (walk[i] !== 1) {
        const t = tiles[i];
        ch = t === TileKind.WATER ? '~' : t === TileKind.LAVA ? '!' : '#';
      } else {
        // Walkable. Show a zone letter if it sits in a spawner footprint, else
        // the elevation digit (`.` for ground level so corridors read as open).
        let zoneCh = '';
        if (showZones) {
          for (const z of map.spawners) {
            if (inZone(z, x, y)) {
              zoneCh = zoneLetter(z.enemyKind);
              break;
            }
          }
        }
        if (!reach[i]) ch = '?';
        else if (zoneCh) ch = zoneCh;
        else ch = elev[i] === 0 ? '·' : String(elev[i]);
      }
      row += ch;
    }
    lines.push(row);
  }

  // Feature markers stamped last so they always win over terrain/zones.
  const stamp = (x: number, y: number, ch: string): void => {
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const arr = lines[py].split('');
    arr[px] = ch;
    lines[py] = arr.join('');
  };
  // Decor: crate / chest (DecorKind.CRATE=28, CHEST=29).
  for (const d of map.decorations) {
    if (d.kind === 28) stamp(d.x, d.y, FEATURE.crate);
    else if (d.kind === 29) stamp(d.x, d.y, FEATURE.chest);
  }
  for (const n of map.nodes) stamp(n.x, n.y, FEATURE.node);
  // Zone centres get a ★ so the group's anchor is obvious within its footprint.
  for (const z of map.spawners) stamp(z.x, z.y, '*');
  if (map.bossArena) stamp(map.bossArena.x, map.bossArena.y, FEATURE.boss);
  stamp(map.waystone.x, map.waystone.y, FEATURE.waystone);
  stamp(map.playerSpawn.x, map.playerSpawn.y, FEATURE.spawn);

  // Stats + legend.
  let walkCount = 0;
  let reachCount = 0;
  for (let i = 0; i < walk.length; i++) {
    if (walk[i] === 1) {
      walkCount++;
      if (reach[i]) reachCount++;
    }
  }
  const blocking = map.decorations.filter((d) => DECOR_BLOCKS.has(d.kind)).length;
  const head: string[] = [];
  head.push(`MAP ${map.id} — ${w}×${h}`);
  head.push(
    `walkable ${((walkCount / (w * h)) * 100).toFixed(0)}%  reachable ${
      walkCount ? ((reachCount / walkCount) * 100).toFixed(1) : '0'
    }%  spawners ${map.spawners.length}  nodes ${map.nodes.length}  blockingProps ${blocking}`
  );
  head.push(
    `legend: @spawn W waystone B boss  o node $chest x crate  ·floor 1/2/3 raised  #wall ~water !lava  ?stranded  a/b/c enemy-group *group-center`
  );
  const zlines = map.spawners.map((z, i) => {
    const def = ENEMY_TABLE[z.enemyKind];
    return `  zone ${i}: ${zoneLetter(z.enemyKind)}=${def?.name ?? z.enemyKind} @(${z.x.toFixed(0)},${z.y.toFixed(
      0
    )}) r${z.radius.toFixed(1)} max${z.maxAlive}`;
  });

  return [...head, ...zlines, '', ...lines].join('\n');
}
