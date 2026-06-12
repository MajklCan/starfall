/**
 * STARFALL base buildings — the Prométheus wreck plus the medieval and steam
 * era structures (BuildingDefId 0–6 sans 7, 8–11). The machine-age and beyond
 * (Factory 12, Obsidian Bore 7, Power Plant 13, Datacenter 14, Rocket Assembly
 * 15 + rocket) live in `buildings-hightech.ts`.
 *
 * Scale: ~10 voxels per footprint tile at voxelW 5 (2×2 tile → 20×20 grid,
 * 3×3 → 30×30, wreck 6×4 → ~56×36). Walls run z1–10 and doors z1–8 so the
 * ~38 px player rig reads correctly against every structure. All colors from
 * PALETTE. Bakes are fully deterministic — texture jitter comes from an
 * integer hash, never Math.random.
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

/** Standard person-scale doorway: dark opening z1–7 with frame + lintel. */
function doorway(
  b: Builder,
  face: 'x' | 'y', at: number, c0: number, c1: number,
  fill: number, frame: number
): void {
  for (let k = c0; k <= c1; k++)
    for (let z = 1; z <= 7; z++) {
      if (face === 'x') b.put(at, k, z, fill);
      else b.put(k, at, z, fill);
    }
  for (const k of [c0 - 1, c1 + 1])
    for (let z = 1; z <= 8; z++) {
      if (face === 'x') b.put(at, k, z, frame);
      else b.put(k, at, z, frame);
    }
  for (let k = c0 - 1; k <= c1 + 1; k++) {
    if (face === 'x') b.put(at, k, 8, frame);
    else b.put(k, at, 8, frame);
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
//
// Layout: she came in travelling +x, gouged a long scorched furrow across
// the -x half of the footprint, and ploughed to a stop nose-down at +x.
// Tail (with the engine ring + swept fin) is kicked up at -x; the crumpled
// cockpit with its cracked, ECHO-lit canopy faces the camera at +x.

function buildShipWreck(): Voxel[] {
  const b = vox();
  const CY = 18;
  const R = 10.5;
  const X_TAIL = 16, X_NOSE = 47;
  /** Hull centreline height: tail lifted at x=16, nose dug in at x=47. */
  const zc = (x: number): number => 6.5 * (1 - (x - X_TAIL) / (X_NOSE - X_TAIL));

  // ── Scorch trail: a gouged, burnt furrow trailing off behind the tail. ──
  for (let x = 0; x <= 19; x++) {
    const half = 2.5 + x * 0.28; // widens toward the hull
    for (let y = Math.round(CY - half); y <= Math.round(CY + half); y++) {
      const j = jitter(x, y, 7);
      if (j < 0.88) b.put(x, y, 0, j < 0.3 ? P.ASH_D : j < 0.62 ? P.ASH_M : P.DIRT_D);
      // Raised dirt lips thrown up along both edges of the gouge.
      const edge = Math.abs(y - CY) > half - 1.2;
      if (edge && jitter(x, y, 8) < 0.6) b.put(x, y, 1, jitter(x, y, 9) < 0.4 ? P.DIRT_M : P.DIRT_D);
    }
    if (x % 4 === 1) b.put(x, CY + (x % 3) - 1, 1, P.HULL_BURNT); // charred clods
    if (jitter(x, 0, 10) < 0.25) b.put(x, CY - (x % 4) + 1, 1, P.EMBER); // embers still cooling
  }

  // Debris spill: plates, slag and scorched earth thrown around the hull.
  for (let i = 0; i < 56; i++) {
    const a = jitter(i, 1, 11) * Math.PI * 2;
    const d = 12 + jitter(i, 2, 11) * 10;
    const x = Math.round(32 + Math.cos(a) * d * 1.3);
    const y = Math.round(CY + Math.sin(a) * d * 0.85);
    if (x < 0 || x > 55 || y < 0 || y > 35) continue;
    const c = [P.HULL_M, P.HULL_D, P.HULL_BURNT, P.STEEL, P.ASH_M][i % 5]!;
    b.put(x, y, 0, c);
    if (jitter(i, 3, 11) < 0.4) b.put(x + 1, y, 0, P.HULL_BURNT);
    if (jitter(i, 4, 11) < 0.25) b.put(x, y, 1, c);
  }

  // ── Interior deck glimpsed through the midship tear, ECHO console alive. ──
  for (let x = 28; x <= 38; x++)
    for (let y = CY - 8; y <= CY + 8; y++)
      b.put(x, y, 1, (x + y) % 2 === 0 ? P.HULL_BURNT : P.CABLE_DARK);
  b.put(33, CY + 3, 2, P.HULL_D);
  b.put(33, CY + 3, 3, P.ECHO_CYAN); // the console
  b.put(33, CY + 3, 4, P.VISOR_CYAN); // its hovering readout
  b.put(30, CY - 2, 2, P.CABLE_DARK); // toppled chair
  b.put(30, CY - 2, 3, P.HULL_D);

  // ── Main hull tube — tail-up, plating torn open midship. ──
  for (let x = X_TAIL; x <= X_NOSE; x++) {
    const cz = zc(x);
    // Plating loss ramps across the midship tear (x 28–38).
    const tear = x >= 28 && x <= 38 ? 1 - Math.abs(x - 33) / 6 : 0;
    const rib = x === 29 || x === 32 || x === 35 || x === 38;
    for (let y = CY - 11; y <= CY + 11; y++)
      for (let z = 0; z <= Math.ceil(cz + R); z++) {
        const d = Math.hypot(y - CY, z - cz);
        if (d > R || d < R - 1.2) continue;
        if (tear > 0 && !rib && jitter(x * 3 + y, z * 5, 23) < tear * 1.25) continue;
        let c: number = x % 7 === 0 ? P.HULL_D : P.HULL_M;
        if (rib && tear > 0 && z > cz - 2) c = P.STEEL; // exposed frame ribs read as bright steel
        else if (z > cz + R * 0.3 && jitter(y, Math.floor(x / 8), 31) < 0.36)
          c = P.HULL_BURNT; // re-entry scorch raking the spine
        else if (z <= 1 && jitter(x, y, 37) < 0.5) c = P.DIRT_M; // earth splash
        else if (jitter(x, y + 50, 39) < 0.06) c = P.HULL_L; // glint panels
        b.put(x, y, z, c);
      }
  }

  // Ragged tear rim: scorched curls of plating around the hole.
  for (let x = 28; x <= 38; x += 2) {
    const top = Math.round(zc(x) + R);
    b.put(x, CY - 9, top, P.HULL_BURNT);
    b.put(x + 1, CY + 9, top - 1, P.HULL_BURNT);
  }

  // ── Crumpled cockpit nose with the cracked canopy, glowing ECHO-cyan. ──
  for (let x = X_NOSE; x <= 53; x++) {
    const t = (x - X_NOSE) / 7;
    const r = R * (1 - t * 0.78);
    const cz = -1.5 * t; // digging into the dirt
    for (let y = CY - 11; y <= CY + 11; y++)
      for (let z = 0; z <= Math.ceil(cz + r); z++) {
        const d = Math.hypot(y - CY, z - cz);
        if (d > r || d < r - 1.3) continue;
        const crumple = jitter(x * 5 + y, z * 3, 43) < t * 0.5; // buckled panels
        b.put(x, y, z, crumple ? P.HULL_BURNT : x % 5 === 0 ? P.HULL_D : P.HULL_M);
      }
  }
  // Canopy: framed glass blister on the upper nose, split by a glowing crack.
  for (let x = 46; x <= 51; x++)
    for (let y = CY - 4; y <= CY + 4; y++) {
      const t = (x - X_NOSE) / 7;
      const z = Math.round(-1.5 * t + R * (1 - t * 0.78));
      const frame = x === 46 || x === 51 || y === CY - 4 || y === CY + 4;
      const crack = Math.abs(y - CY - Math.round((x - 48) * 0.7)) < 1; // diagonal split
      b.put(x, y, z + 1, frame ? P.HULL_D : crack ? P.ECHO_CYAN : P.VISOR_CYAN);
    }
  b.put(49, CY, Math.round(R * 0.6) + 2, P.PLASMA_GLOW); // light spilling out of the split
  b.put(50, CY + 1, Math.round(R * 0.5) + 2, P.PLASMA_GLOW);
  b.put(54, CY - 2, 0, P.DIRT_M); // dirt shoved up over the chin
  b.put(54, CY, 1, P.DIRT_D);
  b.put(55, CY - 1, 0, P.DIRT_M);

  // Porthole row on the sunward flank — several still lit by ECHO's power.
  for (let x = 20; x <= 44; x += 3) {
    const lit = jitter(x, 0, 41) < 0.55;
    b.put(x, CY + 10, Math.round(zc(x)) + 6, lit ? P.ECHO_CYAN : P.CABLE_DARK);
  }

  // Airlock cut into the flank with a salvaged-plank ramp — Kael's front door.
  for (let x = 39; x <= 42; x++)
    for (let z = 1; z <= 6; z++) b.put(x, CY + 10, z, x >= 40 && x <= 41 ? P.CABLE_DARK : P.HULL_D);
  b.put(39, CY + 10, 7, P.WARNING_ORANGE);
  b.put(42, CY + 10, 7, P.WARNING_ORANGE);
  b.put(40, CY + 10, 7, P.NAV_LIGHT_GREEN); // airlock status blinker
  b.put(41, CY + 10, 7, P.HULL_D);
  for (const dx of [-1, 0, 1, 2])
    b.line(40 + dx, CY + 11, 4, 40 + dx, CY + 15, 0, dx === 0 || dx === 2 ? P.WOOD_M : P.WOOD_L);
  b.box(44, CY + 13, 0, 46, CY + 14, 1, P.WOOD_L); // supply crates by the ramp
  b.put(44, CY + 13, 2, P.HULL_L); // salvage plate leaning on top

  // Sheared-off wing on the near flank, tip dug into the dirt.
  for (let i = 0; i <= 6; i++) {
    const y = CY + 10 + i;
    const z = Math.max(0, 4 - i);
    if (y > 35) break;
    for (let x = 24 - i; x <= 30; x++)
      if (jitter(x, i, 53) < 0.85)
        b.put(x, y, z, i === 0 ? P.HULL_D : jitter(x, i, 59) < 0.3 ? P.HULL_BURNT : P.HULL_M);
  }
  b.put(26, CY + 14, 1, P.WARNING_ORANGE); // wing hazard chevron
  b.put(27, CY + 14, 1, P.WARNING_ORANGE);
  // Stub of the far wing, snapped at the root.
  for (let i = 0; i <= 2; i++)
    for (let x = 26 - i; x <= 31; x++) {
      const y = CY - 11 - i;
      if (y < 0) continue;
      b.put(x, y, Math.round(zc(x)) + 2 - i, i === 2 ? P.HULL_BURNT : P.HULL_M);
    }

  // ── Stern: engine ring with one ember of plasma left in it. ──
  const sternZ = zc(X_TAIL);
  for (let y = CY - 11; y <= CY + 11; y++)
    for (let z = 0; z <= Math.ceil(sternZ + R); z++)
      if (Math.hypot(y - CY, z - sternZ) <= R) b.put(X_TAIL, y, z, P.HULL_D);
  for (let x = X_TAIL - 3; x <= X_TAIL - 1; x++) {
    const r = 5.5 - (X_TAIL - 1 - x) * 0.8;
    for (let y = CY - 7; y <= CY + 7; y++)
      for (let z = 0; z <= Math.ceil(sternZ + 7); z++) {
        const d = Math.hypot(y - CY, z - sternZ);
        if (d <= r && d > r - 1.3) b.put(x, y, z, x === X_TAIL - 1 ? P.COPPER : P.IRON);
      }
  }
  b.put(X_TAIL - 3, CY, Math.round(sternZ), P.ECHO_CYAN); // residual plasma flicker
  b.put(X_TAIL - 3, CY + 1, Math.round(sternZ) - 1, P.EMBER);

  // Dorsal fin swept forward over the raised tail; nav light still blinking.
  for (let x = X_TAIL + 1; x <= X_TAIL + 11; x++) {
    const top = zc(x) + R;
    const h = (1 - (x - X_TAIL - 1) / 10) * 9;
    for (let z = Math.round(top - 1); z <= Math.round(top + h); z++)
      b.put(x, CY, z, x <= X_TAIL + 3 ? P.HULL_D : P.HULL_M);
  }
  b.put(X_TAIL + 1, CY, Math.round(zc(X_TAIL + 1) + R + 9), P.NAV_LIGHT_RED);
  b.put(X_TAIL + 2, CY, Math.round(zc(X_TAIL + 2) + R + 8), P.HULL_BURNT); // scorched leading edge

  // Bent comms mast with its green blinker, kinked by the crash.
  const mastTop = Math.round(zc(42) + R * 0.9);
  b.line(42, CY - 3, mastTop, 42, CY - 3, mastTop + 5, P.CABLE_DARK);
  b.put(43, CY - 3, mastTop + 6, P.CABLE_DARK);
  b.put(44, CY - 3, mastTop + 6, P.NAV_LIGHT_GREEN);

  return b.done();
}

// ── 1 · Lumber Mill (2×2): timber shed, steel sawblade mid-cut, log pile ────

function buildLumberMill(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 1) < 0.25 ? P.DIRT_D : P.DIRT_M);

  // Open-front timber shed; the saw run sticks out toward +x.
  const X0 = 1, Y0 = 2, X1 = 11, Y1 = 16;
  for (const [px, py] of [[X0, Y0], [X0, Y1], [X1, Y0], [X1, Y1]] as const)
    b.box(px, py, 1, px, py, 9, P.WOOD_D);
  for (let x = X0; x <= X1; x++)
    for (let z = 1; z <= 5; z++) b.put(x, Y0, z, z === 3 ? P.WOOD_L : P.WOOD_M);
  for (let y = Y0; y <= Y1; y++)
    for (let z = 1; z <= 5; z++) b.put(X0, y, z, z === 3 ? P.WOOD_L : P.WOOD_M);
  hipRoof(b, X0, Y0, X1, Y1, 10, [P.THATCH_L, P.THATCH_M, P.THATCH_L, P.THATCH_D], P.WOOD_D);

  // Feed table + log being ripped by the blade.
  b.box(3, 7, 4, 18, 10, 4, P.WOOD_L);
  b.box(4, 7, 1, 4, 10, 3, P.WOOD_D);
  b.box(17, 7, 1, 17, 10, 3, P.WOOD_D);
  b.box(11, 8, 1, 11, 9, 3, P.WOOD_D); // mid leg under the blade
  cylX(b, 7, 19, 8.5, 6, 1.7, (x) => (x === 19 ? P.WOOD_L : P.TREE_TRUNK_L));

  // Vertical steel sawblade, teeth alternating, drawn after the log so it cuts.
  for (let y = 5; y <= 13; y++)
    for (let z = 3; z <= 11; z++) {
      const d = Math.hypot(y - 8.5, z - 6.5);
      if (d > 4.2) continue;
      b.put(13, y, z, d > 3.1 ? ((y + z) % 2 === 0 ? P.STEEL : P.IRON) : d < 1 ? P.IRON : P.STEEL);
    }
  b.put(13, 8, 2, P.IRON); // blade mount into the table bed
  b.put(13, 9, 2, P.IRON);
  b.put(14, 8, 1, P.THATCH_L); // sawdust spray
  b.put(15, 7, 1, P.THATCH_L);
  b.put(14, 10, 1, P.THATCH_M);
  b.put(16, 9, 1, P.THATCH_L);

  // Log pile out front: two on the ground, one nested on top.
  cylX(b, 2, 11, 18, 1.5, 1.5, () => P.TREE_TRUNK_L);
  cylX(b, 3, 10, 15.5, 1.5, 1.4, () => P.TREE_TRUNK_D);
  cylX(b, 3, 10, 16.7, 3.7, 1.4, (x) => (x === 3 || x === 10 ? P.WOOD_L : P.TREE_TRUNK_L));
  // Fresh-cut plank stack by the saw exit.
  b.box(16, 13, 1, 19, 16, 1, P.WOOD_L);
  b.box(16, 13, 2, 19, 15, 2, P.WOOD_M);
  b.box(17, 13, 3, 19, 14, 3, P.WOOD_L);
  return b.done();
}

