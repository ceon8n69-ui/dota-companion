import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Tabs } from '@/components/ui';
import { useCollection } from '@/lib/queries';
import { Catalog } from './Catalog';
import { Collection } from './Collection';
import { MySets } from './MySets';
import { SetBuilder, type BuilderTarget } from './SetBuilder';

type Tab = 'catalog' | 'builder' | 'sets' | 'collection';

export default function SkinStudioPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'catalog';
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true });
  const { data: summary } = useCollection();
  const [target, setTarget] = useState<BuilderTarget>(() => ({
    heroId: params.get('hero') ? Number(params.get('hero')) : null,
    setId: params.get('set') ? Number(params.get('set')) : null,
    tryItemId: params.get('try') ? Number(params.get('try')) : null,
    nonce: 0,
  }));

  const openBuilder = (t: Omit<BuilderTarget, 'nonce'>) => {
    setTarget({ ...t, nonce: Date.now() });
    setTab('builder');
  };

  return (
    <div>
      <PageHeader title="Skin Studio" subtitle="Каталог косметики Dota 2, свои комплекты из любых предметов и ваша коллекция." />
      <Tabs
        label="Разделы Skin Studio"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'catalog', label: 'Каталог', count: summary?.total },
          { value: 'builder', label: 'Конструктор' },
          { value: 'sets', label: 'Мои комплекты', count: summary?.customSets },
          { value: 'collection', label: 'Моя коллекция' },
        ]}
      />
      <div className="pt-4">
        {tab === 'catalog' && <Catalog onEditInBuilder={(heroId, itemId) => openBuilder({ heroId, tryItemId: itemId })} />}
        {tab === 'builder' && <SetBuilder target={target} onSaved={() => undefined} />}
        {tab === 'sets' && (
          <MySets onEdit={(s) => openBuilder({ heroId: s.heroId, setId: s.id })} onCreate={() => openBuilder({ heroId: null })} />
        )}
        {tab === 'collection' && (
          <Collection onBrowse={() => setTab('catalog')} onEditInBuilder={(heroId, itemId) => openBuilder({ heroId, tryItemId: itemId })} />
        )}
      </div>
    </div>
  );
}
