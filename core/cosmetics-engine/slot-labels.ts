/** Human labels for loadout slots. Unknown slots fall back to a prettified slot name. */
const RU: Record<string, string> = {
  weapon: 'Оружие',
  offhand_weapon: 'Второе оружие',
  head: 'Голова',
  shoulder: 'Плечи',
  back: 'Спина',
  arms: 'Руки',
  armor: 'Броня',
  belt: 'Пояс',
  legs: 'Ноги',
  neck: 'Шея',
  tail: 'Хвост',
  misc: 'Разное',
  mount: 'Ездовое животное',
  gloves: 'Перчатки',
  costume: 'Костюм',
  body_head: 'Тело и голова',
  summon: 'Призыв',
  taunt: 'Насмешка',
  voice: 'Голос',
  hero_base: 'Основа героя',
  hero_effigy: 'Статуя',
  ambient_effects: 'Эффекты',
  persona_selector: 'Персона',
  shapeshift: 'Превращение',
  ability1: 'Способность 1',
  ability2: 'Способность 2',
  ability3: 'Способность 3',
  ability4: 'Способность 4',
  ability_ultimate: 'Ультимейт',
  courier: 'Курьер',
  ward: 'Вард',
  announcer: 'Комментатор',
  mega_kills: 'Мега-убийства',
  music: 'Музыка',
  terrain: 'Ландшафт',
  loading_screen: 'Загрузочный экран',
  hud_skin: 'Интерфейс',
  cursor_pack: 'Курсоры',
  weather: 'Погода',
  emblem: 'Эмблема',
  teleport_effect: 'Эффект телепорта',
  blink_effect: 'Эффект блинка',
  streak_effect: 'Эффект серии',
  kill_effect: 'Эффект убийства',
  death_effect: 'Эффект смерти',
  head_effect: 'Эффект над головой',
  map_effect: 'Эффект карты',
  courier_effect: 'Эффект курьера',
  versus_screen: 'Экран противостояния',
  radiant_creeps: 'Крипы Света',
  dire_creeps: 'Крипы Тьмы',
  radiant_towers: 'Башни Света',
  dire_towers: 'Башни Тьмы',
  radiant_siege_creeps: 'Осадные крипы Света',
  dire_siege_creeps: 'Осадные крипы Тьмы',
  roshan: 'Рошан',
  tormentor: 'Терзатель',
  ancient: 'Древний',
};

export function prettifySlot(slot: string): string {
  return slot.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function slotLabelRu(slot: string): string {
  const persona = slot.endsWith('_persona_1');
  const base = persona ? slot.replace(/_persona_1$/, '') : slot;
  const abilityFx = /^ability_effects_(\d+)$/.exec(base);
  const label = abilityFx ? `Эффект способности ${abilityFx[1]}` : (RU[base] ?? prettifySlot(base));
  return persona ? `${label} (персона)` : label;
}

export function slotLabelEn(slot: string): string {
  return prettifySlot(slot.replace(/_persona_1$/, ' (persona)'));
}
