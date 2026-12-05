import { ArrowLeft } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AbilityDto } from '@core/contracts/api';
import { Button, EmptyState, ErrorNote, GameImage, Spinner } from '@/components/ui';
import { useHero } from '@/lib/queries';
import { assetUrl, ATTR_COLOR, ATTR_LABEL, slotLabel } from '@/lib/utils';

const fmt = (v: string | string[] | null) => (Array.isArray(v) ? v.join(' / ') : (v ?? ''));

export default function HeroDetailPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { data: hero, isPending, error } = useHero(id);
  if (isPending) return <Spinner />;
  if (!hero) return <EmptyState title="Герой не найден" action={<Link to="/heroes" className="text-sky">К списку героев</Link>} />;

  const abilities = hero.abilities.filter((a) => a.kind === 'ability');
  const talents = hero.abilities.filter((a) => a.kind === 'talent');
  const facets = hero.abilities.filter((a) => a.kind === 'facet');
  const st = hero.stats;
  const statRows: Array<[string, string]> = [
    ['Здоровье', `${st.baseHealth ?? '—'}`],
    ['Броня', `${st.baseArmor ?? '—'}`],
    ['Урон', `${st.attackMin ?? '—'}–${st.attackMax ?? '—'}`],
    ['Дальность атаки', `${st.attackRange ?? '—'}`],
    ['Скорость', `${st.moveSpeed ?? '—'}`],
    ['Сила', `${st.baseStr ?? '—'} +${st.strGain ?? '—'}`],
    ['Ловкость', `${st.baseAgi ?? '—'} +${st.agiGain ?? '—'}`],
    ['Интеллект', `${st.baseInt ?? '—'} +${st.intGain ?? '—'}`],
    ['Обзор', `${st.dayVision ?? '—'} / ${st.nightVision ?? '—'}`],
  ];
  const talentLevels = [25, 20, 15, 10];

  return (
    <div>
      <ErrorNote error={error} />
      <Link to="/heroes" className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Все герои
      </Link>
      <section className="panel relative mb-4 flex overflow-hidden">
        <GameImage src={assetUrl.hero(hero.shortName)} alt={hero.localizedName} className="h-[190px] w-[340px] shrink-0" />
        <div className="flex flex-1 flex-col justify-between p-5">
          <div>
            <h1 className="font-display text-[40px] font-bold leading-none">{hero.localizedName}</h1>
            <p className="mt-2 text-muted">
              <span style={{ color: ATTR_COLOR[hero.primaryAttr] }}>{ATTR_LABEL[hero.primaryAttr]}</span>, {hero.attackType === 'Melee' ? 'ближний бой' : 'дальний бой'}. {hero.roles.join(', ')}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={() => navigate(`/skins?tab=builder&hero=${hero.id}`)}>
              Собрать образ в Skin Studio
            </Button>
            <span className="text-sm text-muted">{hero.cosmeticsCount.toLocaleString('ru-RU')} косметических предметов</span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
        <div className="flex flex-col gap-4">
          <section className="panel p-4">
            <h2 className="mb-3 font-display text-xl font-semibold">Способности</h2>
            <ul className="space-y-3">
              {abilities.map((a) => (
                <AbilityRow key={a.key} a={a} />
              ))}
            </ul>
          </section>
          {facets.length > 0 && (
            <section className="panel p-4">
              <h2 className="mb-3 font-display text-xl font-semibold">Аспекты</h2>
              <ul className="space-y-2">
                {facets.map((f) => (
                  <li key={f.key} className="text-sm">
                    <span className="font-medium">{f.name}</span>
                    {f.description && <span className="text-muted">: {f.description}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <section className="panel p-4">
            <h2 className="mb-2 font-display text-xl font-semibold">Характеристики</h2>
            <dl className="grid grid-cols-2 gap-y-1 text-sm">
              {statRows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="panel p-4">
            <h2 className="mb-2 font-display text-xl font-semibold">Таланты</h2>
            <table className="w-full text-sm">
              <tbody>
                {talentLevels.map((lvl, idx) => {
                  const pair = talents.filter((t) => t.level === 4 - idx);
                  return (
                    <tr key={lvl} className="border-t border-line first:border-0">
                      <td className="w-[42%] py-1.5 pr-2 text-right text-muted">{pair[1]?.name ?? '—'}</td>
                      <td className="w-[16%] py-1.5 text-center font-display font-semibold text-warning">{lvl}</td>
                      <td className="w-[42%] py-1.5 pl-2 text-muted">{pair[0]?.name ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <section className="panel p-4">
            <h2 className="mb-2 font-display text-xl font-semibold">Слоты экипировки</h2>
            <p className="text-sm text-muted">
              {hero.slots
                .filter((s) => s.displayInLoadout && !s.isPersonaSlot)
                .map((s) => slotLabel(s.slotName))
                .join(', ')}
            </p>
          </section>
          <p className="text-xs text-faint">Данные: dotaconstants, версия {hero.dataVersion}</p>
        </div>
      </div>
    </div>
  );
}

function AbilityRow({ a }: { a: AbilityDto }) {
  return (
    <li className="flex gap-3">
      <GameImage src={assetUrl.ability(a.key)} alt={a.name} className="h-14 w-14 shrink-0 rounded-md" />
      <div className="min-w-0">
        <h3 className="font-display text-[17px] font-semibold">{a.name}</h3>
        {a.description && <p className="text-sm text-muted">{a.description}</p>}
        <p className="mt-0.5 text-xs text-faint">
          {[fmt(a.behavior), a.damageType && `урон: ${a.damageType}`, a.cooldown && `перезарядка: ${fmt(a.cooldown)}`, a.manaCost && `мана: ${fmt(a.manaCost)}`]
            .filter(Boolean)
            .join('; ')}
        </p>
      </div>
    </li>
  );
}
