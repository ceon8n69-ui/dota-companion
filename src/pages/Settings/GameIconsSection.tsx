import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderOpen, RefreshCw } from 'lucide-react';
import { Button, ErrorNote } from '@/components/ui';
import { invoke } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Where icons come from and how many of them the installed game covers. */
export function GameIconsSection() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['assets.status'], queryFn: () => invoke('assets.status'), staleTime: 5 * 60_000 });
  const done = (s: Awaited<ReturnType<typeof invoke<'assets.status'>>>) => {
    qc.setQueryData(['assets.status'], s);
    // Placeholders that failed before may now resolve: re-render image lists.
    void qc.invalidateQueries();
  };
  const choose = useMutation({ mutationFn: () => invoke('assets.chooseDotaFolder'), onSuccess: done });
  const recheck = useMutation({ mutationFn: () => invoke('assets.recheck'), onSuccess: done });
  const s = status.data;

  return (
    <section className="panel p-5" aria-label="Иконки">
      <h2 className="mb-1 font-display text-xl font-semibold">Иконки</h2>
      <p className="text-sm text-muted">
        Иконки косметики берутся из файлов вашей Dota 2 (только чтение, игра не изменяется). Иконки героев, предметов и способностей — из Steam CDN, а без интернета тоже из игры.
        Найденные иконки сохраняются и дальше работают офлайн.
      </p>
      <p className="mt-3 text-sm">
        Папка Dota 2: <span className={s?.available ? 'text-text' : 'text-warning'}>{s?.dotaPath ?? 'не найдена'}</span>
      </p>
      {s && !s.available && s.error && <p className="mt-1 text-sm text-warning">{s.error}. Укажите папку «dota 2 beta» вручную.</p>}
      {s?.available && (
        <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm" aria-label="Покрытие иконок">
          {s.coverage.map((c) => (
            <li key={c.kind}>
              <div className="flex justify-between">
                <span className="text-muted">{c.label}</span>
                <span className={cn('tabular-nums', c.found === c.total ? 'text-success' : 'text-text')}>
                  {c.found.toLocaleString('ru-RU')} из {c.total.toLocaleString('ru-RU')}
                </span>
              </div>
              {c.missing.length > 0 && (
                <div className="mt-0.5 truncate text-xs text-faint" title={c.missing.join(', ')}>
                  Нет в игре: {c.missing.slice(0, 4).join(', ')}
                  {c.total - c.found > 4 ? ` и ещё ${c.total - c.found - 4}` : ''}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => choose.mutate()} loading={choose.isPending}>
          <FolderOpen className="h-4 w-4" aria-hidden /> Указать папку Dota 2
        </Button>
        <Button variant="ghost" onClick={() => recheck.mutate()} loading={recheck.isPending || status.isFetching}>
          <RefreshCw className="h-4 w-4" aria-hidden /> Проверить снова
        </Button>
      </div>
      <ErrorNote error={status.error ?? choose.error ?? recheck.error} />
    </section>
  );
}
