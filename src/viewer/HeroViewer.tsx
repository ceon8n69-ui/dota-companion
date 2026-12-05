import { Columns2, ExternalLink, Pause, Play, RotateCcw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { BACKGROUND_SCENES, LIGHTING_PRESETS, type ViewerPreset } from '@core/contracts/api';
import { Button, ErrorNote, Select, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useModelImport, useModelStatus, useResolvedModels, useSaveViewerPreset, useViewerPreset } from '@/lib/queries';
import { cn, slotLabel } from '@/lib/utils';
import { HeroScene, type SceneReport } from './HeroScene';

const LIGHT_LABEL: Record<ViewerPreset['lighting'], string> = {
  studio: 'Студия',
  sunset: 'Закат',
  night: 'Ночь',
  neutral: 'Нейтральный',
};
const BG_LABEL: Record<ViewerPreset['background'], string> = {
  arena: 'Арена',
  radiant: 'Силы Света',
  dire: 'Силы Тьмы',
  plain: 'Однотонный',
};

const isTest = () => (window as unknown as { __DC_TEST__?: boolean }).__DC_TEST__ === true;

/** 3D Skin Viewer: hero model + chosen cosmetics, orbit/zoom, lighting, scenes, animations, compare. */
export function HeroViewer({
  heroId,
  assignments,
  setId,
  height = 420,
  showDetach = true,
}: {
  heroId: number;
  assignments: Record<string, number>;
  setId?: number | null;
  height?: number | string;
  showDetach?: boolean;
}) {
  const { data: preset } = useViewerPreset();
  const savePreset = useSaveViewerPreset();
  const { data: models, isPending, error } = useResolvedModels(heroId, assignments);
  const { data: defaults } = useResolvedModels(heroId, {});
  const [compare, setCompare] = useState(false);
  const [clip, setClip] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [resetToken, setResetToken] = useState(0);
  const [report, setReport] = useState<SceneReport | null>(null);
  const onReport = useCallback((r: SceneReport) => {
    setReport(r);
    setClip((c) => c ?? r.clips.find((n) => /idle/i.test(n)) ?? r.clips[0] ?? null);
  }, []);

  if (isPending || !preset) return <Spinner label="Готовим 3D-сцену" />;
  if (error) return <ErrorNote error={error} />;
  if (!models) return null;

  if (!models.base.url) return <NoModels modelKey={models.base.modelKey} />;

  const missing = models.parts.filter((p) => !p.url);
  const update = (patch: Partial<ViewerPreset>) => savePreset.mutate({ ...preset, ...patch });

  return (
    <div className="flex flex-col gap-2" data-testid="hero-viewer">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Освещение" value={preset.lighting} onChange={(e) => update({ lighting: e.target.value as ViewerPreset['lighting'] })}>
          {LIGHTING_PRESETS.map((l) => (
            <option key={l} value={l}>
              Свет: {LIGHT_LABEL[l]}
            </option>
          ))}
        </Select>
        <Select aria-label="Фон" value={preset.background} onChange={(e) => update({ background: e.target.value as ViewerPreset['background'] })}>
          {BACKGROUND_SCENES.map((b) => (
            <option key={b} value={b}>
              Сцена: {BG_LABEL[b]}
            </option>
          ))}
        </Select>
        {report && report.clips.length > 0 && (
          <Select aria-label="Анимация" value={clip ?? ''} onChange={(e) => setClip(e.target.value || null)}>
            {report.clips.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
        <Button size="icon" variant="ghost" aria-label={playing ? 'Пауза' : 'Воспроизвести'} onClick={() => setPlaying((p) => !p)}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </Button>
        <label className="flex items-center gap-1.5 text-[13px] text-muted">
          <input type="checkbox" checked={preset.autoRotate} onChange={(e) => update({ autoRotate: e.target.checked })} className="accent-[var(--color-accent)]" />
          Вращение
        </label>
        <Button size="icon" variant="ghost" aria-label="Сбросить камеру" onClick={() => setResetToken((t) => t + 1)}>
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button size="sm" variant={compare ? 'primary' : 'ghost'} aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
          <Columns2 className="h-4 w-4" aria-hidden /> Сравнить со стандартным
        </Button>
        {showDetach && (
          <Button size="sm" variant="ghost" onClick={() => void invoke('viewer.openWindow', { heroId, setId: setId ?? null })}>
            <ExternalLink className="h-4 w-4" aria-hidden /> Отдельное окно
          </Button>
        )}
      </div>

      <div className={cn('grid gap-2', compare ? 'grid-cols-2' : 'grid-cols-1')} style={{ height }}>
        {compare && defaults && (
          <figure className="relative overflow-hidden rounded-[var(--radius-panel)] border border-line">
            <HeroScene models={defaults} preset={preset} clip={clip} playing={playing} resetToken={resetToken} testMode={isTest()} />
            <figcaption className="absolute left-2 top-2 rounded bg-black/50 px-2 py-0.5 text-xs">Стандартный</figcaption>
          </figure>
        )}
        <figure className="relative overflow-hidden rounded-[var(--radius-panel)] border border-line">
          <HeroScene
            models={models}
            preset={preset}
            clip={clip}
            playing={playing}
            resetToken={resetToken}
            onReport={onReport}
            testMode={isTest()}
          />
          {compare && <figcaption className="absolute left-2 top-2 rounded bg-black/50 px-2 py-0.5 text-xs">Ваш комплект</figcaption>}
        </figure>
      </div>

      <p className="text-xs text-faint" aria-live="polite">
        Мышь: вращение, колесо: приближение, правая кнопка: сдвиг.
        {models.base.missingReplacement && ` Предмет меняет модель героя на ${models.base.missingReplacement}, её нет в библиотеке — показана стандартная.`}
        {missing.length > 0 && ` Нет моделей для: ${missing.map((p) => `${slotLabel(p.slotName)} (${p.itemName})`).join(', ')}.`}
        {report && report.loose > 0 && ` Частей без совместимого скелета: ${report.loose}, они показаны без анимации.`}
        {' '}Эффекты частиц не отображаются: для них нужны ресурсы, которых нет в экспорте моделей.
      </p>
    </div>
  );
}

function NoModels({ modelKey }: { modelKey: string | null }) {
  const { data: status } = useModelStatus();
  const imp = useModelImport();
  return (
    <div className="panel flex flex-col gap-2 p-5" data-testid="viewer-no-models">
      <h3 className="font-display text-xl font-semibold">Нет 3D-модели героя</h3>
      <p className="text-sm text-muted">
        Приложение не распространяет модели Valve. Подключите папку с моделями в формате glTF/GLB, которые вы экспортировали сами,
        например программой Source 2 Viewer из своей установленной Dota 2. Папка индексируется на месте, файлы не копируются.
      </p>
      {modelKey && <p className="text-xs text-faint">Ожидаемый путь модели: {modelKey}.glb</p>}
      {status && status.models > 0 && (
        <p className="text-sm text-muted">
          В библиотеке {status.models} моделей, героев с моделью: {status.heroesWithModel} из {status.heroesTotal}.
        </p>
      )}
      <div>
        <Button variant="primary" loading={imp.isPending} onClick={() => imp.mutate(undefined)}>
          Выбрать папку с моделями
        </Button>
      </div>
      <ErrorNote error={imp.error} />
    </div>
  );
}
