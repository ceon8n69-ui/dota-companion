import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { COSMETIC_TYPES, RARITIES } from '@core/cosmetics-engine/catalog';
import { slotLabelRu } from '@core/cosmetics-engine/slot-labels';
import type { CosmeticListItem, OwnershipStatus } from '@core/contracts/api';

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

const rarityById = new Map(RARITIES.map((r) => [r.id as string, r]));
export const rarityColor = (r: string) => rarityById.get(r)?.color ?? '#B0C3D9';
export const rarityLabel = (r: string) => rarityById.get(r)?.label ?? r;
const typeById = new Map(COSMETIC_TYPES.map((t) => [t.id as string, t.label]));
export const typeLabel = (t: string) => typeById.get(t) ?? t;
export const slotLabel = slotLabelRu;

export const OWNERSHIP_LABEL: Record<OwnershipStatus, string> = {
  owned: 'Владею',
  not_owned: 'Не владею',
  unavailable: 'Недоступен для получения',
  unknown: 'Статус неизвестен',
};

export const ATTR_LABEL: Record<string, string> = { str: 'Сила', agi: 'Ловкость', int: 'Интеллект', all: 'Универсал' };
export const ATTR_COLOR: Record<string, string> = { str: '#EC3D06', agi: '#26E030', int: '#00D9EC', all: '#C79BEE' };

export function cosmeticName(c: Pick<CosmeticListItem, 'nameEn' | 'nameRu'>, lang: 'en' | 'ru' = 'en'): string {
  return lang === 'ru' && c.nameRu ? c.nameRu : c.nameEn;
}

export const assetUrl = {
  hero: (shortName: string) => `dc-asset://hero/${shortName}`,
  econ: (imageInventory: string | null) => (imageInventory ? `dc-asset://econ/${imageInventory}` : null),
  ability: (key: string) => `dc-asset://ability/${key}`,
  item: (key: string) => `dc-asset://item/${key}`,
};

export function formatDate(unixOrIso: number | string | null): string {
  if (unixOrIso == null) return '—';
  const d = typeof unixOrIso === 'number' ? new Date(unixOrIso * 1000) : new Date(unixOrIso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  const w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
  return `${n.toLocaleString('ru-RU')} ${w}`;
}

/** Electron accelerator → label shown to the user (CommandOrControl+Shift+O → Ctrl + Shift + O). */
export const hotkeyLabel = (acc: string) => acc.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');
