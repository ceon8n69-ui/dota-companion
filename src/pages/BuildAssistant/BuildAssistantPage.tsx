import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BuildResultDto, HeroListItem } from '@core/contracts/api';
import type { Confidence, ItemPick, SituationalItem } from '@core/build-engine/types';
import { HeroPicker } from '@/components/HeroPicker';
import { Button, EmptyState, ErrorNote, GameImage, PageHeader, Select, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useBuild, useHeroes } from '@/lib/queries';
import { assetUrl, cn, formatDate } from '@/lib/utils';
import { useDraftBoard } from '../DraftAnalyzer/store';

type Pos = 1 | 2 | 3 | 4 | 5;
const CONF: Record<Confidence, { label: string; cls: string }> = {
  high: { label: 'сильный сигнал', cls: 'border-success/50 text-success' },
  medium: { label: 'средний сигнал', cls: 'border-warning/50 text-warning' },
  low: { label: 'слабый сигнал', cls: 'border-line-strong text-muted' },
};
const CATEGORY = { defense: 'Защита', offense: 'Атака', utility: 'Полезное' } as const;
const PHASE = { start: 'Старт', early: 'Ранняя игра', core: 'Основа', late: 'Поздняя игра', situational: 'Против драфта' } as const;
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const time = (s: number | null) => (s === null ? '' : s <= 0 ? 'на старте' : `~${Math.round(s / 60)} мин`);

