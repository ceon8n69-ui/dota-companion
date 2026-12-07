import { ArrowLeft, Download, ExternalLink, ScanSearch } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { DetailPlayer, MatchDetail } from '@core/analytics-engine/types';
import type { MatchView } from '@core/contracts/api';
import { LANE_LABELS, POSITION_LABELS } from '@core/analytics-engine/stats';
import { Button, EmptyState, ErrorNote, GameImage, PageHeader, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { invalidateMatches, useMatchView } from '@/lib/queries';
import { assetUrl, cn, formatDate } from '@/lib/utils';
import { clock, dateTime, HeroIcon, ItemIcon, ItemRow, Kda, num, ResultBadge, useLookups } from './shared';
import { AdvantageChart } from './AdvantageChart';

/** Purchases that say nothing about the build. */
const NOISE = new Set(['tpscroll', 'ward_observer', 'ward_sentry', 'tango', 'flask', 'clarity', 'enchanted_mango', 'faerie_fire', 'smoke_of_deceit', 'dust', 'blood_grenade']);

const BENCH: Array<[string, string]> = [
  ['gold_per_min', 'Золото в минуту'],
  ['xp_per_min', 'Опыт в минуту'],
  ['last_hits_per_min', 'Добивания в минуту'],
  ['hero_damage_per_min', 'Урон по героям в минуту'],
  ['tower_damage', 'Урон по строениям'],
  ['deaths_per_min', 'Мало смертей'],
];

export default function MatchDetailPage() {
  const matchId = Number(useParams().id);
  const qc = useQueryClient();
  const { data: view, isLoading } = useMatchView(matchId);
  const { heroName } = useLookups();
  const [notice, setNotice] = useState<string | null>(null);
  const fetchDetail = useMutation({
    mutationFn: () => invoke('matches.fetchDetail', matchId),
    onSuccess: (v) => {
      qc.setQueryData(['matches.get', matchId], v);
      invalidateMatches(qc);
    },
  });
  const parse = useMutation({ mutationFn: () => invoke('matches.requestParse', matchId), onSuccess: (r) => setNotice(r.message) });

  if (isLoading) return <Spinner />;
  if (!view) return <EmptyState title="Матч не найден">Этого матча нет в локальной истории.</EmptyState>;
  const { match: m, detail } = view;
  const me = detail?.players.find((p) => p.slot === m.playerSlot) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <Link to="/matches" className="flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text">
        <ArrowLeft className="h-4 w-4" aria-hidden /> История матчей
      </Link>
      <PageHeader
        title={`${heroName(m.heroId)} — матч ${m.matchId}`}
        subtitle={`${dateTime(m.startTime)}, ${clock(m.duration)}, ${m.isRadiant ? 'Свет' : 'Тьма'}`}
        actions={
          <>
            <Button onClick={() => fetchDetail.mutate()} loading={fetchDetail.isPending}>
              <Download className="h-4 w-4" aria-hidden /> {detail ? 'Обновить детали' : 'Загрузить детали'}
            </Button>
            {detail && !detail.parsed && (
              <Button onClick={() => parse.mutate()} loading={parse.isPending}>
                <ScanSearch className="h-4 w-4" aria-hidden /> Запросить разбор
              </Button>
            )}
            <Button variant="ghost" onClick={() => void invoke('app.openExternal', `https://www.opendota.com/matches/${m.matchId}`)}>
              <ExternalLink className="h-4 w-4" aria-hidden /> OpenDota
            </Button>
          </>
        }
      />
      <ErrorNote error={fetchDetail.error ?? parse.error} />
      {notice && (
        <p role="status" className="text-sm text-sky">
          {notice}
        </p>
      )}

      <section className="panel flex flex-wrap items-center gap-6 p-4" aria-label="Итог">
        <HeroIcon heroId={m.heroId} className="h-14 w-24" />
        <div>
          <ResultBadge won={m.won} />
          <div className="font-display text-2xl font-semibold">
            <Kda k={m.kills} d={m.deaths} a={m.assists} />
          </div>
        </div>
        <Stat label="GPM / XPM" value={`${m.gpm ?? '—'} / ${m.xpm ?? '—'}`} />
        <Stat label="Добивания" value={`${m.lastHits ?? '—'} / ${m.denies ?? '—'}`} />
        <Stat label="Урон по героям" value={num(m.heroDamage)} />
        <Stat label="Роль" value={m.position ? POSITION_LABELS[m.position] : m.laneRole ? LANE_LABELS[m.laneRole] : 'неизвестно'} />
        <div className="ml-auto">
          <div className="mb-1 text-xs text-faint">Предметы в конце игры</div>
          <ItemRow ids={m.items} size="h-8 w-11" />
        </div>
      </section>

      {!detail ? (
        <EmptyState title="Детали матча не загружены">
          Загрузите детали, чтобы увидеть всех игроков, порядок покупок, прокачку и сравнение с другими игроками на этом герое.
        </EmptyState>
      ) : (
        <>
          {!detail.parsed && (
            <p className="text-sm text-warning">
              Запись матча ещё не разобрана OpenDota: порядок покупок, линии и график преимущества недоступны. Запросите разбор и обновите детали через несколько минут.
            </p>
          )}
          <Scoreboard detail={detail} mySlot={m.playerSlot} />
          <div className="grid grid-cols-2 gap-4">
            {me && <Purchases player={me} />}
            {me && <SkillOrder player={me} abilities={view.abilities} />}
            {me?.benchmarks && <Benchmarks player={me} />}
            {detail.radiantGoldAdv && detail.radiantGoldAdv.length > 2 && (
              <section className="panel p-4" aria-label="Преимущество по золоту">
                <h2 className="mb-2 font-display text-lg font-semibold">Преимущество вашей команды по золоту</h2>
                <AdvantageChart values={detail.radiantGoldAdv.map((v) => (m.isRadiant ? v : -v))} />
              </section>
            )}
          </div>
          <p className="text-xs text-faint">Детали загружены {formatDate(view.detailFetchedAt)}.</p>
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-faint">{label}</div>
      <div className="font-display text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function Scoreboard({ detail, mySlot }: { detail: MatchDetail; mySlot: number }) {
  const { heroName } = useLookups();
  const team = (radiant: boolean) => detail.players.filter((p) => p.isRadiant === radiant);
  return (
    <section className="panel" aria-label="Игроки">
      {[true, false].map((radiant) => {
        const won = detail.radiantWin === null ? null : detail.radiantWin === radiant;
        return (
          <div key={String(radiant)}>
            <div className="flex items-center gap-3 border-b border-line px-4 py-2">
              <h2 className={cn('font-display text-lg font-semibold', radiant ? 'text-success' : 'text-danger')}>{radiant ? 'Свет' : 'Тьма'}</h2>
              <span className="text-sm text-muted">{radiant ? detail.radiantScore : detail.direScore} убийств</span>
              {won && <span className="text-sm text-muted">— победа</span>}
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr>
                  <th className="px-4 py-1.5 font-medium">Игрок</th>
                  <th className="px-2 py-1.5 font-medium">K/D/A</th>
                  <th className="px-2 py-1.5 text-right font-medium">Добивания</th>
                  <th className="px-2 py-1.5 text-right font-medium">GPM / XPM</th>
                  <th className="px-2 py-1.5 text-right font-medium">Ценность</th>
                  <th className="px-2 py-1.5 text-right font-medium">Урон</th>
                  <th className="px-4 py-1.5 font-medium">Предметы</th>
                </tr>
              </thead>
              <tbody>
                {team(radiant).map((p) => (
                  <tr key={p.slot} className={cn('border-t border-line', p.slot === mySlot && 'bg-accent/10')}>
                    <td className="px-4 py-1.5">
                      <div className="flex items-center gap-2.5">
                        <HeroIcon heroId={p.heroId} className="h-7 w-12" />
                        <div className="leading-tight">
                          <div className="font-medium">{heroName(p.heroId)}</div>
                          <div className="text-xs text-faint">
                            {p.slot === mySlot ? 'Вы' : (p.name ?? 'Скрытый профиль')}
                            {p.position ? `, поз. ${p.position}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <Kda k={p.kills} d={p.deaths} a={p.assists} />
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {p.lastHits ?? '—'} / {p.denies ?? '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">
                      {p.gpm ?? '—'} / {p.xpm ?? '—'}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(p.netWorth)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{num(p.heroDamage)}</td>
                    <td className="px-4 py-1.5">
                      <ItemRow ids={p.items} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}

function Purchases({ player }: { player: DetailPlayer }) {
  const log = (player.purchaseLog ?? []).filter((e) => !NOISE.has(e.key));
  return (
    <section className="panel p-4" aria-label="Порядок покупок">
      <h2 className="mb-3 font-display text-lg font-semibold">Порядок покупок</h2>
      {!log.length ? (
        <p className="text-sm text-muted">Журнал покупок появляется после разбора записи матча.</p>
      ) : (
        <ol className="flex flex-wrap gap-x-2 gap-y-3">
          {log.map((e, i) => (
            <li key={`${e.key}-${i}`} className="flex flex-col items-center gap-0.5">
              <ItemIcon itemKey={e.key} className="h-7 w-10" />
              <span className="text-[11px] tabular-nums text-muted">{clock(e.time)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function SkillOrder({ player, abilities }: { player: DetailPlayer; abilities: MatchView['abilities'] }) {
  const ups = player.abilityUpgrades ?? [];
  return (
    <section className="panel p-4" aria-label="Прокачка">
      <h2 className="mb-3 font-display text-lg font-semibold">Прокачка способностей</h2>
      {!ups.length ? (
        <p className="text-sm text-muted">Нет данных о прокачке.</p>
      ) : (
        <ol className="flex flex-wrap gap-1.5">
          {ups.map((id, i) => {
            const a = abilities[id];
            const talent = !a || a.key.startsWith('special_bonus');
            return (
              <li key={i} className="flex flex-col items-center gap-0.5" title={a?.name ?? `Способность ${id}`}>
                {talent ? (
                  <span className="flex h-8 w-8 items-center justify-center rounded-sm border border-warning/50 text-[10px] text-warning">Тал.</span>
                ) : (
                  <GameImage src={assetUrl.ability(a.key)} alt={a.name} className="h-8 w-8 rounded-sm" />
                )}
                <span className="text-[11px] tabular-nums text-faint">{i + 1}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Benchmarks({ player }: { player: DetailPlayer }) {
  const rows = BENCH.filter(([k]) => player.benchmarks?.[k]?.pct !== null && player.benchmarks?.[k]?.pct !== undefined);
  return (
    <section className="panel p-4" aria-label="Сравнение с другими игроками">
      <h2 className="font-display text-lg font-semibold">Против других игроков на этом герое</h2>
      <p className="mb-3 text-xs text-faint">Процент игроков OpenDota на этом герое, у которых показатель ниже вашего.</p>
      <ul className="space-y-2.5">
        {rows.map(([k, label]) => {
          const v = player.benchmarks![k]!.pct!;
          return (
            <li key={k} className="grid grid-cols-[180px_1fr_44px] items-center gap-3 text-sm">
              <span className="text-muted">{label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-line" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
                <span className={cn('block h-full rounded-full', v < 0.35 ? 'bg-danger' : v > 0.65 ? 'bg-success' : 'bg-sky')} style={{ width: `${Math.max(2, v * 100)}%` }} />
              </span>
              <span className="text-right tabular-nums">{Math.round(v * 100)}%</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
