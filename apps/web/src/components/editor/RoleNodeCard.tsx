import { CATEGORY_META, NODE_SHAPE_META, resolveNodeColor, type RoleNode } from '@flowforge/shared';
import { Handle, type NodeProps, NodeResizer, Position } from '@xyflow/react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  Component,
  Copy,
  Lock,
  MessageSquare,
  Palette,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { RoleAvatar } from '@/components/details/AppearancePicker';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useHiddenVoteEmoji } from '@/hooks/useVoting';
import {
  openLinkedBoard,
  quickAddConnectedNode,
  type QuickAddSide,
  resizeNodeBox,
  toggleMyReaction,
} from '@/lib/actions';
import {
  CODE_BLOCK_COLORS,
  CODE_LANGUAGES,
  codeBlockColors,
  codeLanguageLabel,
} from '@/lib/codeBlock';
import { containerCostTotal, formatCost } from '@/lib/cost';
import { describeReactors } from '@/lib/reactions';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import type { RoleFlowNode } from './flowTypes';

/** Where each quick-add "+" sits, just outside the card edge. */
const QUICK_ADD_BUTTONS: Array<{ side: QuickAddSide; label: string; className: string }> = [
  { side: 'top', label: 'above', className: 'left-1/2 -top-8 -translate-x-1/2' },
  { side: 'right', label: 'to the right', className: 'top-1/2 -right-8 -translate-y-1/2' },
  { side: 'bottom', label: 'below', className: 'left-1/2 -bottom-8 -translate-x-1/2' },
  { side: 'left', label: 'to the left', className: 'top-1/2 -left-8 -translate-y-1/2' },
];

/** Shapes that do not get quick-add buttons (containers and annotations). */
const NO_QUICK_ADD = new Set(['frame', 'lane', 'text', 'image']);

const HANDLE_POSITIONS: Array<{ id: string; position: Position }> = [
  { id: 'top', position: Position.Top },
  { id: 'right', position: Position.Right },
  { id: 'bottom', position: Position.Bottom },
  { id: 'left', position: Position.Left },
];

/** Ids of nodes that another node mirrors (masterId), cached per nodes array. */
let masterIdsCache: { nodes: RoleNode[]; ids: Set<string> } | null = null;

function masterIdsOf(nodes: RoleNode[]): Set<string> {
  if (masterIdsCache?.nodes !== nodes) {
    const ids = new Set<string>();
    for (const node of nodes) {
      if (node.masterId) ids.add(node.masterId);
    }
    masterIdsCache = { nodes, ids };
  }
  return masterIdsCache.ids;
}

interface InlineTitleProps {
  nodeId: string;
  title: string;
  readOnly: boolean;
}

function InlineTitle({ nodeId, title, readOnly }: InlineTitleProps): React.JSX.Element {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);
  const renameRequested = useUiStore((state) => state.renamingNodeId === nodeId);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.select();
    }
  }, [isEditing]);

  // F2 on a selected node asks its title to start editing.
  useEffect(() => {
    if (!renameRequested) {
      return;
    }
    useUiStore.getState().setRenamingNodeId(null);
    if (!readOnly) {
      setDraft(title);
      setIsEditing(true);
    }
  }, [renameRequested, readOnly, title]);

  function startEditing(): void {
    if (readOnly) {
      return;
    }
    setDraft(title);
    setIsEditing(true);
  }

  function commit(): void {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== title) {
      useGraphStore.getState().updateNode(nodeId, { title: trimmed });
    }
    setIsEditing(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    event.stopPropagation();
    if (event.key === 'Enter') {
      commit();
    } else if (event.key === 'Escape') {
      setIsEditing(false);
    }
  }

  if (isEditing) {
    return (
      <input
        ref={inputRef}
        aria-label="Role title"
        className="nodrag w-full rounded border border-primary bg-background px-1.5 py-0.5 text-[15px] font-semibold text-foreground outline-none"
        value={draft}
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
    );
  }

  return (
    <div
      className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-card-foreground"
      title={readOnly ? title : `${title} – double-click to rename`}
      onDoubleClick={(event) => {
        event.stopPropagation();
        startEditing();
      }}
    >
      {title}
    </div>
  );
}

interface IODropdownProps {
  kind: 'in' | 'out';
  items: string[];
  open: boolean;
  onToggle: () => void;
}