// ── 2 · Stone Quarry (2×2): sunken pit, timber crane, cut block stacks ──────

function buildStoneQuarry(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++) {
      const j = jitter(x, y, 2);
      b.put(x, y, 0, j < 0.2 ? P.DIRT_M : j < 0.55 ? P.STONE_BASE : P.STONE_D);
    }

  // Pit: dark floor disc + raised broken rim, with a ramp gap toward +x.
  for (let x = 2; x <= 18; x++)
    for (let y = 2; y <= 18; y++) {
      const d = Math.hypot(x - 9.5, y - 9.5);
      if (d < 6.4) b.put(x, y, 0, (x + y) % 3 === 0 ? P.IRON : P.STONE_BASE);
      else if (d < 8.4 && !(x > 12 && Math.abs(y - 9.5) < 2.2)) {
        const j = jitter(x, y, 21);
        b.put(x, y, 1, j < 0.4 ? P.STONE_M : j < 0.7 ? P.STONE_D : P.STONE_L);
        if (j < 0.4) b.put(x, y, 2, P.STONE_M);
        if (j < 0.18) b.put(x, y, 3, P.STONE_L);
        if (j < 0.07) b.put(x, y, 4, P.STONE_D); // jagged rim teeth
      }
    }
  // Working ledge + raw ore inside the pit.
  b.box(6, 6, 1, 9, 8, 1, P.STONE_M);
  b.put(8, 12, 1, P.STONE_ORE_L);
  b.put(9, 13, 1, P.STONE_ORE_M);
  b.put(8, 13, 2, P.STONE_ORE_L);
  b.put(12, 8, 1, P.STONE_ORE_D);
  b.put(7, 7, 2, P.STEEL); // chisel left on the ledge

  // Timber crane on the rim: doubled post, jib over the pit, rope + slung block.
  b.box(3, 9, 1, 3, 10, 13, P.WOOD_D);
  b.box(3, 9, 1, 3, 10, 1, P.STONE_D); // footing stones
  b.put(2, 9, 1, P.STONE_D);
  b.put(2, 10, 1, P.STONE_D);
  b.line(3, 10, 14, 13, 10, 14, P.WOOD_M); // jib
  b.line(3, 10, 8, 10, 10, 14, P.WOOD_M); // brace
  b.box(2, 9, 13, 2, 10, 14, P.STONE_D); // counterweight
  b.line(12, 10, 14, 12, 10, 7, P.LEATHER_D); // rope
  b.box(11, 9, 5, 12, 10, 6, P.STONE_L); // hoisted block
  b.put(12, 10, 4, P.STONE_M);

  // Dressed block stacks on the corner pallet.
  b.box(15, 14, 1, 18, 18, 1, P.WOOD_M);
  b.box(15, 14, 2, 18, 17, 3, P.STONE_L);
  b.box(15, 15, 4, 17, 16, 4, P.STONE_M);
  b.put(16, 15, 5, P.STONE_L);
  // Hand tools against the rim.
  b.line(15, 3, 1, 15, 3, 4, P.WOOD_M);
  b.put(15, 3, 5, P.STEEL); // pick
  b.put(16, 4, 1, P.STONE_ORE_M); // spare lump
  return b.done();
}

