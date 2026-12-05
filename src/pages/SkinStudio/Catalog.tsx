import { useInfiniteQuery } from '@tanstack/react-query';
import { Search, Star } from 'lucide-react';
import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { COSMETIC_TYPES, RARITIES } from '@core/cosmetics-engine/catalog';
import type { CosmeticListItem, CosmeticSearch } from '@core/contracts/api';
import { HeroPicker } from '@/components/HeroPicker';
import { Button, EmptyState, ErrorNote, Input, Select, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useSlotNames } from '@/lib/queries';
import { cn, plural, slotLabel } from '@/lib/utils';
import { CosmeticGrid } from './CosmeticGrid';
import { CosmeticDetailSheet } from './CosmeticDetailSheet';
import { DEFAULT_FILTERS, useStudioStore } from './store';

const PAGE = 120;

export function Catalog({ onEditInBuilder }: { onEditInBuilder: (heroId: number, itemId: number) => void }) {
  const { filters: f, setFilters, resetFilters } = useStudioStore();
  const query = useDeferredValue(f.query);
  const [openId, setOpenId] = useState<number | null>(null);
  const { data: slotNames } = useSlotNames();

  const search: CosmeticSearch = useMemo(
    () => ({
      heroId: f.heroId,
      slot: f.slot,
      rarities: f.rarities,
      types: f.types,
      query,
      sort: f.sort,
      favoritesOnly: f.favoritesOnly,
      ownership: f.ownership,
      includeDefaults: f.includeDefaults,
      limit: PAGE,
    }),
    [f.heroId, f.slot, f.rarities, f.types, query, f.sort, f.favoritesOnly, f.ownership, f.includeDefaults],
  );

  const q = useInfiniteQuery({
    queryKey: ['cosmetics', 'infinite', search],
    queryFn: ({ pageParam }) => invoke('cosmetics.search', { ...search, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.items.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items) ?? [], [q.data]);
  const total = q.data?.pages[0]?.total ?? 0;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);
  const open = useCallback((it: CosmeticListItem) => setOpenId(it.id), []);

  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const dirty = JSON.stringify(f) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
          <Input
            aria-label="Поиск по названию"
            placeholder="Название предмета или героя"
            value={f.query}
            onChange={(e) => setFilters({ query: e.target.value })}
            className="pl-9"
          />
        </div>
        <HeroPicker id="catalog-hero" allowAll value={f.heroId} onChange={(heroId) => setFilters({ heroId })} />
        <Select aria-label="Слот" value={f.slot ?? ''} onChange={(e) => setFilters({ slot: e.target.value || null })}>
          <option value="">Все слоты</option>
          {slotNames?.map((s) => (
            <option key={s} value={s}>
              {slotLabel(s)}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Тип косметики"
          value={f.types[0] ?? ''}
          onChange={(e) => setFilters({ types: e.target.value ? [e.target.value] : [] })}
        >
          <option value="">Все типы</option>
          {COSMETIC_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Владение" value={f.ownership ?? ''} onChange={(e) => setFilters({ ownership: (e.target.value || null) as never })}>
          <option value="">Любой статус</option>
          <option value="owned">Только в инвентаре</option>
          <option value="not_owned">Не владею</option>
          <option value="unavailable">Недоступные</option>
          <option value="unknown">Статус неизвестен</option>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {RARITIES.map((r) => {
          const on = f.rarities.includes(r.id);
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => setFilters({ rarities: toggle(f.rarities, r.id) })}
              className={cn(
                'rounded-full border px-3 py-1 text-[13px] font-medium transition-colors',
                on ? 'text-black' : 'border-line text-muted hover:text-text',
              )}
              style={on ? { background: r.color, borderColor: r.color } : undefined}
            >
              {r.label}
            </button>
          );
        })}
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <button
          type="button"
          aria-pressed={f.favoritesOnly}
          onClick={() => setFilters({ favoritesOnly: !f.favoritesOnly })}
          className={cn(
            'flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium',
            f.favoritesOnly ? 'border-warning bg-warning/15 text-warning' : 'border-line text-muted hover:text-text',
          )}
        >
          <Star className="h-3.5 w-3.5" aria-hidden /> Избранное
        </button>
        <label className="ml-2 flex items-center gap-2 text-[13px] text-muted">
          <input
            type="checkbox"
            checked={f.includeDefaults}
            onChange={(e) => setFilters({ includeDefaults: e.target.checked })}
            className="accent-[var(--color-accent)]"
          />
          Стандартные предметы
        </label>
        <div className="ml-auto flex items-center gap-3 text-sm text-muted">
          <Select aria-label="Сортировка" value={f.sort} onChange={(e) => setFilters({ sort: e.target.value as never })}>
            <option value="newest">Сначала новые</option>
            <option value="oldest">Сначала старые</option>
            <option value="rarity">По редкости</option>
            <option value="name">По названию</option>
          </Select>
          <span aria-live="polite">{q.isSuccess ? plural(total, 'предмет', 'предмета', 'предметов') : ''}</span>
          {dirty && (
            <Button size="sm" variant="ghost" onClick={resetFilters}>
              Сбросить фильтры
            </Button>
          )}
        </div>
      </div>

      <ErrorNote error={q.error} />
      {q.isPending ? (
        <Spinner label="Загружаем каталог" />
      ) : items.length === 0 ? (
        <EmptyState title="Ничего не найдено">Измените фильтры или поисковый запрос.</EmptyState>
      ) : (
        <CosmeticGrid items={items} onOpen={open} onEndReached={loadMore} />
      )}

      <CosmeticDetailSheet
        itemId={openId}
        onClose={() => setOpenId(null)}
        onOpenItem={setOpenId}
        onEditInBuilder={(heroId, itemId) => {
          setOpenId(null);
          onEditInBuilder(heroId, itemId);
        }}
      />
    </div>
  );
}