export default function BuildAssistantPage() {
  const board = useDraftBoard();
  const enemySide = board.mySide === 'radiant' ? 'dire' : 'radiant';
  const fromDraft = board[enemySide].filter((x): x is number => x !== null);
  const [heroId, setHeroId] = useState<number | null>(board.myHeroId);
  const [position, setPosition] = useState<Pos | null>(board.myPosition);
  const [enemies, setEnemies] = useState<number[]>(fromDraft);
  const [refreshing, setRefreshing] = useState<unknown>(null);
  const qc = useQueryClient();
  const { data: heroes } = useHeroes();
  const heroById = useMemo(() => new Map((heroes ?? []).map((h) => [h.id, h])), [heroes]);
  const input = heroId ? { heroId, enemies, position } : null;
  const build = useBuild(input);

  const refresh = async () => {
    if (!heroId) return;
    setRefreshing(true);
    try {
      const fresh = await invoke('builds.recommend', { heroId, enemies, position, refresh: true });
      qc.setQueryData(['builds.recommend', input], fresh);
      setRefreshing(null);
    } catch (e) {
      setRefreshing(e);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Build Assistant"
        subtitle="Сборка героя по про-матчам текущего патча и предметы против конкретного драфта, с объяснением каждого выбора."
        actions={
          heroId && (
            <Button onClick={refresh} loading={refreshing === true}>
              <RefreshCw className="h-4 w-4" aria-hidden /> Обновить данные
            </Button>
          )
        }
      />
      <section className="panel flex flex-wrap items-center gap-3 p-4" aria-label="Параметры">
        <HeroPicker id="build-hero" value={heroId} onChange={setHeroId} />
        <Select aria-label="Позиция" value={position ?? ''} onChange={(e) => setPosition(e.target.value ? (Number(e.target.value) as Pos) : null)}>
          <option value="">Позиция по ролям героя</option>
          {[1, 2, 3, 4, 5].map((p) => (
            <option key={p} value={p}>
              Позиция {p}
            </option>
          ))}
        </Select>
        <span className="ml-2 text-sm text-muted">Соперники:</span>
        <ul className="flex flex-wrap gap-1.5" aria-label="Соперники">
          {enemies.map((id) => (
            <li key={id} className="flex items-center gap-1 rounded-full border border-danger/40 bg-danger/10 py-0.5 pl-2.5 pr-1 text-[13px]">
              {heroById.get(id)?.localizedName ?? id}
              <button type="button" aria-label={`Убрать ${heroById.get(id)?.localizedName ?? id}`} onClick={() => setEnemies(enemies.filter((x) => x !== id))} className="rounded-full p-0.5 hover:bg-white/10">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
        {enemies.length < 5 && (
          <EnemyAdd heroes={heroes ?? []} exclude={[...enemies, ...(heroId ? [heroId] : [])]} onAdd={(id) => setEnemies([...enemies, id])} />
        )}
        {fromDraft.length > 0 && fromDraft.join() !== enemies.join() && (
          <Button size="sm" variant="ghost" onClick={() => setEnemies(fromDraft)}>
            Взять из драфта
          </Button>
        )}
      </section>
      <ErrorNote error={build.error ?? (refreshing && refreshing !== true ? refreshing : null)} />

      {!heroId ? (
        <EmptyState title="Выберите героя">Можно отметить своего героя звёздочкой в Draft Analyzer — тогда он и соперники подставятся сами.</EmptyState>
      ) : build.isPending ? (
        <Spinner label="Собираем данные OpenDota" />
      ) : build.data ? (
        <BuildView b={build.data} heroById={heroById} />
      ) : null}
    </div>
  );
}

function EnemyAdd({ heroes, exclude, onAdd }: { heroes: HeroListItem[]; exclude: number[]; onAdd: (id: number) => void }) {
  return (
    <Select aria-label="Добавить соперника" value="" onChange={(e) => e.target.value && onAdd(Number(e.target.value))}>
      <option value="">+ соперник</option>
      {[...heroes]
        .filter((h) => !exclude.includes(h.id))
        .sort((a, b) => a.localizedName.localeCompare(b.localizedName))
        .map((h) => (
          <option key={h.id} value={h.id}>
            {h.localizedName}
          </option>
        ))}
    </Select>
  );
}

function ItemIcon({ k, name, size = 'md' }: { k: string; name: string; size?: 'sm' | 'md' }) {
  return <GameImage src={assetUrl.item(k)} alt={name} className={cn('shrink-0 rounded', size === 'md' ? 'h-[33px] w-[45px]' : 'h-[24px] w-[33px]')} fallback={<span className="px-0.5 text-center text-[9px] leading-none">{name}</span>} />;
}

function ItemRow({ i, names }: { i: ItemPick; names: (k: string) => string }) {
  return (
    <li className="flex gap-3 rounded-md border border-line p-2">
      <ItemIcon k={i.key} name={i.name} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-medium">
            {i.name}
            {i.quantity && i.quantity > 1 ? ` ×${i.quantity}` : ''}
          </span>
          <span className="text-xs text-muted">{time(i.medianTime)}</span>
        </div>
        <p className="text-xs text-muted">
          {i.reason}. Побед с ним у про: {pct(i.winrate)}
          {i.publicGames >= 30 ? `; в публичных играх: ${pct(i.publicWinrate)} из ${i.publicGames.toLocaleString('ru-RU')}` : ''}
        </p>
        {i.alternatives.length > 0 && <p className="text-xs text-faint">Альтернативы: {i.alternatives.map(names).join(', ')}</p>}
      </div>
    </li>
  );
}

function Situational({ s, heroById }: { s: SituationalItem; heroById: Map<number, HeroListItem> }) {
  return (
    <li className="flex gap-3 rounded-md border border-line p-2">
      <ItemIcon k={s.key} name={s.name} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{s.name}</span>
          <span className="text-xs text-muted">{CATEGORY[s.category]}</span>
          <span className={cn('ml-auto rounded border px-1.5 py-px text-[11px]', CONF[s.confidence].cls)}>{CONF[s.confidence].label}</span>
        </div>
        <ul className="mt-0.5 space-y-0.5 text-xs text-muted">
          {s.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="mt-0.5 text-[11px] text-faint">Из-за: {s.triggeredBy.map((id) => heroById.get(id)?.localizedName ?? id).join(', ')}</p>
      </div>
    </li>
  );
}

function BuildView({ b, heroById }: { b: BuildResultDto; heroById: Map<number, HeroListItem> }) {
  const all = [...b.starting, ...b.early, ...b.core, ...b.late];
  const nameOf = (k: string) => all.find((i) => i.key === k)?.name ?? b.situational.find((s) => s.key === k)?.name ?? k;
  const phases: Array<[keyof typeof PHASE, ItemPick[]]> = [
    ['start', b.starting],
    ['early', b.early],
    ['core', b.core],
    ['late', b.late],
  ];
  return (
    <div className="flex flex-col gap-4">
      {b.notes.map((n) => (
        <p key={n} className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm text-warning">
          {n}
        </p>
      ))}
      <div className="grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] gap-4">
        <section className="panel flex flex-col gap-4 p-4" aria-label="Сборка">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-2xl font-semibold">Сборка ({b.role === 'core' ? 'кор' : 'саппорт'})</h2>
            <span className="text-xs text-muted">
              {b.sample.proGames} про-игр{b.sample.proWinrate !== null ? `, ${pct(b.sample.proWinrate)} побед` : ''}
            </span>
          </div>
          {phases.map(([phase, list]) =>
            list.length ? (
              <div key={phase}>
                <h3 className="mb-1.5 font-display text-lg font-semibold">{PHASE[phase]}</h3>
                <ul className="space-y-1.5">
                  {list.map((i) => (
                    <ItemRow key={i.key} i={i} names={nameOf} />
                  ))}
                </ul>
              </div>
            ) : null,
          )}
          {!all.length && <p className="text-sm text-muted">Недостаточно про-матчей, чтобы показать типовую сборку.</p>}
        </section>

        <div className="flex flex-col gap-4">
          <section className="panel p-4" aria-label="Против драфта">
            <h2 className="mb-2 font-display text-2xl font-semibold">Против этого драфта</h2>
            {b.situational.length ? (
              <ul className="space-y-1.5">
                {b.situational.map((s) => (
                  <Situational key={s.key} s={s} heroById={heroById} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Ситуативных предметов нет — смотрите основу сборки.</p>
            )}
          </section>
          <section className="panel p-4" aria-label="Порядок покупки">
            <h2 className="mb-2 font-display text-xl font-semibold">Порядок покупки</h2>
            <ol className="space-y-1 text-sm">
              {b.priority.map((p, idx) => (
                <li key={`${p.key}-${idx}`} className="flex items-center gap-2">
                  <span className="w-5 text-right text-faint">{idx + 1}.</span>
                  <ItemIcon k={p.key} name={p.name} size="sm" />
                  <span className="font-medium">{p.name}</span>
                  <span className={cn('text-xs', p.phase === 'situational' ? 'text-warning' : 'text-faint')}>{PHASE[p.phase]}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      <section className="panel p-4" aria-label="Прокачка">
        <h2 className="mb-2 font-display text-xl font-semibold">Прокачка способностей</h2>
        {b.skills.length ? (
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(64px,1fr))] gap-1.5">
            {b.skills.map((s) => (
              <li key={s.level} className="rounded-md border border-line p-1 text-center" title={`${s.name}: ${pct(s.share)} из ${s.games} игр`}>
                <div className="text-[11px] text-faint">ур. {s.level}</div>
                <GameImage src={assetUrl.ability(s.abilityKey)} alt={s.name} className="mx-auto my-0.5 h-9 w-9 rounded" fallback={<span className="text-[9px] leading-tight">{s.name}</span>} />
                <div className="text-[11px] text-muted">{pct(s.share)}</div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-muted">Нет данных о прокачке в про-матчах.</p>
        )}
        <h3 className="mb-1.5 mt-4 font-display text-lg font-semibold">Таланты</h3>
        <table className="w-full text-sm">
          <tbody>
            {[...b.talents].reverse().map((t) => (
              <tr key={t.heroLevel} className="border-t border-line first:border-0">
                <td className="w-12 py-1.5 font-display font-semibold text-warning">{t.heroLevel}</td>
                {t.options.map((o) => (
                  <td key={o.key} className={cn('py-1.5 pr-3', t.recommended === o.key ? 'text-text' : 'text-muted')}>
                    {t.recommended === o.key && <span className="mr-1 text-success">✓</span>}
                    {o.name}
                    {o.games > 0 && <span className="ml-1 text-xs text-faint">({pct(o.share)}, {o.games} игр)</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <p className="text-xs text-faint">
        Источники: {b.sample.patchNote}. Данные загружены {formatDate(b.dataFetchedAt)}
        {b.offline ? ' (без связи, из кэша)' : ''}. Анализ эффективности ваших собственных сборок появится вместе с историей матчей (этап 8).
      </p>
    </div>
  );
}
