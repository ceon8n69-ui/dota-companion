import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, useState } from 'react';
import type { CosmeticListItem } from '@core/contracts/api';
import { CosmeticTile } from '@/components/CosmeticTile';

const MIN_TILE = 168;
const GAP = 12;
const ROW_EXTRA = 64; // caption under the 3:2 image

/** Virtualized responsive grid; asks for the next page when the end comes into view. */
export function CosmeticGrid({
  items,
  onOpen,
  onEndReached,
  height = 'calc(100vh - 290px)',
}: {
  items: CosmeticListItem[];
  onOpen: (item: CosmeticListItem) => void;
  onEndReached?: () => void;
  height?: string;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);

  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cols = Math.max(2, Math.floor((width + GAP) / (MIN_TILE + GAP)));
  const tileW = (width - GAP * (cols - 1)) / cols;
  const rowH = (tileW * 2) / 3 + ROW_EXTRA + GAP;
  const rows = Math.ceil(items.length / cols);

  const v = useVirtualizer({ count: rows, getScrollElement: () => parentRef.current, estimateSize: () => rowH, overscan: 4 });
  useEffect(() => v.measure(), [rowH, v]);

  const virtualRows = v.getVirtualItems();
  const lastRow = virtualRows[virtualRows.length - 1]?.index ?? 0;
  useEffect(() => {
    if (rows > 0 && lastRow >= rows - 3) onEndReached?.();
  }, [lastRow, rows, onEndReached]);

  return (
    <div ref={parentRef} className="overflow-y-auto pr-1" style={{ height }} data-testid="cosmetic-grid">
      <div className="relative w-full" style={{ height: v.getTotalSize() }}>
        {virtualRows.map((r) => (
          <div
            key={r.key}
            className="absolute left-0 grid w-full"
            style={{ top: r.start, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: GAP }}
          >
            {items.slice(r.index * cols, r.index * cols + cols).map((it) => (
              <CosmeticTile key={it.id} item={it} onOpen={onOpen} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
