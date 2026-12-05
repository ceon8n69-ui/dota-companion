/** Catalog taxonomy shared by the parser, repositories and UI. */

export const RARITIES = [
  { id: 'arcana', rank: 8, label: 'Arcana', color: '#ADE55C' },
  { id: 'immortal', rank: 7, label: 'Immortal', color: '#E4AE39' },
  { id: 'ancient', rank: 6, label: 'Ancient', color: '#EB4B4B' },
  { id: 'legendary', rank: 5, label: 'Legendary', color: '#D32CE6' },
  { id: 'mythical', rank: 4, label: 'Mythical', color: '#8847FF' },
  { id: 'rare', rank: 3, label: 'Rare', color: '#4B69FF' },
  { id: 'uncommon', rank: 2, label: 'Uncommon', color: '#5E98D9' },
  { id: 'common', rank: 1, label: 'Common', color: '#B0C3D9' },
  { id: 'seasonal', rank: 0, label: 'Seasonal', color: '#FFF34F' },
] as const;

export type RarityId = (typeof RARITIES)[number]['id'];

export const RARITY_RANK: Record<string, number> = Object.fromEntries(RARITIES.map((r) => [r.id, r.rank]));

export const COSMETIC_TYPES = [
  { id: 'wearable', label: 'Экипировка героя' },
  { id: 'persona', label: 'Персона' },
  { id: 'bundle', label: 'Набор' },
  { id: 'taunt', label: 'Насмешка' },
  { id: 'effect', label: 'Эффекты' },
  { id: 'courier', label: 'Курьер' },
  { id: 'ward', label: 'Вард' },
  { id: 'announcer', label: 'Комментатор' },
  { id: 'terrain', label: 'Ландшафт' },
  { id: 'loading_screen', label: 'Загрузочный экран' },
  { id: 'music', label: 'Музыка' },
  { id: 'hud', label: 'Интерфейс' },
  { id: 'cursor', label: 'Курсоры' },
  { id: 'versus_screen', label: 'Экран противостояния' },
  { id: 'map_unit', label: 'Крипы, башни, Рошан' },
  { id: 'misc', label: 'Разное' },
] as const;

export type CosmeticType = (typeof COSMETIC_TYPES)[number]['id'];

const EFFECT_PREFABS = new Set([
  'teleport_effect',
  'blink_effect',
  'streak_effect',
  'kill_effect',
  'death_effect',
  'head_effect',
  'map_effect',
  'courier_effect',
  'weather',
  'emblem',
]);
const MAP_UNIT_PREFABS = new Set([
  'radiantcreeps',
  'direcreeps',
  'radianttowers',
  'diretowers',
  'radiantsiegecreeps',
  'diresiegecreeps',
  'roshan',
  'tormentor',
  'ancient',
]);
/** Not cosmetics: tools, tickets, chests, stickers, gems, recipes, cards... */
export const EXCLUDED_PREFABS = new Set([
  'tool',
  'league',
  'sticker',
  'sticker_capsule',
  'treasure_chest',
  'retired_treasure_chest',
  'key',
  'socket_gem',
  'dynamic_recipe',
  'emoticon_tool',
  'passport_fantasy_team',
  'player_card',
  'pennant',
  'showcase_decoration',
  'modifier',
  'item',
]);

export function classifyCosmetic(prefab: string, slot: string | null, hasHero: boolean): CosmeticType | null {
  if (EXCLUDED_PREFABS.has(prefab)) return null;
  if (prefab === 'bundle') return 'bundle';
  if (prefab === 'courier' || prefab === 'courier_wearable') return 'courier';
  if (prefab === 'ward') return 'ward';
  if (prefab === 'announcer' || slot === 'announcer' || slot === 'mega_kills') return 'announcer';
  if (prefab === 'terrain') return 'terrain';
  if (prefab === 'loading_screen') return 'loading_screen';
  if (prefab === 'music') return 'music';
  if (prefab === 'taunt' || slot === 'taunt' || slot?.startsWith('taunt_persona')) return 'taunt';
  if (prefab === 'hud_skin') return 'hud';
  if (prefab === 'cursor_pack') return 'cursor';
  if (prefab === 'versus_screen') return 'versus_screen';
  if (EFFECT_PREFABS.has(prefab)) return 'effect';
  if (MAP_UNIT_PREFABS.has(prefab)) return 'map_unit';
  if (slot === 'persona_selector') return 'persona';
  if (slot && (slot === 'ambient_effects' || slot.startsWith('ambient_effects_') || slot.startsWith('ability_effects')))
    return 'effect';
  if (prefab === 'wearable' || prefab === 'default_item' || prefab === 'summons') return hasHero ? 'wearable' : 'misc';
  if (prefab === 'misc') return hasHero ? 'wearable' : 'misc';
  return hasHero ? 'wearable' : 'misc';
}
