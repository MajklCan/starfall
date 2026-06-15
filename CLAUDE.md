# CLAUDE.md

## Project

**STARFALL** — a WASD action-RPG. A starship engineer crash-lands on a medieval alternate
Earth and rebuilds the human tech tree (steam engine → rocket). Stack: **Phaser 4 + Vite +
TypeScript + bitECS**, voxel-baked sprites, fully procedural WebAudio (no art/audio assets).

## Commands

```bash
npm run dev        # Vite dev server on http://localhost:5174
npm run build      # tsc -b && vite build
npm run preview    # preview the production build
npm test           # vitest run (one-shot)
npm run test:watch # vitest watch
npm run typecheck  # tsc -b --noEmit
```

TypeScript is `strict` with `noUnusedLocals`/`noUnusedParameters` — unused vars fail the build.

## Architecture

Three layers, separated by path alias. Keep the boundaries — that separation is the design.

- **`@sim` (`src/sim/`)** — Headless game logic. Pure & deterministic: **no Phaser, no DOM, no
  async, never `Math.random`**. All randomness goes through `world.rng` (Mulberry32, seeded);
  all durations are in ticks. The whole sim is a fixed **20 Hz** `step(world)` loop
  (`SIM.TICK_HZ` in `src/config.ts`). Determinism is the contract that makes save/load and
  replay work — don't break it.
- **`@render` (`src/render/`)** — Phaser 4 scene. Runs an accumulator that calls `step()` at
  20 Hz while drawing at 60 Hz (interpolates `Position`↔`PrevPosition`). Bakes voxel models to
  isometric pixel-art textures at boot, syncs sprites, draws terrain/decor/FX, plays procedural
  audio. Reads world snapshots; never mutates sim state directly.
- **`@ui` (`src/ui/`)** — DOM overlay on its own rAF loop. Reads world snapshots, enqueues
  inputs onto `world.inputs`, renders HUD/panels/toasts, aligns to the letterboxed canvas.
- **`@debug` (`src/debug/`)** — Dev-only QA affordances (`window.__DEBUG__`). Not shipped.

`src/config.ts` holds frozen tuning constants (`as const`): `SIM`, `RENDER`, `PLAYER`,
`DIFFICULTY`, `ECONOMY`, `POTIONS`, `EFFECTS`. `src/state.ts` is the global bridge (world
handle, event bus, icon providers, placement mode) that decouples sim from render/UI.

**Boot flow:** `index.html` → `src/main.ts` (boots Phaser `GameScene` + `initUi()`) →
`createSimWorld(seed)` spawns the player paused → render scene drives `step()`.

### Data-driven defs

Game content lives in tables under `src/sim/defs/`: `enemy-defs`, `item-defs`, `map-defs`,
`potion-defs`, `building-defs`. Defs are immutable data; per-instance state lives on `SimWorld`
arrays or ECS components. To add/tune content, edit the table — not the systems.

### Voxel rendering

Models in `src/render/voxel/models/` are TypeScript voxel builders (`build(facing, anim, frame)
=> Voxel[]`). `manifest.ts` bakes them all to textures at boot via `voxel-render.ts`;
`palette.ts` is the shared color palette for cross-biome consistency. No image files.

## Testing

Vitest, with `*.test.ts` **colocated** next to source. Coverage is concentrated in `src/sim/`
(deterministic, easy to test); render/UI are verified by playing. Test pattern: create a world,
push inputs, `step()` N ticks, assert on world state.

```ts
const world = createSimWorld(seed);
world.paused = false;
world.inputs.push({ kind: 'move', dx: 1, dy: 0 });
step(world);
// assert on world.player, world.bank, etc.
```

## Docs

- `docs/GDD.md` — game design: fiction, core loop, controls, the 5 maps/biomes, resources,
  progression. Read for *intent*.
- `docs/CONTRACTS.md` — module ownership and frozen API contracts between layers. Read before
  changing a shared/frozen module (config, ids, types, components, rng, world, iso, voxel core).

## Response format

Always end every response with:

1. **One sentence** reviewing my ask from the last prompt (restate what I was actually asking for).
2. A **1–3 bullet point** summary of what was done.

Emoji conventions for the summary bullets:

- ✅ — shipped / done / verified working
- 🚧 — in progress or partially done
- ❓ — open question or decision needed from me
- ⚠️ — caveat, risk, or something to watch out for
- ⏭️ — deferred / next step / out of scope for now

Keep it short — this is a sign-off, not a second response.
