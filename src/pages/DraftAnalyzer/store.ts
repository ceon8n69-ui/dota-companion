import { create } from 'zustand';
import type { Position } from '@core/draft-engine/types';

export type SlotRef = { team: 'radiant' | 'dire'; index: number } | { team: 'bans'; index: number };

interface DraftBoardState {
  radiant: (number | null)[];
  dire: (number | null)[];
  bans: (number | null)[];
  mySide: 'radiant' | 'dire';
  myPosition: Position | null;
  myHeroId: number | null;
  active: SlotRef;
  place: (heroId: number) => void;
  clearSlot: (slot: SlotRef) => void;
  setActive: (slot: SlotRef) => void;
  setMySide: (s: 'radiant' | 'dire') => void;
  setMyPosition: (p: Position | null) => void;
  setMyHero: (id: number | null) => void;
  reset: () => void;
  /** From the game (GSI): own side and hero. */
  applyLiveHero: (heroId: number, team: 'radiant' | 'dire' | null) => void;
}

const empty = (n: number) => Array<number | null>(n).fill(null);
const BANS = 14;

function nextSlot(s: Pick<DraftBoardState, 'radiant' | 'dire' | 'bans'>, from: SlotRef): SlotRef {
  const list = s[from.team];
  for (let i = 1; i <= list.length; i++) {
    const idx = (from.index + i) % list.length;
    if (list[idx] === null) return { team: from.team, index: idx } as SlotRef;
  }
  return from;
}

/** Draft board survives navigation between pages. */
export const useDraftBoard = create<DraftBoardState>((set) => ({
  radiant: empty(5),
  dire: empty(5),
  bans: empty(BANS),
  mySide: 'radiant',
  myPosition: null,
  myHeroId: null,
  active: { team: 'radiant', index: 0 },
  place: (heroId) =>
    set((s) => {
      const strip = (l: (number | null)[]) => l.map((x) => (x === heroId ? null : x));
      const next = { radiant: strip(s.radiant), dire: strip(s.dire), bans: strip(s.bans) };
      next[s.active.team][s.active.index] = heroId;
      return { ...next, active: nextSlot(next, s.active), myHeroId: s.myHeroId === heroId && s.active.team !== s.mySide ? null : s.myHeroId };
    }),
  clearSlot: (slot) =>
    set((s) => {
      const list = [...s[slot.team]];
      const removed = list[slot.index];
      list[slot.index] = null;
      return { [slot.team]: list, active: slot, myHeroId: removed === s.myHeroId ? null : s.myHeroId } as Partial<DraftBoardState>;
    }),
  setActive: (active) => set({ active }),
  setMySide: (mySide) => set({ mySide, myHeroId: null }),
  setMyPosition: (myPosition) => set({ myPosition }),
  setMyHero: (myHeroId) => set({ myHeroId }),
  reset: () => set({ radiant: empty(5), dire: empty(5), bans: empty(BANS), myHeroId: null, active: { team: 'radiant', index: 0 } }),
  applyLiveHero: (heroId, team) =>
    set((s) => {
      const side = team ?? s.mySide;
      const strip = (l: (number | null)[]) => l.map((x) => (x === heroId ? null : x));
      const next = { radiant: strip(s.radiant), dire: strip(s.dire), bans: strip(s.bans) };
      const mine = next[side];
      const free = mine.indexOf(null);
      if (free >= 0) mine[free] = heroId;
      return { ...next, mySide: side, myHeroId: free >= 0 ? heroId : s.myHeroId };
    }),
}));
