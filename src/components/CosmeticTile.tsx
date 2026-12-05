import { Check, Star } from 'lucide-react';
import { memo } from 'react';
import type { CosmeticListItem } from '@core/contracts/api';
import { useNameLang } from '@/lib/queries';
import { assetUrl, cn, cosmeticName, rarityColor, rarityLabel, slotLabel, typeLabel } from '@/lib/utils';
import { GameImage } from './ui';

interface Props {
  item: CosmeticListItem;
  onOpen?: (item: CosmeticListItem) => void;
  selected?: boolean;
  compact?: boolean;
}

/** Catalog tile. The rarity colour runs along the bottom edge, the way the game marks rarity. */
export const CosmeticTile = memo(function CosmeticTile({ item, onOpen, selected, compact }: Props) {
  const color = rarityColor(item.rarity);
  const name = cosmeticName(item, useNameLang());
  return (
    <button
      type="button"
      onClick={() => onOpen?.(item)}
      aria-pressed={selected}
      aria-label={`${name}, ${rarityLabel(item.rarity)}`}
      className={cn(
        'group relative flex w-full flex-col overflow-hidden rounded-[var(--radius-tile)] border bg-panel text-left transition-colors',
        selected ? 'border-accent ring-1 ring-accent' : 'border-line hover:border-line-strong',
      )}
    >
      <div className="relative aspect-[3/2] w-full overflow-hidden bg-panel-2">
        <GameImage
          src={assetUrl.econ(item.imageInventory)}
          alt={name}
          className="h-full w-full"
          fallback={<span className="px-3 text-center font-display text-sm font-semibold text-faint">{name}</span>}
        />
        {item.isFavorite && <Star className="absolute right-1.5 top-1.5 h-4 w-4 fill-warning text-warning" aria-label="В избранном" />}
        {item.ownership === 'owned' && !item.isDefault && (
          <span className="absolute left-1.5 top-1.5 rounded bg-success/90 p-0.5" title="Владею">
            <Check className="h-3 w-3 text-black" aria-label="Владею" />
          </span>
        )}
      </div>
      <div className="h-[3px] w-full" style={{ background: color }} />
      {!compact && (
        <div className="flex min-h-[58px] flex-col gap-0.5 px-2.5 py-2">
          <span className="line-clamp-2 text-[13px] font-medium leading-tight text-text">{name}</span>
          <span className="truncate text-xs text-muted">
            <span style={{ color }}>{rarityLabel(item.rarity)}</span>
            {item.heroName ? `, ${item.heroName}` : ''}
            {item.slot ? `, ${slotLabel(item.slot).toLowerCase()}` : `, ${typeLabel(item.type).toLowerCase()}`}
          </span>
        </div>
      )}
    </button>
  );
});
