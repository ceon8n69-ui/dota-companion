import { Link } from 'react-router-dom';
import { useAnalyticsSummary, useMatchesStatus, useMatchList } from '@/lib/queries';
import { clock, HeroIcon, Kda, pct, ResultBadge, useLookups } from '../Matches/shared';

/** Dashboard card: last matches and recent form, or an invitation to import. */
export function RecentMatches() {
  const { data: st } = useMatchesStatus();
  const { data: list } = useMatchList({ limit: 5, offset: 0 });
  const { data: s } = useAnalyticsSummary({});
  const { heroName } = useLookups();
  return (
    <section className="panel p-5" aria-label="Последние матчи">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="font-display text-xl font-semibold">Последние матчи</h2>
        {s && (
          <span className="text-sm text-muted">
            Последние 20 игр: {pct(s.recent.winrate)} побед, за всё время {pct(s.total.winrate)}
          </span>
        )}
        <Link to="/analytics" className="ml-auto text-sm text-sky hover:underline">
          Аналитика
        </Link>
      </div>
      {!st?.accountId || !list?.rows.length ? (
        <p className="text-sm text-muted">
          Импортируйте свои матчи по SteamID в разделе{' '}
          <Link to="/matches" className="text-sky hover:underline">
            История матчей
          </Link>
          , чтобы видеть здесь последние игры и форму.
        </p>
      ) : (
        <ul className="grid grid-cols-5 gap-3">
          {list.rows.map((m) => (
            <li key={m.matchId}>
              <Link to={`/matches/${m.matchId}`} className="flex items-center gap-2.5 rounded-md border border-line p-2.5 hover:border-line-strong">
                <HeroIcon heroId={m.heroId} className="h-8 w-14" />
                <div className="min-w-0 text-sm leading-tight">
                  <div className="truncate font-medium">{heroName(m.heroId)}</div>
                  <ResultBadge won={m.won} />
                  <div className="text-xs text-muted">
                    <Kda k={m.kills} d={m.deaths} a={m.assists} />, {clock(m.duration)}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
