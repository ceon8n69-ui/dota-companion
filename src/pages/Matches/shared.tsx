import { useMemo } from 'react';
import type { GameItemDto, HeroListItem } from '@core/contracts/api';
import { GameImage } from '@/components/ui';
import { useGameItems, useHeroes } from '@/lib/queries';
import { assetUrl, cn } from '@/lib/utils';

export const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);
export const num = (x: number | null | undefined, digits = 0) => (x === null || x === undefined ? '—' : x.toLocaleString('ru-RU', { maximumFractionDigits: digits, minimumFractionDigits: digits }));
export const clock = (sec: number) => {
  const s = Math.abs(Math.round(sec));
  return `${sec < 0 ? '-' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const dateTime = (unix: number) =>
  new Date(unix * 1000).toLocaleString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const RANKS = ['', 'Herald', 'Guardian', 'Crusader', 'Archon', 'Legend', 'Ancient', 'Divine', 'Immortal'];
export const rankLabel = (tier: number | null | undefined) => {
  if (!tier) return null;
  const medal = RANKS[Math.floor(tier / 10)] ?? null;
  const star = tier % 10;
  return medal ? `${medal}${star && medal !== 'Immortal' ? ` ${star}` : ''}` : null;
};

export function useLookups() {
  const { data: heroes } = useHeroes();
  const { data: items } = useGameItems();
  return useMemo(() => {
    const heroById = new Map<number, HeroListItem>((heroes ?? []).map((h) => [h.id, h]));
    const itemById = new Map<number, GameItemDto>((items ?? []).map((i) => [i.id, i]));
    const itemByKey = new Map<string, GameItemDto>((items ?? []).map((i) => [i.key, i]));
    return { heroById, itemById, itemByKey, heroName: (id: number) => heroById.get(id)?.localizedName ?? `Герой ${id}` };
  }, [heroes, items]);
}

export function HeroIcon({ heroId, className }: { heroId: number; className?: string }) {
  const { heroById } = useLookups();
  const h = heroById.get(heroId);
  return <GameImage src={h ? assetUrl.hero(h.shortName) : null} alt={h?.localizedName ?? `Герой ${heroId}`} className={cn('h-8 w-14 rounded-sm', className)} />;
}

export function ItemIcon({ itemId, itemKey, className, title }: { itemId?: number; itemKey?: string; className?: string; title?: string }) {
  const { itemById, itemByKey } = useLookups();
  const it = itemId !== undefined ? itemById.get(itemId) : itemKey ? itemByKey.get(itemKey) : undefined;
  const key = it?.key ?? itemKey ?? null;
  const name = it?.name ?? itemKey ?? `#${itemId}`;
  return (
    <span title={title ?? name} className="inline-flex">
      <GameImage src={key ? assetUrl.item(key) : null} alt={name} className={cn('h-6 w-8 rounded-[3px]', className)} />
    </span>
  );
}

export function ItemRow({ ids, size }: { ids: number[]; size?: string }) {
  if (!ids.length) return <span className="text-xs text-faint">нет данных</span>;
  return (
    <span className="flex gap-1">
      {ids.map((id, i) => (
        <ItemIcon key={`${id}-${i}`} itemId={id} className={size} />
      ))}
    </span>
  );
}

export function ResultBadge({ won }: { won: boolean | null }) {
  if (won === null) return <span className="text-sm text-faint">неизвестно</span>;
  return <span className={cn('font-display text-[15px] font-semibold', won ? 'text-success' : 'text-danger')}>{won ? 'Победа' : 'Поражение'}</span>;
}

export function Kda({ k, d, a }: { k: number; d: number; a: number }) {
  return (
    <span className="tabular-nums">
      {k}
      <span className="text-faint">/</span>
      <span className="text-danger/90">{d}</span>
      <span className="text-faint">/</span>
      {a}
    </span>
  );
}
