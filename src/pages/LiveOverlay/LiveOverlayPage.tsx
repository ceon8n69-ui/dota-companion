import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MonitorSmartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AppSettings } from '@core/contracts/settings';
import { Button, ErrorNote, PageHeader, Select, Switch } from '@/components/ui';
import { invoke, onMainEvent } from '@/lib/api';
import { formatClock, useLiveState } from '@/lib/live';
import { useHeroes, useSettings, useUpdateSettings } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';
import { CoachSettings } from './CoachSettings';
import { ConnectionDiagnosis } from './ConnectionDiagnosis';

const MODE_LABEL: Record<AppSettings['overlay']['mode'], string> = {
  compact: 'Кратко: герой, KDA, GPM/XPM',
  items: 'Предметы: следующие покупки и против драфта',
  stats: 'Статистика: сравнение с игроками на герое',
  draft: 'Драфт: шансы, угрозы, пики',
  full: 'Всё сразу',
};
const hk = (a: string) => a.replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');

export default function LiveOverlayPage() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ['live.status'], queryFn: () => invoke('live.status'), refetchInterval: 3000 });
  const visible = useQuery({ queryKey: ['overlay.visible'], queryFn: () => invoke('overlay.isVisible') });
  const { data: settings } = useSettings();
  const save = useUpdateSettings();
  const state = useLiveState();
  const { data: heroes } = useHeroes();
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => onMainEvent('overlay.visible', (v) => qc.setQueryData(['overlay.visible'], v)), [qc]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['live.status'] });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const st = status.data;
  const ov = settings?.overlay;
  const step = (ok: boolean | 'info', title: string, body: React.ReactNode) => (
    <li className="flex gap-3">
      <span
        className={cn(
          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs',
          ok === 'info' ? 'border border-sky/60 text-sky' : ok ? 'bg-success text-black' : 'border border-line-strong text-faint',
        )}
        aria-label={ok === 'info' ? 'Совет' : ok ? 'Готово' : 'Не готово'}
      >
        {ok === 'info' ? 'i' : ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3 w-3" />}
      </span>
      <div className="flex-1">
        <div className="font-medium">{title}</div>
        <div className="text-sm text-muted">{body}</div>
      </div>
    </li>
  );
  const hero = heroes?.find((h) => h.id === state?.hero?.id);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Live Overlay"
        subtitle="Информационная панель поверх игры по официальной интеграции Valve (Game State Integration). Только чтение: панель не управляет героем и не читает скрытые данные."
        actions={
          <Button variant={visible.data ? 'secondary' : 'primary'} onClick={() => run(() => invoke('overlay.toggle'))}>
            <MonitorSmartphone className="h-4 w-4" aria-hidden /> {visible.data ? 'Скрыть оверлей' : 'Показать оверлей'}
          </Button>
        }
      />
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 gap-4">
        <section className="panel p-5" aria-label="Подключение">
          <h2 className="mb-3 font-display text-xl font-semibold">Подключение к Dota 2</h2>
          {st && (
            <ol className="space-y-3">
              {step(
                !!st.dotaPath,
                'Папка игры',
                <>
                  {st.dotaPath ?? 'Не найдена автоматически.'}{' '}
                  <button
                    type="button"
                    className="text-sky hover:underline"
                    onClick={() =>
                      run(async () => {
                        const p = await invoke('live.chooseDotaFolder');
                        if (p) await invoke('live.installConfig', p);
                      })
                    }
                  >
                    Указать вручную
                  </button>
                </>,
              )}
              {step(
                st.configInstalled,
                'Файл интеграции',
                <>
                  {st.installs.length === 0
                    ? 'Сначала укажите папку игры.'
                    : st.installs.map((i) => (
                        <span key={i.path} className="block break-all">
                          {i.config === 'ok' ? 'Установлен' : i.config === 'outdated' ? 'Устарел' : 'Нет файла'}: {i.path}
                        </span>
                      ))}
                  <span className="mt-1.5 flex flex-wrap items-center gap-2">
                    <Button size="sm" loading={busy} disabled={!st.installs.length} onClick={() => run(() => invoke('live.installConfig', null))}>
                      {st.configInstalled ? 'Переустановить файл' : 'Установить файл'}
                    </Button>
                    {st.configInstalled && (
                      <button type="button" className="text-sm text-sky hover:underline" onClick={() => run(() => invoke('live.removeConfig'))}>
                        Удалить
                      </button>
                    )}
                  </span>
                  {st.configWrittenAt && (
                    <span className="mt-1.5 block text-success" role="status">
                      Файл записан в {new Date(st.configWrittenAt).toLocaleTimeString('ru-RU')}. Теперь полностью закройте Dota 2 и запустите снова: игра читает файл только при запуске.
                    </span>
                  )}
                  {st.otherConfigs.map((c) => (
                    <span key={c.dotaPath + c.file} className={cn('mt-1.5 block', c.samePort || c.sentRejected ? 'text-warning' : 'text-faint')}>
                      {c.sentRejected
                        ? `Мешает файл ${c.file}: именно он шлёт данные со старым ключом.`
                        : c.samePort
                          ? `Файл ${c.file} другой программы шлёт данные на тот же порт ${st.port}.`
                          : `Другой файл интеграции: ${c.file} (${c.uri ?? 'адрес не указан'}).`}{' '}
                      {(c.samePort || c.sentRejected) && (
                        <button type="button" className="text-sky hover:underline" onClick={() => run(() => invoke('live.disableOtherConfig', { dotaPath: c.dotaPath, file: c.file }))}>
                          Отключить его
                        </button>
                      )}
                    </span>
                  ))}
                  <span className="mt-1 block text-xs text-faint">Valve предусмотрела для этого отдельную папку cfg/gamestate_integration; файлы игры не меняются.</span>
                </>,
              )}
              {step('info', 'Режим экрана', 'Поверх игры окна видны только в режиме «Окно без рамки». В полноэкранном режиме оверлей будет скрыт игрой.')}
            </ol>
          )}
          {st?.serverError && <ErrorNote error={st.serverError} />}
          <ConnectionDiagnosis st={st} />
        </section>

        <section className="panel p-5" aria-label="Настройки оверлея">
          <h2 className="mb-3 font-display text-xl font-semibold">Оверлей</h2>
          {ov && settings && (
            <>
              <div className="flex items-center justify-between gap-3 py-2">
                <label htmlFor="ov-mode" className="text-sm">
                  Режим
                </label>
                <Select id="ov-mode" value={ov.mode} onChange={(e) => save.mutate({ overlay: { ...ov, mode: e.target.value as typeof ov.mode } })}>
                  {Object.entries(MODE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex items-center justify-between gap-3 py-2">
                <label htmlFor="ov-opacity" className="text-sm">
                  Прозрачность
                </label>
                <input
                  id="ov-opacity"
                  type="range"
                  min={30}
                  max={100}
                  value={Math.round(ov.opacity * 100)}
                  onChange={(e) => save.mutate({ overlay: { ...ov, opacity: Number(e.target.value) / 100 } })}
                  className="w-48 accent-[var(--color-accent)]"
                />
                <span className="w-10 text-right text-sm text-muted">{Math.round(ov.opacity * 100)}%</span>
              </div>
              <Switch id="ov-auto" label="Показывать автоматически, когда запущена Dota 2" checked={ov.autoShow} onCheckedChange={(v) => save.mutate({ overlay: { ...ov, autoShow: v } })} />
              <div className="flex items-center justify-between gap-3 py-2">
                <label htmlFor="ov-ingame" className="text-sm">
                  Во время матча
                </label>
                <Select id="ov-ingame" value={ov.inGame} onChange={(e) => save.mutate({ overlay: { ...ov, inGame: e.target.value as typeof ov.inGame } })}>
                  <option value="tips">Только подсказки тренера</option>
                  <option value="panel">Вся панель</option>
                </Select>
              </div>
              <p className="-mt-1 pb-1 text-xs text-faint">
                «Только подсказки»: в матче панель невидима и не мешает, появляется лишь карточка подсказки, клики всегда проходят в игру. Вся панель видна в меню, на выборе героев и в режиме
                перемещения.
              </p>
              <Switch
                id="ov-hover"
                label="Панель принимает клики при наведении (кроме матча)"
                checked={ov.hoverToInteract}
                onCheckedChange={(v) => save.mutate({ overlay: { ...ov, hoverToInteract: v } })}
              />
              <dl className="mt-3 grid grid-cols-2 gap-y-1.5 text-sm">
                <dt className="text-muted">Показать / скрыть</dt>
                <dd className="text-right font-medium">{hk(settings.hotkeys.toggleOverlay)}</dd>
                <dt className="text-muted">Режим перемещения</dt>
                <dd className="text-right font-medium">{hk(settings.hotkeys.overlayInteract)}</dd>
              </dl>
              <p className="mt-2 text-xs text-faint">
                В режиме перемещения панель можно двигать за верхнюю строку и менять её размер за края. Положение сохраняется. Когда панель не
                используется, клики проходят сквозь неё в игру.
              </p>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => run(() => invoke('overlay.resetPosition'))}>
                Вернуть панель в угол экрана
              </Button>
            </>
          )}
        </section>
      </div>

      <CoachSettings />

      <section className="panel p-5" aria-label="Текущая игра">
        <h2 className="mb-2 font-display text-xl font-semibold">Текущая игра</h2>
        {!state ? (
          <p className="text-sm text-muted">Пока нет данных. После подключения здесь появится ваш герой, время матча и статистика.</p>
        ) : (
          <dl className="grid grid-cols-4 gap-3 text-sm">
            <div>
              <dt className="text-muted">Герой</dt>
              <dd className="font-medium">{hero?.localizedName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Сторона</dt>
              <dd className="font-medium">{state.team === 'radiant' ? 'Силы Света' : state.team === 'dire' ? 'Силы Тьмы' : '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">Время</dt>
              <dd className="font-medium">{formatClock(state.clock)}</dd>
            </div>
            <div>
              <dt className="text-muted">K / D / A</dt>
              <dd className="font-medium">{state.player ? `${state.player.kills} / ${state.player.deaths} / ${state.player.assists}` : '—'}</dd>
            </div>
          </dl>
        )}
        {state && <p className="mt-2 text-xs text-faint">Обновлено {formatDate(Math.floor(state.receivedAt / 1000))}, {new Date(state.receivedAt).toLocaleTimeString('ru-RU')}. Герой и сторона автоматически подставляются в Draft Analyzer.</p>}
      </section>
    </div>
  );
}
