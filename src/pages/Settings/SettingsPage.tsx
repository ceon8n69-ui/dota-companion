import { useState } from 'react';
import { Button, ErrorNote, PageHeader, Select, Spinner, Switch } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useAppInfo, useDataUpdate, useModelClear, useModelImport, useModelStatus, useSettings, useUpdateSettings } from '@/lib/queries';
import { formatDate, hotkeyLabel, plural } from '@/lib/utils';
import { GameIconsSection } from './GameIconsSection';


export default function SettingsPage() {
  const { data: s, isPending } = useSettings();
  const { data: info } = useAppInfo();
  const save = useUpdateSettings();
  const dataUpdate = useDataUpdate();
  const [backup, setBackup] = useState<{ path?: string; error?: unknown; busy?: boolean }>({});
  const [appUpdate, setAppUpdate] = useState<string | null>(null);

  if (isPending || !s) return <Spinner />;

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader title="Настройки" />
      <ErrorNote error={save.error} />

      <section className="panel p-5">
        <h2 className="mb-1 font-display text-xl font-semibold">Основные</h2>
        <div className="flex items-center justify-between py-2">
          <label htmlFor="name-lang" className="text-sm">
            Названия косметики
          </label>
          <Select id="name-lang" value={s.cosmeticNameLanguage} onChange={(e) => save.mutate({ cosmeticNameLanguage: e.target.value as 'en' | 'ru' })}>
            <option value="en">Английские, как в игре</option>
            <option value="ru">Русские, где есть перевод</option>
          </Select>
        </div>
        <Switch id="startup" label="Запускать вместе с Windows" checked={s.launchOnStartup} onCheckedChange={(v) => save.mutate({ launchOnStartup: v })} />
        <Switch id="auto-data" label="Обновлять игровые данные при запуске" checked={s.autoUpdateData} onCheckedChange={(v) => save.mutate({ autoUpdateData: v })} />
        <Switch id="auto-app" label="Автоматически обновлять приложение" checked={s.autoUpdateApp} onCheckedChange={(v) => save.mutate({ autoUpdateApp: v })} />
      </section>

      <section className="panel p-5">
        <h2 className="mb-1 font-display text-xl font-semibold">Игровые данные</h2>
        <p className="text-sm text-muted">
          Патч {info?.patch ?? '—'}, версия {info?.dataVersion ?? '—'}, импорт {formatDate(info?.dataImportedAt ?? null)}.
          {info?.stats ? ` В базе ${plural(info.stats.cosmetics, 'косметический предмет', 'косметических предмета', 'косметических предметов')}.` : ''}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => dataUpdate.mutate()} loading={dataUpdate.isPending}>
            Обновить данные сейчас
          </Button>
          <Button
            loading={backup.busy}
            onClick={async () => {
              setBackup({ busy: true });
              try {
                const res = await invoke('app.backupDatabase');
                setBackup({ path: res?.path });
              } catch (error) {
                setBackup({ error });
              }
            }}
          >
            Создать резервную копию
          </Button>
          <Button variant="ghost" onClick={() => void invoke('app.openLogs')}>
            Открыть папку журналов
          </Button>
        </div>
        {dataUpdate.data && (
          <p role="status" className="mt-2 text-sm text-success">
            {dataUpdate.data.updated ? `Данные обновлены до ${dataUpdate.data.version}` : 'Данные актуальны'}
          </p>
        )}
        {backup.path && (
          <p role="status" className="mt-2 text-sm text-success">
            Копия сохранена: {backup.path}
          </p>
        )}
        <ErrorNote error={dataUpdate.error ?? backup.error} />
        <p className="mt-3 text-xs text-faint">Папка данных: {info?.userDataPath}</p>
      </section>

      <GameIconsSection />

      <ModelLibrarySection />

      <section className="panel p-5">
        <h2 className="mb-2 font-display text-xl font-semibold">Горячие клавиши</h2>
        <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
          <dt className="text-muted">Открыть Skin Studio</dt>
          <dd className="text-right font-medium">{hotkeyLabel(s.hotkeys.openSkinStudio)}</dd>
          <dt className="text-muted">Открыть Draft Analyzer</dt>
          <dd className="text-right font-medium">{hotkeyLabel(s.hotkeys.draftAnalyzer)}</dd>
          <dt className="text-muted">Показать / скрыть оверлей</dt>
          <dd className="text-right font-medium">{hotkeyLabel(s.hotkeys.toggleOverlay)}</dd>
          <dt className="text-muted">Режим перемещения оверлея</dt>
          <dd className="text-right font-medium">{hotkeyLabel(s.hotkeys.overlayInteract)}</dd>
          <dt className="text-muted">Включить / выключить тренера в игре</dt>
          <dd className="text-right font-medium">{hotkeyLabel(s.hotkeys.coachMute)}</dd>
        </dl>
      </section>

      <section className="panel p-5">
        <h2 className="mb-2 font-display text-xl font-semibold">О приложении</h2>
        <p className="text-sm text-muted">Dota Companion {info?.appVersion}</p>
        <Button
          className="mt-3"
          onClick={async () => {
            setAppUpdate('Проверяем…');
            const r = await invoke('app.checkForUpdates');
            setAppUpdate(r.message ?? r.status);
          }}
        >
          Проверить обновления приложения
        </Button>
        {appUpdate && (
          <p role="status" className="mt-2 text-sm text-muted">
            {appUpdate}
          </p>
        )}
        <p className="mt-4 text-xs leading-relaxed text-faint">
          Dota Companion не изменяет файлы игры и не подменяет ресурсы клиента. Dota 2 и все связанные материалы принадлежат Valve
          Corporation.
        </p>
      </section>
    </div>
  );
}

function ModelLibrarySection() {
  const { data: st } = useModelStatus();
  const imp = useModelImport();
  const clear = useModelClear();
  return (
    <section className="panel p-5" aria-label="3D-модели">
      <h2 className="mb-1 font-display text-xl font-semibold">3D-модели</h2>
      <p className="text-sm text-muted">
        Для 3D-просмотра нужны модели в формате glTF/GLB, экспортированные вами из своей копии игры (например, Source 2 Viewer:
        папка models/heroes и models/items). Приложение не загружает и не распространяет модели Valve.
      </p>
      {st && (
        <p className="mt-2 text-sm">
          {st.libraryPath ? `Папка: ${st.libraryPath}. ` : 'Папка не выбрана. '}
          Моделей: {st.models}, героев с моделью: {st.heroesWithModel} из {st.heroesTotal}, косметики с моделью: {st.itemsWithModel}.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" loading={imp.isPending} onClick={() => imp.mutate(undefined)}>
          Выбрать папку с моделями
        </Button>
        {st?.libraryPath && (
          <Button loading={imp.isPending} onClick={() => imp.mutate(st.libraryPath!)}>
            Пересканировать
          </Button>
        )}
        {st && st.models > 0 && (
          <Button variant="ghost" loading={clear.isPending} onClick={() => clear.mutate()}>
            Отключить библиотеку
          </Button>
        )}
      </div>
      {imp.data && (
        <p role="status" className="mt-2 text-sm text-success">
          Просмотрено файлов: {imp.data.scannedFiles}, сопоставлено с каталогом: {imp.data.matchedFiles}.
        </p>
      )}
      <ErrorNote error={imp.error ?? clear.error} />
    </section>
  );
}
