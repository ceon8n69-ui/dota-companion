/**
 * Map timers on the game clock (seconds). Values for patch 7.41–7.42, which did not change them:
 * bounty runes at 0:00 and every 4 minutes, water runes at 2:00 and 4:00, power runes from 6:00
 * every 2 minutes (Liquipedia: Runes, Version 7.42). Neutral camps respawn every full minute;
 * day and night alternate every 5 minutes. Wisdom runes were replaced by Shrines of Wisdom in 7.38
 * and are not announced.
 */
import type { TipCategory } from './engine';

export interface MapTimer {
  id: string;
  category: TipCategory;
  label: string;
  speech: string;
  /** Seconds before the event when the tip is shown. */
  lead: number;
  first: number;
  every?: number;
  until?: number;
  times?: number[];
}

export const MAP_TIMERS: MapTimer[] = [
  { id: 'bounty', category: 'timers', label: 'Руны богатства', speech: 'Руны богатства', lead: 20, first: 240, every: 240 },
  { id: 'water', category: 'timers', label: 'Руны воды', speech: 'Руны воды', lead: 15, first: 120, times: [120, 240] },
  { id: 'power', category: 'timers', label: 'Руна силы', speech: 'Руна силы', lead: 15, first: 360, every: 120 },
  // Pull at :53–:55 so the camp respawns on the full minute; announce at :45.
  { id: 'stack', category: 'stack', label: 'Респаун лесных лагерей (стак — тяните на :53–:55)', speech: 'Респаун лагерей, время стака', lead: 15, first: 60, every: 60 },
  { id: 'night', category: 'daynight', label: 'Ночь', speech: 'Ночь', lead: 15, first: 300, every: 600 },
  { id: 'day', category: 'daynight', label: 'День', speech: 'День', lead: 15, first: 600, every: 600 },
];
