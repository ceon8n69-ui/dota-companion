import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { percentileOf } from '@core/game-bridge/gsi';
import { ownedItems } from '@core/game-bridge/gsi';
import type { LiveState } from '@core/game-bridge/types';
import type { AppSettings } from '@core/contracts/settings';
import { GameImage } from '@/components/ui';
import { invoke, onMainEvent } from '@/lib/api';
import { formatClock, useBenchmarks, useDraftContext, useLiveState } from '@/lib/live';
import { qk, useBuild, useDraftAnalysis, useHeroes, useSettings, useUpdateSettings } from '@/lib/queries';
import { assetUrl, cn } from '@/lib/utils';
import { CoachTipCard } from './CoachTipCard';

type Mode = AppSettings['overlay']['mode'];
const MODES: Array<[Mode, string]> = [
  ['compact', 'Кратко'],
  ['items', 'Предметы'],
  ['stats', 'Статистика'],
  ['draft', 'Драфт'],
  ['full', 'Всё'],
];

/** Transparent always-on-top panel. Information only: it never sends input to the game. */
export default function OverlayPage() {
  const state = useLiveState();
  const ctx = useDraftContext();
  const { data: settings } = useSettings();
  const save = useUpdateSettings();
  const qc = useQueryClient();
  const [interactive, setInteractive] = useState(false);
  const mode: Mode = settings?.overlay.mode ?? 'compact';
  const heroId = state?.hero?.id ?? ctx?.myHeroId ?? null;

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const offCoach = onMainEvent('settings.changed', (s) => qc.setQueryData(qk.settings, s));
    const offInteractive = onMainEvent('overlay.interactive', setInteractive);
    return () => {
      offCoach();
      offInteractive();
    };
  }, [qc]);

  // In a match the overlay must never take clicks from the game: hover is ignored there.
  const inMatch = state?.phase === 'in_progress';
  const tipsOnly = inMatch && settings?.overlay.inGame !== 'panel' && !interactive;
  const hover = (on: boolean) => {
    if (!settings?.overlay.hoverToInteract || (inMatch && on)) return;
    void invoke('overlay.setInteractive', on).then(setInteractive);
  };

  const show = (m: Mode) => mode === m || mode === 'full';
  if (tipsOnly)
    return (
      <div className="flex h-screen flex-col p-1" data-testid="overlay" data-view="tips">
        <CoachTipCard coach={settings?.coach} />
      </div>
    );
  return (
    <div
      className="flex h-screen flex-col overflow-hidden rounded-lg border border-white/10 bg-[rgba(11,13,18,0.86)] text-[13px] text-text"
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
      data-testid="overlay"
    >
      <header className={cn('flex items-center gap-1 border-b border-white/10 px-2 py-1', interactive && 'drag-region cursor-move')}>
        <span className="font-display text-sm font-semibold text-accent">DC</span>
        <nav className="no-drag ml-1 flex gap-0.5" aria-label="Режим оверлея">
          {MODES.map(([m, label]) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => settings && save.mutate({ overlay: { ...settings.overlay, mode: m } })}
              className={cn('rounded px-1.5 py-0.5 text-[11px]', mode === m ? 'bg-accent/80 text-white' : 'text-muted hover:text-text')}
            >
              {label}
            </button>
          ))}
        </nav>
        {settings && !settings.coach.enabled && <span className="ml-auto text-[11px] text-faint">тренер выкл.</span>}
        <span className={cn('text-[11px] text-faint', settings?.coach.enabled !== false && 'ml-auto')}>{state ? formatClock(state.clock) : 'ждём игру'}</span>
      </header>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
        <CoachTipCard coach={settings?.coach} />
        {!state ? (
          <p className="text-muted">Нет данных от Dota 2. Проверьте настройку в разделе Live Overlay.</p>
        ) : (
          <>
            {show('compact') && <Compact s={state} />}
            {show('items') && heroId && <Items s={state} heroId={heroId} enemies={ctx?.enemies ?? []} position={ctx?.myPosition ?? null} />}
            {show('stats') && heroId && <Stats s={state} heroId={heroId} />}
            {show('draft') && <Draft heroId={heroId} />}
          </>
        )}
      </div>
    </div>
  );
}

function Compact({ s }: { s: LiveState }) {
  const { data: heroes } = useHeroes();
  const hero = heroes?.find((h) => h.id === s.hero?.id);
  return (
    <section aria-label="Кратко" className="flex items-center gap-2">
      {hero && <GameImage src={assetUrl.hero(hero.shortName)} alt={hero.localizedName} className="h-9 w-16 rounded" />}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">
          {hero?.localizedName ?? 'Герой не выбран'}
          {s.hero && <span className="ml-1 text-faint">ур. {s.hero.level}</span>}
        </div>
        {s.player && (
          <div className="text-muted">
            {s.player.kills}/{s.player.deaths}/{s.player.assists} · {s.player.lastHits}/{s.player.denies} · GPM {s.player.gpm} · XPM {s.player.xpm}
          </div>
        )}
      </div>
      {s.hero && !s.hero.alive && <span className="text-danger">{s.hero.respawnSeconds}с</span>}
    </section>
  );
}

