/**
 * STARFALL high-tech buildings — machine age through space age structures:
 * Factory (12), Obsidian Bore (7), Power Plant (13), Datacenter (14), Rocket
 * Assembly (15) with its three construction-stage variants, and the finished
 * rocket. Medieval/steam era buildings + the wreck live in `buildings.ts`.
 *
 * Scale: ~8 voxels per footprint tile at voxelW 5. The four rocket-assembly
 * variants share one FIXED bounds box so the sprite never slides when the pad
 * texture is swapped between stages. Deterministic bakes — hash jitter only.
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
  for (let x = 0; x <= 23; x++)
    for (let y = 0; y <= 23; y++) {
      const j = jitter(x, y, 12);
      b.put(x, y, 0, j < 0.2 ? P.ASH_M : j < 0.6 ? P.STONE_BASE : P.STONE_D);
    }

  // Brick hall with mortar courses and pilasters.
  const X0 = 2, Y0 = 4, X1 = 21, Y1 = 18;
  for (let z = 1; z <= 8; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z % 3 === 0 ? P.ROOF_D : P.ROOF_M);
  for (const px of [6, 11, 16])
    for (let z = 1; z <= 8; z++) {
      b.put(px, Y0, z, P.ROOF_D);
      b.put(px, Y1, z, P.ROOF_D);
    }
  // Tall iron-framed windows on the +x gable.
  for (const wy of [6, 9, 12, 15])
    for (let z = 3; z <= 6; z++) {
      b.put(X1, wy, z, P.ICE_M);
      b.put(X1, wy + 1, z, z % 2 === 0 ? P.ICE_L : P.ICE_M);
    }
  for (let y = 5; y <= 17; y++) b.put(X1, y, 7, P.STONE_L); // lintel course
  // Sliding iron freight door on the +y face.
  for (let x = 6; x <= 10; x++)
    for (let z = 1; z <= 5; z++) b.put(x, Y1, z, x === 8 ? P.HULL_D : P.IRON);
  b.box(5, Y1, 6, 11, Y1, 6, P.STEEL); // door rail
  b.put(10, Y1, 3, P.WARNING_ORANGE); // freight notice plate

  // Sawtooth roof: four north-light teeth, glass faces catching the sun (+x).
  for (let t = 0; t < 4; t++) {
    const sx = X0 + t * 5;
    for (let i = 0; i <= 3; i++)
      for (let y = Y0; y <= Y1; y++)
        b.put(sx + i, y, 9 + i, y % 5 === 0 ? P.ASH_D : P.ASH_M); // slate slope
    for (let z = 9; z <= 11; z++)
      for (let y = Y0 + 1; y <= Y1 - 1; y++)
        b.put(sx + 4, y, z, y % 3 === 0 ? P.STEEL : P.ICE_L); // glazing + mullions
  }
  for (let y = Y0; y <= Y1; y++) b.put(X0 + 19, y, 9, P.ASH_D); // end parapet

  // The tall chimney, banded brick, smoking hard.
  b.box(2, 1, 1, 4, 3, 2, P.ROOF_D);
  for (let z = 3; z <= 20; z++)
    b.walls(2, 1, z, 4, 3, z, z % 4 === 0 ? P.ROOF_D : z % 4 === 2 ? P.ROOF_L : P.ROOF_M);
  b.walls(2, 1, 21, 4, 3, 21, P.IRON);
  b.put(3, 2, 22, P.SMOKE);
  b.put(4, 2, 23, P.SMOKE);
  b.put(5, 1, 24, P.SMOKE);
  b.put(7, 1, 25, P.ASH_L);

  // Interlocked iron gears leaning by the freight door — the works on display.
  for (let x = 12; x <= 18; x++)
    for (let z = 1; z <= 7; z++) {
      const d1 = Math.hypot(x - 14, z - 3.5);
      const d2 = Math.hypot(x - 17.5, z - 2.5);
      if (d1 <= 3.2 && d1 > 2.2 && (x + z) % 2 === 0) b.put(x, 20, z, P.IRON);
      else if (d1 <= 2.2 && d1 > 1.4) b.put(x, 20, z, P.STEEL);
      else if (d1 < 0.8) b.put(x, 20, z, P.IRON);
      if (d2 <= 2 && d2 > 1.1 && (x + z) % 2 === 1) b.put(x, 21, z, P.STEEL);
      else if (d2 < 0.7) b.put(x, 21, z, P.IRON);
    }
  // Crates + an oil drum by the yard edge.
  b.box(2, 20, 1, 3, 21, 2, P.WOOD_L);
  b.put(2, 20, 3, P.WOOD_D);
  for (let z = 1; z <= 3; z++) ring(b, 6, 21, z, 1.4, () => (z === 2 ? P.IRON : P.STEEL));
  b.put(6, 21, 3, P.IRON); // drum lid

  return b.done();
}

// ── 7 · Obsidian Bore (2×2): iron derrick, hazard stripes, glowing bore ─────

function buildObsidianBore(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++) {
      const j = jitter(x, y, 13);
      b.put(x, y, 0, j < 0.25 ? P.ASH_D : j < 0.65 ? P.BASALT_M : P.ASH_M);
    }

  // Hazard-striped machine skirt around the bore.
  b.box(4, 4, 1, 11, 11, 1, P.IRON);
  for (let x = 4; x <= 11; x++) {
    b.put(x, 4, 2, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
    b.put(x, 11, 2, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  }
  for (let y = 5; y <= 10; y++) {
    b.put(4, y, 2, y % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
    b.put(11, y, 2, y % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  }

  // The bore itself: obsidian collar, heat shimmering up from the cut.
  ring(b, 7.5, 7.5, 2, 2.6, () => P.OBSIDIAN_D);
  ring(b, 7.5, 7.5, 2, 1.5, () => P.EMBER);
  b.put(7, 7, 2, P.LAVA_BRIGHT);
  b.put(8, 8, 2, P.LAVA_M);

  // Heavy iron derrick with steel cross-bracing, crown winch on top.
  for (const [lx, ly] of [[4, 4], [4, 11], [11, 4], [11, 11]] as const) {
    b.line(lx, ly, 2, lx > 7 ? 8 : 7, ly > 7 ? 8 : 7, 13, P.IRON);
    // Doubled lower legs so the rig reads heavy from afar.
    b.line(lx + (lx > 7 ? -1 : 1), ly, 2, lx > 7 ? 8 : 7, ly > 7 ? 8 : 7, 7, P.IRON);
    b.line(lx, ly, 3, lx > 7 ? 9 : 6, ly > 7 ? 9 : 6, 8, P.STEEL); // brace
  }
  b.line(4, 11, 7, 11, 11, 7, P.STEEL);
  b.line(11, 4, 7, 11, 11, 7, P.STEEL);
  b.box(6, 6, 13, 9, 9, 14, P.STEEL);
  b.box(7, 7, 15, 8, 8, 15, P.IRON); // winch drum
  b.put(7, 7, 16, P.NAV_LIGHT_RED); // mast light
  // Drill string driven down the centre.
  b.box(7, 7, 3, 8, 8, 12, P.STEEL);
  b.box(7, 7, 3, 8, 8, 4, P.IRON); // bit collar

  // Core-sample rack: cut obsidian cylinders with violet sheen glints.
  b.box(13, 5, 1, 14, 10, 1, P.STEEL);
  for (const cy of [6, 8, 10] as const) {
    b.line(13, cy, 2, 14, cy, 2, P.OBSIDIAN_M);
    b.put(14, cy, 2, P.OBSIDIAN_SHEEN);
  }
  b.put(13, 4, 2, P.OBSIDIAN_L); // raw chunk waiting

  // Generator skid feeding the rig.
  b.box(1, 12, 1, 3, 14, 3, P.STEEL);
  b.put(3, 13, 3, P.NAV_LIGHT_GREEN);
  b.put(2, 12, 3, P.IRON); // vent
  b.line(3, 13, 1, 5, 11, 1, P.CABLE_DARK);
  b.line(5, 11, 1, 5, 10, 3, P.CABLE_DARK);
  // Scattered obsidian spoil.
  b.put(13, 13, 1, P.OBSIDIAN_M);
  b.put(2, 3, 1, P.OBSIDIAN_D);
  return b.done();
}

// ── 13 · Power Plant (3×3 keystone): turbine hall, crystal core, solar bank ─

function buildPowerPlant(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 23; x++)
    for (let y = 0; y <= 23; y++)
      b.put(x, y, 0, jitter(x, y, 14) < 0.3 ? P.ASH_M : P.STONE_BASE);

  // Turbine hall: steel cladding with dark wainscot bands, flat bright roof.
  const X0 = 2, Y0 = 3, X1 = 17, Y1 = 14;
  for (let z = 1; z <= 8; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z <= 2 ? P.HULL_D : z % 4 === 0 ? P.HULL_M : P.STEEL);
  b.box(X0, Y0, 9, X1, Y1, 9, P.HULL_L);
  for (const vy of [6, 11]) b.box(5, vy, 10, 7, vy, 10, P.STEEL); // roof vents

  // Glowing gallery windows on the +x face — the core room, visible at night.
  for (let y = Y0 + 2, i = 0; y <= Y1 - 2; y++, i++)
    for (let z = 4; z <= 5; z++)
      b.put(X1, y, z, i % 3 === 2 ? P.HULL_D : P.CRYSTAL_M);
  // Personnel door (+x) with warning trim.
  for (let z = 1; z <= 3; z++) b.put(X1, 12, z, P.CABLE_DARK);
  b.put(X1, 12, 4, P.WARNING_ORANGE);

  // Reactor stack rising through the roof, crystal slots blazing.
  for (let z = 10; z <= 15; z++)
    ring(b, 8, 8, z, 3.2, (dx, dy) =>
      z >= 11 && z <= 13 && (Math.abs(dx) < 1 || Math.abs(dy) < 1) ? P.CRYSTAL_M : P.HULL_M
    );
  ring(b, 8, 8, 16, 3.2, () => P.STEEL);
  ring(b, 8, 8, 16, 1.8, () => P.CRYSTAL_L);
  b.put(8, 8, 17, P.PLASMA_CORE); // the heart of the Electric Age
  b.put(11, 8, 16, P.NAV_LIGHT_RED);

  // Solar pre-heater bank: two rows of tilted blue panels on steel legs.
  for (const py of [17, 21] as const)
    for (let i = 0; i < 3; i++) {
      const px = 3 + i * 5;
      b.put(px, py + 1, 1, P.STEEL);
      b.put(px + 3, py + 1, 1, P.STEEL); // legs
      for (let x = px; x <= px + 3; x++)
        for (let y = py; y <= py + 1; y++)
          b.put(x, y, y === py ? 3 : 2, x % 2 === 0 ? P.SOLAR_BLUE : P.HULL_D);
    }

  // Transmission pylon + transformer, cables sagging out toward the base grid.
  for (const [lx, ly] of [[19, 4], [19, 7], [22, 4], [22, 7]] as const)
    b.box(lx, ly, 1, lx, ly, 10, P.IRON);
  b.line(19, 4, 5, 22, 7, 8, P.STEEL);
  b.line(19, 7, 5, 22, 4, 8, P.STEEL); // X-brace
  b.box(19, 3, 11, 22, 8, 11, P.IRON); // crossarm
  b.put(20, 3, 12, P.GOLD);
  b.put(21, 8, 12, P.GOLD); // insulators
  b.line(X1, 8, 9, 20, 5, 11, P.CABLE_DARK); // feed from the hall
  b.line(20, 3, 11, 23, 2, 8, P.CABLE_DARK); // line off to the colony
  b.box(19, 12, 1, 21, 14, 3, P.IRON); // transformer
  b.put(19, 13, 2, P.WARNING_ORANGE);
  b.put(21, 13, 3, P.NAV_LIGHT_GREEN);
  b.line(20, 12, 3, 20, 9, 6, P.CABLE_DARK);
  return b.done();
}

// ── 14 · Datacenter (3×3 keystone): sleek slab, server-light windows, dish ──

function buildDatacenter(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 23; x++)
    for (let y = 0; y <= 23; y++)
      b.put(x, y, 0, (x % 5 === 0 || y % 5 === 0) ? P.HULL_D : P.ASH_L);

  // The slab: pale hull-alloy walls on a dark plinth, crisp fascia.
  const X0 = 2, Y0 = 4, X1 = 19, Y1 = 17;
  b.walls(X0, Y0, 1, X1, Y1, 1, P.HULL_D);
  for (let z = 2; z <= 8; z++) b.walls(X0, Y0, z, X1, Y1, z, P.HULL_L);
  b.walls(X0, Y0, 9, X1, Y1, 9, P.HULL_M); // fascia

  // Server-rack window rows: lower strip cyan-lit, upper strip dark glass
  // sprinkled with green status diodes. Both visible faces.
  const cell = (i: number, z: number, strip: number): number => {
    const j = jitter(i, z, strip);
    if (strip === 1) return j < 0.22 ? P.HULL_D : P.ECHO_CYAN;
    return j < 0.16 ? P.NAV_LIGHT_GREEN : j < 0.3 ? P.ECHO_CYAN : P.HULL_BURNT;
  };
  for (let y = Y0 + 1; y <= Y1 - 1; y++)
    for (const [z0, strip] of [[3, 1], [6, 2]] as const) {
      b.put(X1, y, z0, cell(y, z0, strip));
      b.put(X1, y, z0 + 1, cell(y, z0 + 1, strip));
    }
  for (let x = X0 + 1; x <= X1 - 1; x++)
    for (const [z0, strip] of [[3, 1], [6, 2]] as const) {
      b.put(x, Y1, z0, cell(x + 40, z0, strip));
      b.put(x, Y1, z0 + 1, cell(x + 40, z0 + 1, strip));
    }

  // Recessed entrance with cyan light columns + lintel bar.
  for (let y = 10; y <= 12; y++)
    for (let z = 1; z <= 4; z++) b.put(X1, y, z, P.HULL_D);
  for (let z = 1; z <= 4; z++) {
    b.put(X1, 9, z, P.ECHO_CYAN);
    b.put(X1, 13, z, P.ECHO_CYAN);
  }
  b.box(X1, 9, 5, X1, 13, 5, P.ECHO_CYAN);
  for (let x = 20; x <= 23; x++) b.box(x, 10, 0, x, 12, 0, P.HULL_D); // walkway

  // ECHO sigil on the +y face: a cyan halo with a bright core.
  for (let x = 9; x <= 13; x++)
    for (let z = 4; z <= 8; z++) {
      const d = Math.hypot(x - 11, z - 6);
      if (d > 1.4 && d <= 2.4) b.put(x, Y1, z, P.ECHO_CYAN);
    }
  b.put(11, Y1, 6, P.VISOR_CYAN);

  // Roof deck: vents, a solar array, conduit, and the uplink dish.
  b.box(X0 + 1, Y0 + 1, 9, X1 - 1, Y1 - 1, 9, P.HULL_M);
  for (const [vx, vy] of [[5, 6], [5, 12], [9, 15]] as const) {
    b.box(vx, vy, 10, vx + 1, vy + 2, 10, P.STEEL);
    b.put(vx, vy + 1, 11, P.IRON); // fan slit
  }
  for (let x = 12; x <= 17; x++)
    for (let y = 6; y <= 13; y++)
      b.put(x, y, x % 2 === 0 ? 11 : 10, (x + y) % 4 === 0 ? P.HULL_L : P.SOLAR_BLUE);
  b.line(12, 9, 10, 6, 9, 10, P.CABLE_DARK); // conduit run
  b.box(4, 15, 10, 4, 15, 12, P.STEEL); // dish mast
  ring(b, 4, 15, 13, 1.6, () => P.HULL_L);
  b.put(4, 15, 13, P.NAV_LIGHT_RED); // feed horn
  b.put(3, 14, 13, P.HULL_L);
  return b.done();
}

// ── 15 · Rocket Assembly (4×4 keystone) + staged rocket construction ────────

/** One bounds box for the pad + all three stages so the sprite never slides. */
const PAD_BOUNDS: VoxelBounds = { minX: 0, maxX: 31, minY: 0, maxY: 31, minZ: 0, maxZ: 40 };

