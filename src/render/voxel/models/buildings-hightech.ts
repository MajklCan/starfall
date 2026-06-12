/**
 * STARFALL high-tech buildings — machine age through space age structures:
 * Factory (12), Obsidian Bore (7), Power Plant (13), Datacenter (14), Rocket
 * Assembly (15) with its three construction-stage variants, and the finished
 * rocket. Medieval/steam era buildings + the wreck live in `buildings.ts`.
 *
 * Scale: ~10 voxels per footprint tile at voxelW 5 (matches buildings.ts).
 * The four rocket-assembly variants share one FIXED bounds box so the sprite
 * never slides when the pad texture is swapped between stages. Deterministic
 * bakes — hash jitter only.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry, VoxelBounds } from '../model-types';

// ── Shared micro-toolkit (duplicated from buildings.ts; keeps files dep-free) ──

interface Builder {
  put: (x: number, y: number, z: number, c: number) => void;
  box: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number) => void;
  walls: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number) => void;
  line: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: number) => void;
  done: () => Voxel[];
}

/** Map-deduped voxel sink; later puts overwrite (used to carve doors/windows). */
function vox(): Builder {
  const cells = new Map<string, Voxel>();
  const put = (x: number, y: number, z: number, c: number): void => {
    const xi = Math.round(x), yi = Math.round(y), zi = Math.round(z);
    if (zi < 0) return;
    cells.set(`${xi},${yi},${zi}`, { x: xi, y: yi, z: zi, color: c });
  };
  const box: Builder['box'] = (x0, y0, z0, x1, y1, z1, c) => {
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) put(x, y, z, c);
  };
  const walls: Builder['walls'] = (x0, y0, z0, x1, y1, z1, c) => {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) { put(x, y0, z, c); put(x, y1, z, c); }
      for (let y = y0 + 1; y <= y1 - 1; y++) { put(x0, y, z, c); put(x1, y, z, c); }
    }
  };
  const line: Builder['line'] = (x0, y0, z0, x1, y1, z1, c) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 1);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      put(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, c);
    }
  };
  return { put, box, walls, line, done: () => [...cells.values()] };
}

/** Deterministic hash noise in [0,1) — model bakes must never call Math.random. */
function jitter(x: number, y: number, s = 0): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 1274126177) >>> 0;
  h ^= h >>> 16;
  return (h & 0xffff) / 0x10000;
}

/** One horizontal shell ring of a vertical cylinder (fills solid when r ≲ 1.2). */
function ring(
  b: Builder,
  cx: number, cy: number, z: number, r: number,
  color: (dx: number, dy: number) => number
): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r && d > Math.max(0, r - 1.2)) b.put(x, y, z, color(x - cx, y - cy));
    }
}

/** Four axis-aligned tail fins tapering with height; bottom edge accented. */
function fins(
  b: Builder,
  cx: number, cy: number, rHull: number, z0: number, h: number, len: number,
  c: number, edge: number
): void {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
    for (let z = 0; z <= h; z++) {
      const ext = rHull - 1 + len * (1 - z / h);
      b.line(
        cx + dx * (rHull - 1), cy + dy * (rHull - 1), z0 + z,
        cx + dx * ext, cy + dy * ext, z0 + z,
        z === 0 ? edge : c
      );
    }
}

// ── 12 · Factory (3×3 keystone): brick hall, sawtooth glass roof, gears ─────