// ── 3 · Salvage Yard (2×2): scrap mound, lean-to, copper melt cauldron ──────

function buildSalvageYard(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++) {
      const j = jitter(x, y, 3);
      b.put(x, y, 0, j < 0.18 ? P.ASH_M : j < 0.5 ? P.DIRT_M : P.DIRT_D);
    }

  // Scrap mound: hull plates, steel, copper and char heaped to a peak.
  const SCRAP = [P.HULL_M, P.HULL_D, P.HULL_BURNT, P.STEEL, P.COPPER, P.WOOD_D] as const;
  for (let x = 1; x <= 13; x++)
    for (let y = 3; y <= 15; y++) {
      const d = Math.hypot(x - 7, y - 9);
      if (d > 6.6) continue;
      const h = Math.round((6.6 - d) * 1.3 + jitter(x, y, 33) * 1.8);
      for (let z = 1; z <= h; z++)
        b.put(x, y, z, SCRAP[Math.floor(jitter(x, y, z) * SCRAP.length) % SCRAP.length]!);
    }
  // Bigger plates jutting out of the heap at angles.
  b.line(5, 6, 5, 2, 4, 9, P.HULL_L);
  b.line(6, 6, 5, 3, 4, 9, P.HULL_M);
  b.line(9, 11, 5, 12, 14, 8, P.HULL_BURNT);
  b.line(10, 11, 5, 13, 13, 7, P.HULL_M);
  // Junk beacon planted on the summit.
  b.line(7, 9, 8, 7, 9, 12, P.CABLE_DARK);
  b.put(7, 9, 13, P.NAV_LIGHT_RED);
  b.put(5, 8, 7, P.ECHO_CYAN); // a live component winking in the pile

  // Wood lean-to sheltering the sorting bench.
  b.box(18, 2, 1, 18, 9, 6, P.WOOD_D);
  for (let i = 0; i <= 4; i++)
    for (let y = 1; y <= 10; y++) b.put(14 + i, y, 9 - i, y % 3 === 0 ? P.WOOD_L : P.WOOD_M);
  b.box(15, 3, 1, 17, 8, 1, P.DIRT_D); // swept floor
  b.box(15, 3, 2, 17, 8, 3, P.WOOD_L); // bench
  b.put(15, 4, 4, P.COPPER);
  b.put(16, 6, 4, P.STEEL); // sorted finds
  b.put(15, 8, 4, P.ECHO_CYAN); // a still-working component

  // Melt cauldron on a stone fire ring, gold slick of molten alloy on top.
  for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2]] as const)
    b.put(15 + dx, 14 + dy, 1, P.STONE_D);
  b.put(15, 14, 1, P.EMBER);
  b.put(14, 14, 1, P.LAVA_M);
  tub(b, 15, 14, 2, 5, 2.4, P.COPPER, P.IRON, P.GOLD);
  b.put(16, 15, 6, P.SMOKE);
  b.put(17, 14, 7, P.SMOKE);
  return b.done();
}

