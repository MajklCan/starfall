# STARFALL — Game Design Document

*One-line pitch:* You are the sole survivor of a crashed starship from future Earth, stranded on
**Aerthos** — an alternate Earth frozen in a mythic middle age. Fight through four hostile
biomes, salvage and harvest, build your crash-site into an industrial base, and rebuild the
entire human tech tree — steam engine → factory → power plant → datacenter → **rocket** — to
take to the sky again.

Built on the **kingdoms engine**: Phaser 4 (render only) + bitECS (sim) + TypeScript strict +
Vite + Vitest, deterministic fixed-tick sim, voxel-baked isometric pixel-art sprites,
DOM-overlay HUD, procedural WebAudio (no assets, no API keys).

---

## 1. Fiction

Mission engineer **Kael Veyra** of the survey ship *Prométheus* wakes in the smoking wreck of
the ship's command module, in a green valley on a world that looks like Earth — but the stars
are wrong and the locals fight with iron and sorcery. The ship's AI core, **ECHO**, survived in
a salvaged data-slate and speaks to Kael through the HUD. The orbital return window doesn't
exist anymore: the only way home is to *build* a way home. ECHO holds the blueprints of human
industry; Aerthos holds the raw materials — guarded by wolves, raiders, cults, and things that
should not exist. Rebuild the tech tree. Build the rocket. Lead this planet into the future or
leave it behind.

ECHO delivers flavor lines via HUD toasts on key events (first kill, era unlock, boss kill,
low HP, rocket milestones). No voice acting — text only, synthesized "comm blip" underneath.

## 2. Core loop

1. **Venture** into a wild map (woods / snow / desert / lava — ascending difficulty).
2. **Fight** (Q melee, E ranged at cursor) and **harvest** resource nodes with Q.
3. **Loot** gold + equipment drops; fill the inventory.
4. **Return** to base (Waystone travel) → **build** production buildings, **buy/equip** better
   gear, **advance the era** by constructing tech keystones.
5. New era → better shop stock, faster production, access to deeper maps' demands → kill each
   map's **unique boss** (once per save) → finish the **Rocket** → victory.

Death is soft: respawn at base with everything kept (ECHO "reconstitutes" you — nanomed bay in
the wreck). Difficulty pressure comes from the wild maps themselves.

## 3. Controls

| Input | Action |
|---|---|
| **WASD** | Move (screen-relative, free 8-direction movement, not tile-locked) |
| **Q** | Melee slash — arc toward cursor, damage from Weapon slot |
| **E** | Fire projectile at cursor, damage from Bow slot |
| **1** | Drink best healing brew |
| **2**–**6** | Utility belt — drink a buff tonic, or hurl a thrown flask at the cursor |
| **I** / **Tab** | Inventory / character panel |
| **B** | Build menu (base map only) |
| **F** | Interact (Waystone = travel panel, Blacksmith/Market/Apothecary = shop, Ship wreck = tech tree, Rocket Assembly = rocket panel) |
| **Esc** | Close panel / pause |

Mouse aims; the player character faces the cursor while attacking, else faces move direction.

## 4. Maps (5)

