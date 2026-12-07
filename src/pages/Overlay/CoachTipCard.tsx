import { Lightbulb } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CoachTip } from '@core/live-coach/engine';
import type { AppSettings } from '@core/contracts/settings';
import { onMainEvent } from '@/lib/api';

const SHOW_MS = 9000;

/** Speaks a phrase with a Russian Windows voice when one is installed, otherwise the default voice. */
export function speak(text: string, volume: number): void {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const u = new SpeechSynthesisUtterance(text);
  const ru = synth.getVoices().find((v) => v.lang.toLowerCase().startsWith('ru'));
  if (ru) u.voice = ru;
  u.lang = ru?.lang ?? 'ru-RU';
  u.volume = volume;
  u.rate = 1.1;
  synth.cancel();
  synth.speak(u);
}

/** Latest coach tip, shown for a few seconds at the top of the overlay. */
export function CoachTipCard({ coach }: { coach: AppSettings['coach'] | undefined }) {
  const [tip, setTip] = useState<CoachTip | null>(null);
  const coachRef = useRef(coach);
  coachRef.current = coach;

  useEffect(
    () =>
      onMainEvent('coach.tip', (t) => {
        setTip(t);
        const c = coachRef.current;
        // Test tips from the settings screen are voiced there, not twice.
        if (c?.voice && !t.id.startsWith('test:')) speak(t.speech, c.voiceVolume);
      }),
    [],
  );
  useEffect(() => {
    if (!tip) return;
    const timer = window.setTimeout(() => setTip(null), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [tip]);

  if (!tip) return null;
  return (
    <div role="status" aria-live="polite" data-testid="coach-tip" className="coach-tip flex items-start gap-2 rounded-md border border-warning/40 bg-warning/15 px-2 py-1.5 text-[13px] font-medium text-text">
      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <span>{tip.text}</span>
    </div>
  );
}
