/**
 * Upstream data sources.
 *  - odota/dotaconstants: heroes, items, abilities, patches (JSON, updated per game patch)
 *  - dotabuff/d2vpkr: files extracted from the Dota 2 VPK (items_game.txt, localization, hero scripts)
 */
const DC = 'https://raw.githubusercontent.com/odota/dotaconstants/master/build';
const VPK = 'https://raw.githubusercontent.com/dotabuff/d2vpkr/master/dota';

export const SOURCES = {
  heroes: `${DC}/heroes.json`,
  heroAbilities: `${DC}/hero_abilities.json`,
  abilities: `${DC}/abilities.json`,
  abilityIds: `${DC}/ability_ids.json`,
  items: `${DC}/items.json`,
  patch: `${DC}/patch.json`,
  itemsGame: `${VPK}/scripts/items/items_game.txt`,
  itemsEnglish: `${VPK}/resource/localization/items_english.txt`,
  itemsRussian: `${VPK}/resource/localization/items_russian.txt`,
  heroScript: (npcName: string) => `${VPK}/scripts/npc/heroes/${npcName}.txt`,
} as const;

/** Steam CDN locations for images. Tried in order; first success is cached locally. */
export const IMAGE_CDN = {
  hero: (shortName: string) => [
    `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/${shortName}.png`,
    `https://cdn.akamai.steamstatic.com/apps/dota2/images/dota_react/heroes/${shortName}.png`,
  ],
  item: (key: string) => [
    `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/items/${key}.png`,
    `https://cdn.akamai.steamstatic.com/apps/dota2/images/dota_react/items/${key}.png`,
  ],
  ability: (key: string) => [
    `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/abilities/${key}.png`,
    `https://cdn.akamai.steamstatic.com/apps/dota2/images/dota_react/abilities/${key}.png`,
  ],
  econ: (imageInventory: string) => [
    `https://cdn.cloudflare.steamstatic.com/apps/570/icons/${imageInventory}.png`,
    `https://cdn.akamai.steamstatic.com/apps/570/icons/${imageInventory}.png`,
    `https://steamcdn-a.akamaihd.net/apps/570/icons/${imageInventory}.png`,
  ],
} as const;
