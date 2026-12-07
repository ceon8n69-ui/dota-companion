import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Aggregate, AnalyticsSummary, CoachFinding, GroupStat, MatchupStat } from '@core/analytics-engine/types';
import { LANE_LABELS, POSITION_LABELS } from '@core/analytics-engine/stats';
import { HeroPicker } from '@/components/HeroPicker';
import { LineChart } from '@/components/LineChart';
import { EmptyState, PageHeader, Select, Spinner, Switch, Tabs } from '@/components/ui';
import { useAnalyticsSummary, useCoachReport, useCompare, useMatchesStatus, useMatchList } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';
import { AccountPanel } from '../Matches/AccountPanel';
import { clock, dateTime, HeroIcon, ItemIcon, ItemRow, Kda, num, pct, ResultBadge, useLookups } from '../Matches/shared';

type Tab = 'overview' | 'heroes' | 'matchups' | 'builds' | 'compare' | 'coach';
const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'overview', label: 'Обзор' },
  { value: 'heroes', label: 'Герои' },
  { value: 'matchups', label: 'Матчапы' },
  { value: 'builds', label: 'Сборки' },
  { value: 'compare', label: 'Сравнение матчей' },
  { value: 'coach', label: 'AI Coach' },
];
const PERIODS = [
  { v: '', label: 'За всё время' },
  { v: '30', label: '30 дней' },
  { v: '90', label: '90 дней' },
  { v: '365', label: 'Год' },
];

export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) ?? 'overview';
  const setTab = (t: Tab) => setParams((p) => (p.set('tab', t), p), { replace: true });
  const { data: st } = useMatchesStatus();
  const [heroId, setHeroId] = useState<number | null>(null);
  const [days, setDays] = useState('');
  const [rankedOnly, setRankedOnly] = useState(false);
  const summary = useAnalyticsSummary({ heroId, days: days ? Number(days) : null, rankedOnly });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Аналитика" subtitle="Личная статистика, матчапы, эффективность ваших сборок и разбор AI Coach — только по вашим реальным матчам." />
      {(!st?.accountId || st.total === 0) && <AccountPanel />}
      {st?.accountId && st.total > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <HeroPicker id="analytics-hero" value={heroId} onChange={setHeroId} allowAll />
            <Select aria-label="Период" value={days} onChange={(e) => setDays(e.target.value)}>
              {PERIODS.map((p) => (
                <option key={p.v} value={p.v}>
                  {p.label}
                </option>
              ))}
            </Select>
            <Switch id="ranked-only" checked={rankedOnly} onCheckedChange={setRankedOnly} label="Только рейтинговые" />
            <span className="ml-auto text-sm text-muted">
              {summary.data ? `${summary.data.total.matches} матчей, ${formatDate(summary.data.firstMatchAt)} — ${formatDate(summary.data.lastMatchAt)}` : ''}
            </span>
          </div>
          <Tabs label="Разделы аналитики" value={tab} onChange={setTab} items={TABS} />
          {tab === 'compare' ? (
            <CompareTab a={Number(params.get('a')) || null} b={Number(params.get('b')) || null} onPick={(a, b) => setParams((p) => (p.set('a', String(a ?? '')), p.set('b', String(b ?? '')), p), { replace: true })} />
          ) : tab === 'coach' ? (
            <CoachTab />
          ) : !summary.data ? (
            summary.isLoading ? <Spinner /> : <EmptyState title="Нет данных">Импортируйте матчи.</EmptyState>
          ) : summary.data.total.matches === 0 ? (
            <EmptyState title="Нет матчей по фильтру">Измените героя, период или отключите «Только рейтинговые».</EmptyState>
          ) : tab === 'overview' ? (
            <Overview s={summary.data} />
          ) : tab === 'heroes' ? (
            <HeroesTab s={summary.data} onPick={setHeroId} />
          ) : tab === 'matchups' ? (
            <MatchupsTab s={summary.data} />
          ) : (
            <BuildsTab s={summary.data} />
          )}
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="panel p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="font-display text-3xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-faint">{sub}</div>}
    </div>
  );
}

