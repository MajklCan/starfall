/**
 * DEV TOOL — print a generated map as ASCII to the terminal.
 *
 *   npx vite-node scripts/preview-map.ts [map] [seed]
 *
 * map  = base|woods|snow|desert|lava  (default: all five)
 * seed = integer (default 0xfa11, the game's default boot seed)
 *
 * Examples:
 *   npx vite-node scripts/preview-map.ts woods 1337
 *   npx vite-node scripts/preview-map.ts            # all maps, default seed
 */

import { MapId } from '../src/sim/ids';
import { generateMap } from '../src/sim/map-gen';
import { renderMap } from '../src/sim/map-ascii';

const BY_NAME: Record<string, number> = {
  base: MapId.BASE,
  woods: MapId.WOODS,
  snow: MapId.SNOW,
  desert: MapId.DESERT,
  lava: MapId.LAVA,
  mire: MapId.MIRE,
  summit: MapId.SUMMIT,
  castle: MapId.CASTLE,
};

const arg = (process.argv[2] ?? '').toLowerCase();
const seed = Number(process.argv[3] ?? 0xfa11) || 0xfa11;

const ids = arg in BY_NAME ? [BY_NAME[arg]] : Object.values(BY_NAME);
for (const id of ids) {
  console.log(renderMap(generateMap(id, seed)));
  console.log('');
}