// ── 4 · Iron Mine (2×2): timbered shaft into a rock mound, loaded ore cart ──

function buildIronMine(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 4) < 0.4 ? P.DIRT_M : P.STONE_BASE);

  // Rock mound rising at the back, streaked with ore. A cut is cleared in
  // front of the adit so the entrance stays readable.
  for (let x = 0; x <= 15; x++)
    for (let y = 1; y <= 19; y++) {
      if (x >= 10 && y >= 7 && y <= 13) continue; // approach cut
      const d = Math.hypot((x - 5) * 1.15, y - 10);
      if (d > 9) continue;
      const h = Math.max(1, Math.round((9 - d) * 1.35 + jitter(x, y, 44) * 1.6));
      for (let z = 1; z <= h; z++) {
        const j = jitter(x, y, z + 50);
        b.put(x, y, z, j < 0.12 ? P.IRON_ORE_L : j < 0.2 ? P.IRON_ORE_D : j < 0.6 ? P.STONE_M : P.STONE_D);
      }
    }

  // Shaft mouth carved into the +x face, framed in heavy person-scale timber.
  b.box(7, 8, 1, 11, 12, 7, P.IRON); // pitch-black adit
  for (const y of [7, 13]) b.box(11, y, 1, 11, y, 7, P.WOOD_M);
  b.box(11, 7, 8, 11, 13, 8, P.WOOD_M); // lintel
  b.box(10, 8, 8, 10, 12, 8, P.WOOD_D); // inner header
  b.put(11, 10, 8, P.GOLD_ORE); // lantern glowing over the entry

  // Rails out of the mouth, sleepers underneath.
  for (let x = 11; x <= 19; x += 2) b.box(x, 8, 1, x, 12, 1, P.WOOD_D);
  for (let x = 11; x <= 19; x++) {
    b.put(x, 9, 1, P.IRON);
    b.put(x, 11, 1, P.IRON);
  }
  // Ore cart heaped with iron, parked mid-track.
  b.box(14, 8, 2, 17, 12, 5, P.WOOD_D);
  b.box(14, 8, 5, 17, 12, 5, P.WOOD_M); // rim
  for (let x = 14; x <= 17; x++)
    for (let y = 9; y <= 11; y++)
      b.put(x, y, 6, jitter(x, y, 61) < 0.55 ? P.IRON_ORE_L : P.IRON_ORE_D);
  for (const [wx, wy] of [[14, 8], [17, 8], [14, 12], [17, 12]] as const) b.put(wx, wy, 1, P.IRON); // wheels

  // Pick leaning by the mouth + stray ore lumps.
  b.line(13, 14, 1, 13, 14, 4, P.WOOD_M);
  b.put(13, 14, 5, P.STEEL);
  b.put(16, 15, 1, P.IRON_ORE_L);
  b.put(18, 5, 1, P.IRON_ORE_D);
  b.put(17, 15, 1, P.IRON_ORE_D);
  return b.done();
}

