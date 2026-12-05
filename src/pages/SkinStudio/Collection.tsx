import { useCallback, useState } from 'react';
import type { CosmeticListItem } from '@core/contracts/api';
import { CosmeticTile } from '@/components/CosmeticTile';
import { Button, EmptyState, ErrorNote, Input } from '@/components/ui';
import { useCollection, useInventoryClear, useInventoryStatus, useInventorySync, useRecent, useSettings } from '@/lib/queries';
import { formatDate, plural } from '@/lib/utils';
import { CosmeticDetailSheet } from './CosmeticDetailSheet';
import { useStudioStore } from './store';

export function Collection({ onBrowse, onEditInBuilder }: { onBrowse: () => void; onEditInBuilder: (heroId: number, itemId: number) => void }) {
  const { data: summary } = useCollection();
  const { data: inv } = useInventoryStatus();
  const { data: settings } = useSettings();
  const { data: recent } = useRecent();
  const sync = useInventorySync();
  const clear = useInventoryClear();
  const [steamInput, setSteamInput] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const setFilters = useStudioStore((s) => s.setFilters);
  const open = useCallback((it: CosmeticListItem) => setOpenId(it.id), []);

  const showInCatalog = (patch: Parameters<typeof setFilters>[0]) => {
    useStudioStore.getState().resetFilters();
    setFilters(patch);
    onBrowse();
  };

  const stats = summary
    ? [
        { label: 'Владею', value: summary.owned, onClick: () => showInCatalog({ ownership: 'owned' }) },
        { label: 'Не владею', value: summary.notOwned, onClick: () => showInCatalog({ ownership: 'not_owned' }) },
        { label: 'Недоступны для получения', value: summary.unavailable, onClick: () => showInCatalog({ ownership: 'unavailable' }) },
        { label: 'Статус неизвестен', value: summary.unknown, onClick: () => showInCatalog({ ownership: 'unknown' }) },
        { label: 'Избранное', value: summary.favorites, onClick: () => showInCatalog({ favoritesOnly: true }) },
      ]
    : [];

  return (
    <div className="flex flex-col gap-5">
      <section className="grid grid-cols-5 gap-3" aria-label="Сводка коллекции">
        {stats.map((s) => (
          <button key={s.label} type="button" onClick={s.onClick} className="panel p-4 text-left transition-colors hover:border-line-strong">
            <div className="font-display text-3xl font-bold">{s.value.toLocaleString('ru-RU')}</div>
            <div className="text-sm text-muted">{s.label}</div>
          </button>
        ))}
      </section>

      <section className="panel p-5" aria-label="Steam-инвентарь">
        <h2 className="font-display text-xl font-semibold">Steam-инвентарь</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">
          Укажите SteamID64 или ссылку на профиль. Инвентарь должен быть открыт в настройках приватности Steam. Читаются только
          публичные данные, вход в аккаунт не нужен.
        </p>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            sync.mutate(steamInput || settings?.steamId || '');
          }}
        >
          <Input
            aria-label="SteamID или ссылка на профиль"
            placeholder={settings?.steamId ?? 'https://steamcommunity.com/id/…'}
            value={steamInput}
            onChange={(e) => setSteamInput(e.target.value)}
            className="max-w-md"
          />
          <Button type="submit" variant="primary" loading={sync.isPending} disabled={!steamInput && !settings?.steamId}>
            Загрузить инвентарь
          </Button>
          {inv?.lastSyncAt && (
            <Button variant="ghost" onClick={() => clear.mutate()} loading={clear.isPending}>
              Очистить
            </Button>
          )}
        </form>
        <ErrorNote error={sync.error ?? clear.error} />
        {inv?.lastSyncAt ? (
          <p className="mt-3 text-sm text-muted">
            Профиль {inv.steamId}: {plural(inv.totalAssets, 'предмет', 'предмета', 'предметов')} в инвентаре, сопоставлено с каталогом{' '}
            {inv.matchedItems.toLocaleString('ru-RU')}. Обновлено {formatDate(inv.lastSyncAt)}.
          </p>
        ) : (
          <p className="mt-3 text-sm text-muted">Пока инвентарь не загружен, у большинства предметов статус «неизвестен».</p>
        )}
        {sync.data && sync.data.unmatchedNames.length > 0 && (
          <details className="mt-2 text-sm text-muted">
            <summary className="cursor-pointer">Не найдено в каталоге: {sync.data.unmatchedNames.length}</summary>
            <p className="mt-1 text-xs text-faint">Обычно это сокровищницы, билеты и другие не-косметические предметы.</p>
            <ul className="mt-1 columns-2 text-xs">
              {sync.data.unmatchedNames.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section aria-label="Последние просмотренные">
        <h2 className="mb-3 font-display text-xl font-semibold">Последние просмотренные</h2>
        {recent?.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
            {recent.map((it) => (
              <CosmeticTile key={it.id} item={it} onOpen={open} />
            ))}
          </div>
        ) : (
          <EmptyState title="Вы ещё ничего не открывали" action={<Button onClick={onBrowse}>Открыть каталог</Button>} />
        )}
      </section>

      <CosmeticDetailSheet
        itemId={openId}
        onClose={() => setOpenId(null)}
        onOpenItem={setOpenId}
        onEditInBuilder={(h, i) => {
          setOpenId(null);
          onEditInBuilder(h, i);
        }}
      />
    </div>
  );
}
