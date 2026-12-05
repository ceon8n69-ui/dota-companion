import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import { ErrorNote, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { useHeroes } from '@/lib/queries';
import { HeroViewer } from '@/viewer/HeroViewer';

/** Detached Skin Viewer window: one hero and (optionally) a saved set, to keep next to the game. */
export default function ViewerWindowPage() {
  const heroId = Number(useParams().heroId);
  const setId = Number(useSearchParams()[0].get('set')) || null;
  const { data: heroes } = useHeroes();
  const set = useQuery({ queryKey: ['set', setId], queryFn: () => invoke('sets.get', setId!), enabled: !!setId });
  const hero = heroes?.find((h) => h.id === heroId);
  if (setId && set.isPending) return <Spinner />;
  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <h1 className="font-display text-2xl font-bold">
        {hero?.localizedName ?? 'Герой'}
        {set.data && <span className="ml-2 text-lg font-medium text-muted">{set.data.name}</span>}
      </h1>
      <ErrorNote error={set.error} />
      <HeroViewer heroId={heroId} assignments={set.data?.assignments ?? {}} setId={setId} height="calc(100vh - 120px)" showDetach={false} />
    </div>
  );
}
