/**
 * Loadout (custom set) validation: slot fit, persona requirements, slot conflicts.
 * Pure functions — used by the main process before saving and by the UI for live feedback.
 */

export interface LoadoutSlot {
  slotName: string;
  isPersonaSlot: boolean;
  displayInLoadout: boolean;
  canEquipFrom: { slotType: string; inclusions: number[]; exclusions: number[] }[] | null;
}

export interface LoadoutItem {
  id: number;
  heroId: number | null;
  slot: string | null;
  type: string;
  nameEn: string;
}

export interface CompatRule {
  itemId: number;
  rule: 'requires_persona' | 'excludes_slot' | 'replaces_hero_model' | 'hides_bodygroup';
  target: string;
}

export type IssueCode =
  | 'wrong_hero'
  | 'unknown_slot'
  | 'slot_mismatch'
  | 'slot_conflict'
  | 'requires_persona'
  | 'model_conflict'
  | 'duplicate';

export interface LoadoutIssue {
  code: IssueCode;
  slotName: string;
  itemId: number;
  message: string;
  severity: 'error' | 'warning';
}

/** Can `item` go into `slot`? */
export function canEquip(item: LoadoutItem, slot: LoadoutSlot): boolean {
  if (!item.slot) return false;
  if (item.slot === slot.slotName) return true;
  for (const rule of slot.canEquipFrom ?? []) {
    if (rule.slotType !== item.slot) continue;
    if (rule.exclusions.includes(item.id)) continue;
    if (rule.inclusions.length && !rule.inclusions.includes(item.id)) continue;
    return true;
  }
  return false;
}

export function activePersonaIds(assignments: Record<string, LoadoutItem | undefined>): number[] {
  const p = assignments['persona_selector'];
  return p && p.type === 'persona' ? [p.id] : [];
}

/** Slots shown in the editor: persona slots only while a persona is equipped. */
export function visibleSlots(
  slots: LoadoutSlot[],
  assignments: Record<string, LoadoutItem | undefined>,
  rules: CompatRule[],
): LoadoutSlot[] {
  const personas = activePersonaIds(assignments);
  const excluded = new Set(
    rules.filter((r) => r.rule === 'excludes_slot' && personas.includes(r.itemId)).map((r) => r.target),
  );
  return slots.filter((s) => {
    if (s.isPersonaSlot) return personas.length > 0;
    if (excluded.has(s.slotName)) return false;
    return s.displayInLoadout || s.slotName === 'persona_selector';
  });
}

export function validateLoadout(
  heroId: number,
  slots: LoadoutSlot[],
  assignments: Record<string, LoadoutItem | undefined>,
  rules: CompatRule[],
): LoadoutIssue[] {
  const issues: LoadoutIssue[] = [];
  const slotByName = new Map(slots.map((s) => [s.slotName, s]));
  const rulesByItem = new Map<number, CompatRule[]>();
  for (const r of rules) rulesByItem.set(r.itemId, [...(rulesByItem.get(r.itemId) ?? []), r]);
  const personas = activePersonaIds(assignments);
  const seen = new Map<number, string>();
  const modelChangers: Array<[string, LoadoutItem]> = [];

  for (const [slotName, item] of Object.entries(assignments)) {
    if (!item) continue;
    const slot = slotByName.get(slotName);
    if (item.heroId !== heroId) {
      issues.push(err('wrong_hero', slotName, item, `«${item.nameEn}» предназначен для другого героя`));
      continue;
    }
    if (!slot) {
      issues.push(err('unknown_slot', slotName, item, `У героя нет слота «${slotName}»`));
      continue;
    }
    if (!canEquip(item, slot)) {
      issues.push(err('slot_mismatch', slotName, item, `«${item.nameEn}» нельзя надеть в слот «${slotName}»`));
    }
    const prev = seen.get(item.id);
    if (prev) issues.push(err('duplicate', slotName, item, `«${item.nameEn}» уже выбран в слоте «${prev}»`));
    seen.set(item.id, slotName);

    for (const r of rulesByItem.get(item.id) ?? []) {
      if (r.rule === 'requires_persona' && !personas.includes(Number(r.target))) {
        issues.push(err('requires_persona', slotName, item, `«${item.nameEn}» работает только с выбранной персоной`));
      }
      if (r.rule === 'excludes_slot' && assignments[r.target]) {
        const other = assignments[r.target]!;
        issues.push(
          err('slot_conflict', r.target, other, `«${other.nameEn}» конфликтует с «${item.nameEn}»: персона заменяет этот слот`),
        );
      }
      if (r.rule === 'replaces_hero_model') modelChangers.push([slotName, item]);
    }
  }

  if (modelChangers.length > 1) {
    for (const [slotName, item] of modelChangers.slice(1)) {
      issues.push(
        err('model_conflict', slotName, item, `«${item.nameEn}» и «${modelChangers[0][1].nameEn}» оба заменяют модель героя`),
      );
    }
  }
  // de-duplicate (same code+slot+item)
  const key = (i: LoadoutIssue) => `${i.code}|${i.slotName}|${i.itemId}`;
  return [...new Map(issues.map((i) => [key(i), i])).values()];
}

/** Put bundle/official-set members into the slots they fit. */
export function assignItemsToSlots(
  items: LoadoutItem[],
  slots: LoadoutSlot[],
): { assignments: Record<string, LoadoutItem>; unplaced: LoadoutItem[] } {
  const assignments: Record<string, LoadoutItem> = {};
  const unplaced: LoadoutItem[] = [];
  for (const item of items) {
    const exact = slots.find((s) => s.slotName === item.slot && !assignments[s.slotName]);
    const any = exact ?? slots.find((s) => !assignments[s.slotName] && canEquip(item, s));
    if (any) assignments[any.slotName] = item;
    else unplaced.push(item);
  }
  return { assignments, unplaced };
}

function err(code: IssueCode, slotName: string, item: LoadoutItem, message: string): LoadoutIssue {
  return { code, slotName, itemId: item.id, message, severity: code === 'model_conflict' ? 'warning' : 'error' };
}
