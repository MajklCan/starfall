/**
 * STARFALL base buildings — the Prométheus wreck plus the medieval and steam
 * era structures (BuildingDefId 0–6 sans 7, 8–11). The machine-age and beyond
 * (Factory 12, Obsidian Bore 7, Power Plant 13, Datacenter 14, Rocket Assembly
 * 15 + rocket) live in `buildings-hightech.ts`.
 *
 * Scale: ~8 voxels per footprint tile at voxelW 5 (2×2 tile → 16×16 grid,
 * 3×3 → 24×24, wreck 6×4 → 48×32). All colors from PALETTE. Bakes are fully
 * deterministic — texture jitter comes from an integer hash, never Math.random.
 *
 * Era read at a glance: raw timber + thatch (medieval) → brass boiler + smoke
 * (steam) → brick + iron (industrial) → glass + glow → sci-fi alloy.
 */

import type { Voxel } from '../voxel-render';
import { PALETTE as P } from '../palette';
import type { StaticModelEntry } from '../model-types';

// ── Shared micro-toolkit (duplicated in buildings-hightech.ts; keeps files dep-free) ──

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

/** Stepped hip roof with a 1-voxel eave trim ring; tones cycle per tier. */
function hipRoof(
  b: Builder,
  x0: number, y0: number, x1: number, y1: number,
  z: number, tones: readonly number[], trim: number
): void {
  b.box(x0 - 1, y0 - 1, z, x1 + 1, y1 + 1, z, trim);
  const maxIn = Math.floor(Math.min(x1 - x0, y1 - y0) / 2);
  for (let i = 0; i <= maxIn; i++) {
    const c = tones[i % tones.length]!;
    for (let x = x0 + i; x <= x1 - i; x++)
      for (let y = y0 + i; y <= y1 - i; y++) b.put(x, y, z + 1 + i, c);
  }
}

/** Horizontal cylinder along x (boilers, logs). Shell + solid end caps. */
function cylX(
  b: Builder,
  x0: number, x1: number, cy: number, cz: number, r: number,
  color: (x: number, dy: number, dz: number) => number
): void {
  for (let x = x0; x <= x1; x++)
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.ceil(cz + r); z++) {
        const d = Math.hypot(y - cy, z - cz);
        if (d <= r && (d > r - 1.1 || x === x0 || x === x1))
          b.put(x, y, z, color(x, y - cy, z - cz));
      }
}

/** Round tub/vat: stave ring z0..z1 with a liquid surface disc on top. */
function tub(
  b: Builder,
  cx: number, cy: number, z0: number, z1: number, r: number,
  stave: number, band: number, liquid: number
): void {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > r) continue;
      if (d > r - 1.1) {
        for (let z = z0; z <= z1; z++)
          b.put(x, y, z, z === Math.floor((z0 + z1) / 2) ? band : stave);
      } else {
        b.put(x, y, z1, liquid);
      }
    }
}

// ── 0 · Prométheus Wreck (6×4) — the visual anchor of the whole base ────────

