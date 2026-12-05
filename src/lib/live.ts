import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { DraftContext } from '@core/contracts/api';
import type { LiveState } from '@core/game-bridge/types';
import { invoke, onMainEvent } from './api';

/** Latest Game State Integration snapshot, pushed from the main process. */
export function useLiveState(): LiveState | null {
  const [state, setState] = useState<LiveState | null>(null);
  useEffect(() => {
    let alive = true;
    void invoke('live.state').then((s) => alive && s && setState(s));
    const off = onMainEvent('live.state', (s) => setState(s));
    return () => {
      alive = false;
      off();
    };
  }, []);
  return state;
}

export function useDraftContext(): DraftContext | null {
  const [ctx, setCtx] = useState<DraftContext | null>(null);
  useEffect(() => {
    let alive = true;
    void invoke('live.getDraftContext').then((c) => alive && setCtx(c));
    const off = onMainEvent('draft.context', setCtx);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return ctx;
}

export const useBenchmarks = (heroId: number | null) =>
  useQuery({ queryKey: ['live.benchmarks', heroId], queryFn: () => invoke('live.benchmarks', heroId!), enabled: !!heroId, staleTime: 3600_000 });

export function formatClock(sec: number | null): string {
  if (sec === null) return '—';
  const s = Math.abs(Math.trunc(sec));
  return `${sec < 0 ? '−' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