const RX = 19, RY = 16; // pad / rocket centreline
const HULL_R = 3.2;

function buildRocketAssembly(stage: 0 | 1 | 2 | 3): Voxel[] {
  const b = vox();
  // Sparse concrete apron specks tie the full 4×4 footprint together.
  for (let x = 0; x <= 31; x++)
    for (let y = 0; y <= 31; y++)
      if (jitter(x, y, 15) < 0.16) b.put(x, y, 0, P.ASH_L);

  // Launch pad: scorched core, alloy deck, hazard-dash ring.
  for (let x = RX - 9; x <= RX + 9; x++)
    for (let y = RY - 9; y <= RY + 9; y++) {
      const d = Math.hypot(x - RX, y - RY);
      if (d > 9) continue;
      let c: number = (x + y) % 4 === 0 ? P.HULL_D : P.STONE_BASE;
      if (d < 3.5) c = P.HULL_BURNT;
      else if (d > 7.6)
        c = Math.floor((Math.atan2(y - RY, x - RX) + Math.PI) * 3.5) % 2 === 0 ? P.WARNING_ORANGE : P.HULL_D;
      b.put(x, y, 0, c);
      if (d > 7.6) b.put(x, y, 1, c); // raised rim
    }
  // Launch clamps at the diagonals.
  for (const [dx, dy] of [[4, 4], [4, -4], [-4, 4], [-4, -4]] as const)
    b.box(RX + dx, RY + dy, 1, RX + dx, RY + dy, 3, P.IRON);

  // Gantry tower: iron lattice, steel X-bracing, service platforms, crane.
  const GX0 = 4, GX1 = 9, GY0 = 13, GY1 = 18;
  for (const [lx, ly] of [[GX0, GY0], [GX0, GY1], [GX1, GY0], [GX1, GY1]] as const)
    b.box(lx, ly, 1, lx, ly, 36, P.IRON);
  for (const z0 of [1, 10, 19, 28]) {
    b.line(GX1, GY0, z0, GX1, GY1, z0 + 8, P.STEEL); // +x face X-brace
    b.line(GX1, GY1, z0, GX1, GY0, z0 + 8, P.STEEL);
    b.line(GX0, GY1, z0, GX1, GY1, z0 + 8, P.STEEL); // +y face
    b.line(GX1, GY1, z0, GX0, GY1, z0 + 8, P.STEEL);
  }
  for (const pz of [9, 18, 27, 36])
    b.box(GX0, GY0, pz, GX1, GY1, pz, pz === 36 ? P.HULL_M : P.STEEL);
  // Hazard skirt at the tower base.
  for (let x = GX0; x <= GX1; x++)
    b.put(x, GY1, 1, x % 2 === 0 ? P.WARNING_ORANGE : P.IRON);
  // Crane beam over the pad with a dangling hook (parked once the nose is on).
  b.line(GX1, RY, 37, 15, RY, 37, P.IRON);
  b.put(7, RY, 38, P.NAV_LIGHT_RED);
  if (stage < 3) {
    b.line(14, RY, 36, 14, RY, 30, P.CABLE_DARK);
    b.put(14, RY, 29, P.STEEL); // hook
  }

  // Fuel sphere on legs, banded, plumbed to the pad.
  for (let z = 1; z <= 7; z++)
    ring(b, 27, 26, z, Math.sqrt(Math.max(0, 9 - (z - 4) ** 2)) + 0.4, (dx, dy) =>
      z === 4 ? P.WARNING_ORANGE : jitter(dx, dy, z) < 0.1 ? P.HULL_M : P.HULL_L
    );
  for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const)
    b.put(27 + dx, 26 + dy, 1, P.IRON);
  b.line(27, 23, 1, 27, 19, 1, P.COPPER);
  b.line(27, 19, 1, RX + 5, RY + 2, 1, P.COPPER); // fuel line to the clamps
  b.put(RX + 5, RY + 2, 2, P.COPPER);

  // Control bunker: hull box, cyan slit windows, comms whip.
  b.box(26, 2, 1, 30, 6, 3, P.HULL_M);
  b.box(26, 2, 4, 30, 6, 4, P.HULL_D);
  for (let y = 3; y <= 5; y++) b.put(30, y, 2, P.ECHO_CYAN);
  for (let x = 27; x <= 29; x++) b.put(x, 6, 2, P.ECHO_CYAN);
  b.line(26, 2, 5, 26, 2, 8, P.CABLE_DARK);
  b.put(26, 2, 9, P.NAV_LIGHT_GREEN);

  // Floodlight masts watching the pad.
  for (const [fx, fy] of [[3, 27], [30, 11]] as const) {
    b.box(fx, fy, 1, fx, fy, 8, P.STEEL);
    b.put(fx + (fx < 16 ? 1 : -1), fy + (fy < 16 ? 1 : -1), 8, P.GOLD);
  }

  // ── The rocket, assembled stage by stage ──
  if (stage >= 1) {
    // Stage 1 — Hull: engine skirt, lower tank, tail fins.
    ring(b, RX, RY, 1, 2.2, () => P.IRON); // nozzle bell
    fins(b, RX, RY, HULL_R, 2, 5, 3.5, P.HULL_D, P.SUIT_ACCENT);
    for (let z = 2; z <= 13; z++)
      ring(b, RX, RY, z, HULL_R, () => (z % 5 === 0 ? P.HULL_D : P.HULL_M));
    if (stage === 1) {
      ring(b, RX, RY, 14, HULL_R, (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? P.IRON : P.STEEL)); // open ribs
      b.line(10, RY, 19, 16, RY, 15, P.CABLE_DARK); // crane line still rigged
    }
  }
  if (stage >= 2) {
    // Stage 2 — Guidance: upper tank, accent band, service bridge attached.
    for (let z = 14; z <= 25; z++)
      ring(b, RX, RY, z, HULL_R, () =>
        z === 16 || z === 17 ? P.SUIT_ACCENT : z % 6 === 0 ? P.HULL_M : P.HULL_L
      );
    b.put(RX + 3, RY, 20, P.ECHO_CYAN); // avionics porthole
    b.put(RX + 3, RY, 22, P.ECHO_CYAN);
    b.box(GX1 + 1, RY, 24, RX - 3, RY, 24, P.STEEL); // gantry bridge
    b.box(GX1 + 1, RY - 1, 25, RX - 4, RY - 1, 25, P.IRON); // its railing
    if (stage === 2)
      ring(b, RX, RY, 26, 2.6, (dx, dy) => (Math.abs(dy) > Math.abs(dx) ? P.IRON : P.STEEL)); // open top
  }
  if (stage >= 3) {
    // Stage 3 — Fuel: orange nosecone, beacon, umbilical hooked up.
    for (let z = 26; z <= 33; z++)
      ring(b, RX, RY, z, HULL_R * (1 - (z - 26) / 9.5), (_dx, dy) =>
        Math.abs(dy) < 0.8 ? P.HULL_L : P.WARNING_ORANGE
      );
    b.put(RX, RY, 34, P.NAV_LIGHT_RED);
    b.line(GX1, RY + 1, 30, RX - 2, RY + 1, 27, P.CABLE_DARK); // umbilical
  }
  return b.done();
}