function buildShipWreck(): Voxel[] {
  const b = vox();
  const CY = 15;
  const R = 9.5;
  /** Hull centreline height: nose dug in at x=10, tail lifted at x=45. */
  const zc = (x: number): number => ((x - 10) / 35) * 5;

  // Impact furrow gouged ahead of the torn nose (she came in travelling -x).
  for (let x = 0; x <= 13; x++) {
    const half = 2 + x * 0.35;
    for (let y = Math.round(CY - half); y <= Math.round(CY + half); y++) {
      const j = jitter(x, y, 7);
      if (j < 0.82) b.put(x, y, 0, j < 0.3 ? P.ASH_D : j < 0.6 ? P.ASH_M : P.DIRT_D);
    }
  }

  // Debris spill: plates, slag and scorched earth thrown around the hull.
  for (let i = 0; i < 46; i++) {
    const a = jitter(i, 1, 11) * Math.PI * 2;
    const d = 11 + jitter(i, 2, 11) * 9;
    const x = Math.round(20 + Math.cos(a) * d * 1.4);
    const y = Math.round(CY + Math.sin(a) * d * 0.8);
    if (x < 0 || x > 47 || y < 0 || y > 31) continue;
    const c = [P.HULL_M, P.HULL_D, P.HULL_BURNT, P.STEEL, P.ASH_M][i % 5]!;
    b.put(x, y, 0, c);
    if (jitter(i, 3, 11) < 0.4) b.put(x + 1, y, 0, P.HULL_BURNT);
    if (jitter(i, 4, 11) < 0.22) b.put(x, y, 1, c);
  }

  // Interior deck glimpsed through the tear, with ECHO's console still alive.
  for (let x = 10; x <= 19; x++)
    for (let y = CY - 7; y <= CY + 7; y++)
      b.put(x, y, 1, (x + y) % 2 === 0 ? P.HULL_BURNT : P.CABLE_DARK);
  b.put(14, CY + 2, 2, P.HULL_D);
  b.put(14, CY + 2, 3, P.ECHO_CYAN); // the console
  b.put(14, CY + 2, 4, P.VISOR_CYAN); // its hovering readout

  // Main hull tube — half buried, tilted tail-up, plating torn open forward.
  for (let x = 10; x <= 45; x++) {
    const cz = zc(x);
    const tear = x < 18 ? (18 - x) / 8 : 0; // plating loss ramps toward the nose
    const rib = x === 11 || x === 14 || x === 17;
    for (let y = CY - 10; y <= CY + 10; y++)
      for (let z = 0; z <= Math.ceil(cz + R); z++) {
        const d = Math.hypot(y - CY, z - cz);
        if (d > R || d < R - 1.1) continue;
        if (tear > 0 && !rib && jitter(x * 3 + y, z * 5, 23) < tear * 1.15) continue;
        let c: number = x % 7 === 0 ? P.HULL_D : P.HULL_M;
        if (rib) c = P.IRON; // exposed frame ribs survive the tear
        else if (z > cz + R * 0.35 && jitter(y, Math.floor(x / 9), 31) < 0.34)
          c = P.HULL_BURNT; // re-entry scorch raking the spine
        else if (z <= 1 && jitter(x, y, 37) < 0.5) c = P.DIRT_M; // earth splash
        b.put(x, y, z, c);
      }
  }

  // Porthole row on the sunward flank — a few still lit by ECHO's power.
  for (let x = 21; x <= 41; x += 3) {
    const lit = jitter(x, 0, 41) < 0.45;
    b.put(x, CY + 8, Math.round(zc(x)) + 5, lit ? P.ECHO_CYAN : P.IRON);
  }

  // Airlock cut into the flank with a salvaged-plank ramp — Kael's front door.
  for (let x = 32; x <= 34; x++)
    for (let z = 1; z <= 4; z++) b.put(x, CY + 9, z, x === 33 ? P.IRON : P.HULL_D);
  b.put(32, CY + 9, 5, P.WARNING_ORANGE);
  b.put(34, CY + 9, 5, P.WARNING_ORANGE);
  b.put(33, CY + 9, 5, P.NAV_LIGHT_GREEN); // airlock status blinker
  for (const dx of [-1, 0, 1])
    b.line(33 + dx, CY + 10, 3, 33 + dx, CY + 13, 0, dx === 0 ? P.WOOD_M : P.WOOD_L);
  b.box(36, CY + 12, 0, 37, CY + 13, 1, P.WOOD_L); // supply crates by the ramp
  b.put(36, CY + 12, 2, P.HULL_L); // salvage plate leaning on top

  // Sheared-off wing stub on the near flank, tip dug into the dirt.
  for (let i = 0; i <= 4; i++) {
    const y = CY + 9 + i;
    const z = Math.max(0, 3 - i);
    for (let x = 25 - i; x <= 29; x++)
      if (jitter(x, i, 53) < 0.85)
        b.put(x, y, z, i === 0 ? P.HULL_D : jitter(x, i, 59) < 0.3 ? P.HULL_BURNT : P.HULL_M);
  }

  // Stern cap and the cold main thruster, one ember of plasma left in it.
  for (let y = CY - 10; y <= CY + 10; y++)
    for (let z = 0; z <= Math.ceil(zc(45) + R); z++)
      if (Math.hypot(y - CY, z - zc(45)) <= R) b.put(45, y, z, P.HULL_D);
  for (let x = 46; x <= 47; x++) {
    const r = x === 46 ? 4.5 : 3.6;
    for (let y = CY - 5; y <= CY + 5; y++)
      for (let z = 0; z <= Math.ceil(zc(45) + 5); z++) {
        const d = Math.hypot(y - CY, z - zc(45));
        if (d <= r && d > r - 1.2) b.put(x, y, z, P.IRON);
      }
  }
  b.put(47, CY, Math.round(zc(45)), P.ECHO_CYAN); // residual plasma flicker

  // Dorsal fin swept back over the stern; port nav light still blinking.
  for (let x = 36; x <= 44; x++) {
    const top = zc(x) + R;
    const h = ((x - 36) / 8) * 6;
    for (let z = Math.round(top - 1); z <= Math.round(top + h); z++)
      b.put(x, CY, z, x >= 43 ? P.HULL_D : P.HULL_M);
  }
  b.put(44, CY, Math.round(zc(44) + R + 6), P.NAV_LIGHT_RED);

  // Bent comms mast with its green blinker, kinked by the crash.
  const mastTop = Math.round(zc(24) + R) - 1;
  b.line(24, CY - 2, mastTop, 24, CY - 2, mastTop + 4, P.CABLE_DARK);
  b.put(25, CY - 2, mastTop + 5, P.CABLE_DARK);
  b.put(26, CY - 2, mastTop + 5, P.NAV_LIGHT_GREEN);

  return b.done();
}

// ── 1 · Lumber Mill (2×2): timber shed, steel sawblade mid-cut, log pile ────