function IODropdown({ kind, items, open, onToggle }: IODropdownProps): React.JSX.Element {
  const isIn = kind === 'in';
  return (
    <div className="nodrag nopan">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        aria-expanded={open}
        className={cn(
          'flex w-full items-center justify-between gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors',
          isIn
            ? 'bg-sky-500/12 text-sky-800 hover:bg-sky-500/20 dark:bg-sky-400/15 dark:text-sky-200'
            : 'bg-emerald-500/12 text-emerald-800 hover:bg-emerald-500/20 dark:bg-emerald-400/15 dark:text-emerald-200',
        )}
      >
        <span className="inline-flex items-center gap-1">
          {isIn ? (
            <ArrowDownToLine className="size-3" aria-hidden />
          ) : (
            <ArrowUpFromLine className="size-3" aria-hidden />
          )}
          {isIn ? 'Inputs' : 'Outputs'} ({items.length})
        </span>
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 rounded-md border bg-muted/40 p-1.5 text-[11px] text-foreground">
          {items.length === 0 ? (
            <li className="italic text-muted-foreground">None defined</li>
          ) : (
            items.map((item) => (
              <li key={item} className="truncate font-medium" title={item}>
                • {item}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

interface AutoGrowTextareaProps {
  ariaLabel: string;
  value: string;
  placeholder: string;
  className?: string;
  onChange: (value: string) => void;
}

/** Auto-expanding textarea with zero internal scrollbar so all sticky-note text stays visible. */
function AutoGrowTextarea({
  ariaLabel,
  value,
  placeholder,
  className,
  onChange,
}: AutoGrowTextareaProps): React.JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, 64)}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      aria-label={ariaLabel}
      rows={3}
      className={cn('nodrag nopan w-full resize-none overflow-hidden bg-transparent outline-none', className)}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

const STICKY_COLORS = ['#f59e0b', '#ec4899', '#10b981', '#0ea5e9', '#a855f7', '#f97316'];

function fontClassFor(
  fontFamily: 'sans' | 'hand' | 'script' | 'serif' | 'mono' | undefined,
): string {
  if (fontFamily === 'hand') return 'font-hand';
  if (fontFamily === 'script') return 'font-script';
  if (fontFamily === 'serif') return 'font-editorial';
  if (fontFamily === 'mono') return 'font-code';
  return '';
}

function fontSizeClassFor(fontSize: 'sm' | 'md' | 'lg' | 'xl' | undefined): string {
  if (fontSize === 'sm') return 'text-xs';
  if (fontSize === 'lg') return 'text-base';
  if (fontSize === 'xl') return 'text-lg';
  return 'text-sm';
}

function textAlignClassFor(align: 'left' | 'center' | 'right' | undefined): string {
  if (align === 'center') return 'text-center';
  if (align === 'right') return 'text-right';
  return 'text-left';
}

function svgFillFor(fillStyle: 'solid' | 'tinted' | 'outline', color: string, tintAlpha: string): string {
  if (fillStyle === 'outline') return 'transparent';
  if (fillStyle === 'tinted') return `${color}${tintAlpha}`;
  return 'hsl(var(--card))';
}

function svgDashFor(strokeStyle: 'solid' | 'dashed' | 'dotted'): string | undefined {
  if (strokeStyle === 'dashed') return '6 4';
  if (strokeStyle === 'dotted') return '2 3';
  return undefined;
}

function surfaceStyleFor(
  color: string,
  fillStyle: 'solid' | 'tinted' | 'outline',
  strokeStyle: 'solid' | 'dashed' | 'dotted',
  strokeWidth: number,
  opacity: number,
): CSSProperties {
  const style: CSSProperties = {
    borderStyle: strokeStyle,
    borderWidth: `${Math.max(1, strokeWidth)}px`,
    opacity: Math.max(0.1, Math.min(1, opacity / 100)),
  };
  if (fillStyle === 'tinted') {
    style.backgroundColor = `${color}16`;
    style.borderColor = `${color}88`;
  } else if (fillStyle === 'outline') {
    style.backgroundColor = 'transparent';
    style.borderColor = color;
  } else {
    style.borderColor = `${color}66`;
  }
  return style;
}

/** Containers need room for their header; everything else can shrink to 100px. */
const MIN_RESIZE_WIDTH: Partial<Record<string, number>> = { frame: 200, lane: 300 };

function RoleNodeCardComponent({ id, data, selected }: NodeProps<RoleFlowNode>): React.JSX.Element {
  const { role, dimmed, readOnly, isConnectSource, failureState } = data;
  const showCardIO = useUiStore((state) => state.showCardIO);
  const showCardValue = useUiStore((state) => state.showCardValue);
  const showComments = useUiStore((state) => state.showComments);
  const myReactions = useUiStore((state) => state.myReactions[id]);
  // While a vote runs its counts stay hidden; the canvas shows only your own votes.
  const hiddenVoteEmoji = useHiddenVoteEmoji();
  // Frames and lanes show the summed monthly cost of the nodes inside them.
  const containerCost = useGraphStore((state) =>
    role.shape === 'frame' || role.shape === 'lane' ? containerCostTotal(role, state.nodes) : null,
  );
  const openCommentCount = useGraphStore(
    (state) =>
      state.comments.filter(
        (comment) => comment.targetType === 'node' && comment.targetId === id && !comment.resolved,
      ).length,
  );
  const isMaster = useGraphStore((state) => masterIdsOf(state.nodes).has(id));
  const isInstance = Boolean(role.masterId);
  const [inOpen, setInOpen] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  // Size while the resize handles are being dragged, so the content follows the pointer live.
  const [liveSize, setLiveSize] = useState<{ width: number; height: number } | null>(null);

  const shape = role.shape ?? 'card';
  const fillStyle = role.fillStyle ?? 'solid';
  const strokeStyle = role.strokeStyle ?? 'solid';
  const strokeWidth = role.strokeWidth ?? 1;
  const opacity = role.opacity ?? 100;
  const fontCls = cn(
    fontClassFor(role.fontFamily),
    fontSizeClassFor(role.fontSize),
    textAlignClassFor(role.textAlign),
  );
  const locked = Boolean(role.locked);

  const color = resolveNodeColor(role.category, role.color);
  const descriptionPreview = role.oneLiner.trim() || role.description.replace(/[#*_>`-]/g, '').trim();
  const hasValue = showCardValue && role.outcome.trim().length > 0;
  const metrics = role.metrics ?? [];
  const defaultSize = NODE_SHAPE_META[shape];
  const width = liveSize?.width ?? role.width ?? defaultSize.defaultWidth;
  const height =
    liveSize?.height ?? role.height ?? (shape === 'card' ? undefined : defaultSize.defaultHeight);

  const handleResize = (_event: unknown, params: { width: number; height: number }): void => {
    setLiveSize({ width: Math.round(params.width), height: Math.round(params.height) });
  };

  const handleResizeEnd = (
    _event: unknown,
    params: { x: number; y: number; width: number; height: number },
  ): void => {
    setLiveSize(null);
    if (readOnly || locked) return;
    // Saves size and position; a swimlane stretches its whole stack, and lanes refit their nodes.
    resizeNodeBox(id, params);
  };

  const resizer = (
    <NodeResizer
      isVisible={Boolean(selected && !readOnly && !locked)}
      minWidth={MIN_RESIZE_WIDTH[shape] ?? 100}
      minHeight={shape === 'text' ? 36 : 56}
      lineClassName="!border-primary"
      // Lanes and frames get bigger corner handles: they are dragged to stretch whole groups.
      handleClassName={cn(
        '!rounded-sm !border-primary !bg-background',
        shape === 'lane' || shape === 'frame' ? '!size-3.5 !border-2' : '!size-2.5',
      )}
      onResize={handleResize}
      onResizeEnd={handleResizeEnd}
    />
  );

  const handles = HANDLE_POSITIONS.map((handle) => (
    <Handle
      key={handle.id}
      id={handle.id}
      type="source"
      position={handle.position}
      className="flowforge-handle"
      isConnectable={!readOnly && !locked}
      title="Drag to another node to link, or drop on empty space to create & link"
    />
  ));

  const showQuickAdd = Boolean(selected) && !readOnly && !locked && !NO_QUICK_ADD.has(shape);

  const badges = (
    <>
      {failureState && (
        <span
          className={cn(
            'absolute -bottom-2.5 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white shadow',
            failureState === 'down' && 'bg-red-600',
            failureState === 'unreachable' && 'bg-orange-500',
            failureState === 'slower' && 'bg-amber-500',
          )}
        >
          {failureState === 'down' && 'Down (what-if)'}
          {failureState === 'unreachable' && 'Unreachable'}
          {failureState === 'slower' && 'Slower route'}
        </span>
      )}
      {showQuickAdd &&
        QUICK_ADD_BUTTONS.map((button) => (
          <button
            key={button.side}
            type="button"
            title={`Add a connected node ${button.label}`}
            aria-label={`Add connected node ${button.side}`}
            onClick={(event) => {
              event.stopPropagation();
              quickAddConnectedNode(id, button.side);
            }}
            className={cn(
              'flowforge-quick-add nodrag nopan absolute z-20 inline-flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm hover:border-primary hover:text-primary',
              button.className,
            )}
          >
            <Plus className="size-3.5" aria-hidden />
          </button>
        ))}
      {role.linkedBoardId && (
        <button
          type="button"
          title="Open linked sheet"
          aria-label="Open linked sheet"
          onClick={(event) => {
            event.stopPropagation();
            void openLinkedBoard(role.linkedBoardId ?? '');
          }}
          className="flowforge-editor-only nodrag nopan absolute -bottom-2 -right-2 z-10 inline-flex size-5 items-center justify-center rounded-full border bg-background text-primary shadow-sm hover:bg-primary hover:text-primary-foreground"
        >
          <ArrowUpRight className="size-3" aria-hidden />
        </button>
      )}
      {locked && (
        <span
          className="flowforge-lock-badge absolute -left-2 -top-2 z-10 inline-flex size-5 items-center justify-center rounded-full border border-amber-500/60 bg-background text-amber-700 shadow-sm dark:text-amber-400"
          title="Locked"
          role="img"
          aria-label="Locked"
        >
          <Lock className="size-2.5" aria-hidden />
        </span>
      )}
      {(isMaster || isInstance) && (
        <span
          className="flowforge-editor-only absolute -bottom-2 -left-2 z-10 inline-flex items-center gap-0.5 rounded-full border bg-background px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-violet-700 shadow-sm dark:text-violet-300"
          title={
            isInstance
              ? 'Instance of a master component: editing the master updates it'
              : 'Master component: other nodes mirror it'
          }
        >
          {isInstance ? (
            <Copy className="size-2.5" aria-hidden />
          ) : (
            <Component className="size-2.5" aria-hidden />
          )}
          {isInstance ? 'Instance' : 'Master'}
        </span>
      )}
      {showComments && openCommentCount > 0 && (
        <span
          className="flowforge-comment-badge absolute -right-2 -top-2 z-10 inline-flex items-center gap-0.5 rounded-full border bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground shadow"
          title={`${openCommentCount} open reviewer comment${openCommentCount === 1 ? '' : 's'}`}
        >
          <MessageSquare className="size-2.5" aria-hidden />
          {openCommentCount}
        </span>
      )}
    </>
  );

  const commonRing = cn(
    locked && 'flowforge-node-locked',
    selected && 'shadow-lg ring-2 ring-primary',
    isConnectSource && 'shadow-lg ring-2 ring-emerald-500 ring-offset-2 ring-offset-background',
    dimmed && 'opacity-20',
    failureState === 'down' && 'outline outline-2 outline-offset-2 outline-red-500',
    failureState === 'unreachable' && 'outline-dashed outline-2 outline-offset-2 outline-orange-500',
    failureState === 'slower' && 'outline-dashed outline-2 outline-offset-2 outline-amber-400',
    fontCls,
  );

  const reactionEntries = Object.entries(role.reactions ?? {}).filter(
    ([emoji, count]) => count > 0 && emoji !== hiddenVoteEmoji,
  );
  const sysMeta = role.sysMeta;
  const hasSysMeta = Boolean(
    sysMeta &&
      (sysMeta.qps ||
        sysMeta.latencyMs != null ||
        sysMeta.storage ||
        sysMeta.replicas != null ||
        (sysMeta.costMonthly ?? 0) > 0),
  );

  const footerMeta = (reactionEntries.length > 0 || hasSysMeta) && (
    <div className="nodrag nopan pointer-events-auto absolute -bottom-3 left-2 right-2 z-10 flex flex-wrap items-center justify-between gap-1">
      {hasSysMeta && sysMeta && (
        <div className="flex flex-wrap items-center gap-1">
          {sysMeta.qps && (
            <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
              {sysMeta.qps}
            </span>
          )}
          {sysMeta.latencyMs != null && (
            <span className="rounded bg-amber-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
              {sysMeta.latencyMs}ms
            </span>
          )}
          {sysMeta.replicas != null && (
            <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
              ×{sysMeta.replicas}
            </span>
          )}
          {sysMeta.storage && (
            <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
              {sysMeta.storage}
            </span>
          )}
          {(sysMeta.costMonthly ?? 0) > 0 && (
            <span
              className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] font-bold text-white shadow"
              title="Estimated monthly cost"
            >
              {formatCost(sysMeta.costMonthly ?? 0)}
            </span>
          )}
        </div>
      )}
      {reactionEntries.length > 0 && (
        <div className="flex items-center gap-1">
          {reactionEntries.map(([emoji, count]) => {
            const mine = myReactions?.includes(emoji) ?? false;
            const who = `${emoji} by ${describeReactors(count, role.reactors?.[emoji])}`;
            let title = who;
            if (!readOnly) {
              title = `${who}\n${mine ? `Click to remove your ${emoji}` : `Click to add ${emoji}`}`;
            }
            return (
              <button
                key={emoji}
                type="button"
                title={title}
                aria-pressed={mine}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!readOnly) toggleMyReaction(id, emoji);
                }}
                className={cn(
                  'inline-flex items-center gap-0.5 rounded-full border bg-background px-1.5 py-0.5 text-[10px] font-semibold shadow-sm hover:scale-110',
                  mine && 'border-primary bg-primary/10 text-primary',
                )}
              >
                <span>{emoji}</span>
                <span>{count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  /* ---------- Image Node (Pasted / Dropped Screenshot or Diagram) ---------- */
  if (shape === 'image') {
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative overflow-hidden rounded-xl border bg-card shadow-sm transition-[box-shadow,opacity] duration-200',
          commonRing,
        )}
        style={{ width, height: height ?? defaultSize.defaultHeight, opacity: opacity / 100 }}
        aria-label={`Image: ${role.title}`}
      >
        {resizer}
        {badges}
        {role.imageUrl ? (
          <img
            src={role.imageUrl}
            alt={role.title}
            className="pointer-events-none size-full object-contain"
          />
        ) : (
          <div className="flowforge-editor-only flex size-full items-center justify-center p-4 text-xs text-muted-foreground">
            Paste (Ctrl+V) or drop an image
          </div>
        )}
        {footerMeta}
        {handles}
      </div>
    );
  }

  /* ---------- Code / SQL / JSON Snippet Node ---------- */
  if (shape === 'code') {
    const codeColors = codeBlockColors(role.color);
    const editable = !readOnly && !locked;
    const langValue = (role.codeLang || 'json').toLowerCase();
    const knownLang = CODE_LANGUAGES.some((language) => language.value === langValue);
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative flex flex-col overflow-hidden rounded-xl border shadow-md transition-[box-shadow,opacity] duration-200',
          commonRing,
        )}
        style={{
          width,
          minHeight: height ?? defaultSize.defaultHeight,
          backgroundColor: codeColors.background,
          color: codeColors.title,
          borderColor: codeColors.border,
          opacity: opacity / 100,
        }}
        aria-label={`Code (${codeLanguageLabel(role.codeLang)}): ${role.title}`}
      >
        {resizer}
        {badges}
        <div
          className="flex items-center justify-between gap-1.5 border-b px-3 py-1.5 text-xs"
          style={{ backgroundColor: codeColors.header, borderColor: codeColors.divider }}
        >
          <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          <div className="flex shrink-0 items-center gap-1">
            {editable ? (
              <select
                aria-label="Code language"
                title="Language"
                value={langValue}
                onChange={(event) =>
                  useGraphStore.getState().updateNode(id, { codeLang: event.target.value })
                }
                className="nodrag nopan cursor-pointer rounded px-1 py-0.5 font-mono text-[10px] font-semibold uppercase outline-none focus-visible:ring-1 focus-visible:ring-current"
                style={{ backgroundColor: codeColors.badgeBackground, color: codeColors.badgeText }}
              >
                {!knownLang && <option value={langValue}>{langValue}</option>}
                {CODE_LANGUAGES.map((language) => (
                  <option key={language.value} value={language.value}>
                    {language.label}
                  </option>
                ))}
              </select>
            ) : (
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase"
                style={{ backgroundColor: codeColors.badgeBackground, color: codeColors.badgeText }}
              >
                {codeLanguageLabel(role.codeLang)}
              </span>
            )}
            {editable && (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Box colour"
                    title="Box colour"
                    className="nodrag nopan flowforge-editor-only flex size-5 items-center justify-center rounded outline-none focus-visible:ring-1 focus-visible:ring-current"
                    style={{ backgroundColor: codeColors.badgeBackground, color: codeColors.badgeText }}
                  >
                    <Palette className="size-3" aria-hidden />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-auto p-2">
                  <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="Box colour">
                    {CODE_BLOCK_COLORS.map((option) => (
                      <button
                        key={option.hex}
                        type="button"
                        title={option.label}
                        aria-label={`Box colour ${option.label}`}
                        aria-pressed={codeColors.background.toLowerCase() === option.hex}
                        onClick={() => useGraphStore.getState().updateNode(id, { color: option.hex })}
                        className={cn(
                          'size-6 rounded-md border border-black/15 transition-transform hover:scale-110 dark:border-white/20',
                          codeColors.background.toLowerCase() === option.hex &&
                            'ring-2 ring-primary ring-offset-1 ring-offset-background',
                        )}
                        style={{ backgroundColor: option.hex }}
                      />
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            )}
          </div>
        </div>
        {readOnly || locked ? (
          <pre
            className="flex-1 overflow-auto p-2.5 font-mono text-[11px] leading-relaxed"
            style={{ color: codeColors.code }}
          >
            {role.description || role.oneLiner || '// code snippet'}
          </pre>
        ) : (
          <textarea
            aria-label="Code snippet"
            className="nodrag nopan flex-1 resize-none bg-transparent p-2.5 font-mono text-[11px] leading-relaxed outline-none placeholder:opacity-60"
            style={{ color: codeColors.code }}
            placeholder={'{\n  "event": "order.created"\n}'}
            value={role.description || role.oneLiner}
            onChange={(e) =>
              useGraphStore.getState().updateNode(id, { description: e.target.value }, `code-${id}`)
            }
          />
        )}
        {footerMeta}
        {handles}
      </div>
    );
  }

  /* ---------- ER Database Table Node ---------- */
  if (shape === 'table') {
    const cols =
      role.tableColumns && role.tableColumns.length > 0
        ? role.tableColumns
        : [
            { name: 'id', type: 'uuid', pk: true, fk: false },
            { name: 'created_at', type: 'timestamptz', pk: false, fk: false },
          ];
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-[box-shadow,opacity] duration-200',
          commonRing,
        )}
        style={{
          width,
          minHeight: height ?? defaultSize.defaultHeight,
          borderColor: `${color}88`,
          opacity: opacity / 100,
        }}
        aria-label={`Table: ${role.title}`}
      >
        {resizer}
        {badges}
        <div
          className="flex items-center justify-between px-3 py-2 text-xs font-bold text-white"
          style={{ backgroundColor: color }}
        >
          <span className="truncate font-mono">{role.title}</span>
          <span className="rounded bg-black/20 px-1.5 py-0.5 text-[9px] uppercase">TABLE</span>
        </div>
        <div className="divide-y font-mono text-[11px]">
          {cols.map((col, idx) => (
            <div key={`${col.name}-${idx}`} className="flex items-center justify-between gap-2 px-3 py-1.5">
              <span className="flex items-center gap-1.5 truncate font-medium">
                {col.pk && (
                  <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                    PK
                  </span>
                )}
                {col.fk && (
                  <span className="rounded bg-sky-500/20 px-1 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                    FK
                  </span>
                )}
                {col.name}
              </span>
              <span className="shrink-0 text-[10px] text-muted-foreground">{col.type}</span>
            </div>
          ))}
        </div>
        {!readOnly && !locked && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const nextCols = [...cols, { name: `col_${cols.length + 1}`, type: 'varchar', pk: false, fk: false }];
              useGraphStore.getState().updateNode(id, { tableColumns: nextCols });
            }}
            className="flowforge-editor-only nodrag nopan w-full border-t py-1 text-center text-[10px] font-semibold text-primary hover:bg-muted/60"
          >
            + Add column
          </button>
        )}
        {footerMeta}
        {handles}
      </div>
    );
  }

  /* ---------- Frame / Cloud Boundary Container ---------- */
  if (shape === 'lane') {
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative flex overflow-hidden rounded-md transition-[box-shadow,opacity] duration-200',
          commonRing,
        )}
        style={{
          width,
          height: height ?? defaultSize.defaultHeight,
          backgroundColor: `${color}0d`,
          border: `${Math.max(1, strokeWidth)}px solid ${color}55`,
          opacity: opacity / 100,
        }}
        aria-label={`Swimlane: ${role.title}`}
      >
        {resizer}
        {badges}
        <div
          className="flex w-12 shrink-0 flex-col items-center gap-1.5 border-r py-2"
          style={{ backgroundColor: `${color}1f`, borderColor: `${color}55`, color }}
        >
          <RoleAvatar icon={role.icon} color={color} className="size-4" />
          <div className="min-h-0 flex-1 overflow-hidden text-xs font-semibold [writing-mode:vertical-rl] [transform:rotate(180deg)]">
            <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          </div>
        </div>
        <div className="pointer-events-none min-w-0 flex-1 px-3 pt-1.5">
          {descriptionPreview && (
            <p className="truncate text-[11px] text-muted-foreground">{descriptionPreview}</p>
          )}
        </div>
        {containerCost !== null && containerCost > 0 && (
          <span
            className="absolute right-2 top-1.5 rounded-full border bg-background/90 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground"
            title="Total estimated monthly cost of the nodes in this lane"
          >
            {formatCost(containerCost)}
          </span>
        )}
      </div>
    );
  }

  if (shape === 'frame') {
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative rounded-2xl transition-[box-shadow,opacity] duration-200',
          commonRing,
        )}
        style={{
          width,
          height: height ?? defaultSize.defaultHeight,
          ...surfaceStyleFor(color, fillStyle === 'solid' ? 'tinted' : fillStyle, strokeStyle, Math.max(2, strokeWidth), opacity),
        }}
        aria-label={`Frame: ${role.title}`}
      >
        {resizer}
        {badges}
        <div
          className="inline-flex items-center gap-1.5 rounded-br-xl rounded-tl-xl px-3 py-1.5 text-xs font-semibold shadow-sm"
          style={{ backgroundColor: `${color}26`, color }}
        >
          <RoleAvatar icon={role.icon} color={color} className="size-3.5" />
          <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          {containerCost !== null && containerCost > 0 && (
            <span
              className="ml-1 rounded-full bg-background/80 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground"
              title="Total estimated monthly cost of the nodes inside this frame"
            >
              {formatCost(containerCost)}
            </span>
          )}
        </div>
        {descriptionPreview && (
          <p className="px-3 pt-1 text-[11px] text-muted-foreground">{descriptionPreview}</p>
        )}
        {handles}
      </div>
    );
  }

  /* ---------- Miro-style Sticky Note ---------- */
  if (shape === 'sticky') {
    const stickyFontCls = role.fontFamily ? fontCls : cn('font-hand', fontSizeClassFor(role.fontSize), textAlignClassFor(role.textAlign));
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative flex flex-col rounded-lg border p-3.5 shadow-[0_6px_18px_-6px_rgba(0,0,0,0.22)] transition-[box-shadow,opacity,transform] duration-200 hover:shadow-[0_10px_24px_-6px_rgba(0,0,0,0.28)]',
          (reactionEntries.length > 0 || hasSysMeta) && 'pb-5',
          selected && 'shadow-lg ring-2 ring-primary',
          isConnectSource && 'shadow-lg ring-2 ring-emerald-500 ring-offset-2 ring-offset-background',
          dimmed && 'opacity-20',
          stickyFontCls,
        )}
        style={{
          width,
          minHeight: height ?? defaultSize.defaultHeight,
          backgroundColor: `${color}28`,
          borderColor: `${color}77`,
          borderStyle: strokeStyle,
          borderWidth: `${strokeWidth}px`,
          opacity: opacity / 100,
        }}
        aria-label={`Sticky note: ${role.title}`}
      >
        {/* Subtle top tape / color accent bar */}
        <div
          className="absolute inset-x-0 top-0 h-1.5 rounded-t-lg"
          style={{ backgroundColor: color }}
        />
        {resizer}
        {badges}
        <div
          className="mb-1.5 mt-1 flex items-center justify-between gap-1 border-b pb-1"
          style={{ borderColor: `${color}44` }}
        >
          <div className="min-w-0 flex-1">
            <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          </div>
          {!readOnly && !locked && (
            <div className="flowforge-editor-only nodrag nopan flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
              {STICKY_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Sticky color ${hex}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    useGraphStore.getState().updateNode(id, { color: hex });
                  }}
                  className="size-3 rounded-full border border-black/15 transition-transform hover:scale-125"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          )}
        </div>
        {readOnly || locked ? (
          <p className="flex-1 whitespace-pre-wrap break-words leading-relaxed text-foreground/90">
            {role.oneLiner || role.description || 'Double-click to edit note…'}
          </p>
        ) : (
          <AutoGrowTextarea
            ariaLabel="Sticky note body"
            className={cn(
              'flex-1 leading-relaxed text-foreground/90 placeholder:italic placeholder:text-muted-foreground',
              textAlignClassFor(role.textAlign),
            )}
            placeholder="Write a brainstorm idea, decision, or assumption…"
            value={role.oneLiner}
            onChange={(val) =>
              useGraphStore.getState().updateNode(id, { oneLiner: val }, `sticky-${id}`)
            }
          />
        )}
        <div className="nodrag nopan mt-1.5 flex items-center justify-between gap-1 border-t pt-1 text-[10px] text-muted-foreground" style={{ borderColor: `${color}33` }}>
          <span className="truncate italic">{role.createdBy ? `— ${role.createdBy}` : 'Sticky Note'}</span>
          {!readOnly && !locked && (
            <div className="flowforge-editor-only flex items-center gap-1">
              <button
                type="button"
                title="Add bullet point"
                onClick={(e) => {
                  e.stopPropagation();
                  const prefix = role.oneLiner.trim() ? `${role.oneLiner}\n• ` : '• ';
                  useGraphStore.getState().updateNode(id, { oneLiner: prefix }, `sticky-${id}`);
                }}
                className="rounded px-1 py-0.5 font-sans font-semibold hover:bg-black/10 dark:hover:bg-white/10"
              >
                + Bullet
              </button>
              <button
                type="button"
                title="Add checklist item"
                onClick={(e) => {
                  e.stopPropagation();
                  const prefix = role.oneLiner.trim() ? `${role.oneLiner}\n☐ ` : '☐ ';
                  useGraphStore.getState().updateNode(id, { oneLiner: prefix }, `sticky-${id}`);
                }}
                className="rounded px-1 py-0.5 font-sans font-semibold hover:bg-black/10 dark:hover:bg-white/10"
              >
                + Todo
              </button>
              <button
                type="button"
                title={myReactions?.includes('👍') ? 'Remove your upvote' : 'Upvote sticky note'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMyReaction(id, '👍');
                }}
                className="rounded px-1 py-0.5 hover:bg-black/10 dark:hover:bg-white/10"
              >
                👍
              </button>
            </div>
          )}
        </div>
        {footerMeta}
        {handles}
      </div>
    );
  }

  /* ---------- Floating Text Label ---------- */
  if (shape === 'text') {
    return (
      <div
        className={cn(
          'group relative flex items-center rounded-md px-2 py-1 transition-[box-shadow,opacity] duration-200',
          selected && 'bg-primary/5 ring-1 ring-primary',
          isConnectSource && 'ring-2 ring-emerald-500',
          dimmed && 'opacity-20',
          fontCls,
        )}
        style={{ width, minHeight: height ?? 44, opacity: opacity / 100 }}
        aria-label={`Text: ${role.title}`}
      >
        {resizer}
        {badges}
        <div className="w-full">
          <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          {descriptionPreview && (
            <p className="text-xs text-muted-foreground">{descriptionPreview}</p>
          )}
        </div>
        {handles}
      </div>
    );
  }

  /* ---------- Database Cylinder ---------- */
  if (shape === 'cylinder') {
    const h = height ?? defaultSize.defaultHeight;
    return (
      <div
        className={cn(
          'group relative flex flex-col items-center justify-center transition-[box-shadow,opacity] duration-200',
          selected && 'drop-shadow-[0_0_6px_hsl(var(--primary))]',
          dimmed && 'opacity-20',
          fontCls,
        )}
        style={{ width, height: h, opacity: opacity / 100 }}
        aria-label={`Database: ${role.title}`}
      >
        {resizer}
        {badges}
        <svg
          className="pointer-events-none absolute inset-0 size-full"
          viewBox={`0 0 ${width} ${h}`}
          preserveAspectRatio="none"
        >
          <path
            d={`M 2 16 L 2 ${h - 16} A ${width / 2 - 2} 14 0 0 0 ${width - 2} ${h - 16} L ${width - 2} 16`}
            fill={svgFillFor(fillStyle, color, '1a')}
            stroke={color}
            strokeWidth={Math.max(1.5, strokeWidth)}
            strokeDasharray={svgDashFor(strokeStyle)}
          />
          <ellipse
            cx={width / 2}
            cy={16}
            rx={width / 2 - 2}
            ry={14}
            fill={fillStyle === 'outline' ? 'transparent' : `${color}28`}
            stroke={color}
            strokeWidth={Math.max(1.5, strokeWidth)}
          />
        </svg>
        <div className="relative z-10 mt-5 flex flex-col items-center px-3 text-center">
          <div className="flex items-center gap-1.5">
            <RoleAvatar icon={role.icon} color={color} className="size-4 shrink-0" />
            <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          </div>
          {descriptionPreview && (
            <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">
              {descriptionPreview}
            </p>
          )}
        </div>
        {handles}
      </div>
    );
  }

  /* ---------- Decision Diamond ---------- */
  if (shape === 'diamond') {
    const h = height ?? defaultSize.defaultHeight;
    return (
      <div
        className={cn(
          'group relative flex items-center justify-center transition-[box-shadow,opacity] duration-200',
          selected && 'drop-shadow-[0_0_6px_hsl(var(--primary))]',
          dimmed && 'opacity-20',
          fontCls,
        )}
        style={{ width, height: h, opacity: opacity / 100 }}
        aria-label={`Decision: ${role.title}`}
      >
        {resizer}
        {badges}
        <svg
          className="pointer-events-none absolute inset-0 size-full"
          viewBox={`0 0 ${width} ${h}`}
          preserveAspectRatio="none"
        >
          <polygon
            points={`${width / 2},3 ${width - 3},${h / 2} ${width / 2},${h - 3} 3,${h / 2}`}
            fill={svgFillFor(fillStyle, color, '1e')}
            stroke={color}
            strokeWidth={Math.max(1.5, strokeWidth)}
            strokeDasharray={svgDashFor(strokeStyle)}
          />
        </svg>
        <div className="relative z-10 max-w-[72%] text-center">
          <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
          {descriptionPreview && (
            <p className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">
              {descriptionPreview}
            </p>
          )}
        </div>
        {handles}
      </div>
    );
  }

  /* ---------- Hexagon (Microservice / Gateway) ---------- */
  if (shape === 'hexagon') {
    const h = height ?? defaultSize.defaultHeight;
    const inset = Math.min(26, width * 0.14);
    return (
      <div
        className={cn(
          'group relative flex items-center justify-center transition-[box-shadow,opacity] duration-200',
          selected && 'drop-shadow-[0_0_6px_hsl(var(--primary))]',
          dimmed && 'opacity-20',
          fontCls,
        )}
        style={{ width, height: h, opacity: opacity / 100 }}
        aria-label={`Service: ${role.title}`}
      >
        {resizer}
        {badges}
        <svg
          className="pointer-events-none absolute inset-0 size-full"
          viewBox={`0 0 ${width} ${h}`}
          preserveAspectRatio="none"
        >
          <polygon
            points={`${inset},3 ${width - inset},3 ${width - 3},${h / 2} ${width - inset},${h - 3} ${inset},${h - 3} 3,${h / 2}`}
            fill={svgFillFor(fillStyle, color, '1a')}
            stroke={color}
            strokeWidth={Math.max(1.5, strokeWidth)}
            strokeDasharray={svgDashFor(strokeStyle)}
          />
        </svg>
        <div className="relative z-10 flex max-w-[80%] items-center gap-2 px-2">
          <span
            className="flex size-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: `${color}22`, color }}
          >
            <RoleAvatar icon={role.icon} color={color} className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
            {descriptionPreview && (
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-tight text-muted-foreground">
                {descriptionPreview}
              </p>
            )}
          </div>
        </div>
        {handles}
      </div>
    );
  }

  /* ---------- Rectangle / Pill / Circle ---------- */
  if (shape === 'rectangle' || shape === 'pill' || shape === 'circle') {
    return (
      <div
        className={cn(
          'flowforge-shape-surface group relative flex items-center justify-center bg-card text-card-foreground shadow-sm transition-[box-shadow,opacity] duration-200 hover:shadow-md',
          shape === 'rectangle' && 'rounded-xl px-3.5 py-2.5',
          shape === 'pill' && 'rounded-full px-5 py-2',
          shape === 'circle' && 'rounded-full p-3 text-center',
          commonRing,
        )}
        style={{
          width,
          minHeight: height ?? defaultSize.defaultHeight,
          ...surfaceStyleFor(color, fillStyle, strokeStyle, Math.max(1.5, strokeWidth), opacity),
        }}
        aria-label={`${NODE_SHAPE_META[shape].label}: ${role.title}`}
      >
        {resizer}
        {badges}
        <div
          className={cn(
            'flex w-full items-center gap-2.5',
            shape === 'circle' && 'flex-col justify-center gap-1 text-center',
          )}
        >
          <div
            className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg"
            style={{ backgroundColor: `${color}22`, color }}
          >
            <RoleAvatar icon={role.icon} color={color} className="size-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
            {descriptionPreview && (
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                {descriptionPreview}
              </p>
            )}
          </div>
        </div>
        {footerMeta}
        {handles}
      </div>
    );
  }

  /* ---------- Default Rich I/O Card ('card') ---------- */
  return (
    <div
      className={cn(
        'flowforge-shape-surface group relative rounded-xl border bg-card text-card-foreground shadow-sm transition-[box-shadow,opacity,transform] duration-200',
        'hover:shadow-md',
        commonRing,
      )}
      style={{
        width,
        minHeight: height,
        ...surfaceStyleFor(color, fillStyle, strokeStyle, strokeWidth, opacity),
      }}
      aria-label={`Node: ${role.title}`}
    >
      {resizer}
      <div className="h-1.5 rounded-t-xl" style={{ backgroundColor: color }} />
      {badges}
      <div className="space-y-2.5 p-3">
        <div className="flex gap-2.5">
          <div
            className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg"
            style={{ backgroundColor: `${color}22`, color }}
          >
            <RoleAvatar icon={role.icon} color={color} className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-1.5">
              <InlineTitle nodeId={id} title={role.title} readOnly={readOnly || locked} />
              <span
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{ backgroundColor: `${color}1a`, color }}
              >
                {CATEGORY_META[role.category]?.label ?? role.category}
              </span>
            </div>
            {descriptionPreview ? (
              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-foreground/80">
                {descriptionPreview}
              </p>
            ) : (
              <p
                className={cn(
                  'flowforge-editor-only mt-0.5 text-xs italic text-muted-foreground',
                  !selected && 'invisible',
                )}
              >
                No description yet
              </p>
            )}
          </div>
        </div>

        {hasValue && (
          <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-950 dark:text-amber-200">
            <Sparkles
              className="mt-0.5 size-3 shrink-0 text-amber-600 dark:text-amber-400"
              aria-hidden
            />
            <span className="line-clamp-2 font-medium">{role.outcome}</span>
          </div>
        )}

        {showCardIO && (
          <div className="space-y-1.5 border-t pt-2">
            <div className="grid grid-cols-2 gap-1.5">
              <IODropdown
                kind="in"
                items={role.inputs}
                open={inOpen}
                onToggle={() => setInOpen((prev) => !prev)}
              />
              <IODropdown
                kind="out"
                items={role.outputs}
                open={outOpen}
                onToggle={() => setOutOpen((prev) => !prev)}
              />
            </div>
            {metrics.length > 0 && (
              <div className="nodrag nopan">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setMetricsOpen((prev) => !prev);
                  }}
                  aria-expanded={metricsOpen}
                  className="flex w-full items-center justify-between gap-1 rounded-md bg-violet-500/12 px-2 py-1 text-[11px] font-semibold text-violet-800 transition-colors hover:bg-violet-500/20 dark:bg-violet-400/15 dark:text-violet-200"
                >
                  <span className="inline-flex items-center gap-1">
                    <BarChart3 className="size-3" aria-hidden />
                    KPIs / Metrics ({metrics.length})
                  </span>
                  {metricsOpen ? (
                    <ChevronDown className="size-3.5" />
                  ) : (
                    <ChevronRight className="size-3.5" />
                  )}
                </button>
                {metricsOpen && (
                  <ul className="mt-1 space-y-0.5 rounded-md border bg-muted/40 p-1.5 text-[11px] text-foreground">
                    {metrics.map((metric) => (
                      <li key={metric} className="truncate font-medium" title={metric}>
                        • {metric}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {footerMeta}
      {handles}
    </div>
  );
}

export const RoleNodeCard = memo(RoleNodeCardComponent);
