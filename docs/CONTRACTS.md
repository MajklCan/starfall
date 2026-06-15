# STARFALL — Module Contracts & File Ownership

Read `docs/GDD.md` first for design intent. This doc is the integration contract:
**each file has exactly one owner; never edit a file you don't own.** Phase-0 files
(types, ids, config, components, world.ts, engine ports) are FROZEN — code against them.
If a frozen API genuinely blocks you, note it in your final report instead of editing.

## Global rules (inherited from the kingdoms engine)

- `src/sim/**` is pure: **no Phaser, no DOM, no Math.random, no Date.now, no async.**
  All randomness via `world.rng` (Mulberry32). Durations = `secondsToTicks(s)`.
- Fixed 20 Hz tick. `step(world)` is deterministic for (world, inputs).
- Sim → render via append-only `world.events` / `world.soundCues` (use `pushEvent` /
  `pushSoundCue` / `pushEcho` from `types.ts`). Sim never reads them back.
- TypeScript strict (`noUnusedLocals`, `noUnusedParameters`). `npm run typecheck` must
  pass with YOUR files in place of the stubs (other stubs may still be stubs — never
  rely on un-landed behavior from someone else's module, only on signatures).
- Sim modules: vitest tests NEXT TO source (`foo.test.ts`). Pattern:
  `const world = createSimWorld(seed); world.paused = false;` → push inputs / call
  helpers → `step(world)` N times → assert. Run `npm test` before finishing.
- Files 200–400 LOC typical, 800 max — split modules rather than growing one file.
- Stub headers say which agent owns the file. Delete the ⚠ STUB banner when you land.

## Phase-0 (FROZEN)

`src/config.ts`, `src/sim/{ids,types,components,rng,world}.ts`, `src/state.ts`,
`src/render/iso.ts`, `src/render/voxel/{voxel-render,palette,model-types}.ts`,
`package.json`, `tsconfig.json`, `vite.config.ts`.

Key helpers in `world.ts` you should USE (not reimplement): `ensureMap`, `currentMap`,
`isWalkableTile`, `circleFree`, `moveCircle`, `distSq`, `switchMap`.

## Phase-1 ownership

| Agent | Owns (replace wholesale) |
|---|---|
| sim-combat | `src/sim/combat.ts` (+ `combat.test.ts`) |
| sim-enemies | `src/sim/enemies.ts` (+ `enemies.test.ts`) |
| sim-enemies-defs | `src/sim/defs/enemy-defs.ts` (+ test) |
| sim-items | `src/sim/inventory.ts`, `src/sim/defs/item-defs.ts` (+ tests) |
| sim-economy | `src/sim/buildings.ts`, `src/sim/defs/building-defs.ts` (+ tests) |
| sim-mapgen | `src/sim/map-gen.ts`, `src/sim/defs/map-defs.ts` (+ tests) |
| sim-save | `src/sim/save-load.ts` (+ test) |
| audio | `src/render/audio/**` (keep `index.ts` API: `getAudio(): AudioApi`) |
| model-player | `src/render/voxel/models/player.ts` |
| model-woods | `src/render/voxel/models/woods-enemies.ts` |
| model-snow | `src/render/voxel/models/snow-enemies.ts` |
| model-desert | `src/render/voxel/models/desert-enemies.ts` |
| model-lava | `src/render/voxel/models/lava-enemies.ts` |
| model-buildings | `src/render/voxel/models/buildings.ts` (+ `buildings-hightech.ts` if large) |
| model-props | `src/render/voxel/models/props-*.ts` (decor + nodes, split by biome) |
| model-items | `src/render/voxel/models/items.ts` (icons + projectiles) |

## Phase-2 ownership

| Agent | Owns |
|---|---|
| render-scene | `src/render/game-scene.ts`, `src/render/voxel/manifest.ts`, `src/render/terrain.ts`, `src/render/fx.ts` (as needed) |
| ui | `index.html`, `src/main.ts`, `src/ui/**` |

`src/debug/window-api.ts`: owned by render-scene in phase 2 (extend, don't break the
`GameDebugApi` surface — QA scripts rely on it).

## Module contracts (signatures already wired in world.ts — keep them)

### §combat (`src/sim/combat.ts`)
- `applySlash(world, tx, ty)` — Q. Arc per `config.PLAYER` (range/arc), damage
  `world.stats.meleeDamage`, crit `world.stats.critChance` (×2). Targets: enemies
  (`damageEnemy`), resource nodes (yield `NODE_RESOURCE[kind]` 1–3 per hit via
  `world.rng`, node hp −1; on deplete: `respawnTicks`, `nodeBroken` event + cue,
  bonus yield), CRATE/CHEST decorations within range (set `opened=true`, drop loot:
  gold + decent item-roll chance, `chestOpened` event/cue). Sets Facing from aim,
  `slashFx` event, `slash` cue, cooldown = `SLASH_COOLDOWN_S / attackSpeed`.
- `applyShoot(world, tx, ty)` — E. Spawns player projectile (`spawnProjectile`),
  damage `world.stats.rangedDamage`, kind ARROW (PLASMA_BOLT when equipped bow tier
  = PLASMA), cooldown `SHOOT_COOLDOWN_S / attackSpeed`, `bow_shoot` cue.
- `spawnProjectile(world, x, y, dirX, dirY, opts: SpawnProjectileOpts): eid`.
- `projectileSystem(world)` — integrate via `moveCircle`-free straight flight; despawn
  on `ticksLeft` 0 or unwalkable-wall hit; player projectiles hit first enemy within
  `radius + 0.25`; enemy projectiles hit player within `0.35 + 0.25`; apply damage.
- `damageEnemy(world, eid, amount, crit)` — hp−, HurtFlash, `damage` event, `enemy_hit`
  cue. No armor for enemies.
- `damagePlayer(world, amount, srcX, srcY)` — reduce by `world.stats.damageReduction`,
  HurtFlash, `damage` event (target 'player'), `player_hurt` cue. God-mode hook not
  needed (QA uses grants).
- `deathSystem(world)` — enemies hp ≤ 0: XP (level-ups per `xpForLevel`, full heal,
  `levelUp` event/cue, recompute `world.stats`), gold pile + item-drop roll
  (`dropChance`, tier from `dropTiers`, rarity weights by map difficulty:
  base [70,20,8,2]%, +difficulty×2% shifted up; boss unique = forced LEGENDARY of
  `uniqueDropDefId`) appended to `world.groundItems` (ttl `ECONOMY.LOOT_TTL_S`),
  `enemyDied` event, cue (`boss_die` + `bossKilled` event + `bossesKilled[map]=true`,
  `world.bossEid=-1` for bosses; remove from spawner alive list via spawnerIdx),
  `removeEntity`. Player hp ≤ 0: `deaths++`, `respawnTicks = RESPAWN_S`,
  `playerDied` event + cue. ECHO lines: first kill, first boss kill.

### §enemies (`src/sim/enemies.ts`)
- `enemySystem(world)` — per enemy (skip when player dead where it matters):
  IDLE/WANDER around anchor (rng wander targets, ~50% idle), player within
  `aggroRadius` → CHASE (move via `moveCircle`, def.moveSpeed), within `attackRange`
  → ATTACK (cooldown; melee → `damagePlayer`; ranged → `spawnProjectile` source 1,
  def.projectileKind/Speed). Distance from anchor > `leashRadius` → LEASH home
  (full heal, ×1.5 speed, ignore player until home). Bosses: specials on
  `special1Cd`/`special2Cd` (radial 8–12 projectile burst; slam = short telegraph
  then radius-2.2 heavy `damagePlayer` if in range), enrage < 35% hp (+40% dmg/speed,
  `boss_roar` cue, `enraged=1`). Facing updated from movement/attack dir.
- `spawnerSystem(world)` — wild maps: per zone, prune dead eids from `alive`, if
  `alive.length < maxAlive` tick `cooldown`; at 0 spawn at rng point in radius
  (walkable), reset cooldown. Boss: spawn at `bossArena` when `mapDef.boss` set,
  `!bossesKilled[mapId]`, `world.bossEid === -1`; set `world.bossEid`, `bossSpawned`
  event, `boss_roar` cue. BASE map: no-op.
- `spawnEnemy(world, kind, x, y, spawnerIdx=255): eid` — addEntity + Position/Prev/
  Facing/Health/EnemyC/HurtFlash (+BossTag for bosses), anchor=(x,y), state WANDER.
- `despawnMapEntities(world)` — removeEntity for ALL enemies + projectiles; clear
  spawner `alive` arrays on the current map. (Used by switchMap before mapId flips.)

### §items (`src/sim/inventory.ts`, `src/sim/defs/item-defs.ts`)
- ITEM_TABLE: ≥70 defs — 7 slots × 6 tiers (some slots get 2 variants per tier) +
  4 boss uniques (TREANT/FROST_GIANT/TOMB_COLOSSUS/INFERNAL_DRAKE legendaries;
  export `BOSS_UNIQUE_IDS: Record<EnemyKindIdValue, number>` for the 4 bosses).
  Keep `START_SWORD_ID`, `START_BOW_ID`, `TIER_COLORS`, `RARITY_COLORS`,
  `shopStock(era)`. Add `sellValue(def, rarity): number` (drop-only items price via
  tier). Stat curves: see GDD §7; tier ~doubles power; weapons get damage+crit+aspd,
  bows damage+projectileSpeed, gear armor/hp/ms/regen/crit spread per slot.
- `computeDerivedStats(world)` — base PLAYER.* + (level−1)×HP_PER_LEVEL/DAMAGE_PER_LEVEL
  + sum equipment stats; damageReduction = armor/(armor+50) capped 0.8; attackSpeed =
  1+Σ bonuses (≥0.4); moveSpeed/projectileSpeed etc.
- `rollItem(world, defId, forcedRarity?)` — rarity weights [70,20,8,2] unless forced;
  stats = base × RARITY_MULT × jitter 0.9–1.1 (per stat, world.rng), rounded sensibly.
- `grantStartingKit(world)` — equip rolled COMMON Crude Sword + Crude Bow.
- apply* ops: validate, mutate, recompute `world.stats`, clamp hp ≤ maxHp, events
  (`error` event on invalid), cues (`equip`/`buy`/`sell`/`potion`/`error`).
  Equip swaps with same-slot item back to the inventory slot. Potions heal
  `POTION_HEAL`/`GREATER_POTION_HEAL`, shared `POTION_COOLDOWN_S`.
  `applyBuyPotion`: cost `ECONOMY.(GREATER_)POTION_COST`, needs Apothecary built
  (greater additionally era ≥ ELECTRIC). `applyBuyItem`: def in `shopStock(world.era)`,
  needs Blacksmith built, pay goldCost, `rollItem` (rarity luck!), to inventory.
  `applyDropItem`: to `world.groundItems` at player feet.

#### Alchemy (`src/sim/defs/potion-defs.ts`) — heals, buffs, thrown flasks
- `POTION_TABLE` (data-driven, append-only ids): `kind` ∈ heal | buff | throw.
  The two original heals (ids 0/1) stay counted on `player.potions` /
  `player.greaterPotions` (save compat, `legacy` field); every other potion is
  counted in `player.potionCounts`. Helpers `potionCount` / `addPotion` route
  both stores; `shopPotions(era)` = Apothecary stock; `beltPotions(player)` =
  owned non-heal potions for HUD keys 2–6.
- Buffs: timed, folded into `computeDerivedStats` from `player.activeBuffs`
  (transient), ticked + expired by `tickBuffs` (inventory.ts, called in
  playerSystem). `applyUsePotionId` drinks heals/buffs (shared drink cooldown);
  cleanse strips burn/slow/curse. `applyBuyPotionId` is the generic shop buy.
- Thrown flasks (combat.ts): `applyThrowPotion` lobs a splash projectile
  (reuses the bomb path: burst damage + burn/slow on the first enemy or aimed
  tile), registered in `world.thrownPotions`; on burst `potionAftermath` applies
  knockback + drops a `GroundHazard` into `world.hazards`. `hazardSystem` ticks
  clouds (re-apply damage/slow/burn to enemies inside, periodic `explode` FX),
  cleared on map switch. New `ProjectileKind` FLASK_* + `HazardFlavor`
  toxic/void. Inputs: `usePotionId`, `throwPotion`, `buyPotionId`.

### §economy (`src/sim/buildings.ts`, `src/sim/defs/building-defs.ts`)
- BUILDING_TABLE: all 16 defs per GDD §6 (costs escalate per era; keystones expensive
  and demand multi-map resources + SCRAP). Keep `canAfford`/`spend`/`ERA_PRODUCTION_MULT`/
  `ROCKET_STAGES` exports.
- `canPlaceBuilding` — BASE map only, footprint tiles walkable & buildable & not
  overlapping existing buildings (track occupied rects), 1-tile gap not required.
- `applyBuild` — gate: at BASE, era ≥ eraRequired, keystone uniqueness, prereq chain
  (keystones require the previous keystone built), canAfford → spend, push Building,
  set walkability 0 under footprint, `build_place` cue; keystones: `world.era =
  unlocksEra`, `eraAdvanced` event, `era_advance` cue + ECHO line per era. Blacksmith/
  Market/Apothecary existence checks export helpers `hasBuilding(world, defId)`.
- `productionSystem` — every tick: per production building add
  `perMinute × ERA_PRODUCTION_MULT[era] / (60 × TICK_HZ)` to bank (float bank is fine,
  UI floors).
- Rocket: `applyBuildRocketStage` needs ROCKET_ASSEMBLY built; pays ROCKET_STAGES[stage]
  → stage++, `rocketStage` event + cue, ECHO lines. `applyLaunchRocket` at stage 3 →
  `victory` event, `rocket_launch` cue, `world.victory = true`.

### §mapgen (`src/sim/map-gen.ts`, `src/sim/defs/map-defs.ts`)
- `generateMap(mapId, seed)` deterministic via `new Rng(seed*31+mapId*7+1)`. Per GDD §4:
  biome tile noise (use value-noise from rng, no libs), borders unwalkable (water edge /
  ice / dunes / lava moat per biome), internal lakes/lava channels, decoration scatter
  (DENSE — 150–400 per wild map, biome-appropriate kinds incl. CRATE/CHEST 6–12),
  nodes per GDD §5 (wild: 15–30 signature; BASE: 8 trees, 6 rocks, 5 SCRAP_DEBRIS),
  4–6 spawner zones (mix of the 3 kinds, maxAlive 3–5, respawn 8–15 s), bossArena far
  corner (cleared circle r≈5), waystone + playerSpawn near map edge (BASE: center-ish
  near wreck; spawn NEVER unwalkable), BASE `buildable` (meadow area, not river/wreck),
  `wreck` anchor + blocked footprint 6×4. All spawn/node/decor positions on walkable
  tiles, min spacing so props don't z-fight. Test: determinism (same seed twice),
  walkable spawn, node counts, boss arena distance.

### §save (`src/sim/save-load.ts`)
- Round-trip: seed, tick, era, bank, buildings, rocket, bossesKilled, echoSeen, player
  (level/xp/potions/equipment/inventory instances, position, hp), mapId, rng state,
  per-map diffs (node hp/respawn, opened crates/chests) for VISITED maps, nextUid.
  Rebuild: `createSimWorld(seed)`-like fresh world → apply. Buildings re-block
  walkability. Enemies/projectiles/groundItems NOT saved (respawn naturally).
  `serializeWorld(world): string`, `deserializeWorld(json): SimWorld | null` (null on
  bad version/corrupt). Test round-trip incl. equipment stats survival.

### §audio (`src/render/audio/**`)
- Implement `AudioApi` (keep `getAudio()` + `index.ts` exports). Pure WebAudio
  synthesis — zero fetches/assets/keys. SFX: one preset per `SoundCueKind` (ids.ts —
  ALL of them), envelope+osc/noise recipes, per-kind `minIntervalMs` throttle, ≤12
  concurrent, stereo pan from `panX`. Music director: generative per-map themes
  (GDD §11 moods/scales/tempo), seeded patterns (Math.random fine here — render
  layer), bar scheduler via `frame(dtMs)` + AudioContext lookahead, combat layer
  crossfade, boss variant, victory sting. Volumes (master/music/sfx) persisted to
  localStorage `starfall.audio`. Handle pre-unlock calls gracefully (queue/skip).

### §models (phase-1 voxel families)
Export per file: `export const ENTITY_MODELS: EntityModelEntry[]` and/or
`export const STATIC_MODELS: StaticModelEntry[]` (see `voxel/model-types.ts`).
- Entity prefixes: player `vx-player` (anims idle1/move2/slash2/shoot2);
  enemies `vx-<kebab-name>` e.g. `vx-wolf`, `vx-bandit-spearman`… (anims = ENTITY_ANIMS:
  idle 1, move 2, attack 2). All 8 FACINGS_8. Rig like kingdoms `dark-villager.ts`
  (forward/side/z local frame + FACING_VECTOR rotation; fixed BAKE_BOUNDS so frames
  don't slide). Regular humanoids ≈ villager size (12–15 z), wolves low+long, bosses
  ~2× volume, voxelW 4 (regular) / 5–6 (boss), originY ≈ 0.85.
- Static keys: decor `vx-decor-<DecorKind number>` for ALL 32 DecorKind ids (+ a
  `vx-decor-29-open` opened-chest variant, and `-open` for 28); nodes
  `vx-node-<NodeKind number>` for all 8 + `-depleted` variant each; buildings
  `vx-bld-<BuildingDefId number>` for all 16 (wreck = broken hull + nav lights, sized
  to footprints ~tile scale: footprint w×h tiles ≈ (w×10)×(h×10) voxels at voxelW 5;
  rocket assembly gets `-stage1..3` variants + `vx-rocket` standalone);
  items `vx-item-<modelKind>-<tier>` for modelKinds sword/bow/helmet/armor/boots/
  ring/amulet × tiers 0–5 (tier materials: scrap-wood → iron → steel → crystal →
  obsidian → plasma incl. glow voxels), originY 0.5, small (≤12³) — these are icons;
  projectiles `vx-proj-<ProjectileKind number>` 0–5, tiny (≤6 voxels long), originY 0.5.
- Palette ONLY from `palette.ts`. Distinct silhouettes per enemy; humans get team-less
  medieval gear; fantasy per GDD names. Aim for personality: banners, fur, glow accents.

### §render (phase 2, `src/render/game-scene.ts` & co.)
Bake all manifests (aggregate every model file's exports in `voxel/manifest.ts`),
terrain bake per biome (kingdoms `terrain.ts` approach: one texture per map from
tiles; lava/water animated by 2-frame tint pulse is enough), camera follows player
(lerp), depth = screen y, Position↔PrevPosition lerp, input capture (WASD/Q/E/1/F/
B/I/Esc + pointer aim/cursor), pushes SimInputs via `state.enqueueInput`, drains
events → floating damage numbers, slash arc fx, hurt flashes, pickup glints, level-up
ring; enemy HP micro-bars (only damaged), boss DOM bar hook, ground item sprites with
rarity glow, building/node/decor sprites (depleted swap), waystone beacon, save/load
(`save-load.ts` + localStorage + autosave 30 s), `?inspect=<model>` QA route like
kingdoms, window-api extension (`spawnEnemy`, `killBoss`, `screenshotMarker`…).

### §ui (phase 2, `index.html`, `src/main.ts`, `src/ui/**`)
DOM HUD per GDD: top-left HP/XP/level + potion count; top resource bar (8, icons);
bottom-center hotkey hints; right side panels (Tab inventory paper-doll + 24 grid +
stat sheet + tooltips with TIER/RARITY colors; B build menu with costs/era locks +
placement mode with green/red ghost via `canPlaceBuilding`; shop panels for
Blacksmith/Market/Apothecary on F; travel panel on F at waystone (5 map cards with
difficulty/boss status); tech-tree/era panel on F at wreck; rocket panel at assembly).
Boss HP bar top-center. ECHO toast queue (typewriter ok). Death overlay + respawn
count. Victory screen (stats + restart). Pause on Esc menu (resume/save/new game/
volumes). Item icons: `scene.textures.getBase64('vx-item-…')` → `<img>`. Title splash
with "click to start" (audio unlock + `world.paused=false`).

## QA hooks

- `window.__GAME__` (see `src/debug/window-api.ts`): state, grants, teleport, travel.
- Dev server: `npm run dev` → http://localhost:5174.
- `?seed=123` supported by render boot (default 0xfa11).
