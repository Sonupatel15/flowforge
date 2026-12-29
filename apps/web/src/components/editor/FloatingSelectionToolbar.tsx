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
  ArrowDownWideNarrow,
  ArrowRightLeft,
  Camera,
  Copy,
  Grid2x2Check,
  Group,
  ListX,
  Lock,
  Orbit,
  PanelRightOpen,
  RectangleHorizontal,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { colorName, handleToolbarKeyDown } from '@/lib/a11y';
import {
  clearNodeReactions,
  copyCanvasPngToClipboard,
  deleteSelection,
  duplicateSelection,
  runAutoLayout,
  runPackLayout,
  runRadialLayout,
  runTidyUp,
  toggleMyReaction,
} from '@/lib/actions';
import { describeReactors } from '@/lib/reactions';
import { cn } from '@/lib/utils';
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
  const myReactions = useUiStore((state) => state.myReactions);

  if (readOnly || selection.nodeIds.length === 0) {
    return null;
  }

  const selectedNodes = nodes.filter((n) => selection.nodeIds.includes(n.id));
  if (selectedNodes.length === 0) return null;

  const first = selectedNodes[0];
  const anyLocked = selectedNodes.some((n) => n.locked);
  // Locked items keep their style; quick-style changes apply to the unlocked ones only.
  const editableIds = selectedNodes.filter((n) => !n.locked).map((n) => n.id);
  const allLocked = editableIds.length === 0;
  const anyGrouped = selectedNodes.some((n) => Boolean(n.groupId));

  return (
    <div
      className="pointer-events-auto absolute left-1/2 top-3 z-30 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-full border bg-background/95 px-2.5 py-1 shadow-lg backdrop-blur"
      role="toolbar"
      aria-label={
        selectedNodes.length === 1
          ? 'Selection quick style'
          : `Quick style for ${selectedNodes.length} selected items`
      }
      onKeyDown={handleToolbarKeyDown}
    >
      {/* Color swatches */}
      <div className="flex items-center gap-1 pr-1" role="group" aria-label="Colour">
        {QUICK_COLORS.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-label={`Colour ${colorName(hex)}`}
            aria-pressed={selectedNodes.every((n) => n.color === hex)}
            disabled={allLocked}
            onClick={() => useGraphStore.getState().bulkUpdateNodes(editableIds, { color: hex })}
            className="size-4 rounded-full border border-black/15 transition-transform hover:scale-125 disabled:opacity-40"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>

      <div className="h-4 w-px bg-border" aria-hidden />

      {/* Quick shape switcher */}
      <select
        aria-label="Change shape"
        disabled={allLocked}
        value={first.shape ?? 'card'}
        onChange={(e) => {
          const nextShape = e.target.value as NodeShape;
          const meta = NODE_SHAPE_META[nextShape];
          useGraphStore.getState().bulkUpdateNodes(editableIds, {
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
        disabled={allLocked}
        value={first.fontFamily ?? 'sans'}
        onChange={(e) =>
          useGraphStore
            .getState()
            .bulkUpdateNodes(editableIds, { fontFamily: e.target.value as FontFamily })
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
        disabled={allLocked}
        value={first.fontSize ?? 'md'}
        onChange={(e) =>
          useGraphStore
            .getState()
            .bulkUpdateNodes(editableIds, { fontSize: e.target.value as FontSize })
        }
        className="h-6 rounded bg-muted px-1 text-[11px] font-medium uppercase text-foreground outline-none"
      >
        {FONT_SIZES.map((sz) => (
          <option key={sz} value={sz}>
            {sz.toUpperCase()}
          </option>
        ))}
      </select>

      <div className="h-4 w-px bg-border" aria-hidden />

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

      <div className="h-4 w-px bg-border" aria-hidden />

      {/* Miro-style quick emoji vote */}
      {selectedNodes.length === 1 && (
        <>
          <div className="flex items-center gap-0.5" role="group" aria-label="Reactions">
            {QUICK_EMOJIS.map((emoji) => {
              const mine =
                (myReactions[first.id] ?? []).includes(emoji) &&
                (first.reactions?.[emoji] ?? 0) > 0;
              return (
                <button
                  key={emoji}
                  type="button"
                  title={
                    (first.reactions?.[emoji] ?? 0) > 0
                      ? `${emoji} by ${describeReactors(first.reactions?.[emoji] ?? 0, first.reactors?.[emoji])}\n${mine ? 'Click to remove yours' : 'Click to add yours'}`
                      : `Vote ${emoji}`
                  }
                  aria-pressed={mine}
                  aria-label={
                    (first.reactions?.[emoji] ?? 0) > 0
                      ? `${emoji} by ${describeReactors(first.reactions?.[emoji] ?? 0, first.reactors?.[emoji])}`
                      : `React ${emoji}`
                  }
                  onClick={() => toggleMyReaction(first.id, emoji)}
                  className={cn(
                    'rounded px-1 py-0.5 text-xs transition-transform hover:scale-125 hover:bg-muted',
                    mine && 'bg-primary/15 ring-1 ring-primary/40',
                  )}
                >
                  {emoji}
                </button>
              );
            })}
            {Object.keys(first.reactions ?? {}).length > 0 && (
              <Tooltip content="Clear all reactions on this item">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-6"
                  onClick={() => clearNodeReactions(first.id)}
                  aria-label="Clear all reactions"
                >
                  <ListX className="size-3.5" />
                </Button>
              </Tooltip>
            )}
          </div>
          <div className="h-4 w-px bg-border" aria-hidden />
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

      {/* Arrange only the selection (locked items stay put) */}
      {selectedNodes.length >= 2 && (
        <>
          <Tooltip content="Tidy selection (Alt+T)" description="Snap to the grid and even out the gaps.">
            <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => runTidyUp('selection')} aria-label="Tidy selection">
              <Grid2x2Check className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Auto-layout selection top-down">
            <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => runAutoLayout('TB', 'selection')} aria-label="Auto-layout selection top-down">
              <ArrowDownWideNarrow className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Auto-layout selection left-right">
            <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => runAutoLayout('LR', 'selection')} aria-label="Auto-layout selection left-right">
              <ArrowRightLeft className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Pack selection into a compact grid">
            <Button variant="ghost" size="icon-sm" className="size-7" onClick={() => runPackLayout('screen', 'selection')} aria-label="Pack selection">
              <RectangleHorizontal className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip
            content="Radial layout of the selection"
            description="Hub in the middle, each hop on a ring around it."
          >
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7"
              onClick={() => runRadialLayout('selection')}
              aria-label="Radial layout of the selection"
            >
              <Orbit className="size-3.5" />
            </Button>
          </Tooltip>
          <div className="h-4 w-px bg-border" aria-hidden />
        </>
      )}

      <Tooltip content={anyLocked ? 'Unlock' : 'Lock (no moving or editing)'}>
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

      <Tooltip content="Copy selection as PNG to clipboard">
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-7"
          onClick={() =>
            void copyCanvasPngToClipboard({ scope: 'selection', nodeIds: selection.nodeIds })
          }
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
          disabled={allLocked}
          onClick={deleteSelection}
          aria-label={selectedNodes.length === 1 ? 'Delete' : `Delete ${selectedNodes.length} selected items`}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </Tooltip>
    </div>
  );
}