// ── The finished rocket, standalone (~40 z): hers is the way home ───────────

function buildRocket(): Voxel[] {
  const b = vox();
  const cx = 6, cy = 6, R = 3.8;

  // Engine: flared nozzle bell into a dark skirt.
  ring(b, cx, cy, 0, 3.4, () => P.IRON);
  ring(b, cx, cy, 1, 2.8, () => P.HULL_D);
  ring(b, cx, cy, 2, 2.4, () => P.IRON);
  for (let z = 3; z <= 5; z++) ring(b, cx, cy, z, R, () => P.HULL_D);

  // Swept tail fins with cyan accent edges.
  fins(b, cx, cy, R, 3, 7, 3.2, P.HULL_D, P.SUIT_ACCENT);

  // Main hull: pale alloy, panel seams, double accent band, porthole column.
  for (let z = 6; z <= 30; z++) {
    const seam = z % 6 === 0;
    const band = z === 13 || z === 14 || z === 24;
    ring(b, cx, cy, z, R, (dx, dy) => {
      if (band) return P.SUIT_ACCENT;
      if (seam) return P.HULL_M;
      return dx > 2 && Math.abs(dy) < 1.2 ? P.HULL_L : jitter(dx, dy, z) < 0.06 ? P.HULL_M : P.HULL_L;
    });
  }
  for (const pz of [17, 20, 23]) b.put(cx + 4, cy, pz, P.ECHO_CYAN); // portholes
  b.put(cx + 4, cy, 27, P.VISOR_CYAN); // flight-deck window
  b.put(cx, cy + 4, 19, P.GOLD); // mission sigil
  b.put(cx, cy + 4, 20, P.GOLD);
  b.line(cx - 4, cy, 6, cx - 4, cy, 26, P.CABLE_DARK); // umbilical raceway

  // Nosecone: warning orange tapering to a beacon tip.
  for (let z = 31; z <= 39; z++)
    ring(b, cx, cy, z, Math.max(0.6, R * (1 - (z - 30) / 10.5)), (dx, dy) =>
      dx > 0 && Math.abs(dy) < 0.9 ? P.HULL_L : P.WARNING_ORANGE
    );
  b.put(cx, cy, 40, P.NAV_LIGHT_RED);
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
