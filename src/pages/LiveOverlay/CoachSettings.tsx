import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { CATEGORY_LABELS, TIP_CATEGORIES } from '@core/live-coach/engine';
import { Button, Select, Switch } from '@/components/ui';
import { invoke, onMainEvent } from '@/lib/api';
import { qk, useSettings, useUpdateSettings } from '@/lib/queries';
import { speak } from '../Overlay/CoachTipCard';
import { hotkeyLabel } from '@/lib/utils';

/** In-game coach: what it may say and how. */
export function CoachSettings() {
  const qc = useQueryClient();
  const { data: settings } = useSettings();
  const save = useUpdateSettings();
  useEffect(() => onMainEvent('settings.changed', (s) => qc.setQueryData(qk.settings, s)), [qc]);
  if (!settings) return null;
  const c = settings.coach;
  const set = (patch: Partial<typeof c>) => save.mutate({ coach: { ...c, ...patch } });

  return (
    <section className="panel p-5" aria-label="Тренер в игре">
      <h2 className="font-display text-xl font-semibold">Тренер в игре</h2>
      <p className="mb-2 text-sm text-muted">
        Короткие подсказки в оверлее во время матча. Тренер видит только ваши данные из игры и вашу историю матчей, ничего не нажимает и ничего не знает о соперниках. Не чаще одной
        подсказки в 7 секунд. {hotkeyLabel(settings.hotkeys.coachMute)} включает и выключает тренера.
      </p>
      <Switch id="coach-enabled" label="Подсказки в игре" checked={c.enabled} onCheckedChange={(v) => set({ enabled: v })} />
      <Switch id="coach-voice" label="Озвучивать голосом" checked={c.voice} onCheckedChange={(v) => set({ voice: v })} />
      {c.voice && (
        <label className="flex items-center justify-between gap-4 py-2 text-sm">
          <span>Громкость голоса</span>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.1}
            value={c.voiceVolume}
            onChange={(e) => set({ voiceVolume: Number(e.target.value) })}
            className="w-40 accent-[var(--color-accent)]"
            aria-label="Громкость голоса"
          />
        </label>
      )}
      <label className="flex items-center justify-between gap-4 py-2 text-sm">
        <span>Следить за золотом на выкуп с</span>
        <Select aria-label="Минута для выкупа" value={c.buybackFromMinute} onChange={(e) => set({ buybackFromMinute: Number(e.target.value) })}>
          {[15, 20, 25, 30, 35, 40].map((m) => (
            <option key={m} value={m}>
              {m}-й минуты
            </option>
          ))}
        </Select>
      </label>
      <fieldset className="mt-2 border-t border-line pt-2" disabled={!c.enabled}>
        <legend className="sr-only">Какие подсказки показывать</legend>
        {TIP_CATEGORIES.map((k) => (
          <Switch key={k} id={`coach-${k}`} label={CATEGORY_LABELS[k]} checked={c.categories[k]} onCheckedChange={(v) => set({ categories: { ...c.categories, [k]: v } })} />
        ))}
      </fieldset>
      <div className="mt-3 flex gap-2">
        <Button
          onClick={() =>
            void invoke('coach.test').then((t) => {
              if (c.voice) speak(t.speech, c.voiceVolume);
            })
          }
        >
          Показать пример подсказки
        </Button>
      </div>
      <p className="mt-2 text-xs text-faint">
        Подсказки «Ваши привычки» появятся после импорта матчей в разделе «История матчей». Таймеры рун соответствуют патчу 7.42. Голос использует голоса Windows: для русской речи нужен
        установленный русский голос.
      </p>
    </section>
  );
}