function buildLumberMill(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 1) < 0.25 ? P.DIRT_D : P.DIRT_M);

  // Open-front timber shed; the saw run sticks out toward +x.
  const X0 = 1, Y0 = 2, X1 = 9, Y1 = 12;
  for (const [px, py] of [[X0, Y0], [X0, Y1], [X1, Y0], [X1, Y1]] as const)
    b.box(px, py, 1, px, py, 6, P.WOOD_D);
  for (let x = X0; x <= X1; x++)
    for (let z = 1; z <= 3; z++) b.put(x, Y0, z, z === 2 ? P.WOOD_L : P.WOOD_M);
  for (let y = Y0; y <= Y1; y++)
    for (let z = 1; z <= 3; z++) b.put(X0, y, z, z === 2 ? P.WOOD_L : P.WOOD_M);
  hipRoof(b, X0, Y0, X1, Y1, 7, [P.THATCH_L, P.THATCH_M, P.THATCH_L, P.THATCH_D], P.WOOD_D);

  // Feed table + log being ripped by the blade.
  b.box(3, 6, 3, 14, 8, 3, P.WOOD_L);
  b.box(4, 6, 1, 4, 8, 2, P.WOOD_D);
  b.box(13, 6, 1, 13, 8, 2, P.WOOD_D);
  cylX(b, 6, 15, 7, 5, 1.4, (x) => (x === 15 ? P.WOOD_L : P.TREE_TRUNK_L));

  // Vertical steel sawblade, teeth alternating, drawn after the log so it cuts.
  for (let y = 4; y <= 10; y++)
    for (let z = 2; z <= 8; z++) {
      const d = Math.hypot(y - 7, z - 5);
      if (d > 3.2) continue;
      b.put(10, y, z, d > 2.3 ? ((y + z) % 2 === 0 ? P.STEEL : P.IRON) : d < 0.8 ? P.IRON : P.STEEL);
    }
  b.put(10, 7, 1, P.IRON); // blade mount into the table bed
  b.put(11, 7, 1, P.THATCH_L); // sawdust spray
  b.put(12, 6, 1, P.THATCH_L);
  b.put(11, 8, 1, P.THATCH_M);

  // Log pile out front: two on the ground, one nested on top.
  cylX(b, 2, 9, 14, 1.2, 1.2, () => P.TREE_TRUNK_L);
  cylX(b, 3, 8, 12, 1.2, 1.1, () => P.TREE_TRUNK_D);
  cylX(b, 3, 8, 13, 3, 1.1, (x) => (x === 3 || x === 8 ? P.WOOD_L : P.TREE_TRUNK_L));
  // Fresh-cut plank stack by the saw exit.
  b.box(13, 11, 1, 15, 13, 1, P.WOOD_L);
  b.box(13, 11, 2, 15, 12, 2, P.WOOD_M);
  return b.done();
}

// ── 2 · Stone Quarry (2×2): sunken pit, timber crane, cut block stacks ──────

function buildStoneQuarry(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++) {
      const j = jitter(x, y, 2);
      b.put(x, y, 0, j < 0.2 ? P.DIRT_M : j < 0.55 ? P.STONE_BASE : P.STONE_D);
    }

  // Pit: dark floor disc + raised broken rim, with a ramp gap toward +x.
  for (let x = 2; x <= 14; x++)
    for (let y = 2; y <= 14; y++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d < 5) b.put(x, y, 0, (x + y) % 3 === 0 ? P.IRON : P.STONE_BASE);
      else if (d < 6.6 && !(x > 9 && Math.abs(y - 7.5) < 1.8)) {
        const j = jitter(x, y, 21);
        b.put(x, y, 1, j < 0.4 ? P.STONE_M : j < 0.7 ? P.STONE_D : P.STONE_L);
        if (j < 0.35) b.put(x, y, 2, P.STONE_M);
        if (j < 0.12) b.put(x, y, 3, P.STONE_L); // jagged rim teeth
      }
    }
  // Working ledge + raw ore inside the pit.
  b.box(5, 5, 1, 7, 6, 1, P.STONE_M);
  b.put(6, 9, 1, P.STONE_ORE_L);
  b.put(7, 10, 1, P.STONE_ORE_M);
  b.put(6, 10, 2, P.STONE_ORE_L);
  b.put(9, 6, 1, P.STONE_ORE_D);

  // Timber crane on the rim: doubled post, jib over the pit, rope + slung block.
  b.box(3, 7, 1, 3, 8, 9, P.WOOD_D);
  b.box(3, 7, 1, 3, 8, 1, P.STONE_D); // footing stones
  b.put(2, 7, 1, P.STONE_D);
  b.line(3, 8, 10, 10, 8, 10, P.WOOD_M); // jib
  b.line(3, 8, 6, 8, 8, 10, P.WOOD_M); // brace
  b.box(2, 7, 9, 2, 8, 10, P.STONE_D); // counterweight
  b.line(9, 8, 10, 9, 8, 5, P.LEATHER_D); // rope
  b.put(9, 8, 4, P.STONE_L);
  b.put(9, 8, 3, P.STONE_M); // hoisted block

  // Dressed block stacks on the corner pallet.
  b.box(12, 11, 1, 14, 14, 1, P.WOOD_M);
  b.box(12, 11, 2, 14, 13, 2, P.STONE_L);
  b.box(12, 12, 3, 13, 13, 3, P.STONE_M);
  b.put(13, 12, 4, P.STONE_L);
  // Hand tools against the rim.
  b.line(12, 3, 1, 12, 3, 3, P.WOOD_M);
  b.put(12, 3, 4, P.STEEL); // pick
  return b.done();
}