// ── 5 · Crystal Extractor (2×2): brass rig drilling a living crystal bloom ──

function buildCrystalExtractor(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 5) < 0.3 ? P.GRASS_D : P.DIRT_M);

  // The crystal bloom: tilted spires, dark roots to bright tips.
  const spires: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [10, 10, 11, 0.2, 0], [7, 11, 7, -0.4, 0.3], [13, 9, 8, 0.5, -0.2], [9, 7, 6, -0.2, -0.4], [12, 13, 6, 0.3, 0.4],
  ];
  for (const [sx, sy, h, lx, ly] of spires)
    for (let z = 0; z <= h; z++) {
      const c = z > h - 2 ? P.CRYSTAL_L : z > h / 2 ? P.CRYSTAL_M : P.CRYSTAL_D;
      const px = sx + lx * z, py = sy + ly * z;
      b.put(px, py, z, c);
      if (z < h - 2) {
        b.put(px + 1, py, z, c);
        b.put(px, py + 1, z, P.CRYSTAL_D);
        if (z < 2) b.put(px - 1, py, z, P.CRYSTAL_D);
      }
    }
  b.put(12, 10, 12, P.PLASMA_GLOW); // gleam on the tallest tip

  // Brass derrick: four legs to a working platform, steel drill driven down.
  for (const [lx, ly] of [[2, 2], [2, 17], [17, 2], [17, 17]] as const) {
    b.line(lx, ly, 1, lx > 10 ? 11 : 8, ly > 10 ? 11 : 8, 15, P.BRASS);
    b.put(lx, ly, 1, P.IRON); // anchor feet
    b.put(lx + (lx > 10 ? -1 : 1), ly, 1, P.IRON);
  }
  b.line(2, 2, 6, 17, 2, 6, P.STEEL);
  b.line(2, 17, 6, 17, 17, 6, P.STEEL); // cross-braces
  b.line(2, 2, 6, 2, 17, 6, P.STEEL);
  b.box(8, 8, 15, 12, 12, 15, P.BRASS);
  b.box(8, 8, 16, 12, 12, 16, P.STEEL); // deck
  b.walls(8, 8, 17, 12, 12, 17, P.BRASS); // railing
  b.box(10, 10, 11, 10, 10, 15, P.STEEL); // drill column
  b.put(10, 10, 10, P.IRON); // bit, buried in the bloom

  // Steam hissing off the bore, drifting downwind.
  b.put(10, 10, 18, P.SNOW_L);
  b.put(11, 10, 19, P.SNOW_L);
  b.put(12, 9, 20, P.SNOW_M);

  // Condensate hose down to the collection tank.
  b.line(12, 11, 15, 16, 14, 8, P.COPPER);
  b.line(16, 14, 8, 16, 15, 4, P.COPPER);
  b.box(15, 14, 1, 18, 17, 4, P.BRASS);
  b.box(15, 14, 5, 18, 17, 5, P.STEEL);
  b.put(18, 15, 2, P.CRYSTAL_L); // sight-glass showing the haul
  b.put(18, 16, 3, P.CRYSTAL_M);
  return b.done();
}

// ── 6 · Sulfur Still (2×2): copper boiler condensing into open yellow vats ──

