import { Search } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorNote, GameImage, Input, PageHeader, Spinner, Tabs } from '@/components/ui';
import { useGameItems, useHeroes } from '@/lib/queries';
import { assetUrl, ATTR_COLOR, ATTR_LABEL, cn, plural } from '@/lib/utils';

type Tab = 'heroes' | 'items';

export default function HeroesPage() {
  const [tab, setTab] = useState<Tab>('heroes');
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  return (
    <div>
      <PageHeader title="Герои и предметы" subtitle="Справочник текущего патча: герои, способности, таланты и игровые предметы." />
      <div className="flex items-end justify-between gap-4">
        <Tabs
          label="Справочник"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'heroes', label: 'Герои' },
            { value: 'items', label: 'Предметы' },
          ]}
        />
        <div className="relative w-72 pb-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
          <Input aria-label="Поиск" placeholder={tab === 'heroes' ? 'Имя героя или роль' : 'Название предмета'} value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
      </div>
      <div className="pt-4">{tab === 'heroes' ? <HeroGrid q={q} /> : <ItemList q={q} />}</div>
    </div>
  );
}

function HeroGrid({ q }: { q: string }) {
  const { data, isPending, error } = useHeroes();
  const [attr, setAttr] = useState<string | null>(null);
  const list = useMemo(
    () =>
      (data ?? []).filter(
        (h) =>
          (!attr || h.primaryAttr === attr) &&
          (!q || h.localizedName.toLowerCase().includes(q) || h.roles.some((r) => r.toLowerCase().includes(q))),
      ),
    [data, attr, q],
  );
  if (isPending) return <Spinner />;
  return (
    <div>
      <ErrorNote error={error} />
      <div className="mb-3 flex gap-1.5">
        {[null, 'str', 'agi', 'int', 'all'].map((a) => (
          <button
            key={a ?? 'any'}
            type="button"
            aria-pressed={attr === a}
            onClick={() => setAttr(a)}
            className={cn('rounded-full border px-3 py-1 text-[13px]', attr === a ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text')}
          >
            {a ? ATTR_LABEL[a] : 'Все'}
          </button>
        ))}
        <span className="ml-auto self-center text-sm text-muted">{plural(list.length, 'герой', 'героя', 'героев')}</span>
      </div>
      {list.length === 0 ? (
        <EmptyState title="Герои не найдены" />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
          {list.map((h) => (
            <li key={h.id}>
              <Link to={`/heroes/${h.id}`} className="group block overflow-hidden rounded-[var(--radius-tile)] border border-line bg-panel hover:border-line-strong">
                <GameImage src={assetUrl.hero(h.shortName)} alt={h.localizedName} className="aspect-[16/9] w-full" />
                <div className="h-[3px]" style={{ background: ATTR_COLOR[h.primaryAttr] }} />
                <div className="px-2.5 py-2">
                  <div className="truncate font-display text-[17px] font-semibold">{h.localizedName}</div>
                  <div className="truncate text-xs text-muted">{h.roles.join(', ')}</div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ItemList({ q }: { q: string }) {
  const { data, isPending, error } = useGameItems();
  const list = useMemo(() => (data ?? []).filter((i) => !q || i.name.toLowerCase().includes(q)), [data, q]);
  if (isPending) return <Spinner />;
  return (
    <div>
      <ErrorNote error={error} />
      <p className="mb-3 text-sm text-muted">{plural(list.length, 'предмет', 'предмета', 'предметов')}</p>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3">
        {list.map((it) => (
          <li key={it.id} className="panel flex gap-3 p-3">
            <GameImage src={assetUrl.item(it.key)} alt={it.name} className="h-[44px] w-[60px] shrink-0 rounded" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="truncate font-display text-[17px] font-semibold">{it.name}</h3>
                {it.cost ? <span className="text-sm text-warning">{it.cost.toLocaleString('ru-RU')}</span> : it.isNeutral ? <span className="text-xs text-muted">нейтральный</span> : null}
              </div>
              {it.attributes && it.attributes.some((a) => a.display) && (
                <p className="text-xs text-sky">
                  {it.attributes.filter((a) => a.display).map((a) => a.display!.replace('{value}', a.value)).join(', ')}
                </p>
              )}
              {it.description && <p className="mt-1 line-clamp-3 text-xs text-muted">{it.description}</p>}
              {it.components?.length ? <p className="mt-1 text-xs text-faint">Собирается из: {it.components.join(', ')}</p> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
