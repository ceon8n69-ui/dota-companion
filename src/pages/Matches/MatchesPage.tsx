import { GitCompare } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeroPicker } from '@/components/HeroPicker';
import { Button, EmptyState, PageHeader, Select, Spinner } from '@/components/ui';
import { useMatchesStatus, useMatchList } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { LANE_LABELS, POSITION_LABELS } from '@core/analytics-engine/stats';
import { AccountPanel } from './AccountPanel';
import { clock, dateTime, HeroIcon, ItemRow, Kda, ResultBadge, useLookups } from './shared';

const PAGE = 50;

export default function MatchesPage() {
  const navigate = useNavigate();
  const { data: st } = useMatchesStatus();
  const { heroName } = useLookups();
  const [heroId, setHeroId] = useState<number | null>(null);
  const [won, setWon] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<number[]>([]);
  const list = useMatchList({ heroId, won, limit, offset: 0 });

  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p.slice(-1), id]));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="История матчей" subtitle="Ваши матчи из OpenDota хранятся в локальной базе и доступны без интернета." />
      <AccountPanel />

      {st?.accountId && st.total > 0 && (
        <section className="panel flex flex-col" aria-label="Матчи">
          <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
            <HeroPicker id="matches-hero" value={heroId} onChange={(v) => (setHeroId(v), setLimit(PAGE))} allowAll />
            <Select aria-label="Результат" value={won === null ? '' : won ? 'w' : 'l'} onChange={(e) => (setWon(e.target.value === '' ? null : e.target.value === 'w'), setLimit(PAGE))}>
              <option value="">Все результаты</option>
              <option value="w">Победы</option>
              <option value="l">Поражения</option>
            </Select>
            <span className="text-sm text-muted">{list.data ? `Найдено: ${list.data.total}` : ''}</span>
            <div className="ml-auto flex items-center gap-2">
              <span className="text-sm text-muted">{picked.length ? `Выбрано для сравнения: ${picked.length} из 2` : 'Отметьте два матча, чтобы сравнить'}</span>
              <Button disabled={picked.length !== 2} onClick={() => navigate(`/analytics?tab=compare&a=${picked[0]}&b=${picked[1]}`)}>
                <GitCompare className="h-4 w-4" aria-hidden /> Сравнить
              </Button>
            </div>
          </div>
          {!list.data ? (
            <Spinner />
          ) : list.data.rows.length === 0 ? (
            <EmptyState title="Нет матчей по фильтру">Измените героя или результат.</EmptyState>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <span className="sr-only">Сравнить</span>
                  </th>
                  <th className="px-2 py-2 font-medium">Герой</th>
                  <th className="px-2 py-2 font-medium">Результат</th>
                  <th className="px-2 py-2 font-medium">K/D/A</th>
                  <th className="px-2 py-2 text-right font-medium">GPM / XPM</th>
                  <th className="px-2 py-2 font-medium">Роль</th>
                  <th className="px-2 py-2 font-medium">Предметы</th>
                  <th className="px-3 py-2 text-right font-medium">Длительность</th>
                </tr>
              </thead>
              <tbody>
                {list.data.rows.map((m) => (
                  <tr
                    key={m.matchId}
                    data-testid="match-row"
                    className={cn('cursor-pointer border-t border-line hover:bg-white/[0.03]', picked.includes(m.matchId) && 'bg-accent/10')}
                    onClick={() => navigate(`/matches/${m.matchId}`)}
                  >
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Сравнить матч ${m.matchId}`}
                        checked={picked.includes(m.matchId)}
                        onChange={() => toggle(m.matchId)}
                        className="h-4 w-4 accent-[var(--color-accent)]"
                      />
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex items-center gap-2.5">
                        <HeroIcon heroId={m.heroId} />
                        <div>
                          <div className="font-medium">{heroName(m.heroId)}</div>
                          <div className="text-xs text-faint">{dateTime(m.startTime)}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-2">
                      <ResultBadge won={m.won} />
                    </td>
                    <td className="px-2 py-2">
                      <Kda k={m.kills} d={m.deaths} a={m.assists} />
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {m.gpm ?? '—'} / {m.xpm ?? '—'}
                    </td>
                    <td className="px-2 py-2 text-muted">{m.position ? POSITION_LABELS[m.position] : m.laneRole ? LANE_LABELS[m.laneRole] : '—'}</td>
                    <td className="px-2 py-2">
                      <ItemRow ids={m.items} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted">{clock(m.duration)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {list.data && list.data.rows.length < list.data.total && (
            <div className="border-t border-line p-3 text-center">
              <Button onClick={() => setLimit((l) => l + PAGE)} loading={list.isFetching}>
                Показать ещё
              </Button>
            </div>
          )}
        </section>
      )}
      {st?.accountId && st.total === 0 && !st.syncing && (
        <EmptyState title="Матчей пока нет">Нажмите «Обновить матчи». Если OpenDota ничего не вернёт, проверьте настройку общедоступных данных матчей в Dota 2.</EmptyState>
      )}
    </div>
  );
}