All maps are isometric voxel-tile terrain (64×32 diamond), baked to one terrain texture.
Each wild map: themed terrain + decorations, 3 regular enemy kinds + 1 unique boss (killable
once per save, persisted), themed resource nodes, ambient spawner zones that keep trash
enemies topped up, a **Waystone** near the entrance for travel, and scattered chests/crates
with loot. Travel is free from any Waystone (fiction: ECHO's matter-bridge).

| id | Name | Biome | Difficulty | Signature resources | Enemies (regular ×3) | Boss |
|---|---|---|---|---|---|---|
| 0 | **Crash Site** | temperate meadow, river, the wrecked *Prométheus* | safe (no enemies) | wood, stone, scrap debris | — | — |
| 1 | **Greenwood** | dense forest, glades | ★ | wood, stone | Wolf, Bandit Spearman, Goblin Shaman | **Elderwood Treant** |
| 2 | **Frostpeak** | snowfield, ice spikes, frozen lake | ★★ | iron, crystal | Frost Wolf, Northman Raider, Ice Wraith | **Frost Giant Jarl** |
| 3 | **Sunscorch** | desert, dunes, ruins of an older dynasty | ★★★ | sulfur, gold nodes | Dune Marauder, Giant Scarab, Mummy Guardian | **Tomb Colossus** |
| 4 | **Cinderdeep** | volcanic waste, lava channels, obsidian | ★★★★ | obsidian | Fire Imp, Ash Cultist, Magma Golem | **Infernal Drake** |

Enemy mix per user direction: human soldiers (Bandit Spearman, Northman Raider, Dune Marauder,
Ash Cultist) interleaved with Metin2-style fantasy creatures (wolves, wraiths, golems, drake).

Map sizes: Crash Site 48×48; wild maps 72×72. Wild map layouts are generated from the world
seed (deterministic per save): biome terrain variation, walkability (water/lava/spires
unwalkable), decoration scatter, node placement, 4–6 spawner zones, boss arena in the far
corner from the entrance.

## 5. Resources (8)

| id | Resource | Main source | Used for |
|---|---|---|---|
| 0 | **Gold** | enemy drops, selling loot, desert gold nodes | shop purchases, building costs |
| 1 | **Wood** | Greenwood trees, Lumber Mill | early buildings, steam era |
| 2 | **Stone** | rocks (base/woods), Stone Quarry | buildings |
| 3 | **Iron** | Frostpeak veins, Iron Mine | steam/industrial era, mid gear |
| 4 | **Crystal** | Frostpeak spires, Crystal Extractor | electric era, energy gear |
| 5 | **Sulfur** | Sunscorch vents, Sulfur Still | industrial chemistry, explosives-tier gear |
| 6 | **Obsidian** | Cinderdeep shards, Obsidian Bore | information era, heat shielding, top gear |
| 7 | **Scrap** | ship debris at base, Salvage Yard, rare drops | every tech keystone (recovered future tech) |

Harvesting: resource **nodes** have HP; Q-slashing them yields the resource per hit, node
depletes and respawns after a timer. Production buildings trickle resources passively per sim
tick (idle-game style; fiction = ECHO's repaired worker drones).

## 6. Base building

Open the build menu (B) at the Crash Site. Buildings are placed freely on walkable, buildable
ground (footprint collision-checked vs terrain, other buildings, the wreck). Costs are paid
from the resource bank instantly; buildings work immediately (no construction time — the pace
lives in resource acquisition, not waiting).

### Production buildings

| Building | Era req | Produces |
|---|---|---|
| Lumber Mill | Medieval | Wood |
| Stone Quarry | Medieval | Stone |
| Salvage Yard | Medieval | Scrap |
| Iron Mine | Steam | Iron |
| Crystal Extractor | Industrial | Crystal |
| Sulfur Still | Industrial | Sulfur |
| Obsidian Bore | Electric | Obsidian |

Multiple copies allowed; later eras raise all production rates (×1 / ×1.5 / ×2 / ×3 / ×4 / ×5).

### Utility buildings

| Building | Era req | Function |
|---|---|---|
| Blacksmith | Medieval | Item shop — stock = items of unlocked tiers (era-gated) |
| Market | Medieval | Sell inventory items for gold; buy potions in bulk |
| Apothecary | Medieval | Alchemy: healing brews, timed buff tonics (Rage/Swift/Stoneskin/Panacea/Focus), and thrown area-effect flasks (Firebomb, Cryo, Plague, Thunderclap, Singularity) — stock grows with the era |

### Tech keystones (the human tech tree — each unlocks the next era, build once)

| Keystone | Unlocks era | Cost flavor |
|---|---|---|
| **Steam Engine** | Steam | wood + stone + scrap |
| **Factory** | Industrial | iron + wood + scrap |
| **Power Plant** | Electric | iron + crystal + sulfur + scrap |
| **Datacenter** | Information | crystal + obsidian + scrap |
| **Rocket Assembly** | Space | obsidian + iron + crystal + scrap |

The **Rocket** itself is built at the Rocket Assembly in 3 staged resource dumps
(Hull → Guidance → Fuel), each a large multi-resource payment. After stage 3: **LAUNCH**
button → launch sequence → victory screen (stats: playtime ticks, kills, bosses, deaths).

The wrecked ship (pre-placed, indestructible) is the tech-tree/era status panel (F).

## 7. Items & character (Shakes & Fidget / Metin2 style)

**7 equipment slots:** Weapon (melee), Bow (ranged), Helmet, Armor, Boots, Ring, Amulet.
**Inventory:** 24 grid slots. **Potions:** the satchel is separate from the grid — heals on hotkey 1, and a utility belt of buff tonics + thrown flasks on hotkeys 2–6 (flasks lob at the cursor and burst into area effects, some leaving lingering hazard clouds).

**Tiers** (era-themed, ~each slot has one item per tier): Crude → Iron → Steel → Crystal →
Obsidian → **Plasma** (Space-era sci-fi gear forged from ship tech). Tier availability in the
Blacksmith is era-gated; drops are map-difficulty-gated.

**Rarity** rolls on drop/purchase: Common ×1.0, Rare ×1.25, Epic ×1.55, Legendary ×2.0 on all
stats (purchases roll too — gambling a bit of excitement into the shop, S&F style).

**Stats:** Weapons: damage, attack-speed bonus, crit chance. Bows: damage, projectile speed.
Gear: armor (flat damage reduction with diminishing %), +max HP, +move speed, +crit, +HP regen.
Each map's boss drops a guaranteed unique **Legendary** (e.g. Treant's Heartwood Bow).

**Player:** level 1–30, XP from kills, level-up grants +6 max HP +1 base damage, full heal.
Base stats: 100 HP, 0.5 HP/s regen (×4 at Crash Site), melee 10, ranged 6.
Starting kit: **Crude Sword + Crude Bow equipped**, nothing else, 0 resources.

## 8. Combat

- **Q — slash:** 120° arc, range 1.6 tiles, toward cursor; cooldown 0.5 s ÷ attack speed.
  Hits all enemies + nodes in arc. Knockback nudge 0.3 tiles. Crit ×2 damage.
- **E — shot:** projectile (speed from bow, default 9 tiles/s, range ~8 tiles), cooldown 0.9 s;
  first impact hits.
- **Enemies:** melee chasers (wolves, golems…), ranged (shamans, raider axes, cultist fire),
  all with: wander near anchor → aggro radius → chase → attack with cooldown → leash back when
  too far (heal on reset). Contact damage none — only attacks deal damage.
- **Bosses:** big HP, top-of-screen DOM health bar, two special moves on timers
  (radial projectile burst + heavy AoE slam telegraphed by a sim event), enrage <35% HP
  (+40% speed/damage). Killable **once per save**; arena stays empty afterward.
- Damage numbers float (render-side, from sim events). Hurt flash. XP orbs implicit
  (auto-grant on kill); gold/items drop as ground pickups with magnet radius 1.2 tiles.

## 9. Sim architecture (engine reuse)

Deterministic fixed **20 Hz** tick exactly like kingdoms: `step(world)` pure vs (world,
inputs); single Mulberry32 RNG; sim never touches Phaser/DOM/Math.random/Date. Render
interpolates Position↔PrevPosition at 60 fps. Input flows render→`world.inputs[]`→drained in
step. Sim emits `world.events[]` (render FX/UI) + `world.soundCues[]` (audio) append-only per
tick. bitECS components for mobile entities (player/enemies/projectiles); plain serializable
state for bank/inventory/buildings/maps. Only the **current map's** entities exist; travel
despawns and (re)spawns via per-map persistent runtime state (node depletion, boss-killed).

Save: localStorage, versioned, auto-save 30 s + on travel; full round-trip tested.

## 10. Art direction

Voxel-baked isometric pixel art, same painter/bake pipeline as kingdoms (top + 2 side faces,
88%/72% shading, painter-sorted, `generateTexture`). Shared `PALETTE` extended with biome +
sci-fi tones (snow/ice/sand already present; add lava, obsidian, hull-chrome, plasma, ECHO
cyan). The *Prométheus* wreck is the visual anchor of the base: broken hull arc, exposed ribs,
blinking nav lights (2-frame bake). Player reads "future castaway": navy flight suit, chrome
shoulder, cyan visor strip — silhouette must stay knight-compatible so medieval gear reads.
Every decoration kind from §4 gets a model — maps should feel dressed, not empty: trees (3
kinds + snowy/dead/charred), stumps, bushes, flowers, mushrooms, rocks, ice spikes,
snowdrifts, cacti (2), dunes bones, ruin pillars/walls, palms, lava rocks, vents, craters,
chests, crates, ship debris (3 kinds), fences/banners at base. Items get voxel-baked sprite
icons (shown in DOM UI via `textures.getBase64`).

## 11. Audio (procedural, zero assets, zero keys)

Runtime WebAudio synthesis only.
- **SFX synth:** envelopes + oscillators + filtered noise presets (slash whoosh, bow twang,
  impact thuds, pickup chimes, potion gulp, UI ticks, boss roar = pitched-down FM growl,
  rocket rumble). Triggered from `world.soundCues` via a cue→preset map; per-cue
  `minIntervalMs` throttling and global concurrency cap (kingdoms AudioManager pattern).
- **Music director:** generative, per-map themes — mode/scale, tempo, instrumentation
  (woods: dorian folk pluck + flute pad; snow: slow lydian bells + airy pad; desert: phrygian
  drone + hand-drum; lava: low minor ostinato + percussion; base: gentle major-pentatonic
  "workshop" theme with mechanical ticks). Bar-by-bar pattern generation from a seeded RNG,
  combat layer (drums + bass intensity) crossfades in while enemies aggro; boss = half-step
  darker variant, faster. Master/music/sfx volume sliders persisted in localStorage.

## 12. Out of scope (v0.1)

Quest arcs/NPC dialogue trees, multiplayer, minimap, gamepad, mobile, difficulty settings,
item crafting (shop+drops only), food/hunger. The tech tree IS the quest for now.
