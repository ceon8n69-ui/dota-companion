import { describe, expect, it } from 'vitest';
import {
  assignItemsToSlots,
  canEquip,
  validateLoadout,
  visibleSlots,
  type CompatRule,
  type LoadoutItem,
  type LoadoutSlot,
} from '../../core/cosmetics-engine/loadout';

const slot = (slotName: string, extra: Partial<LoadoutSlot> = {}): LoadoutSlot => ({
  slotName,
  isPersonaSlot: /_persona_1$/.test(slotName),
  displayInLoadout: true,
  canEquipFrom: null,
  ...extra,
});
const item = (id: number, s: string, extra: Partial<LoadoutItem> = {}): LoadoutItem => ({
  id,
  heroId: 1,
  slot: s,
  type: 'wearable',
  nameEn: `item${id}`,
  ...extra,
});

const SLOTS = [slot('weapon'), slot('head'), slot('persona_selector'), slot('head_persona_1'), slot('weapon_persona_1')];
const RULES: CompatRule[] = [
  { itemId: 900, rule: 'excludes_slot', target: 'head' },
  { itemId: 900, rule: 'excludes_slot', target: 'weapon' },
  { itemId: 901, rule: 'requires_persona', target: '900' },
  { itemId: 10, rule: 'replaces_hero_model', target: 'npc' },
  { itemId: 11, rule: 'replaces_hero_model', target: 'npc' },
];

describe('loadout validation', () => {
  it('accepts a valid loadout', () => {
    expect(validateLoadout(1, SLOTS, { weapon: item(1, 'weapon'), head: item(2, 'head') }, RULES)).toEqual([]);
  });

  it('rejects an item placed in the wrong slot', () => {
    const issues = validateLoadout(1, SLOTS, { head: item(1, 'weapon') }, RULES);
    expect(issues.map((i) => i.code)).toEqual(['slot_mismatch']);
  });

  it('rejects items of another hero', () => {
    const issues = validateLoadout(1, SLOTS, { head: item(1, 'head', { heroId: 2 }) }, RULES);
    expect(issues[0].code).toBe('wrong_hero');
  });

  it('flags persona conflicts with regular slots', () => {
    const issues = validateLoadout(
      1,
      SLOTS,
      { persona_selector: item(900, 'persona_selector', { type: 'persona' }), head: item(2, 'head') },
      RULES,
    );
    expect(issues.some((i) => i.code === 'slot_conflict' && i.slotName === 'head')).toBe(true);
  });

  it('requires the persona for persona-slot items', () => {
    const issues = validateLoadout(1, SLOTS, { head_persona_1: item(901, 'head_persona_1') }, RULES);
    expect(issues[0].code).toBe('requires_persona');
    const ok = validateLoadout(
      1,
      SLOTS,
      { persona_selector: item(900, 'persona_selector', { type: 'persona' }), head_persona_1: item(901, 'head_persona_1') },
      RULES,
    );
    expect(ok).toEqual([]);
  });

  it('warns when two items replace the hero model', () => {
    const issues = validateLoadout(1, SLOTS, { weapon: item(10, 'weapon'), head: item(11, 'head') }, RULES);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'model_conflict', severity: 'warning' });
  });

  it('honours CanEquipFromSlotType inclusions/exclusions', () => {
    const s = slot('back_persona_1', { canEquipFrom: [{ slotType: 'back', inclusions: [5], exclusions: [] }] });
    expect(canEquip(item(5, 'back'), s)).toBe(true);
    expect(canEquip(item(6, 'back'), s)).toBe(false);
  });

  it('shows persona slots only while the persona is equipped', () => {
    const base = visibleSlots(SLOTS, {}, RULES).map((s) => s.slotName);
    expect(base).toEqual(['weapon', 'head', 'persona_selector']);
    const persona = visibleSlots(SLOTS, { persona_selector: item(900, 'persona_selector', { type: 'persona' }) }, RULES).map(
      (s) => s.slotName,
    );
    expect(persona).toEqual(['persona_selector', 'head_persona_1', 'weapon_persona_1']);
  });

  it('places bundle items into matching slots', () => {
    const { assignments, unplaced } = assignItemsToSlots([item(1, 'weapon'), item(2, 'head'), item(3, 'tail')], SLOTS);
    expect(Object.keys(assignments)).toEqual(['weapon', 'head']);
    expect(unplaced.map((i) => i.id)).toEqual([3]);
  });
});