function Overview({ s }: { s: AnalyticsSummary }) {
  const t = s.total;
  const r = s.recent;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-6 gap-3">
        <Tile label="Винрейт" value={pct(t.winrate)} sub={`${t.wins} побед из ${t.matches}`} />
        <Tile label="KDA" value={num(t.kda, 2)} sub={`${num(t.kills, 1)} / ${num(t.deaths, 1)} / ${num(t.assists, 1)}`} />
        <Tile label="GPM" value={num(t.gpm)} sub={t.withEconomy < t.matches ? `по ${t.withEconomy} матчам с данными` : undefined} />
        <Tile label="XPM" value={num(t.xpm)} />
        <Tile label="Добивания в минуту" value={num(t.lastHitsPerMin, 1)} />
        <Tile label="Последние 20 игр" value={pct(r.winrate)} sub={`KDA ${num(r.kda, 2)}, GPM ${num(r.gpm)}`} />
      </div>
      <section className="panel p-4" aria-label="Динамика">
        <h2 className="font-display text-lg font-semibold">Винрейт по отрезкам из 20 игр</h2>
        <p className="mb-2 text-xs text-faint">Пунктир — средний винрейт за выбранный период.</p>
        <LineChart
          label="Винрейт по отрезкам из 20 игр"
          points={s.trend.map((p) => ({ x: p.to, y: p.winrate, note: `${p.matches} игр, GPM ${num(p.gpm)}` }))}
          baseline={t.winrate ?? undefined}
          baselineLabel={`среднее ${pct(t.winrate)}`}
          domain={[0, 1]}
          formatX={(x) => formatDate(x)}
          formatY={(v) => pct(v)}
        />
      </section>
      <div className="grid grid-cols-2 gap-4">
        <GroupTable title="По линии" rows={s.byLane} label={(k) => LANE_LABELS[k]} empty="Линии известны только в разобранных матчах." />
        <GroupTable title="По позиции" rows={s.byPosition} label={(k) => POSITION_LABELS[k]} empty="Позиция определяется по деталям разобранных матчей — загрузите детали." />
        <GroupTable title="По длительности" rows={s.byDuration} label={(k) => s.byDuration.find((d) => d.key === k)!.label} />
        <GroupTable title="Соло и в группе" rows={s.byParty} label={(k) => s.byParty.find((d) => d.key === k)!.label} />
      </div>
    </div>
  );
}