// ── 3 · Salvage Yard (2×2): scrap mound, lean-to, copper melt cauldron ──────

function buildSalvageYard(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++) {
      const j = jitter(x, y, 3);
      b.put(x, y, 0, j < 0.18 ? P.ASH_M : j < 0.5 ? P.DIRT_M : P.DIRT_D);
    }

  // Scrap mound: hull plates, steel, copper and char heaped to a peak.
  const SCRAP = [P.HULL_M, P.HULL_D, P.HULL_BURNT, P.STEEL, P.COPPER, P.WOOD_D] as const;
  for (let x = 1; x <= 11; x++)
    for (let y = 2; y <= 12; y++) {
      const d = Math.hypot(x - 6, y - 7);
      if (d > 5.4) continue;
      const h = Math.round((5.4 - d) * 1.05 + jitter(x, y, 33) * 1.6);
      for (let z = 1; z <= h; z++)
        b.put(x, y, z, SCRAP[Math.floor(jitter(x, y, z) * SCRAP.length) % SCRAP.length]!);
    }
  // Bigger plates jutting out of the heap at angles.
  b.line(4, 5, 4, 2, 3, 7, P.HULL_L);
  b.line(5, 5, 4, 3, 3, 7, P.HULL_M);
  b.line(8, 9, 4, 10, 11, 6, P.HULL_BURNT);
  // Junk beacon planted on the summit.
  b.line(6, 7, 6, 6, 7, 9, P.CABLE_DARK);
  b.put(6, 7, 10, P.NAV_LIGHT_RED);

  // Wood lean-to sheltering the sorting bench.
  b.box(14, 2, 1, 14, 7, 4, P.WOOD_D);
  b.put(14, 2, 4, P.WOOD_D);
  for (let i = 0; i <= 3; i++)
    for (let y = 1; y <= 8; y++) b.put(11 + i, y, 6 - i, y % 3 === 0 ? P.WOOD_L : P.WOOD_M);
  b.box(12, 3, 1, 13, 6, 2, P.WOOD_L); // bench
  b.put(12, 4, 3, P.COPPER);
  b.put(13, 5, 3, P.STEEL); // sorted finds
  b.put(12, 6, 3, P.ECHO_CYAN); // a still-working component

  // Melt cauldron on a stone fire ring, gold slick of molten alloy on top.
  for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2]] as const)
    b.put(12 + dx, 11 + dy, 1, P.STONE_D);
  b.put(12, 11, 1, P.EMBER);
  tub(b, 12, 11, 2, 4, 1.9, P.COPPER, P.IRON, P.GOLD);
  b.put(13, 12, 5, P.SMOKE);
  return b.done();
}

// ── 4 · Iron Mine (2×2): timbered shaft into a rock mound, loaded ore cart ──

function buildIronMine(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 4) < 0.4 ? P.DIRT_M : P.STONE_BASE);

  // Rock mound rising at the back, streaked with ore. A cut is cleared in
  // front of the adit so the entrance stays readable.
  for (let x = 0; x <= 12; x++)
    for (let y = 1; y <= 15; y++) {
      if (x >= 8 && y >= 6 && y <= 10) continue; // approach cut
      const d = Math.hypot((x - 4) * 1.15, y - 8);
      if (d > 7) continue;
      const h = Math.max(1, Math.round((7 - d) * 1.25 + jitter(x, y, 44) * 1.4));
      for (let z = 1; z <= h; z++) {
        const j = jitter(x, y, z + 50);
        b.put(x, y, z, j < 0.12 ? P.IRON_ORE_L : j < 0.2 ? P.IRON_ORE_D : j < 0.6 ? P.STONE_M : P.STONE_D);
      }
    }

  // Shaft mouth carved into the +x face, framed in heavy timber.
  b.box(6, 6, 1, 9, 10, 3, P.IRON); // pitch-black adit
  for (const y of [5, 11]) b.box(9, y, 1, 9, y, 4, P.WOOD_M);
  b.box(9, 5, 4, 9, 11, 4, P.WOOD_M); // lintel
  b.box(8, 6, 4, 8, 10, 4, P.WOOD_D); // inner header
  b.put(9, 8, 4, P.GOLD_ORE); // lantern glowing over the entry

  // Rails out of the mouth, sleepers underneath.
  for (let x = 9; x <= 15; x += 2) b.box(x, 6, 1, x, 10, 1, P.WOOD_D);
  for (let x = 9; x <= 15; x++) {
    b.put(x, 7, 1, P.IRON);
    b.put(x, 9, 1, P.IRON);
  }
  // Ore cart heaped with iron, parked mid-track.
  b.box(11, 6, 2, 13, 10, 3, P.WOOD_D);
  for (let x = 11; x <= 13; x++)
    for (let y = 7; y <= 9; y++)
      b.put(x, y, 4, jitter(x, y, 61) < 0.55 ? P.IRON_ORE_L : P.IRON_ORE_D);
  b.put(11, 6, 1, P.IRON);
  b.put(13, 6, 1, P.IRON);
  b.put(11, 10, 1, P.IRON);
  b.put(13, 10, 1, P.IRON); // wheels

  // Pick leaning by the mouth + stray ore lumps.
  b.line(10, 12, 1, 10, 12, 3, P.WOOD_M);
  b.put(10, 12, 4, P.STEEL);
  b.put(13, 12, 1, P.IRON_ORE_L);
  b.put(14, 4, 1, P.IRON_ORE_D);
  return b.done();
}