function buildFactory(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 29; x++)
    for (let y = 0; y <= 29; y++) {
      const j = jitter(x, y, 12);
      b.put(x, y, 0, j < 0.2 ? P.ASH_M : j < 0.6 ? P.STONE_BASE : P.STONE_D);
    }

  // Brick hall with mortar courses and pilasters.
  const X0 = 2, Y0 = 5, X1 = 26, Y1 = 22;
  for (let z = 1; z <= 11; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z % 3 === 0 ? P.ROOF_D : P.ROOF_M);
  for (const px of [7, 13, 19])
    for (let z = 1; z <= 11; z++) {
      b.put(px, Y0, z, P.ROOF_D);
      b.put(px, Y1, z, P.ROOF_D);
    }
  // Tall iron-framed windows on the +x gable.
  for (const wy of [8, 11, 14, 17, 20])
    for (let z = 4; z <= 8; z++) {
      b.put(X1, wy, z, P.ICE_M);
      b.put(X1, wy + 1, z, z % 2 === 0 ? P.ICE_L : P.ICE_M);
    }
  for (let y = 6; y <= 21; y++) b.put(X1, y, 9, P.STONE_L); // lintel course
  // Sliding iron freight door on the +y face — person scale plus a margin.
  for (let x = 7; x <= 12; x++)
    for (let z = 1; z <= 8; z++) b.put(x, Y1, z, x === 9 || x === 10 ? P.HULL_D : P.IRON);
  b.box(6, Y1, 9, 13, Y1, 9, P.STEEL); // door rail
  b.put(12, Y1, 5, P.WARNING_ORANGE); // freight notice plate

  // Sawtooth roof: four north-light teeth, glass faces catching the sun (+x).
  for (let t = 0; t < 4; t++) {
    const sx = X0 + t * 6;
    for (let i = 0; i <= 4; i++)
      for (let y = Y0; y <= Y1; y++)
        b.put(sx + i, y, 12 + i, y % 5 === 0 ? P.ASH_D : P.ASH_M); // slate slope
    for (let z = 12; z <= 15; z++)
      for (let y = Y0 + 1; y <= Y1 - 1; y++)
        b.put(sx + 5, y, z, y % 3 === 0 ? P.STEEL : P.ICE_L); // glazing + mullions
  }
  for (let y = Y0; y <= Y1; y++) b.put(X1, y, 12, P.ASH_D); // end parapet

  // The tall chimney, banded brick, smoking hard.
  b.box(2, 1, 1, 5, 4, 2, P.ROOF_D);
  b.box(3, 2, 3, 4, 3, 3, P.ROOF_M);
  for (let z = 4; z <= 26; z++)
    b.walls(2, 1, z, 5, 4, z, z % 4 === 0 ? P.ROOF_D : z % 4 === 2 ? P.ROOF_L : P.ROOF_M);
  b.walls(2, 1, 27, 5, 4, 27, P.IRON);
  b.put(3, 2, 28, P.SMOKE);
  b.put(4, 2, 29, P.SMOKE);
  b.put(6, 1, 30, P.SMOKE);
  b.put(8, 1, 31, P.ASH_L);

  // Interlocked iron gears leaning by the freight door — the works on display.
  for (let x = 15; x <= 23; x++)
    for (let z = 1; z <= 9; z++) {
      const d1 = Math.hypot(x - 18, z - 4.5);
      const d2 = Math.hypot(x - 22.5, z - 3);
      if (d1 <= 4.2 && d1 > 3 && (x + z) % 2 === 0) b.put(x, 25, z, P.IRON);
      else if (d1 <= 3 && d1 > 1.9) b.put(x, 25, z, P.STEEL);
      else if (d1 < 1) b.put(x, 25, z, P.IRON);
      if (d2 <= 2.6 && d2 > 1.5 && (x + z) % 2 === 1) b.put(x, 26, z, P.STEEL);
      else if (d2 < 0.9) b.put(x, 26, z, P.IRON);
    }
  // Crates + an oil drum by the yard edge.
  b.box(2, 25, 1, 4, 27, 3, P.WOOD_L);
  b.put(2, 25, 4, P.WOOD_D);
  for (let z = 1; z <= 4; z++) ring(b, 8, 27, z, 1.7, () => (z === 2 ? P.IRON : P.STEEL));
  b.put(8, 27, 4, P.IRON); // drum lid

  return b.done();
}

// ── 7 · Obsidian Bore (2×2): iron derrick, hazard stripes, glowing bore ─────

