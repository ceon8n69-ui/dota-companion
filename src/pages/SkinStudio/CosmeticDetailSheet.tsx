import { Star } from 'lucide-react';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CosmeticListItem } from '@core/contracts/api';
import { CosmeticTile } from '@/components/CosmeticTile';
import { Button, ErrorNote, GameImage, Sheet, Spinner } from '@/components/ui';
import { invoke } from '@/lib/api';
import { qk, useCosmetic, useNameLang, useToggleFavorite } from '@/lib/queries';
import { assetUrl, cosmeticName, formatDate, OWNERSHIP_LABEL, rarityColor, rarityLabel, slotLabel, typeLabel } from '@/lib/utils';

const RULE_TEXT: Record<string, (t: string) => string> = {
  requires_persona: () => 'Надевается только вместе с персоной героя',
  excludes_slot: (t) => `Заменяет слот «${slotLabel(t)}»`,
  replaces_hero_model: () => 'Заменяет модель героя',
  hides_bodygroup: () => 'Скрывает часть стандартной модели героя',
};

export function CosmeticDetailSheet({
  itemId,
  onClose,
  onOpenItem,
  onEditInBuilder,
}: {
  itemId: number | null;
  onClose: () => void;
  onOpenItem: (id: number) => void;
  onEditInBuilder: (heroId: number, itemId: number) => void;
}) {
  const { data: item, isPending, error } = useCosmetic(itemId);
  const fav = useToggleFavorite();
  const qc = useQueryClient();
  const lang = useNameLang();

  useEffect(() => {
    if (!itemId) return;
    void invoke('cosmetics.markViewed', itemId).then(() => qc.invalidateQueries({ queryKey: qk.recent }));
  }, [itemId, qc]);

  const related = (list: CosmeticListItem[], title: string) =>
    list.length > 0 && (
      <section className="mt-5">
        <h3 className="mb-2 font-display text-lg font-semibold">{title}</h3>
        <div className="grid grid-cols-3 gap-2">
          {list.map((it) => (
            <CosmeticTile key={it.id} item={it} compact onOpen={() => onOpenItem(it.id)} />
          ))}
        </div>
      </section>
    );

  return (
    <Sheet open={itemId !== null} onOpenChange={(o) => !o && onClose()} title={item ? cosmeticName(item, lang) : 'Предмет'}>
      <ErrorNote error={error} />
      {isPending && itemId ? <Spinner /> : null}
      {item && (
        <div>
          <div className="overflow-hidden rounded-[var(--radius-tile)] border border-line">
            <GameImage src={assetUrl.econ(item.imageInventory)} alt={item.nameEn} className="aspect-[3/2] w-full" />
            <div className="h-1" style={{ background: rarityColor(item.rarity) }} />
          </div>

          <dl className="mt-4 grid grid-cols-[120px_1fr] gap-y-1.5 text-sm">
            <dt className="text-muted">Редкость</dt>
            <dd style={{ color: rarityColor(item.rarity) }}>{rarityLabel(item.rarity)}</dd>
            <dt className="text-muted">Тип</dt>
            <dd>{typeLabel(item.type)}</dd>
            {item.heroName && (
              <>
                <dt className="text-muted">Герой</dt>
                <dd>{item.heroName}</dd>
              </>
            )}
            {item.slot && (
              <>
                <dt className="text-muted">Слот</dt>
                <dd>{slotLabel(item.slot)}</dd>
              </>
            )}
            <dt className="text-muted">Добавлен</dt>
            <dd>{formatDate(item.createdAt)}</dd>
            <dt className="text-muted">Владение</dt>
            <dd>{OWNERSHIP_LABEL[item.ownership]}</dd>
            <dt className="text-muted">3D-модель</dt>
            <dd>{item.hasModel ? 'Есть в игровых файлах' : 'Нет'}</dd>
          </dl>

          {item.descriptionEn && <p className="mt-4 text-sm leading-relaxed text-muted">{item.descriptionEn}</p>}

          {item.rules.length > 0 && (
            <ul className="mt-4 space-y-1 rounded-md border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
              {[...new Set(item.rules.map((r) => RULE_TEXT[r.rule]?.(r.target)))].filter(Boolean).map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <Button
              variant={item.isFavorite ? 'secondary' : 'primary'}
              onClick={() => fav.mutate(item.id)}
              loading={fav.isPending}
            >
              <Star className={item.isFavorite ? 'h-4 w-4 fill-warning text-warning' : 'h-4 w-4'} aria-hidden />
              {item.isFavorite ? 'Убрать из избранного' : 'В избранное'}
            </Button>
            {item.heroId && item.slot && (
              <Button onClick={() => onEditInBuilder(item.heroId!, item.id)}>Примерить в конструкторе</Button>
            )}
          </div>
          <ErrorNote error={fav.error} />

          {related(item.bundleItems, 'Состав набора')}
          {item.officialSet && related(item.officialSet.items.filter((i) => i.id !== item.id), `Комплект «${item.officialSet.nameEn}»`)}

          <p className="mt-6 text-xs text-faint">
            Источник: {item.sourceId}, версия данных {item.dataVersion}
          </p>
        </div>
      )}
    </Sheet>
  );
}