// ── 5 · Crystal Extractor (2×2): brass rig drilling a living crystal bloom ──

function buildCrystalExtractor(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 5) < 0.3 ? P.GRASS_D : P.DIRT_M);

  // The crystal bloom: tilted spires, dark roots to bright tips.
  const spires: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [8, 8, 8, 0.2, 0], [6, 9, 5, -0.4, 0.3], [10, 7, 6, 0.5, -0.2], [7, 6, 4, -0.2, -0.4], [10, 10, 4, 0.3, 0.4],
  ];
  for (const [sx, sy, h, lx, ly] of spires)
    for (let z = 0; z <= h; z++) {
      const c = z > h - 2 ? P.CRYSTAL_L : z > h / 2 ? P.CRYSTAL_M : P.CRYSTAL_D;
      const px = sx + lx * z, py = sy + ly * z;
      b.put(px, py, z, c);
      if (z < h - 2) {
        b.put(px + 1, py, z, c);
        b.put(px, py + 1, z, P.CRYSTAL_D);
      }
    }
  b.put(8 + 0.2 * 8, 8, 9, P.PLASMA_GLOW); // gleam on the tallest tip

  // Brass derrick: four legs to a working platform, steel drill driven down.
  for (const [lx, ly] of [[2, 2], [2, 14], [14, 2], [14, 14]] as const) {
    b.line(lx, ly, 1, lx > 8 ? 9 : 6, ly > 8 ? 9 : 6, 11, P.BRASS);
    b.put(lx, ly, 1, P.IRON); // anchor feet
  }
  b.line(2, 2, 5, 14, 2, 5, P.STEEL);
  b.line(2, 14, 5, 14, 14, 5, P.STEEL); // cross-braces
  b.box(6, 6, 11, 10, 10, 11, P.BRASS);
  b.box(6, 6, 12, 10, 10, 12, P.STEEL); // deck
  b.walls(6, 6, 13, 10, 10, 13, P.BRASS); // railing
  b.box(8, 8, 8, 8, 8, 11, P.STEEL); // drill column
  b.put(8, 8, 7, P.IRON); // bit, buried in the bloom

  // Steam hissing off the bore, drifting downwind.
  b.put(8, 8, 14, P.SNOW_L);
  b.put(9, 8, 15, P.SNOW_L);
  b.put(10, 7, 16, P.SNOW_M);

  // Condensate hose down to the collection tank.
  b.line(10, 9, 11, 13, 11, 6, P.COPPER);
  b.line(13, 11, 6, 13, 12, 3, P.COPPER);
  b.box(12, 11, 1, 14, 13, 3, P.BRASS);
  b.box(12, 11, 4, 14, 13, 4, P.STEEL);
  b.put(14, 12, 2, P.CRYSTAL_L); // sight-glass showing the haul
  return b.done();
}

// ── 6 · Sulfur Still (2×2): copper boiler condensing into open yellow vats ──

function buildSulfurStill(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++) {
      const j = jitter(x, y, 6);
      b.put(x, y, 0, j < 0.14 ? P.SULFUR_D : j < 0.5 ? P.STONE_BASE : P.DIRT_D);
    }

  // Boiler on stone saddles, riveted bands, firebox door on the +x cap.
  b.box(4, 3, 1, 5, 7, 2, P.STONE_BASE);
  b.box(9, 3, 1, 10, 7, 2, P.STONE_BASE);
  cylX(b, 3, 11, 5, 5, 2.7, (x) => (x % 4 === 0 ? P.IRON : P.COPPER));
  b.put(11, 5, 5, P.IRON);
  b.put(11, 5, 4, P.EMBER); // firebox glowing
  b.put(7, 5, 8, P.BRASS); // steam dome
  b.put(7, 5, 9, P.STEEL); // safety valve
  // Ember bed under the barrel.
  for (let x = 6; x <= 8; x++) b.put(x, 5, 1, jitter(x, 5, 66) < 0.5 ? P.EMBER : P.IRON);

  // Stack + sulfurous smoke.
  b.box(4, 5, 8, 4, 5, 11, P.COPPER);
  b.put(4, 5, 12, P.SMOKE);
  b.put(5, 4, 13, P.SMOKE);

  // Condenser runs: elbow pipes from the boiler down into each vat.
  b.line(11, 5, 6, 12, 8, 6, P.COPPER);
  b.line(12, 8, 6, 12, 9, 4, P.COPPER);
  b.line(6, 5, 7, 6, 10, 7, P.COPPER);
  b.line(6, 10, 7, 6, 11, 4, P.COPPER);

  // Open vats of settling sulfur, stained and dripping.
  tub(b, 12, 10, 1, 3, 2.1, P.WOOD_D, P.IRON, P.SULFUR_L);
  tub(b, 6, 12, 1, 3, 2.1, P.WOOD_D, P.IRON, P.SULFUR_L);
  b.put(14, 11, 1, P.SULFUR_M);
  b.put(10, 12, 1, P.SULFUR_M);
  b.put(4, 13, 1, P.SULFUR_D);
  b.put(12, 12, 4, P.SULFUR_L); // crust boiling over the rim
  return b.done();
}