function buildSulfurStill(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++) {
      const j = jitter(x, y, 6);
      b.put(x, y, 0, j < 0.14 ? P.SULFUR_D : j < 0.5 ? P.STONE_BASE : P.DIRT_D);
    }

  // Boiler on stone saddles, riveted bands, firebox door on the +x cap.
  b.box(5, 4, 1, 6, 9, 3, P.STONE_BASE);
  b.box(11, 4, 1, 12, 9, 3, P.STONE_BASE);
  cylX(b, 3, 14, 6.5, 7, 3.6, (x) => (x % 4 === 0 ? P.IRON : P.COPPER));
  b.put(14, 6, 7, P.IRON);
  b.box(14, 6, 4, 14, 7, 5, P.IRON); // firebox frame
  b.put(14, 6, 4, P.EMBER); // firebox glowing
  b.put(14, 7, 4, P.LAVA_M);
  b.put(9, 6, 11, P.BRASS); // steam dome
  b.put(9, 6, 12, P.STEEL); // safety valve
  b.put(9, 6, 13, P.SNOW_L); // hissing wisp
  // Ember bed under the barrel.
  for (let x = 7; x <= 11; x++) b.put(x, 6, 1, jitter(x, 6, 66) < 0.5 ? P.EMBER : P.IRON);

  // Stack + sulfurous smoke.
  b.box(5, 6, 10, 5, 6, 15, P.COPPER);
  b.put(5, 6, 16, P.SMOKE);
  b.put(6, 5, 17, P.SMOKE);
  b.put(7, 5, 18, P.SULFUR_D); // yellow-stained plume

  // Condenser runs: elbow pipes from the boiler down into each vat.
  b.line(14, 6, 8, 15, 10, 8, P.COPPER);
  b.line(15, 10, 8, 15, 12, 5, P.COPPER);
  b.line(8, 6, 9, 8, 13, 9, P.COPPER);
  b.line(8, 13, 9, 8, 14, 5, P.COPPER);

  // Open vats of settling sulfur, stained and dripping.
  tub(b, 15, 13, 1, 4, 2.6, P.WOOD_D, P.IRON, P.SULFUR_L);
  tub(b, 8, 15, 1, 4, 2.6, P.WOOD_D, P.IRON, P.SULFUR_L);
  b.put(18, 14, 1, P.SULFUR_M);
  b.put(12, 15, 1, P.SULFUR_M);
  b.put(5, 17, 1, P.SULFUR_D);
  b.put(15, 15, 5, P.SULFUR_L); // crust boiling over the rim
  b.put(7, 17, 5, P.SULFUR_M);
  return b.done();
}

// ── 8 · Blacksmith (2×2): stone forge, ember glow, anvil and weapon rack ────

function buildBlacksmith(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 8) < 0.45 ? P.STONE_BASE : P.DIRT_D);

  // Stone workshop with banded courses.
  const X0 = 1, Y0 = 1, X1 = 13, Y1 = 15;
  for (let z = 1; z <= 9; z++)
    b.walls(X0, Y0, z, X1, Y1, z, z % 3 === 0 ? P.STONE_D : z % 3 === 1 ? P.STONE_M : P.STONE_L);
  // Forge arch on the +x face — fire visible from across the yard.
  for (let y = 6; y <= 10; y++)
    for (let z = 1; z <= 5; z++) b.put(X1, y, z, P.LAVA_M);
  b.put(X1, 7, 3, P.LAVA_BRIGHT);
  b.put(X1, 8, 3, P.LAVA_BRIGHT);
  b.put(X1, 9, 2, P.LAVA_BRIGHT);
  b.put(X1, 7, 1, P.EMBER);
  b.put(X1, 9, 1, P.EMBER);
  for (const y of [5, 11]) for (let z = 1; z <= 6; z++) b.put(X1, y, z, P.STONE_D);
  for (let y = 5; y <= 11; y++) b.put(X1, y, 6, P.STONE_D); // arch header
  b.put(X1, 8, 7, P.STONE_D); // keystone
  // Window slit on the +y face.
  b.put(6, Y1, 5, P.IRON);
  b.put(7, Y1, 5, P.IRON);
  b.put(6, Y1, 6, P.IRON);

  hipRoof(b, X0, Y0, X1, Y1, 10, [P.WOOD_L, P.WOOD_M, P.WOOD_D], P.WOOD_D);

  // Chimney breathing smoke over the forge end.
  b.box(2, 3, 10, 4, 5, 17, P.STONE_D);
  b.put(2, 3, 13, P.STONE_M);
  b.put(3, 5, 12, P.STONE_M);
  b.put(3, 4, 17, P.EMBER); // throat glow
  b.put(4, 4, 18, P.SMOKE);
  b.put(5, 3, 19, P.SMOKE);
  b.put(6, 3, 20, P.SMOKE);

  // Anvil on a stump, mid-job: a blade left cooling across the horn.
  b.box(16, 6, 1, 17, 7, 3, P.WOOD_D);
  b.box(15, 6, 4, 18, 7, 4, P.IRON);
  b.put(19, 6, 4, P.IRON); // horn
  b.line(16, 5, 5, 19, 4, 5, P.SWORD_BLADE);
  b.put(16, 5, 5, P.EMBER); // still glowing at the tang
  // Quench barrel.
  tub(b, 16, 11, 1, 4, 2, P.WOOD_D, P.IRON, P.WATER_M);
  b.put(16, 11, 5, P.SNOW_L); // steam puff over the quench

  // Weapon rack against the +y wall: sword, spear, round shield.
  b.box(4, 18, 1, 4, 18, 6, P.WOOD_D);
  b.box(10, 18, 1, 10, 18, 6, P.WOOD_D);
  b.box(4, 18, 6, 10, 18, 6, P.WOOD_M);
  b.line(5, 18, 1, 5, 18, 4, P.SWORD_BLADE);
  b.put(5, 18, 5, P.SWORD_HILT);
  b.line(7, 18, 1, 7, 18, 5, P.ARROW_SHAFT);
  b.put(7, 18, 6, P.STEEL); // spear
  b.box(9, 18, 2, 9, 18, 4, P.SHIELD_WOOD);
  b.put(9, 18, 3, P.IRON); // shield boss
  return b.done();
}