function Items({ s, heroId, enemies, position }: { s: LiveState; heroId: number; enemies: number[]; position: 1 | 2 | 3 | 4 | 5 | null }) {
  const { data: b } = useBuild({ heroId, enemies, position });
  const owned = ownedItems(s);
  const next = (b?.priority ?? []).filter((p) => !owned.has(p.key) && p.phase !== 'start').slice(0, 3);
  const counter = (b?.situational ?? []).filter((x) => !owned.has(x.key)).slice(0, 2);
  return (
    <section aria-label="Предметы">
      <h2 className="mb-1 text-[11px] text-faint">Следующие покупки</h2>
      {next.length === 0 && counter.length === 0 && <p className="text-muted">Нет рекомендаций для героя.</p>}
      <ul className="space-y-1">
        {next.map((p) => (
          <li key={p.key} className="flex items-center gap-2">
            <GameImage src={assetUrl.item(p.key)} alt={p.name} className="h-[22px] w-[30px] rounded" />
            <span className="flex-1 truncate">{p.name}</span>
            <span className={cn('text-[11px]', p.phase === 'situational' ? 'text-warning' : 'text-faint')}>{p.phase === 'situational' ? 'против драфта' : ''}</span>
          </li>
        ))}
        {counter
          .filter((c) => !next.some((p) => p.key === c.key))
          .map((c) => (
            <li key={c.key} className="flex items-center gap-2" title={c.reasons.join('\n')}>
              <GameImage src={assetUrl.item(c.key)} alt={c.name} className="h-[22px] w-[30px] rounded" />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="truncate text-[11px] text-warning">{c.reasons[0]?.split(':')[0]}</span>
            </li>
          ))}
      </ul>
    </section>
  );
}

function Stats({ s, heroId }: { s: LiveState; heroId: number }) {
  const { data: bench } = useBenchmarks(heroId);
  const minutes = s.clock && s.clock > 60 ? s.clock / 60 : null;
  const rows = useMemo(() => {
    if (!bench || !s.player) return [];
    const r: Array<[string, number, string]> = [
      ['GPM', s.player.gpm, 'gold_per_min'],
      ['XPM', s.player.xpm, 'xp_per_min'],
    ];
    if (minutes) r.push(['Добивания/мин', Math.round((s.player.lastHits / minutes) * 10) / 10, 'last_hits_per_min']);
    return r.map(([label, value, key]) => ({ label, value, p: percentileOf(value, bench.metrics[key] ?? []) }));
  }, [bench, s.player, minutes]);
  return (
    <section aria-label="Статистика">
      <h2 className="mb-1 text-[11px] text-faint">Сравнение с игроками на этом герое (OpenDota)</h2>
      {!bench ? (
        <p className="text-muted">Нет данных бенчмарков.</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => (
            <li key={r.label} className="flex items-center gap-2">
              <span className="w-24 text-muted">{r.label}</span>
              <span className="w-12 text-right tabular-nums">{r.value}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded bg-white/10">
                <div className={cn('h-full', (r.p ?? 0) >= 0.5 ? 'bg-success' : 'bg-warning')} style={{ width: `${Math.round((r.p ?? 0) * 100)}%` }} />
              </div>
              <span className="w-10 text-right text-[11px] text-faint">{r.p === null ? '—' : `${Math.round(r.p * 100)}%`}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Draft({ heroId }: { heroId: number | null }) {
  const ctx = useDraftContext();
  const { data: settings } = useSettings();
  const { data: heroes } = useHeroes();
  const mine = ctx ? [...new Set([...(ctx.allies ?? []), ...(heroId ? [heroId] : [])])].slice(0, 5) : [];
  const input = ctx
    ? {
        bracket: settings?.draftBracket ?? 'legend_ancient',
        radiant: ctx.mySide === 'radiant' ? mine : ctx.enemies,
        dire: ctx.mySide === 'dire' ? mine : ctx.enemies,
        bans: [],
        mySide: ctx.mySide,
        myPosition: ctx.myPosition,
        myHeroId: heroId,
      }
    : null;
  const { data: a } = useDraftAnalysis(input!, !!input);
  const name = (id: number) => heroes?.find((h) => h.id === id)?.localizedName ?? id;
  return (
    <section aria-label="Драфт">
      <h2 className="mb-1 text-[11px] text-faint">Драфт (соперники из Draft Analyzer)</h2>
      {!a || a.sample.matches === 0 ? (
        <p className="text-muted">Нет статистики драфта: откройте Draft Analyzer и загрузите её.</p>
      ) : (
        <>
          {a.notes[0] && <p className="text-warning">{a.notes[0]}</p>}
          {a.radiantWinProbability !== null && (
            <p className="text-muted">
              Шанс вашей команды:{' '}
              <span className="text-text">
                {Math.round((ctx?.mySide === 'dire' ? 1 - a.radiantWinProbability : a.radiantWinProbability) * 100)}%
              </span>
            </p>
          )}
          {a.threats.slice(0, 2).map((t) => (
            <p key={t.heroId} className="text-danger">
              Угроза: {name(t.heroId)} ({t.impact.toFixed(1)})
            </p>
          ))}
          {mine.length < 5 && (
            <p className="text-muted">
              Пики: {a.suggestions.slice(0, 3).map((s) => name(s.heroId)).join(', ')}
            </p>
          )}
        </>
      )}
    </section>
  );
}