// ── 8 · Blacksmith (2×2): stone forge, ember glow, anvil and weapon rack ────

function buildBlacksmith(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 8) < 0.45 ? P.STONE_BASE : P.DIRT_D);

  // Stone workshop with banded courses.
  const X0 = 1, Y0 = 1, X1 = 10, Y1 = 12;
  for (let z = 1; z <= 6; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z % 3 === 0 ? P.STONE_D : z % 3 === 1 ? P.STONE_M : P.STONE_L);
  // Forge arch on the +x face — fire visible from across the yard.
  for (let y = 5; y <= 8; y++)
    for (let z = 1; z <= 3; z++) b.put(X1, y, z, P.LAVA_M);
  b.put(X1, 6, 2, P.LAVA_BRIGHT);
  b.put(X1, 7, 2, P.LAVA_BRIGHT);
  b.put(X1, 6, 1, P.EMBER);
  for (const y of [4, 9]) for (let z = 1; z <= 4; z++) b.put(X1, y, z, P.STONE_D);
  for (let y = 4; y <= 9; y++) b.put(X1, y, 4, P.STONE_D); // arch header
  // Window slit on the +y face.
  b.put(5, Y1, 4, P.IRON);
  b.put(6, Y1, 4, P.IRON);

  hipRoof(b, X0, Y0, X1, Y1, 7, [P.WOOD_L, P.WOOD_M, P.WOOD_D], P.WOOD_D);

  // Chimney breathing smoke over the forge end.
  b.box(2, 3, 7, 3, 4, 12, P.STONE_D);
  b.put(2, 3, 10, P.STONE_M);
  b.put(3, 4, 9, P.STONE_M);
  b.put(2, 4, 12, P.EMBER); // throat glow
  b.put(3, 3, 13, P.SMOKE);
  b.put(4, 2, 14, P.SMOKE);

  // Anvil on a stump, mid-job: a blade left cooling across the horn.
  b.box(13, 5, 1, 13, 5, 2, P.WOOD_D);
  b.box(12, 5, 3, 14, 5, 3, P.IRON);
  b.put(15, 5, 3, P.IRON); // horn
  b.line(13, 4, 4, 15, 3, 4, P.SWORD_BLADE);
  // Quench barrel.
  tub(b, 13, 9, 1, 3, 1.6, P.WOOD_D, P.IRON, P.WATER_M);

  // Weapon rack against the +y wall: sword, spear, round shield.
  b.box(3, 14, 1, 3, 14, 4, P.WOOD_D);
  b.box(8, 14, 1, 8, 14, 4, P.WOOD_D);
  b.box(3, 14, 4, 8, 14, 4, P.WOOD_M);
  b.line(4, 14, 1, 4, 14, 3, P.SWORD_BLADE);
  b.put(4, 14, 4, P.SWORD_HILT);
  b.line(6, 14, 1, 6, 14, 4, P.ARROW_SHAFT);
  b.put(6, 14, 5, P.STEEL); // spear
  b.put(7, 14, 2, P.SHIELD_WOOD);
  b.put(7, 14, 3, P.SHIELD_WOOD);
  b.put(7, 14, 1, P.IRON); // shield boss edge
  return b.done();
}

// ── 9 · Market (2×2): striped canopy stall, crates, gold scales ─────────────

