import type { CosmeticListItem, HeroListItem, SlotDto } from '@core/contracts/api';
import { GameImage } from '@/components/ui';
import { assetUrl, cn, rarityColor, slotLabel } from '@/lib/utils';

/**
 * 2D loadout preview: hero portrait with every equipped item around it.
 * Re-renders on each change; the 3D viewer (stage 4) plugs into the same props.
 */
export function LoadoutBoard({
  hero,
  slots,
  equipped,
  defaults,
  activeSlot,
  onSelectSlot,
}: {
  hero: HeroListItem | undefined;
  slots: SlotDto[];
  equipped: Record<string, CosmeticListItem | undefined>;
  defaults: Record<string, CosmeticListItem | undefined>;
  activeSlot: string | null;
  onSelectSlot: (slot: string) => void;
}) {
  return (
    <div className="panel relative overflow-hidden" data-testid="loadout-board">
      <div className="relative h-[230px] overflow-hidden bg-panel-2">
        {hero && (
          <>
            <GameImage src={assetUrl.hero(hero.shortName)} alt={hero.localizedName} className="absolute inset-0 h-full w-full opacity-90" />
            <div className="absolute inset-0 bg-gradient-to-t from-panel via-panel/30 to-transparent" />
            <div className="absolute bottom-3 left-4">
              <div className="font-display text-3xl font-bold">{hero.localizedName}</div>
              <div className="text-sm text-muted">
                {Object.values(equipped).filter(Boolean).length} из {slots.length} слотов изменено
              </div>
            </div>
          </>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2 p-3 xl:grid-cols-4">
        {slots.map((s) => {
          const item = equipped[s.slotName];
          const shown = item ?? defaults[s.slotName];
          return (
            <button
              key={s.slotName}
              type="button"
              onClick={() => onSelectSlot(s.slotName)}
              aria-label={`Слот ${slotLabel(s.slotName)}: ${shown?.nameEn ?? 'пусто'}`}
              className={cn(
                'overflow-hidden rounded-[var(--radius-tile)] border text-left transition-colors',
                activeSlot === s.slotName ? 'border-accent' : 'border-line hover:border-line-strong',
              )}
            >
              <GameImage
                src={assetUrl.econ(shown?.imageInventory ?? null)}
                alt={shown?.nameEn ?? slotLabel(s.slotName)}
                className={cn('aspect-[3/2] w-full', !item && 'opacity-40 grayscale')}
              />
              <div className="h-[2px]" style={{ background: item ? rarityColor(item.rarity) : 'transparent' }} />
              <div className="truncate px-2 py-1 text-[11px] text-muted">{slotLabel(s.slotName)}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
