import type { EnemyProfile } from './traits';
import type { HeroInfo, SituationalItem } from './types';

type Role = 'core' | 'support';

interface Rule {
  item: string;
  category: SituationalItem['category'];
  roles: Role[];
  meleeOnly?: boolean;
  /** strength 0 = not applicable; reasons explain the trigger */
  check(p: EnemyProfile, me: HeroInfo): { strength: number; reasons: string[]; heroes: number[] } | null;
}

const none = null;

const physicalCores = (p: EnemyProfile) => p.heroesWithRole('Carry');
const names = (hs: HeroInfo[]) => hs.map((h) => h.name).join(', ');

/** Counter-item rules. Thresholds are deliberately conservative: an item is suggested only on clear signals. */
export const RULES: Rule[] = [
  {
    item: 'black_king_bar',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const d = p.count('disable');
      const m = p.count('magicDamage');
      if (d < 4 && m < 6) return none;
      return {
        strength: d + m / 2,
        reasons: [`${d} способностей с контролем: ${p.explain('disable')}`, `${m} способностей с магическим уроном`],
        heroes: [...new Set([...p.heroesWith('disable'), ...p.heroesWith('magicDamage')])],
      };
    },
  },
  {
    item: 'monkey_king_bar',
    category: 'offense',
    roles: ['core'],
    check: (p) =>
      p.count('evasion')
        ? { strength: 3 + p.count('evasion'), reasons: [`Уклонение у врага: ${p.explain('evasion')}. MKB даёт атакам точность`], heroes: p.heroesWith('evasion') }
        : none,
  },
  {
    item: 'silver_edge',
    category: 'offense',
    roles: ['core'],
    check: (p) => {
      const n = p.count('passive');
      return n >= 4 ? { strength: n / 1.5, reasons: [`Сильные пассивные способности: ${p.explain('passive')}. Break их отключает`], heroes: p.heroesWith('passive') } : none;
    },
  },
  {
    item: 'skadi',
    category: 'offense',
    roles: ['core'],
    check: (p) => {
      const n = p.heroesWith('healing').length;
      return n >= 2 ? { strength: n * 1.2, reasons: [`Лечение и регенерация у врага: ${p.explain('healing')}. Skadi снижает лечение`], heroes: p.heroesWith('healing') } : none;
    },
  },
  {
    item: 'spirit_vessel',
    category: 'utility',
    roles: ['support', 'core'],
    check: (p) => {
      const n = p.heroesWith('healing').length;
      return n >= 2 ? { strength: n * 1.3, reasons: [`Враг лечится: ${p.explain('healing')}. Vessel режет регенерацию и лечение`], heroes: p.heroesWith('healing') } : none;
    },
  },
  {
    item: 'gem',
    category: 'utility',
    roles: ['support'],
    check: (p) =>
      p.heroesWith('invisibility').length
        ? { strength: 2 + p.heroesWith('invisibility').length * 2, reasons: [`Невидимость у врага: ${p.explain('invisibility')}`], heroes: p.heroesWith('invisibility') }
        : none,
  },
  {
    item: 'dust',
    category: 'utility',
    roles: ['support', 'core'],
    check: (p) =>
      p.heroesWith('invisibility').length
        ? { strength: 1.5 + p.heroesWith('invisibility').length, reasons: [`Невидимость у врага: ${p.explain('invisibility')}. Dust раскрывает в драке`], heroes: p.heroesWith('invisibility') }
        : none,
  },
  {
    item: 'pipe',
    category: 'defense',
    roles: ['support', 'core'],
    check: (p) => {
      const m = p.count('magicDamage');
      return m >= 6 ? { strength: m / 1.5, reasons: [`Много магического урона (${m} способностей): ${p.explain('magicDamage')}. Pipe защищает всю команду`], heroes: p.heroesWith('magicDamage') } : none;
    },
  },
  {
    item: 'eternal_shroud',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const m = p.count('magicDamage');
      return m >= 6 ? { strength: m / 2, reasons: [`Магический урон: ${p.explain('magicDamage')}`], heroes: p.heroesWith('magicDamage') } : none;
    },
  },
  {
    item: 'glimmer_cape',
    category: 'defense',
    roles: ['support'],
    check: (p) => {
      const m = p.count('magicDamage');
      return m >= 5 ? { strength: m / 2, reasons: [`Магический урон по союзникам: ${p.explain('magicDamage')}`], heroes: p.heroesWith('magicDamage') } : none;
    },
  },
  {
    item: 'crimson_guard',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const c = physicalCores(p);
      return c.length >= 2 ? { strength: c.length * 1.5, reasons: [`Несколько героев с физическим уроном: ${names(c)}`], heroes: c.map((h) => h.id) } : none;
    },
  },
  {
    item: 'ghost',
    category: 'defense',
    roles: ['support', 'core'],
    check: (p) => {
      const c = physicalCores(p);
      return c.length >= 2 ? { strength: c.length, reasons: [`Против физического урона: ${names(c)}`], heroes: c.map((h) => h.id) } : none;
    },
  },
  {
    item: 'heavens_halberd',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const c = physicalCores(p);
      return c.length >= 1 ? { strength: 1.5 + c.length, reasons: [`Разоружение отключает керри: ${names(c)}`], heroes: c.map((h) => h.id) } : none;
    },
  },
  {
    item: 'shivas_guard',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const c = physicalCores(p);
      return c.length >= 2 ? { strength: c.length * 1.2, reasons: [`Аура замедляет атаки: ${names(c)}`], heroes: c.map((h) => h.id) } : none;
    },
  },
  {
    item: 'sphere',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const n = p.count('targetedDisable');
      return n >= 2 ? { strength: n * 1.5, reasons: [`Точечный контроль: ${p.explain('targetedDisable')}. Linken блокирует его`], heroes: p.heroesWith('targetedDisable') } : none;
    },
  },
  {
    item: 'lotus_orb',
    category: 'defense',
    roles: ['support', 'core'],
    check: (p) => {
      const n = p.count('targetedDisable');
      return n >= 2 ? { strength: n * 1.3, reasons: [`Точечный контроль: ${p.explain('targetedDisable')}. Lotus отражает его`], heroes: p.heroesWith('targetedDisable') } : none;
    },
  },
  {
    item: 'manta',
    category: 'defense',
    roles: ['core'],
    check: (p) =>
      p.count('silence') >= 1
        ? { strength: 1.5 + p.count('silence'), reasons: [`Сайленсы: ${p.explain('silence')}. Manta снимает их`], heroes: p.heroesWith('silence') }
        : none,
  },
  {
    item: 'mjollnir',
    category: 'offense',
    roles: ['core'],
    check: (p) => {
      const n = p.heroesWith('illusions').length + p.heroesWith('summons').length;
      return n >= 1 ? { strength: 1.5 + n * 1.5, reasons: [`Иллюзии и призывы: ${[p.explain('illusions'), p.explain('summons')].filter(Boolean).join(', ')}`], heroes: [...p.heroesWith('illusions'), ...p.heroesWith('summons')] } : none;
    },
  },
  {
    item: 'bfury',
    category: 'offense',
    roles: ['core'],
    meleeOnly: true,
    check: (p) => {
      const n = p.heroesWith('illusions').length + p.heroesWith('summons').length;
      return n >= 1 ? { strength: 1 + n * 1.5, reasons: [`Иллюзии и призывы: ${[p.explain('illusions'), p.explain('summons')].filter(Boolean).join(', ')}. Сплеш их убирает`], heroes: [...p.heroesWith('illusions'), ...p.heroesWith('summons')] } : none;
    },
  },
  {
    item: 'orchid',
    category: 'offense',
    roles: ['core'],
    check: (p) => {
      const e = p.heroesWithRole('Escape');
      return e.length >= 2 ? { strength: e.length, reasons: [`Подвижные герои: ${names(e)}. Сайленс не даёт им уйти`], heroes: e.map((h) => h.id) } : none;
    },
  },
  {
    item: 'sheepstick',
    category: 'offense',
    roles: ['core', 'support'],
    check: (p) => {
      const e = p.heroesWithRole('Escape');
      return e.length >= 2 ? { strength: e.length * 0.9, reasons: [`Подвижные герои: ${names(e)}. Hex надёжно ловит`], heroes: e.map((h) => h.id) } : none;
    },
  },
  {
    item: 'aeon_disk',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const n = p.heroesWithRole('Nuker');
      return n.length >= 3 ? { strength: n.length, reasons: [`Много взрывного урона: ${names(n)}`], heroes: n.map((h) => h.id) } : none;
    },
  },
  {
    item: 'blade_mail',
    category: 'defense',
    roles: ['core'],
    check: (p) => {
      const n = p.heroesWithRole('Nuker');
      const c = physicalCores(p);
      return n.length + c.length >= 4 ? { strength: (n.length + c.length) / 2, reasons: [`Враг играет через урон: ${names([...new Set([...n, ...c])])}. Blade Mail возвращает его`], heroes: [...new Set([...n, ...c].map((h) => h.id))] } : none;
    },
  },
];

export function applicableRules(me: HeroInfo, role: Role): Rule[] {
  return RULES.filter((r) => r.roles.includes(role) && (!r.meleeOnly || me.attackType === 'Melee'));
}