function buildMarket(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 9) < 0.35 ? P.GRASS_M : P.DIRT_L);

  // Corner poles + L-shaped counter facing the two visible sides.
  for (const [px, py] of [[2, 2], [2, 13], [13, 2], [13, 13]] as const)
    b.box(px, py, 1, px, py, 6, P.WOOD_D);
  b.box(2, 12, 1, 13, 13, 2, P.WOOD_M);
  b.box(12, 2, 1, 13, 11, 2, P.WOOD_M);
  for (let x = 2; x <= 13; x++) b.put(x, 13, 2, P.WOOD_L); // worn countertop
  for (let y = 2; y <= 11; y++) b.put(13, y, 2, P.WOOD_L);

  // Striped canopy with sagging scalloped edges and a peaked centre.
  for (let x = 1; x <= 14; x++)
    for (let y = 1; y <= 14; y++) {
      const stripe = x % 4 < 2 ? P.TUNIC_RED : P.THATCH_L;
      const onEdge = x === 1 || x === 14 || y === 1 || y === 14;
      if (onEdge && (x + y) % 2 === 0) b.put(x, y, 6, stripe); // scallop dip
      else b.put(x, y, 7, stripe);
    }
  for (let x = 6; x <= 9; x++)
    for (let y = 6; y <= 9; y++) b.put(x, y, 8, x % 4 < 2 ? P.TUNIC_RED : P.THATCH_L);
  b.box(7, 7, 1, 7, 7, 8, P.WOOD_D); // centre mast
  b.put(7, 7, 9, P.GOLD); // finial

  // Wares: crates, a berry basket, bolts of cloth, a coin chest.
  b.box(4, 12, 3, 5, 13, 4, P.WOOD_L);
  b.put(4, 12, 5, P.WOOD_D);
  tub(b, 9, 12.5, 3, 3, 1.4, P.WRAP_LINEN_D, P.WRAP_LINEN_D, P.BERRY);
  b.box(13, 4, 3, 13, 6, 3, P.TUNIC_RED);
  b.box(13, 5, 4, 13, 6, 4, P.TUNIC_GREEN); // cloth bolts
  b.box(13, 8, 3, 13, 9, 3, P.WOOD_D);
  b.put(13, 8, 4, P.GOLD_ORE);
  b.put(13, 9, 4, P.GOLD_ORE); // coin chest, lid open

  // The famous scales: post, beam, two golden pans.
  b.box(11, 12, 3, 11, 12, 5, P.IRON);
  b.line(11, 11, 5, 11, 13, 5, P.IRON);
  b.put(11, 11, 4, P.GOLD);
  b.put(11, 13, 4, P.GOLD);

  // Sacks dumped outside the counter.
  b.put(5, 14, 1, P.WRAP_LINEN);
  b.put(6, 14, 1, P.WRAP_LINEN_D);
  b.put(14, 7, 1, P.WRAP_LINEN);
  return b.done();
}

// ── 10 · Apothecary (2×2): timbered cottage, herb boxes, hanging vial sign ──

function buildApothecary(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 15; x++)
    for (let y = 0; y <= 15; y++)
      b.put(x, y, 0, jitter(x, y, 10) < 0.5 ? P.GRASS_M : P.GRASS_D);
  for (let x = 11; x <= 15; x++) b.put(x, 7, 0, P.DIRT_L); // path to the door

  // Plaster walls with a dark timber frame.
  const X0 = 1, Y0 = 2, X1 = 11, Y1 = 12;
  b.walls(X0, Y0, 1, X1, Y1, 6, P.WRAP_LINEN);
  for (const [px, py] of [[X0, Y0], [X0, Y1], [X1, Y0], [X1, Y1]] as const)
    b.box(px, py, 1, px, py, 6, P.WOOD_D);
  for (let x = X0; x <= X1; x++) b.put(x, Y1, 4, P.WOOD_D); // wall plate beams
  for (let y = Y0; y <= Y1; y++) b.put(X1, y, 4, P.WOOD_D);
  b.line(X1, 3, 1, X1, 5, 4, P.WOOD_D); // diagonal braces, +x face
  b.line(X1, 11, 1, X1, 9, 4, P.WOOD_D);
  b.line(3, Y1, 1, 5, Y1, 4, P.WOOD_D); // and on the +y face
  b.line(9, Y1, 1, 7, Y1, 4, P.WOOD_D);

  // Door (+x) with a gold latch; herb windows (+y) with berry boxes.
  for (let y = 6; y <= 8; y++)
    for (let z = 1; z <= 4; z++) b.put(X1, y, z, P.WOOD_DOOR);
  b.put(X1, 8, 2, P.GOLD);
  for (const wx of [3, 8]) {
    b.put(wx, Y1, 3, P.ICE_L);
    b.put(wx + 1, Y1, 3, P.ICE_L);
    b.put(wx, Y1, 2, P.WOOD_D);
    b.put(wx + 1, Y1, 2, P.WOOD_D); // box
    b.put(wx, Y1 + 1, 2, P.BERRY);
    b.put(wx + 1, Y1 + 1, 2, P.GRASS_L); // herbs spilling out
  }

  hipRoof(b, X0, Y0, X1, Y1, 7, [P.THATCH_M, P.THATCH_L, P.THATCH_M, P.THATCH_D], P.WOOD_M);
  // Chimney + gentle smoke.
  b.box(3, 4, 8, 4, 5, 12, P.STONE_D);
  b.put(3, 4, 11, P.STONE_M);
  b.put(4, 4, 13, P.SMOKE);

  // Hanging sign over the door: a glowing remedy vial on an iron chain.
  b.line(X1, 9, 5, 13, 9, 5, P.WOOD_D);
  b.put(13, 9, 4, P.IRON);
  b.put(13, 9, 3, P.CRYSTAL_L);
  b.put(13, 9, 2, P.CRYSTAL_M); // the vial

  // Herb garden rows out front.
  for (let y = 3; y <= 10; y++) {
    b.put(13, y, 0, P.DIRT_M);
    b.put(14, y, 0, P.DIRT_M);
    if (y % 2 === 1) {
      b.put(13, y, 1, P.GRASS_L);
      b.put(14, y, 1, y % 4 === 1 ? P.BERRY : P.GRASS_D);
    }
  }
  return b.done();
}

