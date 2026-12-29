import {
  type ReactFlowState,
  useReactFlow,
  useStore,
  useViewport,
  ViewportPortal,
} from '@xyflow/react';
import { type PointerEvent as ReactPointerEvent, useMemo, useState } from 'react';

import {
  detectSpacingRun,
  gapDeltaForDrag,
  gapHandles,
  positionsForGapDelta,
  type SpacingItem,
  type SpacingRun,
} from '@/lib/spacingHandles';
import { useGraphStore } from '@/store/graphStore';

/** Lanes and frames carry other cards, so they never take part in spacing handles. */
const CONTAINER_SHAPES = new Set(['lane', 'frame']);

interface SpacingHandlesProps {
  readOnly: boolean;
}

interface DragPreview {
  run: SpacingRun;
  delta: number;
}

/**
 * Measured boxes of the selected cards as "id,x,y,w,h;…", or '' when spacing handles do not
 * apply (fewer than 3 cards, a card being dragged or not measured yet).
 */
function selectedBoxesKey(nodeLookup: ReactFlowState['nodeLookup'], ids: string[]): string {
  if (ids.length < 3) return '';
  const parts: string[] = [];
  for (const id of ids) {
    const node = nodeLookup.get(id);
    if (!node || node.dragging || !node.measured.width || !node.measured.height) return '';
    const { x, y } = node.internals.positionAbsolute;
    parts.push(`${id},${x},${y},${node.measured.width},${node.measured.height}`);
  }
  return parts.join(';');
}

function parseBoxes(key: string): SpacingItem[] {
  if (!key) return [];
  return key.split(';').map((part) => {
    const [id, x, y, width, height] = part.split(',');
    return { id, x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
  });
}

/**
 * Handles in the gaps of a selected row or column of 3+ unlocked cards: dragging one changes
 * every gap by the same amount (first card stays put) and saves the move as one undo step.
 */
export function SpacingHandles({ readOnly }: SpacingHandlesProps): React.JSX.Element | null {
  const reactFlow = useReactFlow();
  const { zoom } = useViewport();
  const selectedIds = useGraphStore((state) => state.selection.nodeIds);
  const nodes = useGraphStore((state) => state.nodes);
  const [preview, setPreview] = useState<DragPreview | null>(null);

  const eligible = useMemo(() => {
    if (readOnly || selectedIds.length < 3) return false;
    const wanted = new Set(selectedIds);
    const selected = nodes.filter((node) => wanted.has(node.id));
    return (
      selected.length === selectedIds.length &&
      selected.every(
        (node) => !node.locked && !node.hidden && !CONTAINER_SHAPES.has(node.shape ?? 'card'),
      )
    );
  }, [readOnly, selectedIds, nodes]);

  const boxesKey = useStore((state) =>
    eligible ? selectedBoxesKey(state.nodeLookup, selectedIds) : '',
  );
  const run = useMemo(() => detectSpacingRun(parseBoxes(boxesKey)), [boxesKey]);

  if (!run) {
    return null;
  }
  const activeRun = preview?.run ?? run;
  const delta = preview?.delta ?? 0;
  const ghosts = preview ? positionsForGapDelta(preview.run, preview.delta) : {};

  function handleDragStart(index: number, event: ReactPointerEvent<HTMLElement>): void {
    if (!run) return;
    event.stopPropagation();
    event.preventDefault();
    const dragRun = run;
    const axis = dragRun.axis;
    const start = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    let latest = 0;

    function onMove(moveEvent: PointerEvent): void {
      const flowPos = reactFlow.screenToFlowPosition({
        x: moveEvent.clientX,
        y: moveEvent.clientY,
      });
      latest = gapDeltaForDrag(dragRun, index, flowPos[axis] - start[axis]);
      setPreview({ run: dragRun, delta: latest });
    }

    function stop(): void {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', stop);
      setPreview(null);
    }

    function onUp(): void {
      stop();
      const positions = positionsForGapDelta(dragRun, latest);
      if (Object.keys(positions).length > 0) {
        useGraphStore.getState().moveNodes(positions);
      }
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', stop);
  }

  const horizontal = activeRun.axis === 'x';
  return (
    <ViewportPortal>
      <div data-export-ignore="true">
        {activeRun.items.map((item) => {
          const ghost = ghosts[item.id];
          if (!ghost) return null;
          return (
            <div
              key={`ghost-${item.id}`}
              aria-hidden
              className="pointer-events-none absolute left-0 top-0 rounded-md border-2 border-dashed border-pink-500 bg-pink-500/5"
              style={{
                transform: `translate(${ghost.x}px, ${ghost.y}px)`,
                width: item.width,
                height: item.height,
                zIndex: 1500,
              }}
            />
          );
        })}
        {gapHandles(activeRun).map((handle) => {
          const shown = Math.max(0, Math.round(handle.gap + delta));
          // While dragging, the handle follows the gap it belongs to.
          const along = preview ? (handle.index + 0.5) * delta : 0;
          const x = horizontal ? handle.x + along : handle.x;
          const y = horizontal ? handle.y : handle.y + along;
          return (
            <button
              key={`gap-${handle.index}`}
              type="button"
              className="nodrag nopan pointer-events-auto absolute left-0 top-0 flex items-center justify-center"
              style={{
                transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 / zoom})`,
                cursor: horizontal ? 'ew-resize' : 'ns-resize',
                zIndex: 1600,
              }}
              title={`Gap ${shown}px · Drag to change every gap equally`}
              aria-label={`Spacing between cards: ${shown} pixels. Drag to change every gap equally.`}
              onPointerDown={(event) => handleDragStart(handle.index, event)}
            >
              <span
                className="block rounded-full border-2 border-pink-500 bg-card shadow-sm"
                style={{ width: horizontal ? 6 : 18, height: horizontal ? 18 : 6 }}
              />
              {preview && (
                <span className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-pink-500 px-1 text-[10px] font-semibold text-white">
                  {shown}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </ViewportPortal>
  );
}