// ── 9 · Market (2×2): striped canopy stall, crates, gold scales ─────────────

function buildMarket(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 9) < 0.35 ? P.GRASS_M : P.DIRT_L);

  // Corner poles + L-shaped counter facing the two visible sides.
  for (const [px, py] of [[2, 2], [2, 17], [17, 2], [17, 17]] as const)
    b.box(px, py, 1, px, py, 9, P.WOOD_D);
  b.box(2, 15, 1, 17, 16, 3, P.WOOD_M);
  b.box(15, 2, 1, 16, 14, 3, P.WOOD_M);
  for (let x = 2; x <= 17; x++) b.put(x, 16, 3, P.WOOD_L); // worn countertop
  for (let y = 2; y <= 14; y++) b.put(16, y, 3, P.WOOD_L);

  // Striped canopy with sagging scalloped edges and a peaked centre.
  for (let x = 1; x <= 18; x++)
    for (let y = 1; y <= 18; y++) {
      const stripe = x % 4 < 2 ? P.TUNIC_RED : P.THATCH_L;
      const onEdge = x === 1 || x === 18 || y === 1 || y === 18;
      if (onEdge && (x + y) % 2 === 0) b.put(x, y, 9, stripe); // scallop dip
      else b.put(x, y, 10, stripe);
    }
  for (let x = 7; x <= 12; x++)
    for (let y = 7; y <= 12; y++) b.put(x, y, 11, x % 4 < 2 ? P.TUNIC_RED : P.THATCH_L);
  b.box(9, 9, 12, 10, 10, 12, P.TUNIC_RED); // peak cap
  b.box(9, 9, 1, 9, 9, 12, P.WOOD_D); // centre mast
  b.put(9, 9, 13, P.GOLD); // finial

  // Wares: crates, a berry basket, bolts of cloth, a coin chest.
  b.box(5, 14, 4, 6, 15, 5, P.WOOD_L);
  b.put(5, 14, 6, P.WOOD_D);
  tub(b, 11, 15, 4, 4, 1.7, P.WRAP_LINEN_D, P.WRAP_LINEN_D, P.BERRY);
  b.box(16, 5, 4, 16, 8, 4, P.TUNIC_RED);
  b.box(16, 6, 5, 16, 8, 5, P.TUNIC_GREEN); // cloth bolts
  b.box(16, 10, 4, 16, 11, 4, P.WOOD_D);
  b.put(16, 10, 5, P.GOLD_ORE);
  b.put(16, 11, 5, P.GOLD_ORE); // coin chest, lid open

  // The famous scales: post, beam, two golden pans.
  b.box(13, 15, 4, 13, 15, 7, P.IRON);
  b.line(13, 14, 7, 13, 16, 7, P.IRON);
  b.put(13, 14, 6, P.GOLD);
  b.put(13, 16, 6, P.GOLD);

  // Sacks dumped outside the counter.
  b.put(6, 18, 1, P.WRAP_LINEN);
  b.put(7, 18, 1, P.WRAP_LINEN_D);
  b.put(7, 18, 2, P.WRAP_LINEN);
  b.put(18, 8, 1, P.WRAP_LINEN);
  b.put(18, 9, 1, P.WRAP_LINEN_D);
  return b.done();
}

// ── 10 · Apothecary (2×2): timbered cottage, herb boxes, hanging vial sign ──

function buildApothecary(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 19; x++)
    for (let y = 0; y <= 19; y++)
      b.put(x, y, 0, jitter(x, y, 10) < 0.5 ? P.GRASS_M : P.GRASS_D);
  for (let x = 14; x <= 19; x++) b.put(x, 9, 0, P.DIRT_L); // path to the door
  for (let x = 15; x <= 19; x++) b.put(x, 10, 0, P.DIRT_L);

  // Plaster walls with a dark timber frame.
  const X0 = 1, Y0 = 2, X1 = 14, Y1 = 15;
  b.walls(X0, Y0, 1, X1, Y1, 8, P.WRAP_LINEN);
  for (const [px, py] of [[X0, Y0], [X0, Y1], [X1, Y0], [X1, Y1]] as const)
    b.box(px, py, 1, px, py, 8, P.WOOD_D);
  for (let x = X0; x <= X1; x++) b.put(x, Y1, 5, P.WOOD_D); // wall plate beams
  for (let y = Y0; y <= Y1; y++) b.put(X1, y, 5, P.WOOD_D);
  b.line(X1, 4, 1, X1, 6, 5, P.WOOD_D); // diagonal braces, +x face
  b.line(X1, 13, 1, X1, 11, 5, P.WOOD_D);
  b.line(4, Y1, 1, 6, Y1, 5, P.WOOD_D); // and on the +y face
  b.line(11, Y1, 1, 9, Y1, 5, P.WOOD_D);

  // Person-scale door (+x) with a gold latch; herb windows (+y) w/ berry boxes.
  doorway(b, 'x', X1, 8, 9, P.WOOD_DOOR, P.WOOD_D);
  b.put(X1, 9, 3, P.GOLD);
  for (const wx of [4, 9]) {
    b.put(wx, Y1, 4, P.ICE_L);
    b.put(wx + 1, Y1, 4, P.ICE_L);
    b.put(wx, Y1, 5, P.ICE_L);
    b.put(wx + 1, Y1, 5, P.ICE_L);
    b.put(wx, Y1, 3, P.WOOD_D);
    b.put(wx + 1, Y1, 3, P.WOOD_D); // box
    b.put(wx, Y1 + 1, 3, P.BERRY);
    b.put(wx + 1, Y1 + 1, 3, P.GRASS_L); // herbs spilling out
  }

  hipRoof(b, X0, Y0, X1, Y1, 9, [P.THATCH_M, P.THATCH_L, P.THATCH_M, P.THATCH_D], P.WOOD_M);
  // Chimney + gentle smoke.
  b.box(3, 5, 10, 5, 7, 16, P.STONE_D);
  b.put(3, 5, 14, P.STONE_M);
  b.put(5, 6, 17, P.SMOKE);
  b.put(6, 6, 18, P.SMOKE);

  // Hanging sign over the door: a glowing remedy vial on an iron chain.
  b.line(X1, 11, 9, 17, 11, 9, P.WOOD_D);
  b.put(17, 11, 8, P.IRON);
  b.put(17, 11, 7, P.CRYSTAL_L);
  b.put(17, 11, 6, P.CRYSTAL_M); // the vial
  b.put(17, 11, 5, P.WOOD_D); // stopper... hung upside-down, alchemist style

  // Herb garden rows out front.
  for (let y = 3; y <= 13; y++) {
    if (y === 9 || y === 10) continue; // path gap
    b.put(17, y, 0, P.DIRT_M);
    b.put(18, y, 0, P.DIRT_M);
    if (y % 2 === 1) {
      b.put(17, y, 1, P.GRASS_L);
      b.put(18, y, 1, y % 4 === 1 ? P.BERRY : P.GRASS_D);
    }
  }
  return b.done();
}