// ── 11 · Steam Engine (3×3 keystone): brass boiler, flywheel, smokestack ────

function buildSteamEngine(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 23; x++)
    for (let y = 0; y <= 23; y++)
      b.put(x, y, 0, jitter(x, y, 11) < 0.3 ? P.STONE_D : P.STONE_BASE);

  // The great brass boiler on stone saddles — the heart of the new age.
  b.box(6, 6, 1, 8, 12, 2, P.STONE_BASE);
  b.box(14, 6, 1, 16, 12, 2, P.STONE_BASE);
  cylX(b, 4, 18, 9, 6, 4, (x) => (x % 5 === 0 ? P.IRON : P.BRASS));
  b.put(18, 9, 6, P.COPPER); // front cap boss
  b.put(18, 9, 7, P.GOLD); // pressure gauge
  b.box(18, 9, 3, 18, 9, 4, P.IRON);
  b.put(18, 9, 3, P.EMBER); // firebox door, lit
  // Steam dome + safety valve wisp.
  b.box(10, 9, 10, 12, 9, 11, P.BRASS);
  b.put(11, 9, 12, P.STEEL);
  b.put(11, 9, 13, P.SNOW_L);
  // Coal heap by the firebox.
  for (let i = 0; i < 8; i++)
    b.put(19 + (i % 3), 6 + Math.floor(i / 3), 1, jitter(i, 0, 71) < 0.7 ? P.IRON : P.HULL_BURNT);

  // Flywheel: steel rim, iron spokes, hub — standing in a cut stone slot.
  for (let x = 2; x <= 14; x++)
    for (let z = 1; z <= 12; z++) {
      const d = Math.hypot(x - 8, z - 6.5);
      if (d > 5.6) continue;
      if (d > 4.4) {
        b.put(x, 16, z, P.STEEL);
        b.put(x, 17, z, P.STEEL);
      } else if (Math.abs(x - 8) <= 0.6 || Math.abs(z - 6.5) <= 0.6) b.put(x, 16, z, P.IRON);
      if (d < 1.2) b.put(x, 16, z, P.IRON);
    }
  b.box(7, 15, 1, 9, 18, 1, P.STONE_D); // slot bed

  // Piston block + connecting rod tying wheel to boiler.
  b.box(12, 14, 3, 17, 17, 5, P.STEEL);
  b.box(14, 14, 3, 14, 17, 5, P.IRON); // band
  b.line(9, 16, 7, 12, 16, 5, P.COPPER); // crank rod
  b.line(12, 13, 5, 10, 11, 8, P.COPPER); // steam feed
  b.line(4, 9, 10, 4, 13, 10, P.COPPER); // exhaust run
  b.line(4, 13, 10, 4, 14, 2, P.COPPER);

  // Brick smokestack with a flared base, hard at work.
  b.box(1, 1, 1, 5, 5, 2, P.ROOF_D);
  for (let z = 3; z <= 17; z++)
    b.walls(2, 2, z, 4, 4, z, z % 4 === 0 ? P.ROOF_D : P.ROOF_M);
  b.walls(2, 2, 18, 4, 4, 18, P.IRON); // cap ring
  b.box(3, 3, 19, 3, 3, 19, P.SMOKE);
  b.box(3, 3, 20, 4, 3, 21, P.SMOKE);
  b.put(5, 2, 22, P.SMOKE);
  b.put(6, 2, 23, P.ASH_L); // smoke thinning downwind

  // Spare gear + barrel dressing the yard.
  b.put(20, 14, 1, P.IRON);
  b.put(21, 14, 1, P.STEEL);
  b.put(20, 14, 2, P.STEEL);
  tub(b, 20, 19, 1, 3, 1.6, P.WOOD_M, P.IRON, P.WATER_M);
  return b.done();
}

// ── Manifest ────────────────────────────────────────────────────────────────

export const STATIC_MODELS: StaticModelEntry[] = [
  { key: 'vx-bld-0', voxelW: 5, originY: 0.8, build: buildShipWreck },
  { key: 'vx-bld-1', voxelW: 5, originY: 0.82, build: buildLumberMill },
  { key: 'vx-bld-2', voxelW: 5, originY: 0.85, build: buildStoneQuarry },
  { key: 'vx-bld-3', voxelW: 5, originY: 0.85, build: buildSalvageYard },
  { key: 'vx-bld-4', voxelW: 5, originY: 0.84, build: buildIronMine },
  { key: 'vx-bld-5', voxelW: 5, originY: 0.8, build: buildCrystalExtractor },
  { key: 'vx-bld-6', voxelW: 5, originY: 0.84, build: buildSulfurStill },
  { key: 'vx-bld-8', voxelW: 5, originY: 0.8, build: buildBlacksmith },
  { key: 'vx-bld-9', voxelW: 5, originY: 0.83, build: buildMarket },
  { key: 'vx-bld-10', voxelW: 5, originY: 0.8, build: buildApothecary },
  { key: 'vx-bld-11', voxelW: 5, originY: 0.78, build: buildSteamEngine },
];
