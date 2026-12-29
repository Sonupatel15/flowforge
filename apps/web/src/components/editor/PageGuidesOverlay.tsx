import { useNodes, ViewportPortal } from '@xyflow/react';
import { useMemo } from 'react';

import { type PageGuide, useUiStore } from '@/store/uiStore';

import type { RoleFlowNode } from './flowTypes';

/** Page sizes in canvas units (landscape), so the diagram can be planned for slides or print. */
const PAGE_SIZES: Record<Exclude<PageGuide, 'none'>, { width: number; height: number; label: string }> = {
  slide: { width: 1920, height: 1080, label: 'Slide 16:9' },
  a4: { width: 1123, height: 794, label: 'A4 landscape' },
  letter: { width: 1056, height: 816, label: 'Letter landscape' },
};

const MAX_TILES = 64;

/** Dashed page tiles over the diagram's bounds; editor-only (never exported). */
export function PageGuidesOverlay(): React.JSX.Element | null {
  const pageGuide = useUiStore((s) => s.pageGuide);
  const nodes = useNodes<RoleFlowNode>();

  const tiles = useMemo(() => {
    if (pageGuide === 'none' || nodes.length === 0) {
      return [];
    }
    const page = PAGE_SIZES[pageGuide];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of nodes) {
      const width = node.measured?.width ?? node.width ?? 0;
      const height = node.measured?.height ?? node.height ?? 0;
      minX = Math.min(minX, node.position.x);
      minY = Math.min(minY, node.position.y);
      maxX = Math.max(maxX, node.position.x + width);
      maxY = Math.max(maxY, node.position.y + height);
    }
    const columns = Math.max(1, Math.ceil((maxX - minX) / page.width));
    const rows = Math.max(1, Math.ceil((maxY - minY) / page.height));
    // Centre the page grid on the content so margins are even.
    const originX = minX - (columns * page.width - (maxX - minX)) / 2;
    const originY = minY - (rows * page.height - (maxY - minY)) / 2;
    const result: Array<{ x: number; y: number; index: number }> = [];
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        if (result.length >= MAX_TILES) {
          return result;
        }
        result.push({
          x: originX + column * page.width,
          y: originY + row * page.height,
          index: result.length + 1,
        });
      }
    }
    return result;
  }, [nodes, pageGuide]);

  if (pageGuide === 'none' || tiles.length === 0) {
    return null;
  }
  const page = PAGE_SIZES[pageGuide];
  return (
    <ViewportPortal>
      <div data-export-ignore="true" className="pointer-events-none">
        {tiles.map((tile) => (
          <div
            key={tile.index}
            className="absolute rounded-sm border-2 border-dashed border-sky-400/50"
            style={{
              transform: `translate(${tile.x}px, ${tile.y}px)`,
              width: page.width,
              height: page.height,
              zIndex: -1,
            }}
          >
            <span className="absolute left-2 top-1 text-[11px] font-medium text-sky-500/80">
              {tiles.length > 1 ? `${page.label} · page ${tile.index}` : page.label}
            </span>
          </div>
        ))}
      </div>
    </ViewportPortal>
  );
}