// ── 11 · Steam Engine (3×3 keystone): brass boiler, flywheel, smokestack ────

function buildSteamEngine(): Voxel[] {
  const b = vox();
  for (let x = 0; x <= 29; x++)
    for (let y = 0; y <= 29; y++)
      b.put(x, y, 0, jitter(x, y, 11) < 0.3 ? P.STONE_D : P.STONE_BASE);

  // The great brass boiler on stone saddles — the heart of the new age.
  b.box(8, 7, 1, 10, 15, 3, P.STONE_BASE);
  b.box(17, 7, 1, 19, 15, 3, P.STONE_BASE);
  cylX(b, 5, 22, 11, 7.5, 5, (x) => (x % 5 === 0 ? P.IRON : P.BRASS));
  b.put(22, 11, 7, P.COPPER); // front cap boss
  b.put(22, 11, 9, P.GOLD); // pressure gauge
  b.box(22, 11, 3, 22, 11, 5, P.IRON);
  b.put(22, 11, 3, P.EMBER); // firebox door, lit
  b.put(22, 12, 3, P.LAVA_M);
  // Steam dome + safety valve wisp.
  b.box(12, 11, 12, 15, 11, 14, P.BRASS);
  b.put(13, 11, 15, P.STEEL);
  b.put(13, 11, 16, P.SNOW_L);
  b.put(14, 10, 17, P.SNOW_L);
  // Coal heap by the firebox.
  for (let i = 0; i < 12; i++)
    b.put(23 + (i % 4), 7 + Math.floor(i / 4), 1, jitter(i, 0, 71) < 0.7 ? P.IRON : P.HULL_BURNT);
  b.put(24, 8, 2, P.IRON);

  // Flywheel: steel rim, iron spokes, hub — standing in a cut stone slot.
  for (let x = 3; x <= 17; x++)
    for (let z = 1; z <= 15; z++) {
      const d = Math.hypot(x - 10, z - 8);
      if (d > 7) continue;
      if (d > 5.6) {
        b.put(x, 20, z, P.STEEL);
        b.put(x, 21, z, P.STEEL);
      } else if (Math.abs(x - 10) <= 0.6 || Math.abs(z - 8) <= 0.6) b.put(x, 20, z, P.IRON);
      if (d < 1.4) b.put(x, 20, z, P.IRON);
    }
  b.box(9, 19, 1, 11, 22, 1, P.STONE_D); // slot bed

  // Piston block + connecting rod tying wheel to boiler.
  b.box(15, 18, 4, 21, 21, 7, P.STEEL);
  b.box(17, 18, 4, 17, 21, 7, P.IRON); // band
  b.line(11, 20, 9, 15, 20, 6, P.COPPER); // crank rod
  b.line(15, 17, 6, 13, 14, 10, P.COPPER); // steam feed
  b.line(5, 11, 12, 5, 17, 12, P.COPPER); // exhaust run
  b.line(5, 17, 12, 5, 18, 2, P.COPPER);

  // Brick smokestack with a flared base, hard at work.
  b.box(1, 1, 1, 6, 6, 2, P.ROOF_D);
  b.box(2, 2, 3, 5, 5, 3, P.ROOF_M);
  for (let z = 4; z <= 22; z++)
    b.walls(2, 2, z, 5, 5, z, z % 4 === 0 ? P.ROOF_D : P.ROOF_M);
  b.walls(2, 2, 23, 5, 5, 23, P.IRON); // cap ring
  b.box(3, 3, 24, 4, 4, 24, P.SMOKE);
  b.box(4, 3, 25, 5, 4, 26, P.SMOKE);
  b.put(6, 3, 27, P.SMOKE);
  b.put(7, 2, 28, P.ASH_L); // smoke thinning downwind

  // Spare gear + barrel dressing the yard.
  for (let x = 24; x <= 27; x++)
    for (let z = 1; z <= 4; z++) {
      const d = Math.hypot(x - 25.5, z - 2.5);
      if (d <= 2 && d > 1.1 && (x + z) % 2 === 0) b.put(x, 18, z, P.STEEL);
      else if (d < 0.8) b.put(x, 18, z, P.IRON);
    }
  tub(b, 25, 24, 1, 4, 2, P.WOOD_M, P.IRON, P.WATER_M);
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