function buildObsidianBore(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++) {
      const j = jitter(x, y, 13);
      b.put(x, y, 0, j < 0.25 ? P.ASH_D : j < 0.65 ? P.BASALT_M : P.ASH_M);
    }

  // Hazard-striped machine skirt around the bore.
  b.box(5, 5, 1, 14, 14, 1, P.IRON);
  for (let x = 5; x <= 14; x++) {
    b.put(x, 5, 2, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
    b.put(x, 14, 2, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  }
  for (let y = 6; y <= 13; y++) {
    b.put(5, y, 2, y % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
    b.put(14, y, 2, y % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  }

  // The bore itself: obsidian collar, heat shimmering up from the cut.
  ring(b, 9.5, 9.5, 2, 3.3, () => P.OBSIDIAN_D);
  ring(b, 9.5, 9.5, 2, 1.9, () => P.EMBER);
  b.put(9, 9, 2, P.LAVA_BRIGHT);
  b.put(10, 10, 2, P.LAVA_M);
  b.put(10, 9, 2, P.LAVA_BRIGHT);

  // Heavy iron derrick with steel cross-bracing, crown winch on top.
  for (const [lx, ly] of [[5, 5], [5, 14], [14, 5], [14, 14]] as const) {
    b.line(lx, ly, 2, lx > 9 ? 10 : 9, ly > 9 ? 10 : 9, 17, P.IRON);
    // Doubled lower legs so the rig reads heavy from afar.
    b.line(lx + (lx > 9 ? -1 : 1), ly, 2, lx > 9 ? 10 : 9, ly > 9 ? 10 : 9, 9, P.IRON);
    b.line(lx, ly, 4, lx > 9 ? 11 : 8, ly > 9 ? 11 : 8, 10, P.STEEL); // brace
  }
  b.line(5, 14, 9, 14, 14, 9, P.STEEL);
  b.line(14, 5, 9, 14, 14, 9, P.STEEL);
  b.box(8, 8, 17, 11, 11, 18, P.STEEL);
  b.box(9, 9, 19, 10, 10, 19, P.IRON); // winch drum
  b.put(9, 9, 20, P.NAV_LIGHT_RED); // mast light
  // Drill string driven down the centre.
  b.box(9, 9, 3, 10, 10, 16, P.STEEL);
  b.box(9, 9, 3, 10, 10, 4, P.IRON); // bit collar

  // Core-sample rack: cut obsidian cylinders with violet sheen glints.
  b.box(16, 6, 1, 18, 13, 1, P.STEEL);
  for (const cy of [7, 9, 11, 13] as const) {
    b.line(16, cy, 2, 18, cy, 2, P.OBSIDIAN_M);
    b.put(18, cy, 2, P.OBSIDIAN_SHEEN);
  }
  b.put(16, 5, 2, P.OBSIDIAN_L); // raw chunk waiting

  // Generator skid feeding the rig.
  b.box(1, 15, 1, 4, 18, 4, P.STEEL);
  b.put(4, 16, 4, P.NAV_LIGHT_GREEN);
  b.put(2, 15, 4, P.IRON); // vent
  b.put(3, 15, 4, P.IRON);
  b.line(4, 16, 1, 6, 14, 1, P.CABLE_DARK);
  b.line(6, 14, 1, 6, 13, 3, P.CABLE_DARK);
  // Scattered obsidian spoil.
  b.put(16, 16, 1, P.OBSIDIAN_M);
  b.put(2, 3, 1, P.OBSIDIAN_D);
  b.put(17, 17, 1, P.OBSIDIAN_D);
  return b.done();
}

// ── 13 · Power Plant (3×3 keystone): turbine hall, crystal core, solar bank ─

function buildPowerPlant(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 29; x++)
    for (let y = 0; y <= 29; y++)
      b.put(x, y, 0, jitter(x, y, 14) < 0.3 ? P.ASH_M : P.STONE_BASE);

  // Turbine hall: steel cladding with dark wainscot bands, flat bright roof.
  const X0 = 2, Y0 = 4, X1 = 21, Y1 = 17;
  for (let z = 1; z <= 11; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z <= 2 ? P.HULL_D : z % 4 === 0 ? P.HULL_M : P.STEEL);
  b.box(X0, Y0, 12, X1, Y1, 12, P.HULL_L);
  for (const vy of [7, 13]) b.box(6, vy, 13, 9, vy, 13, P.STEEL); // roof vents

  // Glowing gallery windows on the +x face — the core room, visible at night.
  for (let y = Y0 + 2, i = 0; y <= Y1 - 2; y++, i++)
    for (let z = 5; z <= 7; z++)
      b.put(X1, y, z, i % 3 === 2 ? P.HULL_D : P.CRYSTAL_M);
  // Personnel door (+x) at proper scale with warning trim.
  for (let y = 14; y <= 15; y++)
    for (let z = 1; z <= 7; z++) b.put(X1, y, z, P.CABLE_DARK);
  for (let z = 1; z <= 8; z++) {
    b.put(X1, 13, z, P.WARNING_ORANGE);
    b.put(X1, 16, z, P.WARNING_ORANGE);
  }
  b.put(X1, 14, 8, P.WARNING_ORANGE);
  b.put(X1, 15, 8, P.WARNING_ORANGE);

  // Reactor stack rising through the roof, crystal slots blazing.
  for (let z = 13; z <= 20; z++)
    ring(b, 9, 9, z, 4, (dx, dy) =>
      z >= 14 && z <= 17 && (Math.abs(dx) < 1 || Math.abs(dy) < 1) ? P.CRYSTAL_M : P.HULL_M
    );
  ring(b, 9, 9, 21, 4, () => P.STEEL);
  ring(b, 9, 9, 21, 2.2, () => P.CRYSTAL_L);
  b.put(9, 9, 22, P.PLASMA_CORE); // the heart of the Electric Age
  b.put(13, 9, 21, P.NAV_LIGHT_RED);

  // Solar pre-heater bank: two rows of tilted blue panels on steel legs.
  for (const py of [21, 26] as const)
    for (let i = 0; i < 3; i++) {
      const px = 3 + i * 7;
      b.put(px, py + 2, 1, P.STEEL);
      b.put(px + 4, py + 2, 1, P.STEEL); // legs
      for (let x = px; x <= px + 4; x++)
        for (let y = py; y <= py + 2; y++)
          b.put(x, y, y === py ? 4 : y === py + 1 ? 3 : 2, x % 2 === 0 ? P.SOLAR_BLUE : P.HULL_D);
    }

  // Transmission pylon + transformer, cables sagging out toward the base grid.
  for (const [lx, ly] of [[24, 5], [24, 9], [28, 5], [28, 9]] as const)
    b.box(lx, ly, 1, lx, ly, 13, P.IRON);
  b.line(24, 5, 6, 28, 9, 10, P.STEEL);
  b.line(24, 9, 6, 28, 5, 10, P.STEEL); // X-brace
  b.box(24, 4, 14, 28, 10, 14, P.IRON); // crossarm
  b.put(25, 4, 15, P.GOLD);
  b.put(27, 10, 15, P.GOLD); // insulators
  b.line(X1, 10, 12, 25, 6, 14, P.CABLE_DARK); // feed from the hall
  b.line(25, 4, 14, 29, 2, 10, P.CABLE_DARK); // line off to the colony
  b.box(24, 15, 1, 27, 18, 4, P.IRON); // transformer
  b.put(24, 16, 3, P.WARNING_ORANGE);
  b.put(27, 16, 4, P.NAV_LIGHT_GREEN);
  b.line(25, 15, 4, 25, 11, 8, P.CABLE_DARK);
  return b.done();
}

// ── 14 · Datacenter (3×3 keystone): sleek slab, server-light windows, dish ──

function buildDatacenter(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 29; x++)
    for (let y = 0; y <= 29; y++)
      b.put(x, y, 0, (x % 6 === 0 || y % 6 === 0) ? P.HULL_D : P.ASH_L);

  // The slab: pale hull-alloy walls on a dark plinth, crisp fascia.
  const X0 = 2, Y0 = 5, X1 = 24, Y1 = 21;
  b.walls(X0, Y0, 1, X1, Y1, 1, P.HULL_D);
  for (let z = 2; z <= 11; z++) b.walls(X0, Y0, z, X1, Y1, z, P.HULL_L);
  b.walls(X0, Y0, 12, X1, Y1, 12, P.HULL_M); // fascia

  // Server-rack window rows: lower strip cyan-lit, upper strip dark glass
  // sprinkled with green status diodes. Both visible faces.
  const cell = (i: number, z: number, strip: number): number => {
    const j = jitter(i, z, strip);
    if (strip === 1) return j < 0.22 ? P.HULL_D : P.ECHO_CYAN;
    return j < 0.16 ? P.NAV_LIGHT_GREEN : j < 0.3 ? P.ECHO_CYAN : P.HULL_BURNT;
  };
  for (let y = Y0 + 1; y <= Y1 - 1; y++)
    for (const [z0, strip] of [[3, 1], [7, 2]] as const) {
      b.put(X1, y, z0, cell(y, z0, strip));
      b.put(X1, y, z0 + 1, cell(y, z0 + 1, strip));
      b.put(X1, y, z0 + 2, cell(y, z0 + 2, strip));
    }
  for (let x = X0 + 1; x <= X1 - 1; x++)
    for (const [z0, strip] of [[3, 1], [7, 2]] as const) {
      b.put(x, Y1, z0, cell(x + 40, z0, strip));
      b.put(x, Y1, z0 + 1, cell(x + 40, z0 + 1, strip));
      b.put(x, Y1, z0 + 2, cell(x + 40, z0 + 2, strip));
    }

  // Recessed entrance with cyan light columns + lintel bar, person scale.
  for (let y = 12; y <= 14; y++)
    for (let z = 1; z <= 7; z++) b.put(X1, y, z, P.HULL_D);
  for (let z = 1; z <= 7; z++) {
    b.put(X1, 11, z, P.ECHO_CYAN);
    b.put(X1, 15, z, P.ECHO_CYAN);
  }
  b.box(X1, 11, 8, X1, 15, 8, P.ECHO_CYAN);
  for (let x = 25; x <= 29; x++) b.box(x, 12, 0, x, 14, 0, P.HULL_D); // walkway

  // ECHO sigil on the +y face: a cyan halo with a bright core.
  for (let x = 11; x <= 17; x++)
    for (let z = 5; z <= 11; z++) {
      const d = Math.hypot(x - 14, z - 8);
      if (d > 1.8 && d <= 3) b.put(x, Y1, z, P.ECHO_CYAN);
    }
  b.put(14, Y1, 8, P.VISOR_CYAN);

  // Roof deck: vents, a solar array, conduit, and the uplink dish.
  b.box(X0 + 1, Y0 + 1, 12, X1 - 1, Y1 - 1, 12, P.HULL_M);
  for (const [vx, vy] of [[6, 8], [6, 15], [11, 19]] as const) {
    b.box(vx, vy, 13, vx + 2, vy + 3, 13, P.STEEL);
    b.put(vx + 1, vy + 1, 14, P.IRON); // fan slit
    b.put(vx + 1, vy + 2, 14, P.IRON);
  }
  for (let x = 14; x <= 22; x++)
    for (let y = 8; y <= 17; y++)
      b.put(x, y, x % 2 === 0 ? 14 : 13, (x + y) % 4 === 0 ? P.HULL_L : P.SOLAR_BLUE);
  b.line(14, 12, 13, 8, 12, 13, P.CABLE_DARK); // conduit run
  b.box(5, 19, 13, 5, 19, 16, P.STEEL); // dish mast
  ring(b, 5, 19, 17, 2, () => P.HULL_L);
  ring(b, 5, 19, 18, 1.2, () => P.HULL_L);
  b.put(5, 19, 17, P.NAV_LIGHT_RED); // feed horn
  b.put(4, 18, 18, P.HULL_L);
  return b.done();
}

// ── 15 · Rocket Assembly (4×4 keystone) + staged rocket construction ────────

/** One bounds box for the pad + all three stages so the sprite never slides. */
const PAD_BOUNDS: VoxelBounds = { minX: 0, maxX: 39, minY: 0, maxY: 39, minZ: 0, maxZ: 48 };

const RX = 24, RY = 20; // pad / rocket centreline
const HULL_R = 4;

function buildRocketAssembly(stage: 0 | 1 | 2 | 3): Voxel[] {
  const b = vox();
  // Sparse concrete apron specks tie the full 4×4 footprint together.
  for (let x = 0; x <= 39; x++)
    for (let y = 0; y <= 39; y++)
      if (jitter(x, y, 15) < 0.16) b.put(x, y, 0, P.ASH_L);

  // Launch pad: scorched core, alloy deck, hazard-dash ring.
  for (let x = RX - 11; x <= RX + 11; x++)
    for (let y = RY - 11; y <= RY + 11; y++) {
      const d = Math.hypot(x - RX, y - RY);
      if (d > 11) continue;
      let c: number = (x + y) % 4 === 0 ? P.HULL_D : P.STONE_BASE;
      if (d < 4.5) c = P.HULL_BURNT;
      else if (d > 9.4)
        c = Math.floor((Math.atan2(y - RY, x - RX) + Math.PI) * 3.5) % 2 === 0 ? P.WARNING_ORANGE : P.HULL_D;
      b.put(x, y, 0, c);
      if (d > 9.4) b.put(x, y, 1, c); // raised rim
    }
  // Launch clamps at the diagonals.
  for (const [dx, dy] of [[5, 5], [5, -5], [-5, 5], [-5, -5]] as const) {
    b.box(RX + dx, RY + dy, 1, RX + dx, RY + dy, 4, P.IRON);
    b.put(RX + dx, RY + dy, 5, P.WARNING_ORANGE);
  }

  // Gantry tower: iron lattice, steel X-bracing, service platforms, crane.
  const GX0 = 5, GX1 = 11, GY0 = 16, GY1 = 23;
  for (const [lx, ly] of [[GX0, GY0], [GX0, GY1], [GX1, GY0], [GX1, GY1]] as const)
    b.box(lx, ly, 1, lx, ly, 43, P.IRON);
  for (const z0 of [1, 11, 21, 31]) {
    b.line(GX1, GY0, z0, GX1, GY1, z0 + 9, P.STEEL); // +x face X-brace
    b.line(GX1, GY1, z0, GX1, GY0, z0 + 9, P.STEEL);
    b.line(GX0, GY1, z0, GX1, GY1, z0 + 9, P.STEEL); // +y face
    b.line(GX1, GY1, z0, GX0, GY1, z0 + 9, P.STEEL);
  }
  for (const pz of [10, 21, 32, 43])
    b.box(GX0, GY0, pz, GX1, GY1, pz, pz === 43 ? P.HULL_M : P.STEEL);
  // Hazard skirt at the tower base.
  for (let x = GX0; x <= GX1; x++)
    b.put(x, GY1, 1, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  // Crane beam over the pad with a dangling hook (parked once the nose is on).
  b.line(GX1, RY, 44, RX - 4, RY, 44, P.IRON);
  b.put(8, RY, 45, P.NAV_LIGHT_RED);
  if (stage < 3) {
    b.line(18, RY, 43, 18, RY, 36, P.CABLE_DARK);
    b.put(18, RY, 35, P.STEEL); // hook
  }

  // Fuel sphere on legs, banded, plumbed to the pad.
  for (let z = 1; z <= 9; z++)
    ring(b, 33, 32, z, Math.sqrt(Math.max(0, 16 - (z - 5) ** 2)) + 0.4, (dx, dy) =>
      z === 5 ? P.WARNING_ORANGE : jitter(dx, dy, z) < 0.1 ? P.HULL_M : P.HULL_L
    );
  for (const [dx, dy] of [[-3, -3], [3, -3], [-3, 3], [3, 3]] as const)
    b.put(33 + dx, 32 + dy, 1, P.IRON);
  b.line(33, 28, 1, 33, 24, 1, P.COPPER);
  b.line(33, 24, 1, RX + 6, RY + 3, 1, P.COPPER); // fuel line to the clamps
  b.put(RX + 6, RY + 3, 2, P.COPPER);

  // Control bunker: hull box, cyan slit windows, comms whip.
  b.box(31, 2, 1, 37, 7, 4, P.HULL_M);
  b.box(31, 2, 5, 37, 7, 5, P.HULL_D);
  for (let y = 3; y <= 6; y++) b.put(37, y, 3, P.ECHO_CYAN);
  for (let x = 32; x <= 36; x++) b.put(x, 7, 3, P.ECHO_CYAN);
  b.line(31, 2, 6, 31, 2, 10, P.CABLE_DARK);
  b.put(31, 2, 11, P.NAV_LIGHT_GREEN);

  // Floodlight masts watching the pad.
  for (const [fx, fy] of [[4, 33], [37, 13]] as const) {
    b.box(fx, fy, 1, fx, fy, 10, P.STEEL);
    b.put(fx + (fx < 20 ? 1 : -1), fy + (fy < 20 ? 1 : -1), 10, P.GOLD);
    b.put(fx + (fx < 20 ? 1 : -1), fy + (fy < 20 ? 1 : -1), 9, P.GOLD);
  }

  // ── The rocket, assembled stage by stage ──
  if (stage >= 1) {
    // Stage 1 — Hull: engine skirt, lower tank, tail fins.
    ring(b, RX, RY, 1, 2.8, () => P.IRON); // nozzle bell
    fins(b, RX, RY, HULL_R, 2, 6, 4, P.HULL_D, P.SUIT_ACCENT);
    for (let z = 2; z <= 16; z++)
      ring(b, RX, RY, z, HULL_R, () => (z % 5 === 0 ? P.HULL_D : P.HULL_M));
    if (stage === 1) {
      ring(b, RX, RY, 17, HULL_R, (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? P.IRON : P.STEEL)); // open ribs
      b.line(12, RY, 23, 20, RY, 18, P.CABLE_DARK); // crane line still rigged
    }
  }
  if (stage >= 2) {
    // Stage 2 — Guidance: upper tank, accent band, service bridge attached.
    for (let z = 17; z <= 30; z++)
      ring(b, RX, RY, z, HULL_R, () =>
        z === 20 || z === 21 ? P.SUIT_ACCENT : z % 6 === 0 ? P.HULL_M : P.HULL_L
      );
    b.put(RX + 4, RY, 24, P.ECHO_CYAN); // avionics porthole
    b.put(RX + 4, RY, 27, P.ECHO_CYAN);
    b.box(GX1 + 1, RY, 29, RX - 4, RY, 29, P.STEEL); // gantry bridge
    b.box(GX1 + 1, RY - 1, 30, RX - 5, RY - 1, 30, P.IRON); // its railing
    if (stage === 2)
      ring(b, RX, RY, 31, 3.2, (dx, dy) => (Math.abs(dy) > Math.abs(dx) ? P.IRON : P.STEEL)); // open top
  }
  if (stage >= 3) {
    // Stage 3 — Fuel: orange nosecone, beacon, umbilical hooked up.
    for (let z = 31; z <= 40; z++)
      ring(b, RX, RY, z, HULL_R * (1 - (z - 31) / 12), (_dx, dy) =>
        Math.abs(dy) < 0.9 ? P.HULL_L : P.WARNING_ORANGE
      );
    b.put(RX, RY, 41, P.NAV_LIGHT_RED);
    b.line(GX1, RY + 1, 36, RX - 3, RY + 1, 33, P.CABLE_DARK); // umbilical
  }
  return b.done();
}

// ── The finished rocket, standalone (~48 z): hers is the way home ───────────

function buildRocket(): Voxel[] {
  const b = vox();
  const cx = 7, cy = 7, R = 4.4;

  // Engine: flared nozzle bell into a dark skirt.
  ring(b, cx, cy, 0, 4, () => P.IRON);
  ring(b, cx, cy, 1, 3.3, () => P.HULL_D);
  ring(b, cx, cy, 2, 2.8, () => P.IRON);
  for (let z = 3; z <= 6; z++) ring(b, cx, cy, z, R, () => P.HULL_D);

  // Swept tail fins with cyan accent edges.
  fins(b, cx, cy, R, 4, 8, 3.6, P.HULL_D, P.SUIT_ACCENT);

  // Main hull: pale alloy, panel seams, double accent band, porthole column.
  for (let z = 7; z <= 36; z++) {
    const seam = z % 7 === 0;
    const band = z === 16 || z === 17 || z === 29;
    ring(b, cx, cy, z, R, (dx, dy) => {
      if (band) return P.SUIT_ACCENT;
      if (seam) return P.HULL_M;
      return dx > 2.4 && Math.abs(dy) < 1.4 ? P.HULL_L : jitter(dx, dy, z) < 0.06 ? P.HULL_M : P.HULL_L;
    });
  }
  for (const pz of [20, 23, 26]) b.put(cx + 4, cy, pz, P.ECHO_CYAN); // portholes
  b.put(cx + 4, cy, 32, P.VISOR_CYAN); // flight-deck window
  b.put(cx + 4, cy, 33, P.VISOR_CYAN);
  b.put(cx, cy + 4, 22, P.GOLD); // mission sigil
  b.put(cx, cy + 4, 23, P.GOLD);
  b.put(cx, cy + 4, 24, P.GOLD);
  b.line(cx - 4, cy, 7, cx - 4, cy, 31, P.CABLE_DARK); // umbilical raceway

  // Nosecone: warning orange tapering to a beacon tip.
  for (let z = 37; z <= 46; z++)
    ring(b, cx, cy, z, Math.max(0.7, R * (1 - (z - 36) / 12)), (dx, dy) =>
      dx > 0 && Math.abs(dy) < 1 ? P.HULL_L : P.WARNING_ORANGE
    );
  b.put(cx, cy, 47, P.NAV_LIGHT_RED);
  return b.done();
}

// ── Manifest ────────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  { key: 'vx-bld-7', voxelW: 5, originY: 0.78, build: buildObsidianBore },
  { key: 'vx-bld-12', voxelW: 5, originY: 0.78, build: buildFactory },
  { key: 'vx-bld-13', voxelW: 5, originY: 0.78, build: buildPowerPlant },
  { key: 'vx-bld-14', voxelW: 5, originY: 0.8, build: buildDatacenter },
  { key: 'vx-bld-15', voxelW: 5, originY: 0.78, bounds: PAD_BOUNDS, build: () => buildRocketAssembly(0) },
  { key: 'vx-bld-15-stage1', voxelW: 5, originY: 0.78, bounds: PAD_BOUNDS, build: () => buildRocketAssembly(1) },
  { key: 'vx-bld-15-stage2', voxelW: 5, originY: 0.78, bounds: PAD_BOUNDS, build: () => buildRocketAssembly(2) },
  { key: 'vx-bld-15-stage3', voxelW: 5, originY: 0.78, bounds: PAD_BOUNDS, build: () => buildRocketAssembly(3) },
  { key: 'vx-rocket', voxelW: 5, originY: 0.88, build: buildRocket },
];
