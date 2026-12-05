import { Copy, Pencil, Star, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CustomSetDto } from '@core/contracts/api';
import { HeroPicker } from '@/components/HeroPicker';
import { Button, ConfirmDialog, EmptyState, ErrorNote, GameImage, Spinner } from '@/components/ui';
import { useHeroCosmetics, useHeroes, useSetActions, useSets } from '@/lib/queries';
import { assetUrl, cn, formatDate, plural, rarityColor, slotLabel } from '@/lib/utils';

export function MySets({ onEdit, onCreate }: { onEdit: (set: CustomSetDto) => void; onCreate: () => void }) {
  const [heroFilter, setHeroFilter] = useState<number | null>(null);
  const { data: sets, isPending, error } = useSets(heroFilter);
  const { data: heroes } = useHeroes();
  const { duplicate, remove, favorite } = useSetActions();
  const [toDelete, setToDelete] = useState<CustomSetDto | null>(null);
  const [compare, setCompare] = useState<number[]>([]);

  const heroShort = (id: number) => heroes?.find((h) => h.id === id)?.shortName ?? '';
  const toggleCompare = (id: number) =>
    setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c.slice(-1), id]));
  const compared = (sets ?? []).filter((s) => compare.includes(s.id));
  const actionError = duplicate.error ?? remove.error ?? favorite.error;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <HeroPicker id="sets-hero" allowAll value={heroFilter} onChange={setHeroFilter} />
        <span className="text-sm text-muted">{sets ? plural(sets.length, 'комплект', 'комплекта', 'комплектов') : ''}</span>
        <span className="ml-auto text-sm text-muted">Отметьте два комплекта одного героя, чтобы сравнить</span>
        <Button variant="primary" onClick={onCreate}>
          Создать комплект
        </Button>
      </div>
      <ErrorNote error={error ?? actionError} />

      {isPending ? (
        <Spinner />
      ) : !sets?.length ? (
        <EmptyState title="Комплектов пока нет" action={<Button variant="primary" onClick={onCreate}>Собрать первый комплект</Button>}>
          Соберите образ в конструкторе — он сохранится в локальной базе.
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
          {sets.map((s) => (
            <li key={s.id} className={cn('panel overflow-hidden', compare.includes(s.id) && 'border-sky')}>
              <div className="flex gap-3 p-3">
                <GameImage src={assetUrl.hero(heroShort(s.heroId))} alt={s.heroName} className="h-16 w-28 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-1">
                    <h3 className="flex-1 truncate font-display text-lg font-semibold">{s.name}</h3>
                    <button
                      type="button"
                      aria-label={s.isFavorite ? 'Убрать из избранного' : 'В избранное'}
                      aria-pressed={s.isFavorite}
                      onClick={() => favorite.mutate(s.id)}
                      className="p-1"
                    >
                      <Star className={cn('h-4 w-4', s.isFavorite ? 'fill-warning text-warning' : 'text-faint hover:text-text')} />
                    </button>
                  </div>
                  <p className="text-sm text-muted">{s.heroName}</p>
                  <p className="text-xs text-faint">
                    {plural(Object.keys(s.assignments).length, 'предмет', 'предмета', 'предметов')}, изменён {formatDate(s.updatedAt)}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 border-t border-line px-2 py-1.5">
                <Button size="sm" variant="ghost" onClick={() => onEdit(s)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden /> Изменить
                </Button>
                <Button size="sm" variant="ghost" onClick={() => duplicate.mutate(s.id)}>
                  <Copy className="h-3.5 w-3.5" aria-hidden /> Копировать
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setToDelete(s)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden /> Удалить
                </Button>
                <label className="ml-auto flex items-center gap-1.5 px-2 text-xs text-muted">
                  <input type="checkbox" checked={compare.includes(s.id)} onChange={() => toggleCompare(s.id)} className="accent-[var(--color-sky)]" />
                  Сравнить
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}

      {compared.length === 2 && <CompareSets a={compared[0]} b={compared[1]} />}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Удалить комплект?"
        description={`«${toDelete?.name ?? ''}» будет удалён из локальной базы.`}
        confirmLabel="Удалить"
        onConfirm={() => {
          if (toDelete) {
            remove.mutate(toDelete.id);
            setCompare((c) => c.filter((x) => x !== toDelete.id));
          }
        }}
      />
    </div>
  );
}

function CompareSets({ a, b }: { a: CustomSetDto; b: CustomSetDto }) {
  const sameHero = a.heroId === b.heroId;
  const { data: bundleA } = useHeroCosmetics(a.heroId);
  const { data: bundleB } = useHeroCosmetics(sameHero ? null : b.heroId);
  const items = useMemo(() => {
    const m = new Map<number, { nameEn: string; rarity: string; imageInventory: string | null }>();
    for (const i of [...(bundleA?.items ?? []), ...(bundleB?.items ?? [])]) m.set(i.id, i);
    return m;
  }, [bundleA, bundleB]);
  const slots = [...new Set([...Object.keys(a.assignments), ...Object.keys(b.assignments)])];

  return (
    <section className="panel p-4" aria-label="Сравнение комплектов">
      <h2 className="font-display text-xl font-semibold">Сравнение</h2>
      {!sameHero && <p className="mt-1 text-sm text-warning">Комплекты разных героев: совпадений слотов не будет.</p>}
      <table className="mt-3 w-full text-sm">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1.5 font-medium">Слот</th>
            <th className="py-1.5 font-medium">{a.name}</th>
            <th className="py-1.5 font-medium">{b.name}</th>
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => {
            const ia = items.get(a.assignments[slot]);
            const ib = items.get(b.assignments[slot]);
            const same = a.assignments[slot] === b.assignments[slot];
            return (
              <tr key={slot} className="border-t border-line">
                <td className="py-1.5 text-muted">{slotLabel(slot)}</td>
                {[ia, ib].map((it, i) => (
                  <td key={i} className={cn('py-1.5', !same && 'font-medium')}>
                    {it ? <span style={{ color: rarityColor(it.rarity) }}>{it.nameEn}</span> : <span className="text-faint">Стандартный</span>}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
