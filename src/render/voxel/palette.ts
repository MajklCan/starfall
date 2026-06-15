/**
 * Shared voxel palette (ported from kingdoms, extended for STARFALL biomes +
 * sci-fi salvage). ALL models pull colors from here so materials read
 * consistently across the five maps. Never hardcode hex in model files.
 */

export const PALETTE = {
  // Sandstone (warm — never gray)
  STONE_L: 0xd4c096,
  STONE_M: 0xb89e74,
  STONE_D: 0x86694a,
  STONE_BASE: 0x6f5c44,

  // Wood
  WOOD_L: 0xa07442,
  WOOD_M: 0x6f4a26,
  WOOD_D: 0x4a3018,
  WOOD_DOOR: 0x3a2410,

  // Terracotta roof tiles
  ROOF_L: 0xd05a40,
  ROOF_M: 0xa83b25,
  ROOF_D: 0x751a18,
  ROOF_RIDGE: 0x4f1014,

  // Thatch
  THATCH_L: 0xd9b76e,
  THATCH_M: 0xa68850,
  THATCH_D: 0x6e562e,

  // Detail metals
  IRON: 0x2c2418,
  GOLD: 0xc89c2c,
  STEEL: 0x9aa0a8,
  COPPER: 0xb4683a,
  BRASS: 0xc9a14a,

  // Ground / terrain
  GRASS_L: 0x6a8c40,
  GRASS_M: 0x547034,
  GRASS_D: 0x3e5828,
  DIRT_L: 0x9c7848,
  DIRT_M: 0x7e5a32,
  DIRT_D: 0x563c20,
  SAND_L: 0xe6cf94,
  SAND_M: 0xc4ab70,
  SAND_D: 0xa08c54,
  SNOW_L: 0xf4fbff,
  SNOW_M: 0xdcecf4,
  SNOW_D: 0xb7c9d3,
  SNOW_SHADOW: 0x8ea8b8,
  ICE_L: 0xbde8f0,
  ICE_M: 0x83bfd4,
  ICE_D: 0x4c8096,
  WATER_L: 0x4c8cb4,
  WATER_M: 0x346e98,
  WATER_D: 0x1f4870,
  WATER_FOAM: 0xa8d4e0,

  // Volcanic
  ASH_L: 0x6e6660,
  ASH_M: 0x4e4844,
  ASH_D: 0x322e2c,
  BASALT_L: 0x5a5258,
  BASALT_M: 0x3e383e,
  BASALT_D: 0x282328,
  LAVA_BRIGHT: 0xffd23e,
  LAVA_L: 0xff8c1a,
  LAVA_M: 0xe04f10,
  LAVA_D: 0x8c1e08,
  OBSIDIAN_L: 0x4a4458,
  OBSIDIAN_M: 0x2e2a3c,
  OBSIDIAN_D: 0x1a1726,
  OBSIDIAN_SHEEN: 0x7a6f9e,
  EMBER: 0xff6a2a,
  SMOKE: 0x57514e,

  // Resources
  TREE_TRUNK_L: 0x6f4a26,
  TREE_TRUNK_D: 0x4a2e16,
  TREE_CANOPY_L: 0x4c8836,
  TREE_CANOPY_M: 0x356220,
  TREE_CANOPY_D: 0x254416,
  PINE_CANOPY_L: 0x3c6b46,
  PINE_CANOPY_D: 0x244430,
  GOLD_ORE: 0xe8b923,
  GOLD_ORE_D: 0x9c7a18,
  STONE_ORE_L: 0xb0aea4,
  STONE_ORE_M: 0x8c8a82,
  STONE_ORE_D: 0x5c5a52,
  IRON_ORE_L: 0xa88a78,
  IRON_ORE_D: 0x6e5648,
  CRYSTAL_L: 0xa8e8ff,
  CRYSTAL_M: 0x5cb8e8,
  CRYSTAL_D: 0x2a78b0,
  SULFUR_L: 0xe8d44a,
  SULFUR_M: 0xb8a020,
  SULFUR_D: 0x7a6a10,
  BERRY: 0xc02038,
  BERRY_D: 0x801020,

  // Bodies / clothing
  SKIN: 0xe0b088,
  SKIN_D: 0xa07858,
  SKIN_PALE: 0xcfd8e8,
  SKIN_GREEN: 0x7a9a4a,
  HAIR_BROWN: 0x6c4424,
  TUNIC_BROWN: 0x8a6638,
  TUNIC_GREEN: 0x4c6e34,
  TUNIC_RED: 0x8c342c,
  TUNIC_BLACK: 0x2a2226,
  FUR_GRAY: 0x8a8276,
  FUR_GRAY_D: 0x5c564e,
  FUR_WHITE: 0xe8eef2,
  FUR_WHITE_D: 0xb8c4cc,
  BONE: 0xe2d8bc,
  BONE_D: 0xa89c7c,
  WRAP_LINEN: 0xcdbf9a,
  WRAP_LINEN_D: 0x96885f,
  LEATHER: 0x7a4a2a,
  LEATHER_D: 0x4a2818,
  MAIL: 0x8c8a90,
  MAIL_D: 0x60606a,
  BOOTS: 0x3a2410,
  BOW_WOOD: 0x8a5a2c,
  ARROW_SHAFT: 0xc4a06a,
  FLETCHING: 0xe8dcc0,
  SWORD_BLADE: 0xc0c4d0,
  SWORD_HILT: 0x4a3018,
  SHIELD_WOOD: 0x6f4a26,

  // STARFALL sci-fi (the Prométheus, Kael's suit, plasma tier, ECHO)
  HULL_L: 0xc8d2dc,
  HULL_M: 0x96a2b0,
  HULL_D: 0x5e6a78,
  HULL_BURNT: 0x3a3a40,
  SUIT_NAVY: 0x2a3e5c,
  SUIT_NAVY_D: 0x1b2a40,
  SUIT_ACCENT: 0x3fc1c9,
  VISOR_CYAN: 0x52e0e8,
  ECHO_CYAN: 0x3fe0d0,
  PLASMA_CORE: 0x6ef0ff,
  PLASMA_GLOW: 0xb8f8ff,
  WARNING_ORANGE: 0xe8862a,
  NAV_LIGHT_RED: 0xff3b30,
  NAV_LIGHT_GREEN: 0x34d058,
  CABLE_DARK: 0x22262c,
  SOLAR_BLUE: 0x2a4a8c,

  // Mawgrove jungle (deep canopy greens, lianas, toxic spores, mossy ruin)
  JUNGLE_CANOPY_L: 0x3e7a2e,
  JUNGLE_CANOPY_M: 0x265a1c,
  JUNGLE_CANOPY_D: 0x163a12,
  JUNGLE_FERN_L: 0x6cb83a,
  JUNGLE_FERN_M: 0x4a9028,
  JUNGLE_FERN_D: 0x2e6418,
  JUNGLE_BARK_L: 0x7a6244,
  JUNGLE_BARK_M: 0x55432c,
  JUNGLE_BARK_D: 0x36281a,
  VINE_GREEN: 0x4c7e36,
  VINE_GREEN_D: 0x2c521f,
  MOSS_L: 0x6e9a3a,
  MOSS_M: 0x4a7026,
  MOSS_D: 0x2f4c18,
  FUNGAL_CAP: 0x7a8a3e,
  FUNGAL_CAP_D: 0x4e5a24,
  FUNGAL_VIOLET: 0x6a4a86,
  FUNGAL_VIOLET_D: 0x432c58,
  FUNGAL_GLOW: 0xc8f06a,
  IDOL_STONE_L: 0x9a948a,
  IDOL_STONE_M: 0x726c62,
  IDOL_STONE_D: 0x4a463e,

  // Mawgrove fauna (panther coat, predator eyeshine, mawvine maw, korrgax ape)
  PANTHER_L: 0x36462e, // top-lit dappled flank (green cast)
  PANTHER_M: 0x222c1e, // coat mid — near-black with a green cast
  PANTHER_D: 0x121810, // deepest shadow / rosette spots
  AMBER_EYE: 0xf2a82c, // predator eyeshine
  MAW_FLESH: 0x9c424e, // mawvine gullet flesh
  MAW_FLESH_D: 0x661f2c, // gullet shadow / throat
  APE_FUR: 0x36363c, // korrgax silverback dark grey
  APE_FUR_D: 0x202024, // ape shadow
  APE_SILVER: 0x8e9098, // silver saddle along the back
  APE_CHEST: 0xc6c2ba, // pale broad chest
  APE_SKIN: 0x463a38, // dark face / knuckle skin
} as const;
