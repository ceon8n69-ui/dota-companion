import type { AbilityInfo, HeroInfo } from './types';

/**
 * Enemy traits derived from hero data (roles, attack type) and ability texts of the current patch.
 * Each detected trait keeps the ability that caused it, so recommendations can name the reason.
 */
export type TraitKind =
  | 'disable'
  | 'targetedDisable'
  | 'silence'
  | 'magicDamage'
  | 'invisibility'
  | 'evasion'
  | 'illusions'
  | 'summons'
  | 'healing'
  | 'passive';

export interface Trait {
  kind: TraitKind;
  heroId: number;
  heroName: string;
  ability: string; // ability display name
}

const asList = (b: AbilityInfo['behavior']) => (Array.isArray(b) ? b : b ? [b] : []);

const RX = {
  disable: /\b(stun|stuns|stunned|stunning|hex|hexes|transforms? an enemy|sleep|root|roots|rooted|ensnare|taunt|fear|cyclone|banish|hurled|knock(?:ed|s)? .{0,20}air|paralyz|petrif|leash)\b/i,
  silence: /\bsilenc/i,
  invisibility: /\binvisib/i,
  invisibilityFalse: /(true sight|reveal|detect)/i,
  evasion: /\b(evasion|evade|evades)\b/i,
  illusions: /\billusion/i,
  summons: /\b(summons?|spawns?|spiderlings?|hatch|creates? .{0,30}(units?|spiderlings?|wolves|golems?|eidolons?|zombies|spirits|treants?|familiars|boars?|hawks?|serpent wards|plague wards|imps?)|calls? forth)\b/i,
  healing: /\b(heals?|healing|regenerat|lifesteal|restores? (?:\d+ )?health|restores? hit points)\b/i,
  magic: /magical damage/i,
};

export function heroTraits(hero: HeroInfo): Trait[] {
  const out: Trait[] = [];
  const add = (kind: TraitKind, a: AbilityInfo) => out.push({ kind, heroId: hero.id, heroName: hero.name, ability: a.name });
  for (const a of hero.abilities) {
    const text = `${a.name}. ${a.description ?? ''}`;
    const behavior = asList(a.behavior).map((b) => b.toLowerCase());
    const passive = behavior.includes('passive');
    if (!passive && RX.disable.test(text)) {
      add('disable', a);
      if (behavior.includes('unit target')) add('targetedDisable', a);
    }
    if (!passive && RX.silence.test(text)) add('silence', a);
    if (a.damageType === 'Magical' || RX.magic.test(text)) add('magicDamage', a);
    if (RX.invisibility.test(text) && !RX.invisibilityFalse.test(text)) add('invisibility', a);
    if (RX.evasion.test(text)) add('evasion', a);
    if (RX.illusions.test(text)) add('illusions', a);
    if (RX.summons.test(text)) add('summons', a);
    if (RX.healing.test(text) && !/(reduc\w* .{0,25}heal|prevent\w* .{0,25}heal|heal\w* reduction)/i.test(text)) add('healing', a);
    if (passive && (a.description ?? '').length > 0) add('passive', a);
  }
  return out;
}

export interface EnemyProfile {
  traits: Trait[];
  count(kind: TraitKind): number;
  heroesWith(kind: TraitKind): number[];
  heroesWithRole(role: string): HeroInfo[];
  explain(kind: TraitKind, limit?: number): string;
}

export function enemyProfile(enemies: HeroInfo[]): EnemyProfile {
  const traits = enemies.flatMap(heroTraits);
  const of = (k: TraitKind) => traits.filter((t) => t.kind === k);
  return {
    traits,
    count: (k) => of(k).length,
    heroesWith: (k) => [...new Set(of(k).map((t) => t.heroId))],
    heroesWithRole: (role) => enemies.filter((h) => h.roles.some((r) => r.toLowerCase() === role.toLowerCase())),
    explain: (k, limit = 4) =>
      of(k)
        .slice(0, limit)
        .map((t) => `${t.heroName} (${t.ability})`)
        .join(', ') + (of(k).length > limit ? ` и ещё ${of(k).length - limit}` : ''),
  };
}
