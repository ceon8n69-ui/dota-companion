import { AlertTriangle, Check, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  assignItemsToSlots,
  canEquip,
  validateLoadout,
  visibleSlots,
  type LoadoutItem,
} from '@core/cosmetics-engine/loadout';
import type { CosmeticListItem } from '@core/contracts/api';
import { CosmeticTile } from '@/components/CosmeticTile';
import { HeroPicker } from '@/components/HeroPicker';
import { Button, EmptyState, ErrorNote, Input, Select, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useHeroCosmetics, useHeroes, useModelStatus, useSaveSet } from '@/lib/queries';
import { cn, rarityColor, slotLabel } from '@/lib/utils';
import { lazy, Suspense } from 'react';
import { LoadoutBoard } from './LoadoutBoard';

const HeroViewer = lazy(() => import('@/viewer/HeroViewer').then((m) => ({ default: m.HeroViewer })));

export interface BuilderTarget {
  heroId: number | null;
  setId?: number | null;
  tryItemId?: number | null;
  nonce: number; // forces re-init when the same target is opened again
}

const toLoadout = (c: CosmeticListItem): LoadoutItem => ({ id: c.id, heroId: c.heroId, slot: c.slot, type: c.type, nameEn: c.nameEn });

export function SetBuilder({ target, onSaved }: { target: BuilderTarget; onSaved: (setId: number) => void }) {
  const [heroId, setHeroId] = useState<number | null>(target.heroId);
  const [setId, setSetId] = useState<number | null>(target.setId ?? null);
  const [name, setName] = useState('');
  const [assigned, setAssigned] = useState<Record<string, number>>({});
  const [activeSlot, setActiveSlot] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const { data: heroes } = useHeroes();
  const { data: bundle, isPending, error } = useHeroCosmetics(heroId);
  const save = useSaveSet();
  const { data: modelStatus } = useModelStatus();
  const [view, setView] = useState<'2d' | '3d' | null>(null);
  const effectiveView = view ?? (modelStatus && modelStatus.heroesWithModel > 0 ? '3d' : '2d');

  // (Re)initialise from target: an existing set, or a hero with one item to try on.
  useEffect(() => {
    setLoadError(null);
    setSavedNote(null);
    if (target.setId) {
      void invoke('sets.get', target.setId).then((s) => {
        if (!s) return setLoadError('Комплект не найден — возможно, он был удалён');
        setHeroId(s.heroId);
        setSetId(s.id);
        setName(s.name);
        setAssigned(s.assignments);
      });
    } else {
      setHeroId(target.heroId);
      setSetId(null);
      setName('');
      setAssigned({});
    }
  }, [target]);

  const itemById = useMemo(() => new Map((bundle?.items ?? []).map((i) => [i.id, i])), [bundle]);

  // Put the "try on" item into its slot once the hero data is loaded.
  const triedNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!bundle || !target.tryItemId || target.setId || triedNonce.current === target.nonce) return;
    if (bundle.heroId !== target.heroId) return;
    triedNonce.current = target.nonce;
    const it = itemById.get(target.tryItemId);
    const slot = it && bundle.slots.find((s) => canEquip(toLoadout(it), s));
    if (it && slot) {
      setAssigned((a) => ({ ...a, [slot.slotName]: it.id }));
      setActiveSlot(slot.slotName);
    }
  }, [bundle, itemById, target]);

  const equipped = useMemo(() => {
    const out: Record<string, CosmeticListItem | undefined> = {};
    for (const [slot, id] of Object.entries(assigned)) out[slot] = itemById.get(id);
    return out;
  }, [assigned, itemById]);

  const defaults = useMemo(() => {
    const out: Record<string, CosmeticListItem | undefined> = {};
    for (const it of bundle?.items ?? []) if (it.isDefault && it.slot && !out[it.slot]) out[it.slot] = it;
    return out;
  }, [bundle]);

  const loadoutAssignments = useMemo(
    () => Object.fromEntries(Object.entries(equipped).map(([k, v]) => [k, v && toLoadout(v)])),
    [equipped],
  );
  const slots = useMemo(
    () => (bundle ? visibleSlots(bundle.slots, loadoutAssignments, bundle.rules) : []),
    [bundle, loadoutAssignments],
  );
  const slotDtos = useMemo(() => bundle?.slots.filter((s) => slots.some((v) => v.slotName === s.slotName)) ?? [], [bundle, slots]);
  const issues = useMemo(
    () => (bundle && heroId ? validateLoadout(heroId, bundle.slots, loadoutAssignments, bundle.rules) : []),
    [bundle, heroId, loadoutAssignments],
  );
  const errors = issues.filter((i) => i.severity === 'error');

  const active = activeSlot && slots.some((s) => s.slotName === activeSlot) ? activeSlot : (slots[0]?.slotName ?? null);
  const activeDef = bundle?.slots.find((s) => s.slotName === active);
  const candidates = useMemo(() => {
    if (!bundle || !activeDef) return [];
    const q = pickerQuery.trim().toLowerCase();
    return bundle.items.filter((i) => !i.isDefault && canEquip(toLoadout(i), activeDef) && (!q || i.nameEn.toLowerCase().includes(q)));
  }, [bundle, activeDef, pickerQuery]);

  const hero = heroes?.find((h) => h.id === heroId);

  const changeHero = (id: number | null) => {
    setHeroId(id);
    setSetId(null);
    setAssigned({});
    setActiveSlot(null);
    setName('');
  };

  const applyOfficialSet = (key: string) => {
    const set = bundle?.officialSets.find((s) => s.key === key);
    if (!set || !bundle) return;
    const items = set.itemIds.map((id) => itemById.get(id)).filter((x): x is CosmeticListItem => !!x);
    const { assignments } = assignItemsToSlots(items.map(toLoadout), bundle.slots);
    setAssigned((a) => ({ ...a, ...Object.fromEntries(Object.entries(assignments).map(([k, v]) => [k, v.id])) }));
    if (!name) setName(set.nameEn);
  };

  const doSave = async (asNew: boolean) => {
    if (!heroId) return;
    setSavedNote(null);
    const res = await save.mutateAsync({ id: asNew ? null : setId, heroId, name: name.trim() || `${hero?.localizedName ?? 'Герой'} — мой образ`, assignments: assigned });
    if (res.ok && res.set) {
      setSetId(res.set.id);
      setName(res.set.name);
      setSavedNote(asNew || !setId ? 'Комплект сохранён' : 'Изменения сохранены');
      onSaved(res.set.id);
    }
  };

  if (loadError) return <ErrorNote error={loadError} />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <HeroPicker id="builder-hero" value={heroId} onChange={changeHero} />
        {bundle && bundle.officialSets.length > 0 && (
          <Select aria-label="Официальный комплект" value="" onChange={(e) => e.target.value && applyOfficialSet(e.target.value)}>
            <option value="">Применить официальный комплект…</option>
            {bundle.officialSets.map((s) => (
              <option key={s.key} value={s.key}>
                {s.nameEn}
              </option>
            ))}
          </Select>
        )}
        <Input
          aria-label="Название комплекта"
          placeholder="Название комплекта"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          className="w-64"
        />
        <Button variant="primary" disabled={!heroId || errors.length > 0} loading={save.isPending} onClick={() => doSave(false)}>
          {setId ? 'Сохранить изменения' : 'Сохранить комплект'}
        </Button>
        {setId && (
          <Button disabled={errors.length > 0} onClick={() => doSave(true)}>
            Сохранить как новый
          </Button>
        )}
        <Button variant="ghost" disabled={!Object.keys(assigned).length} onClick={() => setAssigned({})}>
          Сбросить на стандартные
        </Button>
        {savedNote && (
          <span role="status" className="flex items-center gap-1 text-sm text-success">
            <Check className="h-4 w-4" aria-hidden /> {savedNote}
          </span>
        )}
      </div>
      <ErrorNote error={save.error ?? error} />
      {save.data && !save.data.ok && <ErrorNote error="Комплект не сохранён: исправьте конфликты ниже" />}

      {!heroId ? (
        <EmptyState title="Выберите героя">Соберите образ из любых предметов: можно смешивать части разных комплектов.</EmptyState>
      ) : isPending ? (
        <Spinner label="Загружаем предметы героя" />
      ) : bundle && bundle.slots.length === 0 ? (
        <EmptyState title="Для героя нет данных о слотах">Обновите базу в настройках.</EmptyState>
      ) : (
        <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4">
          <div className="flex flex-col gap-3">
            <div role="radiogroup" aria-label="Превью" className="flex gap-1 self-start rounded-md border border-line p-0.5">
              {(['3d', '2d'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={effectiveView === v}
                  onClick={() => setView(v)}
                  className={cn('rounded px-3 py-1 text-[13px]', effectiveView === v ? 'bg-accent text-white' : 'text-muted hover:text-text')}
                >
                  {v === '3d' ? '3D-модель' : 'Слоты'}
                </button>
              ))}
            </div>
            {effectiveView === '3d' && heroId && (
              <Suspense fallback={<Spinner label="Загружаем 3D" />}>
                <HeroViewer heroId={heroId} assignments={assigned} setId={setId} />
              </Suspense>
            )}
            {effectiveView === '2d' && <LoadoutBoard
              hero={hero}
              slots={slotDtos}
              equipped={equipped}
              defaults={defaults}
              activeSlot={active}
              onSelectSlot={setActiveSlot}
            />}
            {issues.length > 0 ? (
              <ul className="panel space-y-1.5 p-3" aria-label="Проверка совместимости">
                {issues.map((i) => (
                  <li key={`${i.code}-${i.slotName}-${i.itemId}`} className={cn('flex items-start gap-2 text-sm', i.severity === 'error' ? 'text-danger' : 'text-warning')}>
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    <span className="flex-1">{i.message}</span>
                    {i.severity === 'error' && (
                      <button
                        type="button"
                        className="text-xs text-muted underline hover:text-text"
                        onClick={() =>
                          setAssigned((a) => {
                            const n = { ...a };
                            delete n[i.slotName];
                            return n;
                          })
                        }
                      >
                        Снять предмет
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              Object.keys(assigned).length > 0 && (
                <p className="flex items-center gap-2 text-sm text-success">
                  <Check className="h-4 w-4" aria-hidden /> Конфликтов слотов нет
                </p>
              )
            )}
          </div>

          <section className="panel flex min-h-0 flex-col p-3" aria-label="Выбор предмета для слота">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{active ? slotLabel(active) : 'Слот'}</h2>
              {active && equipped[active] && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setAssigned((a) => {
                      const n = { ...a };
                      delete n[active];
                      return n;
                    })
                  }
                >
                  <X className="h-3.5 w-3.5" aria-hidden /> Вернуть стандартный
                </Button>
              )}
            </div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {slots.map((s) => (
                <button
                  key={s.slotName}
                  type="button"
                  onClick={() => setActiveSlot(s.slotName)}
                  aria-pressed={active === s.slotName}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-xs',
                    active === s.slotName ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text',
                  )}
                >
                  {slotLabel(s.slotName)}
                  {equipped[s.slotName] && (
                    <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: rarityColor(equipped[s.slotName]!.rarity) }} />
                  )}
                </button>
              ))}
            </div>
            <Input aria-label="Поиск предмета для слота" placeholder="Найти предмет" value={pickerQuery} onChange={(e) => setPickerQuery(e.target.value)} />
            <div className="mt-3 grid max-h-[calc(100vh-380px)] auto-rows-max grid-cols-3 gap-2 overflow-y-auto pr-1" data-testid="slot-candidates">
              {candidates.length === 0 && <p className="col-span-3 py-6 text-center text-sm text-muted">Для этого слота нет предметов</p>}
              {candidates.map((it) => (
                <CosmeticTile
                  key={it.id}
                  item={it}
                  selected={active ? assigned[active] === it.id : false}
                  onOpen={() => active && setAssigned((a) => ({ ...a, [active]: it.id }))}
                />
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
