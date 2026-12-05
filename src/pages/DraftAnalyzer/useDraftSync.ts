import { useEffect } from 'react';
import { invoke, onMainEvent } from '@/lib/api';
import { useDraftBoard } from './store';

/**
 * Main window only: shares the draft board with the overlay (via the main process)
 * and applies the player's own hero and side reported by the game.
 */
export function useDraftSync(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const push = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const s = useDraftBoard.getState();
        const enemySide = s.mySide === 'radiant' ? 'dire' : 'radiant';
        const ids = (l: (number | null)[]) => l.filter((x): x is number => x !== null);
        void invoke('live.setDraftContext', {
          enemies: ids(s[enemySide]),
          allies: ids(s[s.mySide]),
          mySide: s.mySide,
          myHeroId: s.myHeroId,
          myPosition: s.myPosition,
        }).catch(() => undefined);
      }, 300);
    };
    push();
    const unsub = useDraftBoard.subscribe(push);
    const off = onMainEvent('live.hero', ({ heroId, team }) => {
      const s = useDraftBoard.getState();
      if (s.myHeroId === heroId && (!team || s.mySide === team)) return;
      s.applyLiveHero(heroId, team);
    });
    return () => {
      unsub();
      off();
      if (timer) clearTimeout(timer);
    };
  }, []);
}
