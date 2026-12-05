import { RefreshCw, Search, Star, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RANK_BRACKETS, type Confidence, type DraftAnalysis, type Position, type RankBracket } from '@core/draft-engine/types';
import type { HeroListItem } from '@core/contracts/api';
import { Button, EmptyState, ErrorNote, GameImage, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { onMainEvent } from '@/lib/api';
import { useDraftAnalysis, useDraftStatus, useDraftSync, useHeroes, useSettings, useUpdateSettings } from '@/lib/queries';
import { assetUrl, cn, formatDate } from '@/lib/utils';
import { useDraftBoard, type SlotRef } from './store';

const CONF_LABEL: Record<Confidence, string> = { high: 'надёжно', medium: 'средне', low: 'мало данных' };
const CONF_CLASS: Record<Confidence, string> = {
  high: 'border-success/50 text-success',
  medium: 'border-warning/50 text-warning',
  low: 'border-line-strong text-muted',
};
const POS_LABEL: Record<Position, string> = { 1: 'Керри', 2: 'Мид', 3: 'Хардлейн', 4: 'Роумер', 5: 'Саппорт' };
const pctText = (x: number) => `${(x * 100).toFixed(1)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;

export default function DraftAnalyzerPage() {
  const { data: settings } = useSettings();
  const saveSettings = useUpdateSettings();
  const bracket: RankBracket = settings?.draftBracket ?? 'legend_ancient';
  const { data: heroes } = useHeroes();
  const { data: status } = useDraftStatus(bracket);
  const sync = useDraftSync();
  const [progress, setProgress] = useState<{ step: string; done: number; total: number } | null>(null);
  useEffect(() => onMainEvent('draft.progress', (p) => setProgress(p.done >= p.total ? null : p)), []);

  const board = useDraftBoard();
  const heroById = useMemo(() => new Map((heroes ?? []).map((h) => [h.id, h])), [heroes]);
  const ids = (l: (number | null)[]) => l.filter((x): x is number => x !== null);
  const input = {
    bracket,
    radiant: ids(board.radiant),
    dire: ids(board.dire),
    bans: ids(board.bans),
    mySide: board.mySide,
    myPosition: board.myPosition,
    myHeroId: board.myHeroId,
  };
  const hasData = !!status && status.days > 0;
  const analysis = useDraftAnalysis(input, hasData);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Draft Analyzer"
        subtitle={
          status?.patch
            ? `Патч ${status.patch}: ${status.matches.toLocaleString('ru-RU')} рейтинговых матчей за ${status.days} из ${status.expectedDays} дн., OpenDota`
            : 'Анализ пиков по статистике текущего патча'
        }
        actions={
          <>
            <Select aria-label="Ранг" value={bracket} onChange={(e) => saveSettings.mutate({ draftBracket: e.target.value as RankBracket })}>
              {RANK_BRACKETS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </Select>
            <Button onClick={() => sync.mutate(bracket)} loading={sync.isPending || status?.syncing}>
              <RefreshCw className="h-4 w-4" aria-hidden /> Обновить статистику
            </Button>
          </>
        }
      />
      {progress && (
        <div className="panel px-4 py-2.5 text-sm" role="status">
          <div className="mb-1.5 flex justify-between text-muted">
            <span>{progress.step}</span>
            <span>
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-1 overflow-hidden rounded bg-line">
            <div className="h-full bg-sky transition-all" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
        </div>
      )}
      <ErrorNote error={sync.error ?? analysis.error} />
      {sync.data?.stoppedReason && <ErrorNote error={sync.data.stoppedReason} />}

      <DraftBoard heroById={heroById} />

      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] gap-4">
        <HeroPool heroes={heroes ?? []} />
        <section className="panel min-h-[420px] p-4" aria-label="Анализ драфта">
          {!hasData ? (
            <EmptyState
              title="Нет статистики для этого ранга"
              action={
                <Button variant="primary" onClick={() => sync.mutate(bracket)} loading={sync.isPending}>
                  Загрузить статистику
                </Button>
              }
            >
              Приложение загрузит агрегаты рейтинговых матчей текущего патча из OpenDota (около 3 запросов на день патча) и
              сохранит их локально. Дальше анализ работает без интернета.
            </EmptyState>
          ) : analysis.isPending ? (
            <Spinner label="Считаем" />
          ) : analysis.data ? (
            <AnalysisView a={analysis.data} heroById={heroById} lastFetchedAt={status?.lastFetchedAt ?? null} />
          ) : null}
        </section>
      </div>
    </div>
  );
}

function DraftBoard({ heroById }: { heroById: Map<number, HeroListItem> }) {
  const b = useDraftBoard();
  const slot = (ref: SlotRef, heroId: number | null, size: 'pick' | 'ban') => {
    const hero = heroId ? heroById.get(heroId) : undefined;
    const active = b.active.team === ref.team && b.active.index === ref.index;
    const isMine = ref.team === b.mySide && heroId !== null;
    return (
      <div key={`${ref.team}-${ref.index}`} className={cn('relative', size === 'pick' && 'min-w-0')}>
        <button
          type="button"
          onClick={() => b.setActive(ref)}
          aria-label={`${ref.team === 'bans' ? 'Бан' : ref.team === 'radiant' ? 'Свет' : 'Тьма'} ${ref.index + 1}: ${hero?.localizedName ?? 'пусто'}`}
          aria-pressed={active}
          className={cn(
            'block overflow-hidden rounded-md border bg-panel-2 transition-colors',
            size === 'pick' ? 'aspect-[16/9] w-full' : 'h-[34px] w-[60px]',
            active ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong',
            size === 'ban' && hero && 'grayscale',
          )}
        >
          {hero ? <GameImage src={assetUrl.hero(hero.shortName)} alt={hero.localizedName} className="h-full w-full" /> : null}
        </button>
        {hero && (
          <button
            type="button"
            aria-label={`Убрать ${hero.localizedName}`}
            onClick={() => b.clearSlot(ref)}
            className="absolute -right-1.5 -top-1.5 rounded-full bg-panel p-0.5 text-muted ring-1 ring-line hover:text-text"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        {isMine && size === 'pick' && (
          <button
            type="button"
            aria-label={b.myHeroId === heroId ? 'Это мой герой' : 'Отметить как моего героя'}
            aria-pressed={b.myHeroId === heroId}
            onClick={() => b.setMyHero(b.myHeroId === heroId ? null : heroId)}
            className="absolute bottom-1 left-1 rounded bg-black/60 p-0.5"
          >
            <Star className={cn('h-3.5 w-3.5', b.myHeroId === heroId ? 'fill-warning text-warning' : 'text-white/70')} />
          </button>
        )}
        {size === 'pick' && <div className="mt-1 h-4 truncate text-xs text-muted">{hero?.localizedName ?? ''}</div>}
      </div>
    );
  };

  return (
    <section className="panel flex flex-col gap-3 p-4" aria-label="Драфт">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-muted">Я играю за</span>
        <div role="radiogroup" aria-label="Моя сторона" className="flex gap-1 rounded-md border border-line p-0.5">
          {(['radiant', 'dire'] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={b.mySide === s}
              onClick={() => b.setMySide(s)}
              className={cn('rounded px-3 py-1 text-[13px]', b.mySide === s ? (s === 'radiant' ? 'bg-success/80 text-black' : 'bg-danger/80 text-white') : 'text-muted')}
            >
              {s === 'radiant' ? 'Силы Света' : 'Силы Тьмы'}
            </button>
          ))}
        </div>
        <Select
          aria-label="Моя позиция"
          value={b.myPosition ?? ''}
          onChange={(e) => b.setMyPosition(e.target.value ? (Number(e.target.value) as Position) : null)}
        >
          <option value="">Любая позиция</option>
          {([1, 2, 3, 4, 5] as Position[]).map((p) => (
            <option key={p} value={p}>
              Позиция {p}: {POS_LABEL[p]}
            </option>
          ))}
        </Select>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={b.reset}>
          Очистить драфт
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {(['radiant', 'dire'] as const).map((team) => (
          <div key={team} className={cn('rounded-md border p-3', team === 'radiant' ? 'border-success/30 bg-success/5' : 'border-danger/30 bg-danger/5')}>
            <h2 className={cn('mb-2 font-display text-lg font-semibold', team === 'radiant' ? 'text-success' : 'text-danger')}>
              {team === 'radiant' ? 'Силы Света' : 'Силы Тьмы'}
              {b.mySide === team && <span className="ml-2 text-sm font-medium text-muted">ваша команда</span>}
            </h2>
            <div className="grid grid-cols-5 gap-2">{b[team].map((h, i) => slot({ team, index: i }, h, 'pick'))}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm text-muted">Баны</span>
        {b.bans.map((h, i) => slot({ team: 'bans', index: i }, h, 'ban'))}
      </div>
    </section>
  );
}

function HeroPool({ heroes }: { heroes: HeroListItem[] }) {
  const b = useDraftBoard();
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const taken = new Set([...b.radiant, ...b.dire, ...b.bans].filter(Boolean));
  const list = heroes.filter((h) => !q || h.localizedName.toLowerCase().includes(q));
  const target = b.active.team === 'bans' ? 'бан' : b.active.team === 'radiant' ? 'Силы Света' : 'Силы Тьмы';
  return (
    <section className="panel flex flex-col gap-2 p-4" aria-label="Выбор героя">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden />
          <Input aria-label="Найти героя" placeholder="Найти героя" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-9" />
        </div>
        <span className="whitespace-nowrap text-xs text-muted">
          Слот: {target} {b.active.index + 1}
        </span>
      </div>
      <div className="grid max-h-[520px] auto-rows-max grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-1.5 overflow-y-auto pr-1" data-testid="hero-pool">
        {list.map((h) => (
          <button
            key={h.id}
            type="button"
            disabled={taken.has(h.id)}
            onClick={() => b.place(h.id)}
            title={h.localizedName}
            aria-label={h.localizedName}
            className="group overflow-hidden rounded border border-line text-left hover:border-accent disabled:opacity-25"
          >
            <GameImage
              src={assetUrl.hero(h.shortName)}
              alt={h.localizedName}
              className="h-[42px] w-full"
              fallback={<span className="px-1 text-center text-[11px] leading-tight text-faint">{h.localizedName}</span>}
            />
            <div className="truncate px-1 py-0.5 text-[11px] text-muted group-hover:text-text">{h.localizedName}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function ConfidenceBadge({ c }: { c: Confidence }) {
  return <span className={cn('rounded border px-1.5 py-px text-[11px]', CONF_CLASS[c])}>{CONF_LABEL[c]}</span>;
}

function AnalysisView({ a, heroById, lastFetchedAt }: { a: DraftAnalysis; heroById: Map<number, HeroListItem>; lastFetchedAt: number | null }) {
  const name = (id: number) => heroById.get(id)?.localizedName ?? `#${id}`;
  const [open, setOpen] = useState<number | null>(null);
  const p = a.radiantWinProbability;
  return (
    <div className="flex flex-col gap-4">
      {a.notes.map((n) => (
        <p key={n} className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm text-warning">
          {n}
        </p>
      ))}

      {p !== null && (
        <div aria-label="Оценка шансов">
          <div className="mb-1 flex justify-between text-sm">
            <span className="text-success">Свет {pctText(p)}</span>
            <span className="text-danger">Тьма {pctText(1 - p)}</span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded">
            <div className="bg-success" style={{ width: `${p * 100}%` }} />
            <div className="flex-1 bg-danger" />
          </div>
          <p className="mt-1 text-xs text-faint">Оценка модели по драфту, без учёта игроков. Обычно в пределах 40–60%.</p>
        </div>
      )}

      <section aria-label="Рекомендации">
        <h3 className="mb-2 font-display text-xl font-semibold">Кого взять</h3>
        {a.suggestions.length === 0 ? (
          <p className="text-sm text-muted">Ваша команда уже собрана.</p>
        ) : (
          <ol className="space-y-1.5">
            {a.suggestions.map((s) => {
              const h = heroById.get(s.heroId);
              const expanded = open === s.heroId;
              return (
                <li key={s.heroId} className="rounded-md border border-line">
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : s.heroId)}
                    aria-expanded={expanded}
                    className="flex w-full items-center gap-3 p-2 text-left hover:bg-white/5"
                  >
                    {h && <GameImage src={assetUrl.hero(h.shortName)} alt={h.localizedName} className="h-8 w-14 shrink-0 rounded" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{name(s.heroId)}</span>
                      <span className="block text-xs text-muted">
                        {s.position ? `Позиция ${s.position}, ` : ''}
                        {pctText(s.score)} с этим пиком
                      </span>
                    </span>
                    <span className={cn('font-display text-lg font-semibold', s.delta >= 0 ? 'text-success' : 'text-danger')}>{signed(s.delta)}</span>
                    <ConfidenceBadge c={s.confidence} />
                  </button>
                  {expanded && (
                    <ul className="space-y-1 border-t border-line px-3 py-2 text-sm">
                      {s.reasons.map((r) => (
                        <li key={r.text} className="flex gap-2">
                          <span className={cn('w-12 shrink-0 text-right tabular-nums', r.impact > 0 ? 'text-success' : r.impact < 0 ? 'text-danger' : 'text-faint')}>
                            {r.kind === 'position' ? '' : signed(r.impact)}
                          </span>
                          <span className="flex-1 text-muted">{r.text}</span>
                          {r.kind !== 'position' && <ConfidenceBadge c={r.confidence} />}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-1 text-xs text-faint">
          Число справа: прибавка к шансу в процентных пунктах относительно среднего доступного пика. Нажмите, чтобы увидеть причины.
        </p>
      </section>

      {a.threats.length > 0 && (
        <section aria-label="Угрозы">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="font-display text-xl font-semibold">Угрозы для вашего героя</h3>
            <Link to="/builds" className="text-sm text-sky hover:underline">
              Сборка против этого драфта
            </Link>
          </div>
          <ul className="space-y-1 text-sm">
            {a.threats.map((t) => (
              <li key={t.heroId} className="flex gap-2">
                <span className={cn('w-12 shrink-0 text-right tabular-nums', t.impact < 0 ? 'text-danger' : 'text-success')}>{signed(t.impact)}</span>
                <span className="flex-1 text-muted">{t.text}</span>
                <ConfidenceBadge c={t.confidence} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Команды" className="grid grid-cols-2 gap-3">
        {a.teams.map((t) => (
          <div key={t.side}>
            <h3 className={cn('mb-1 font-display text-lg font-semibold', t.side === 'radiant' ? 'text-success' : 'text-danger')}>
              {t.side === 'radiant' ? 'Свет' : 'Тьма'}
            </h3>
            {t.positions.length === 0 ? (
              <p className="text-sm text-faint">Нет героев</p>
            ) : (
              <ul className="text-sm">
                {[...t.positions].sort((x, y) => x.position - y.position).map((p) => (
                  <li key={p.heroId} className="text-muted">
                    {p.position}. {name(p.heroId)} <span className="text-faint">({Math.round(p.share * 100)}% игр на позиции)</span>
                  </li>
                ))}
              </ul>
            )}
            {t.strengths.slice(0, 3).map((e) => (
              <p key={e.text} className="mt-1 text-xs text-success">
                {signed(e.impact)} {e.text}
              </p>
            ))}
            {t.weaknesses.slice(0, 3).map((e) => (
              <p key={e.text} className="mt-1 text-xs text-danger">
                {signed(e.impact)} {e.text}
              </p>
            ))}
          </div>
        ))}
      </section>

      <p className="text-xs text-faint">
        Источник: OpenDota, рейтинговые матчи All Pick, патч {a.patch}, {a.sample.matches.toLocaleString('ru-RU')} матчей за {a.sample.days} дн.
        Обновлено {formatDate(lastFetchedAt)}. Позиции: роли героев и про-матчи за 90 дней.
      </p>
    </div>
  );
}