function GroupTable({ title, rows, label, empty }: { title: string; rows: Array<GroupStat>; label: (k: number) => string; empty?: string }) {
  const visible = rows.filter((r) => r.matches > 0);
  return (
    <section className="panel p-4" aria-label={title}>
      <h2 className="mb-2 font-display text-lg font-semibold">{title}</h2>
      {!visible.length ? (
        <p className="text-sm text-muted">{empty ?? 'Нет данных.'}</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-faint">
            <tr>
              <th className="py-1 font-medium" />
              <th className="py-1 text-right font-medium">Матчи</th>
              <th className="py-1 text-right font-medium">Винрейт</th>
              <th className="py-1 text-right font-medium">KDA</th>
              <th className="py-1 text-right font-medium">GPM</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.key} className="border-t border-line">
                <td className="py-1.5">{label(r.key)}</td>
                <AggCells a={r} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function AggCells({ a }: { a: Aggregate }) {
  return (
    <>
      <td className="py-1.5 text-right tabular-nums">{a.matches}</td>
      <td className={cn('py-1.5 text-right tabular-nums', (a.winrate ?? 0.5) >= 0.55 ? 'text-success' : (a.winrate ?? 0.5) <= 0.45 ? 'text-danger' : '')}>{pct(a.winrate)}</td>
      <td className="py-1.5 text-right tabular-nums">{num(a.kda, 2)}</td>
      <td className="py-1.5 text-right tabular-nums">{num(a.gpm)}</td>
    </>
  );
}

function HeroesTab({ s, onPick }: { s: AnalyticsSummary; onPick: (id: number) => void }) {
  const { heroName } = useLookups();
  return (
    <section className="panel p-4" aria-label="Статистика по героям">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-faint">
          <tr>
            <th className="py-1 font-medium">Герой</th>
            <th className="py-1 text-right font-medium">Матчи</th>
            <th className="py-1 text-right font-medium">Винрейт</th>
            <th className="py-1 text-right font-medium">KDA</th>
            <th className="py-1 text-right font-medium">GPM</th>
            <th className="py-1 text-right font-medium">XPM</th>
            <th className="py-1 text-right font-medium">Добивания/мин</th>
          </tr>
        </thead>
        <tbody>
          {s.byHero.map((h) => (
            <tr key={h.key} className="cursor-pointer border-t border-line hover:bg-white/[0.03]" onClick={() => onPick(h.key)} title="Показать статистику только по этому герою">
              <td className="py-1.5">
                <span className="flex items-center gap-2.5">
                  <HeroIcon heroId={h.key} className="h-7 w-12" />
                  {heroName(h.key)}
                </span>
              </td>
              <AggCells a={h} />
              <td className="py-1.5 text-right tabular-nums">{num(h.xpm)}</td>
              <td className="py-1.5 text-right tabular-nums">{num(h.lastHitsPerMin, 1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function MatchupList({ title, rows, tone }: { title: string; rows: MatchupStat[]; tone: 'good' | 'bad' }) {
  const { heroName } = useLookups();
  return (
    <section className="panel p-4" aria-label={title}>
      <h2 className="mb-2 font-display text-lg font-semibold">{title}</h2>
      {!rows.length ? (
        <p className="text-sm text-muted">Нет героев с заметным отклонением при достаточном числе игр.</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.heroId} className="flex items-center gap-2.5 text-sm">
              <HeroIcon heroId={r.heroId} className="h-7 w-12" />
              <span className="flex-1">{heroName(r.heroId)}</span>
              <span className="tabular-nums text-muted">
                {r.wins}/{r.matches}
              </span>
              <span className={cn('w-14 text-right tabular-nums', tone === 'good' ? 'text-success' : 'text-danger')}>{pct(r.winrate)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MatchupsTab({ s }: { s: AnalyticsSummary }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">Рейтинг учитывает размер выборки: результат по 3 играм не перевешивает результат по 30. Сравнение идёт с вашим средним винрейтом {pct(s.total.winrate)}.</p>
      <div className="grid grid-cols-2 gap-4">
        <MatchupList title="Удобные противники" rows={s.vsEnemies.best} tone="good" />
        <MatchupList title="Неудобные противники" rows={s.vsEnemies.worst} tone="bad" />
        <MatchupList title="Лучшие союзники" rows={s.withAllies.best} tone="good" />
        <MatchupList title="Худшие союзники" rows={s.withAllies.worst} tone="bad" />
      </div>
    </div>
  );
}

function BuildsTab({ s }: { s: AnalyticsSummary }) {
  const { heroName } = useLookups();
  return (
    <div className="grid grid-cols-[3fr_2fr] gap-4">
      <section className="panel p-4" aria-label="Эффективность предметов">
        <h2 className="font-display text-lg font-semibold">Эффективность предметов</h2>
        <p className="mb-2 text-xs text-faint">
          Предметы в инвентаре на конец игры. «Без предмета» — ваши игры на тех же героях, закончившиеся без него. Время покупки — по разобранным матчам.
        </p>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-faint">
            <tr>
              <th className="py-1 font-medium">Предмет</th>
              <th className="py-1 text-right font-medium">Матчи</th>
              <th className="py-1 text-right font-medium">С предметом</th>
              <th className="py-1 text-right font-medium">Без предмета</th>
              <th className="py-1 text-right font-medium">Покупка</th>
            </tr>
          </thead>
          <tbody>
            {s.items.slice(0, 40).map((it) => (
              <tr key={it.itemId} className="border-t border-line">
                <td className="py-1.5">
                  <span className="flex items-center gap-2">
                    <ItemIcon itemId={it.itemId} />
                    {it.name}
                  </span>
                </td>
                <td className="py-1.5 text-right tabular-nums">{it.matches}</td>
                <td className="py-1.5 text-right tabular-nums">{pct(it.winrate)}</td>
                <td className="py-1.5 text-right tabular-nums text-muted">{pct(it.winrateWithout)}</td>
                <td className="py-1.5 text-right tabular-nums text-muted" title={it.timedMatches ? `по ${it.timedMatches} разобранным матчам` : undefined}>
                  {it.avgMinute === null ? '—' : `${it.avgMinute.toFixed(1)} мин`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!s.items.length && <p className="text-sm text-muted">Пока мало матчей, чтобы оценить предметы.</p>}
      </section>
      <section className="panel p-4" aria-label="Ваши сборки">
        <h2 className="font-display text-lg font-semibold">Ваши сборки</h2>
        <p className="mb-2 text-xs text-faint">Три самых дорогих предмета на конец игры, сгруппированные по герою. Показаны сборки, встретившиеся 2+ раза.</p>
        {!s.builds.length ? (
          <p className="text-sm text-muted">Повторяющихся сборок пока нет.</p>
        ) : (
          <ul className="space-y-2">
            {s.builds.map((b) => (
              <li key={`${b.heroId}:${b.items.join(',')}`} className="flex items-center gap-3 border-t border-line pt-2 text-sm">
                <HeroIcon heroId={b.heroId} className="h-7 w-12" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-muted">{heroName(b.heroId)}</div>
                  <ItemRow ids={b.items} />
                </div>
                <div className="text-right">
                  <div className={cn('tabular-nums', b.winrate >= 0.55 ? 'text-success' : b.winrate <= 0.45 ? 'text-danger' : '')}>{pct(b.winrate)}</div>
                  <div className="text-xs text-faint">
                    {b.wins}/{b.matches}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CompareTab({ a, b, onPick }: { a: number | null; b: number | null; onPick: (a: number | null, b: number | null) => void }) {
  const { data: list } = useMatchList({ limit: 200, offset: 0 });
  const { heroName } = useLookups();
  const cmp = useCompare(a, b);
  const opts = useMemo(() => list?.rows ?? [], [list]);
  const picker = (value: number | null, set: (v: number | null) => void, label: string) => (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)} className="min-w-[340px]">
      <option value="">{label}</option>
      {opts.map((m) => (
        <option key={m.matchId} value={m.matchId}>
          {heroName(m.heroId)} — {m.won === null ? '?' : m.won ? 'победа' : 'поражение'}, {m.kills}/{m.deaths}/{m.assists}, {dateTime(m.startTime)}
        </option>
      ))}
    </Select>
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        {picker(a, (v) => onPick(v, b), 'Матч А')}
        {picker(b, (v) => onPick(a, v), 'Матч Б')}
      </div>
      {!a || !b ? (
        <EmptyState title="Выберите два матча">Или отметьте их в истории матчей и нажмите «Сравнить».</EmptyState>
      ) : a === b ? (
        <EmptyState title="Выбран один и тот же матч" />
      ) : !cmp.data ? (
        <Spinner />
      ) : (
        <section className="panel p-4" aria-label="Сравнение">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="py-1" />
                {[cmp.data.a, cmp.data.b].map((m) => (
                  <th key={m.matchId} className="py-1 text-right font-normal">
                    <Link to={`/matches/${m.matchId}`} className="inline-flex items-center gap-2 hover:underline">
                      <HeroIcon heroId={m.heroId} className="h-7 w-12" />
                      <span className="text-left leading-tight">
                        <ResultBadge won={m.won} />
                        <span className="block text-xs text-faint">{dateTime(m.startTime)}</span>
                      </span>
                    </Link>
                  </th>
                ))}
                <th className="py-1 text-right text-xs font-medium text-faint">Б − А</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line">
                <td className="py-1.5 text-muted">K/D/A</td>
                <td className="py-1.5 text-right">
                  <Kda k={cmp.data.a.kills} d={cmp.data.a.deaths} a={cmp.data.a.assists} />
                </td>
                <td className="py-1.5 text-right">
                  <Kda k={cmp.data.b.kills} d={cmp.data.b.deaths} a={cmp.data.b.assists} />
                </td>
                <td />
              </tr>
              {cmp.data.rows.map((r) => {
                const better = r.diff === null || Math.abs(r.diff) < 1e-9 ? null : r.diff > 0 === r.higherIsBetter;
                const fmt = (v: number | null, signed = false) => {
                  if (v === null) return '—';
                  const sign = signed && v > 0 ? '+' : '';
                  if (r.key === 'duration') return `${sign}${clock(v * 60)}`;
                  return sign + num(v, Number.isInteger(v) ? 0 : Math.abs(v) < 20 ? 1 : 0);
                };
                return (
                  <tr key={r.key} className="border-t border-line">
                    <td className="py-1.5 text-muted">{r.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmt(r.a)}</td>
                    <td className="py-1.5 text-right tabular-nums">{fmt(r.b)}</td>
                    <td className={cn('py-1.5 text-right tabular-nums', better === true && 'text-success', better === false && 'text-danger')}>{fmt(r.diff, true)}</td>
                  </tr>
                );
              })}
              <tr className="border-t border-line">
                <td className="py-1.5 text-muted">Предметы</td>
                <td className="py-1.5">
                  <span className="flex justify-end">
                    <ItemRow ids={cmp.data.a.items} />
                  </span>
                </td>
                <td className="py-1.5">
                  <span className="flex justify-end">
                    <ItemRow ids={cmp.data.b.items} />
                  </span>
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

const KIND = {
  weakness: { label: 'Над чем работать', cls: 'border-l-danger' },
  strength: { label: 'Сильная сторона', cls: 'border-l-success' },
  info: { label: 'Наблюдение', cls: 'border-l-sky' },
} as const;

function FindingCard({ f }: { f: CoachFinding }) {
  return (
    <li className={cn('panel border-l-4 p-4', KIND[f.kind].cls)} data-testid="coach-finding">
      <div className="text-xs text-faint">{KIND[f.kind].label}</div>
      <h3 className="font-display text-lg font-semibold">{f.title}</h3>
      <p className="text-sm">{f.detail}</p>
      {f.evidence.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-sm text-muted">
          {f.evidence.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {f.matchIds.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-faint">Примеры:</span>
          {f.matchIds.map((id) => (
            <Link key={id} to={`/matches/${id}`} className="text-sky hover:underline">
              {id}
            </Link>
          ))}
        </div>
      )}
    </li>
  );
}

function CoachTab() {
  const { data: r, isLoading } = useCoachReport();
  if (isLoading) return <Spinner />;
  if (!r) return <EmptyState title="Нет данных">Импортируйте матчи.</EmptyState>;
  return (
    <div className="grid grid-cols-[2fr_1fr] gap-4">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Разбор по {r.matchesAnalyzed} матчам, из них {r.detailedMatches} с деталями. Каждый вывод основан на ваших матчах и показывает цифры, на которых построен. Фильтры выше на отчёт не влияют.
        </p>
        {!r.enough ? (
          <EmptyState title="Пока мало матчей для выводов">{r.limits[0]}</EmptyState>
        ) : r.findings.length === 0 ? (
          <EmptyState title="Явных отклонений не найдено">Ваши показатели ровные по всем проверкам, для которых хватает данных.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {r.findings.map((f) => (
              <FindingCard key={f.id} f={f} />
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-4">
        <section className="panel p-4" aria-label="Рекомендации">
          <h2 className="mb-2 font-display text-lg font-semibold">Рекомендации</h2>
          {r.recommendations.length ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {r.recommendations.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">Слабых мест с достаточной выборкой не найдено.</p>
          )}
        </section>
        {r.limits.length > 0 && (
          <section className="panel p-4" aria-label="Чего не хватает">
            <h2 className="mb-2 font-display text-lg font-semibold">Чего не хватает для полного разбора</h2>
            <ul className="space-y-1.5 text-sm text-muted">
              {r.limits.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
