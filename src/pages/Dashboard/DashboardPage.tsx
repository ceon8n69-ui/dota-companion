import { RefreshCw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CosmeticListItem } from '@core/contracts/api';
import { CosmeticTile } from '@/components/CosmeticTile';
import { Button, ErrorNote, GameImage, PageHeader } from '@/components/ui';
import { useAppInfo, useCollection, useCosmeticSearch, useDataUpdate, useHeroes, useRecent, useSets } from '@/lib/queries';
import { assetUrl, formatDate, plural } from '@/lib/utils';
import { PLANNED_MODULES } from '../Planned/modules';
import { CosmeticDetailSheet } from '../SkinStudio/CosmeticDetailSheet';

export default function DashboardPage() {
  const navigate = useNavigate();
  const { data: info } = useAppInfo();
  const { data: summary } = useCollection();
  const { data: sets } = useSets();
  const { data: heroes } = useHeroes();
  const { data: recent } = useRecent();
  const { data: newest } = useCosmeticSearch({ sort: 'newest', types: ['wearable'], limit: 8 });
  const update = useDataUpdate();
  const [openId, setOpenId] = useState<number | null>(null);
  const open = useCallback((it: CosmeticListItem) => setOpenId(it.id), []);
  const heroShort = (id: number) => heroes?.find((h) => h.id === id)?.shortName ?? '';

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Главная"
        subtitle={info?.patch ? `Данные патча ${info.patch} в локальной базе, работают без интернета.` : 'Локальная база Dota 2'}
      />

      <section aria-label="Новое в каталоге">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-display text-2xl font-semibold">Новое в каталоге косметики</h2>
          <Link to="/skins" className="text-sm text-sky hover:underline">
            Весь каталог
          </Link>
        </div>
        <div className="grid grid-cols-4 gap-3 xl:grid-cols-8">
          {newest?.items.map((it) => <CosmeticTile key={it.id} item={it} onOpen={open} />)}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-4">
        <section className="panel p-5" aria-label="Мои комплекты">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-display text-xl font-semibold">Мои комплекты</h2>
            <Link to="/skins?tab=sets" className="text-sm text-sky hover:underline">
              Все
            </Link>
          </div>
          {sets?.length ? (
            <ul className="space-y-2">
              {sets.slice(0, 4).map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/skins?tab=builder&set=${s.id}`)}
                    className="flex w-full items-center gap-3 rounded-md p-1.5 text-left hover:bg-white/5"
                  >
                    <GameImage src={assetUrl.hero(heroShort(s.heroId))} alt={s.heroName} className="h-9 w-16 rounded" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{s.name}</span>
                      <span className="block text-xs text-muted">{s.heroName}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-sm text-muted">
              <p>Соберите образ из любых предметов — он сохранится здесь.</p>
              <Button className="mt-3" variant="primary" onClick={() => navigate('/skins?tab=builder')}>
                Открыть конструктор
              </Button>
            </div>
          )}
        </section>

        <section className="panel p-5" aria-label="Коллекция">
          <h2 className="mb-3 font-display text-xl font-semibold">Коллекция</h2>
          {summary && (
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">Предметов в базе</dt>
              <dd className="text-right font-display text-lg font-semibold">{summary.total.toLocaleString('ru-RU')}</dd>
              <dt className="text-muted">Владею</dt>
              <dd className="text-right font-display text-lg font-semibold text-success">{summary.owned.toLocaleString('ru-RU')}</dd>
              <dt className="text-muted">В избранном</dt>
              <dd className="text-right font-display text-lg font-semibold">{summary.favorites}</dd>
            </dl>
          )}
          {summary && !summary.inventorySynced && (
            <p className="mt-3 text-sm text-muted">
              <Link to="/skins?tab=collection" className="text-sky hover:underline">
                Подключите Steam-инвентарь
              </Link>
              , чтобы видеть статус владения.
            </p>
          )}
        </section>

        <section className="panel p-5" aria-label="База данных">
          <h2 className="mb-3 font-display text-xl font-semibold">Игровые данные</h2>
          {info?.stats && (
            <p className="text-sm text-muted">
              {plural(info.stats.heroes, 'герой', 'героя', 'героев')}, {plural(info.stats.items, 'предмет', 'предмета', 'предметов')},{' '}
              {plural(info.stats.abilities, 'способность', 'способности', 'способностей')}.
            </p>
          )}
          <p className="mt-1 text-sm text-muted">
            Версия {info?.dataVersion ?? '—'}, {info?.dataOrigin === 'online' ? 'загружена из сети' : 'из установочного пакета'}{' '}
            {formatDate(info?.dataImportedAt ?? null)}.
          </p>
          <Button className="mt-3" onClick={() => update.mutate()} loading={update.isPending}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Проверить обновления
          </Button>
          {update.data && (
            <p role="status" className="mt-2 text-sm text-success">
              {update.data.updated ? `Обновлено до ${update.data.version}` : 'У вас актуальные данные'}
            </p>
          )}
          <ErrorNote error={update.error} />
        </section>
      </div>

      {recent && recent.length > 0 && (
        <section aria-label="Последние просмотренные">
          <h2 className="mb-3 font-display text-xl font-semibold">Вы недавно смотрели</h2>
          <div className="grid grid-cols-4 gap-3 xl:grid-cols-8">
            {recent.slice(0, 8).map((it) => (
              <CosmeticTile key={it.id} item={it} onOpen={open} />
            ))}
          </div>
        </section>
      )}

      <section className="panel p-5" aria-label="План разработки">
        <h2 className="font-display text-xl font-semibold">Дальше в разработке</h2>
        <ul className="mt-3 grid grid-cols-4 gap-3">
          {PLANNED_MODULES.map((m) => (
            <li key={m.path}>
              <Link to={m.path} className="block rounded-md border border-line p-3 hover:border-line-strong">
                <div className="text-xs text-faint">Этап {m.stage}</div>
                <div className="font-display text-[17px] font-semibold">{m.title}</div>
                <div className="mt-1 text-xs text-muted">{m.purpose}</div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <CosmeticDetailSheet
        itemId={openId}
        onClose={() => setOpenId(null)}
        onOpenItem={setOpenId}
        onEditInBuilder={(heroId, itemId) => navigate(`/skins?tab=builder&hero=${heroId}&try=${itemId}`)}
      />
    </div>
  );
}
