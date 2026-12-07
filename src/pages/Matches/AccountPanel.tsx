import { RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MatchSyncProgress } from '@core/analytics-engine/sync';
import { Button, ConfirmDialog, ErrorNote, GameImage, Input } from '@/components/ui';
import { invoke, onMainEvent } from '@/lib/api';
import { invalidateMatches, useMatchesStatus, useMatchesSync } from '@/lib/queries';
import { formatDate, plural } from '@/lib/utils';
import { rankLabel } from './shared';

const STEP = { profile: 'Профиль', matches: 'Список матчей', details: 'Детали матчей', done: 'Готово' } as const;

/** SteamID input, import button with progress and the stored account summary. Shared by history and analytics. */
export function AccountPanel() {
  const qc = useQueryClient();
  const { data: st } = useMatchesStatus();
  const sync = useMatchesSync();
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState<MatchSyncProgress | null>(null);
  useEffect(() => onMainEvent('matches.progress', (p) => setProgress(p.step === 'done' ? null : p)), []);

  const busy = sync.isPending || !!st?.syncing;
  const showForm = !st?.accountId || editing;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.trim().length < 2) return;
    sync.mutate(input.trim(), { onSuccess: () => setEditing(false) });
  };

  return (
    <section className="panel p-4" aria-label="Аккаунт">
      {showForm ? (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-[320px] flex-1 flex-col gap-1.5 text-sm">
            <span className="text-muted">SteamID, ссылка на профиль Steam или ID аккаунта Dota</span>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="76561198… или steamcommunity.com/id/…"
              aria-label="SteamID"
            />
          </label>
          <Button type="submit" variant="primary" loading={busy} disabled={input.trim().length < 2}>
            Импортировать матчи
          </Button>
          {editing && (
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Отмена
            </Button>
          )}
          <p className="w-full text-xs text-faint">
            Матчи берутся из OpenDota. Для импорта в Dota 2 должна быть включена настройка «Expose Public Match Data» (общедоступные данные матчей).
          </p>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <GameImage src={st?.profile?.avatar ?? null} alt={st?.profile?.name ?? 'Игрок'} className="h-12 w-12 rounded-md" />
          <div className="min-w-0 flex-1">
            <div className="font-display text-xl font-semibold">{st?.profile?.name ?? `Аккаунт ${st?.accountId}`}</div>
            <div className="text-sm text-muted">
              {[
                rankLabel(st?.profile?.rankTier),
                plural(st?.total ?? 0, 'матч', 'матча', 'матчей'),
                `с деталями: ${st?.detailed ?? 0}`,
                st?.profile?.lastSyncAt ? `обновлено ${formatDate(st.profile.lastSyncAt)}` : 'ещё не импортировано',
              ]
                .filter(Boolean)
                .join(', ')}
            </div>
          </div>
          <Button variant="primary" onClick={() => sync.mutate(undefined)} loading={busy}>
            <RefreshCw className="h-4 w-4" aria-hidden /> Обновить матчи
          </Button>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Сменить аккаунт
          </Button>
          <Button variant="danger" size="icon" aria-label="Удалить историю матчей" onClick={() => setConfirm(true)}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      )}
      {progress && (
        <div className="mt-3" role="status" aria-live="polite">
          <div className="mb-1 text-sm text-muted">
            {STEP[progress.step]}
            {progress.step === 'details' && ` — ${progress.done} из ${progress.total}`}
          </div>
          <div className="h-1 overflow-hidden rounded bg-line">
            <div className="h-full bg-sky transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 10}%` }} />
          </div>
        </div>
      )}
      {sync.data && !busy && (
        <p role="status" className={sync.data.warning ? 'mt-3 text-sm text-warning' : 'mt-3 text-sm text-success'}>
          {sync.data.warning ??
            `Получено ${plural(sync.data.received, 'матч', 'матча', 'матчей')}, новых: ${sync.data.added}, загружено деталей: ${sync.data.details}.`}
        </p>
      )}
      <ErrorNote error={sync.error} />
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Удалить историю матчей?"
        description="Локальные матчи, детали и статистика этого аккаунта будут удалены. Их можно импортировать заново из OpenDota."
        confirmLabel="Удалить"
        onConfirm={async () => {
          await invoke('matches.clear');
          invalidateMatches(qc);
        }}
      />
    </section>
  );
}
