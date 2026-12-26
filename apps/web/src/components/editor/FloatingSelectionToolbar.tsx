import {
  FONT_FAMILIES,
  FONT_SIZES,
  type FontFamily,
  type FontSize,
  NODE_SHAPE_META,
  NODE_SHAPES,
  type NodeShape,
} from '@flowforge/shared';
import {
  Camera,
  Copy,
  Group,
  Lock,
  PanelRightOpen,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import {
  copyCanvasPngToClipboard,
  deleteSelection,
  duplicateSelection,
} from '@/lib/actions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const FONT_LABELS: Record<FontFamily, string> = {
  sans: 'Sans',
  hand: 'Handwritten',
  script: 'Cursive',
  serif: 'Serif',
  mono: 'Mono',
};

const QUICK_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#64748b'];
const QUICK_EMOJIS = ['👍', '🔥', '💡', '⚠️'];

interface FloatingSelectionToolbarProps {
  readOnly: boolean;
}

export function FloatingSelectionToolbar({
  readOnly,
}: FloatingSelectionToolbarProps): React.JSX.Element | null {
  const selection = useGraphStore((state) => state.selection);
  const nodes = useGraphStore((state) => state.nodes);

  if (readOnly || selection.nodeIds.length === 0) {
    return null;
  }

  const selectedNodes = nodes.filter((n) => selection.nodeIds.includes(n.id));
  if (selectedNodes.length === 0) return null;

  const first = selectedNodes[0];
  const anyLocked = selectedNodes.some((n) => n.locked);
  const anyGrouped = selectedNodes.some((n) => Boolean(n.groupId));

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-full border bg-background/95 px-2.5 py-1 shadow-lg backdrop-blur"
      role="toolbar"
      aria-label="Selection quick style"
    >
      {/* Color swatches */}
      <div className="flex items-center gap-1 pr-1">
        {QUICK_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Color ${hex}`}
            onClick={() => useGraphStore.getState().bulkUpdateNodes(selection.nodeIds, { color: hex })}
            className="size-4 rounded-full border border-black/15 transition-transform hover:scale-125"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>

      <div className="h-4 w-px bg-border" />

      {/* Quick shape switcher */}
      <select
        aria-label="Change shape"
        value={first.shape ?? 'card'}
        onChange={(e) => {
          const nextShape = e.target.value as NodeShape;
          const meta = NODE_SHAPE_META[nextShape];
          useGraphStore.getState().bulkUpdateNodes(selection.nodeIds, {
            shape: nextShape,
            width: meta.defaultWidth,
            height: nextShape === 'card' ? null : meta.defaultHeight,
          });
        }}
        className="h-6 rounded bg-muted px-1.5 text-[11px] font-medium text-foreground outline-none"
      >
        {NODE_SHAPES.filter((s) => s !== 'image').map((s) => (
          <option key={s} value={s}>
            {NODE_SHAPE_META[s].label}
          </option>
        ))}
      </select>

      {/* Quick font style & size (Excalidraw typography) */}
      <select
        aria-label="Change font style"
        value={first.fontFamily ?? 'sans'}
        onChange={(e) =>
          useGraphStore
            .getState()
            .bulkUpdateNodes(selection.nodeIds, { fontFamily: e.target.value as FontFamily })
        }
        className="h-6 rounded bg-muted px-1.5 text-[11px] font-medium text-foreground outline-none"
      >
        {FONT_FAMILIES.map((f) => (
          <option key={f} value={f}>
            {FONT_LABELS[f]}
          </option>
        ))}
      </select>

      <select
        aria-label="Change text size"
        value={first.fontSize ?? 'md'}
        onChange={(e) =>
          useGraphStore
            .getState()
            .bulkUpdateNodes(selection.nodeIds, { fontSize: e.target.value as FontSize })
        }
        className="h-6 rounded bg-muted px-1 text-[11px] font-medium uppercase text-foreground outline-none"
      >
        {FONT_SIZES.map((sz) => (
          <option key={sz} value={sz}>
            {sz.toUpperCase()}
          </option>
        ))}
      </select>

      <div className="h-4 w-px bg-border" />

      <Tooltip content="Open Details & Writing Sidebar" description="Edit text, typography, logo, inputs/outputs, and capacity badges.">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-primary"
          onClick={() => useUiStore.getState().setDetailsOpen(true)}
          aria-label="Open details sidebar"
        >
          <PanelRightOpen className="size-3.5" />
        </Button>
      </Tooltip>

      <div className="h-4 w-px bg-border" />

      {/* Miro-style quick emoji vote */}
      {selectedNodes.length === 1 && (
        <>
          <div className="flex items-center gap-0.5">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                title={`Vote ${emoji}`}
                onClick={() => useGraphStore.getState().toggleReaction(first.id, emoji)}
                className="rounded px-1 py-0.5 text-xs transition-transform hover:scale-125 hover:bg-muted"
              >
                {emoji}
              </button>
            ))}
          </div>
          <div className="h-4 w-px bg-border" />
        </>
      )}

      {/* Group / Ungroup */}
      {selectedNodes.length >= 2 && (
        <Tooltip content="Group selected (Ctrl+G)">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={() => useGraphStore.getState().groupSelection()}
            aria-label="Group selected"
          >
            <Group className="size-3.5" />
          </Button>
        </Tooltip>
      )}
      {anyGrouped && (
        <Tooltip content="Ungroup (Ctrl+Shift+G)">
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7"
            onClick={() => useGraphStore.getState().ungroupSelection()}
            aria-label="Ungroup"
          >
            <Ungroup className="size-3.5" />
          </Button>
        </Tooltip>
      )}

      <Tooltip content={anyLocked ? 'Unlock' : 'Lock position'}>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          onClick={() => useGraphStore.getState().toggleLockNodes(selection.nodeIds)}
          aria-label={anyLocked ? 'Unlock' : 'Lock'}
        >
          {anyLocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
        </Button>
      </Tooltip>

      <Tooltip content="Copy canvas as PNG to clipboard">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          onClick={() => void copyCanvasPngToClipboard()}
          aria-label="Copy as PNG"
        >
          <Camera className="size-3.5" />
        </Button>
      </Tooltip>

      <Tooltip content="Duplicate (Ctrl+D)">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          onClick={duplicateSelection}
          aria-label="Duplicate"
        >
          <Copy className="size-3.5" />
        </Button>
      </Tooltip>

      <Tooltip content="Delete (Del)">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7 text-destructive hover:text-destructive"
          onClick={deleteSelection}
          aria-label="Delete"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </Tooltip>
    </div>
  );
}
