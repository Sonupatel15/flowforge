import {
  CATEGORY_META,
  EDGE_TYPE_META,
  EDGE_TYPES,
  type EdgeType,
  FILL_STYLES,
  type FillStyle,
  FONT_FAMILIES,
  FONT_SIZES,
  type FontFamily,
  type FontSize,
  NODE_CATEGORIES,
  NODE_SHAPE_META,
  NODE_SHAPES,
  type NodeCategory,
  type NodeShape,
  resolveNodeColor,
  type RoleNode,
  STROKE_STYLES,
  type StrokeStyle,
  TEXT_ALIGNS,
  type TextAlign,
} from '@flowforge/shared';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  BringToFront,
  Camera,
  Copy,
  Crosshair,
  Link2,
  Lock,
  Plus,
  Radar,
  SendToBack,
  ServerCrash,
  Trash2,
  Unlock,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { ModelElementField } from '@/components/model/ModelElementField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip } from '@/components/ui/tooltip';
import {
  deleteSelection,
  duplicateSelection,
  fitSwimlanes,
  openLinkedBoard,
  revealEdge,
} from '@/lib/actions';
import { api } from '@/lib/api';
import { CUSTOM_TYPE_OPTION_PREFIX, nodePatchForType } from '@/lib/customTypes';
import { edgePayloadText } from '@/lib/flowAnalysis';
import { resizeLogoToDataUrl } from '@/lib/imageUtils';
import { laneForNode } from '@/lib/swimlanes';
import { cn, defaultZIndexForShape, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { ColorPicker, IconPicker, RoleAvatar } from './AppearancePicker';
import { ChipListEditor } from './ChipListEditor';
import { CommentSection } from './CommentSection';
import { ConnectionList } from './ConnectionList';
import { Field } from './Field';
import { appendListItem } from './listItems';
import { MarkdownEditor } from './MarkdownEditor';
import { RequiredTextInput } from './RequiredTextInput';

interface NodeDetailsProps {
  role: RoleNode;
  readOnly: boolean;
}

/** Picks the sheet this node drills down into (double-arrow icon on the card opens it). */
function LinkedSheetField({
  role,
  readOnly,
  onChange,
}: {
  role: RoleNode;
  readOnly: boolean;
  onChange: (linkedBoardId: string | null) => void;
}): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const [sheets, setSheets] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let cancelled = false;
    api
      .listBoards()
      .then((boards) => {
        if (!cancelled) setSheets(boards.map((board) => ({ id: board.id, name: board.name })));
      })
      .catch((error: unknown) => {
        console.warn('Could not list sheets for the drill-down link', error);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const value = role.linkedBoardId ?? '';
  const known = value === '' || sheets.some((sheet) => sheet.id === value) || value.startsWith('name:');
  return (
    <Field id="node-linked-sheet" label="Drill-down sheet" hint="Open another sheet from this node (e.g. a detailed view).">
      <div className="flex items-center gap-1.5">
        <NativeSelect
          id="node-linked-sheet"
          value={value}
          disabled={readOnly}
          onChange={(event) => onChange(event.target.value || null)}
          className="flex-1"
        >
          <option value="">No linked sheet</option>
          {sheets
            .filter((sheet) => sheet.id !== boardId)
            .map((sheet) => (
              <option key={sheet.id} value={sheet.id}>
                {sheet.name}
              </option>
            ))}
          {value.startsWith('name:') && <option value={value}>{value.slice(5)}</option>}
          {!known && <option value={value}>Missing sheet</option>}
        </NativeSelect>
        {value && (
          <Button type="button" variant="outline" size="sm" onClick={() => void openLinkedBoard(value)}>
            Open
          </Button>
        )}
      </div>
    </Field>
  );
}

const FONT_LABELS: Record<FontFamily, string> = {
  sans: 'Clean Sans',
  hand: 'Handwritten (Excalidraw)',
  script: 'Cursive Sketch',
  serif: 'Editorial Serif',
  mono: 'Code Monospace',
};

const ALIGN_ICONS: Record<TextAlign, typeof AlignLeft> = {
  left: AlignLeft,
  center: AlignCenter,
  right: AlignRight,
};

const FILL_LABELS: Record<FillStyle, string> = {
  solid: 'Solid Card',
  tinted: 'Tinted Fill',
  outline: 'Outline Only',
};

type SysMeta = NonNullable<RoleNode['sysMeta']>;

/** Parses a number input into a clamped value, or null when empty/invalid. */
function parseBoundedNumber(
  raw: string,
  min: number,
  max: number,
  integer: boolean,
): number | null {
  if (raw.trim() === '') {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  const value = integer ? Math.round(parsed) : parsed;
  return Math.min(max, Math.max(min, value));
}

/**
 * Adds a link's payload to the source's outputs and the target's inputs.
 * Both updates share one history key so they undo as a single step.
 */
function syncLinkPayload(source: string, target: string, payload: string, edgeId: string): void {
  const graph = useGraphStore.getState();
  const historyKey = `link-io:${edgeId}`;
  const sourceNode = graph.nodes.find((node) => node.id === source);
  const targetNode = graph.nodes.find((node) => node.id === target);
  const outputs = sourceNode ? appendListItem(sourceNode.outputs, payload) : null;
  if (outputs) {
    graph.updateNode(source, { outputs }, historyKey);
  }
  const inputs = targetNode ? appendListItem(targetNode.inputs, payload) : null;
  if (inputs) {
    graph.updateNode(target, { inputs }, historyKey);
  }
}

interface QuickLinkCreatorProps {
  role: RoleNode;
  nodes: RoleNode[];
  existingOutgoingTargets: Set<string>;
  existingIncomingSources: Set<string>;
}

function QuickLinkCreator({
  role,
  nodes,
  existingOutgoingTargets,
  existingIncomingSources,
}: QuickLinkCreatorProps): React.JSX.Element {
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing');
  const [otherNodeId, setOtherNodeId] = useState('');
  const [label, setLabel] = useState('');
  const [whatFlows, setWhatFlows] = useState('');
  const [enhancement, setEnhancement] = useState('');
  const [edgeType, setEdgeType] = useState<EdgeType>('planned-work');
  const [syncIO, setSyncIO] = useState(true);

  const candidates = useMemo(() => {
    const blocked = direction === 'outgoing' ? existingOutgoingTargets : existingIncomingSources;
    return nodes.filter((candidate) => candidate.id !== role.id && !blocked.has(candidate.id));
  }, [direction, existingIncomingSources, existingOutgoingTargets, nodes, role.id]);

  const effectiveOtherId = candidates.some((candidate) => candidate.id === otherNodeId)
    ? otherNodeId
    : (candidates[0]?.id ?? '');

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    if (!effectiveOtherId) {
      return;
    }
    const source = direction === 'outgoing' ? role.id : effectiveOtherId;
    const target = direction === 'outgoing' ? effectiveOtherId : role.id;
    const trimmedFlows = whatFlows.trim();
    const trimmedLabel = label.trim();

    const graph = useGraphStore.getState();
    const created = graph.addEdge({
      source,
      target,
      label: trimmedLabel || trimmedFlows.slice(0, 48),
      whatFlows: trimmedFlows,
      outcome: enhancement.trim(),
      type: edgeType,
      createdBy: useUiStore.getState().userName,
    });

    if (!created) {
      toast.info('These roles are already connected in this direction.');
      return;
    }

    if (syncIO && trimmedFlows) {
      syncLinkPayload(source, target, trimmedFlows, created.id);
    }

    // Keep the current role selected so the user can add multiple links in a row if needed.
    graph.selectNode(role.id);
    setLabel('');
    setWhatFlows('');
    setEnhancement('');
    toast.success('Role link added');
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-foreground">
          <Link2 className="size-3.5 text-primary" /> Add link
        </h4>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => useUiStore.getState().startConnectFrom(role.id)}
        >
          Pick on canvas
        </Button>
      </div>

      <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Link direction">
        <button
          type="button"
          role="radio"
          aria-checked={direction === 'outgoing'}
          onClick={() => setDirection('outgoing')}
          className={cn(
            'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
            direction === 'outgoing' && 'bg-background text-foreground shadow-sm',
          )}
        >
          Sends to →
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={direction === 'incoming'}
          onClick={() => setDirection('incoming')}
          className={cn(
            'flex-1 rounded px-2 py-1 text-xs font-medium text-muted-foreground transition-colors',
            direction === 'incoming' && 'bg-background text-foreground shadow-sm',
          )}
        >
          ← Receives from
        </button>
      </div>

      {candidates.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {nodes.length <= 1
            ? 'Add another role on the canvas first to create a link.'
            : 'Already linked to every other role in this direction.'}
        </p>
      ) : (
        <>
          <div className="space-y-1">
            <label htmlFor="quick-link-role" className="text-xs font-medium text-muted-foreground">
              {direction === 'outgoing' ? 'Target role' : 'Source role'}
            </label>
            <NativeSelect
              id="quick-link-role"
              value={effectiveOtherId}
              onChange={(event) => setOtherNodeId(event.target.value)}
            >
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.title}
                </option>
              ))}
            </NativeSelect>
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-link-flows" className="text-xs font-medium text-muted-foreground">
              What is sent (Input / Payload)
            </label>
            <Input
              id="quick-link-flows"
              value={whatFlows}
              maxLength={1000}
              placeholder="e.g. Customer feedback & technical insights"
              onChange={(event) => setWhatFlows(event.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="quick-link-label"
                className="text-xs font-medium text-muted-foreground"
              >
                Short label
              </label>
              <Input
                id="quick-link-label"
                value={label}
                maxLength={200}
                placeholder="e.g. Insights"
                onChange={(event) => setLabel(event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="quick-link-type"
                className="text-xs font-medium text-muted-foreground"
              >
                Type
              </label>
              <NativeSelect
                id="quick-link-type"
                value={edgeType}
                onChange={(event) => setEdgeType(event.target.value as EdgeType)}
              >
                {EDGE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {EDGE_TYPE_META[type].label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="quick-link-enhancement"
              className="text-xs font-medium text-muted-foreground"
            >
              How this connection enhances value
            </label>
            <Input
              id="quick-link-enhancement"
              value={enhancement}
              maxLength={1000}
              placeholder="e.g. Improves roadmap accuracy & speeds resolution"
              onChange={(event) => setEnhancement(event.target.value)}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={syncIO}
              onChange={(event) => setSyncIO(event.target.checked)}
              className="rounded border-input accent-primary"
            />
            Also add payload to source Outputs & target Inputs
          </label>

          <Button type="submit" size="sm" className="w-full gap-1.5">
            <Plus className="size-3.5" /> Add link
          </Button>
        </>
      )}
    </form>
  );
}

interface InlineRoleLinkRowProps {
  direction: 'incoming' | 'outgoing';
  role: RoleNode;
  candidates: RoleNode[];
}

function InlineRoleLinkRow({
  direction,
  role,
  candidates,
}: InlineRoleLinkRowProps): React.JSX.Element | null {
  const [otherId, setOtherId] = useState('');
  const [payload, setPayload] = useState('');

  if (candidates.length === 0) {
    return null;
  }

  const effectiveId = candidates.some((c) => c.id === otherId) ? otherId : candidates[0].id;
  const isIncoming = direction === 'incoming';

  function handleAdd(event: FormEvent): void {
    event.preventDefault();
    const trimmed = payload.trim();
    const source = isIncoming ? effectiveId : role.id;
    const target = isIncoming ? role.id : effectiveId;
    const graph = useGraphStore.getState();

    const created = graph.addEdge({
      source,
      target,
      label: trimmed ? trimmed.slice(0, 48) : '',
      whatFlows: trimmed,
      createdBy: useUiStore.getState().userName,
    });
    if (!created) {
      toast.info('These roles are already connected in this direction.');
      return;
    }
    if (trimmed) {
      syncLinkPayload(source, target, trimmed, created.id);
    }
    graph.selectNode(role.id);
    setPayload('');
    toast.success(isIncoming ? 'Linked input source role' : 'Linked output target role');
  }

  return (
    <form onSubmit={handleAdd} className="space-y-1.5 rounded-lg border border-dashed p-2.5">
      <p className="text-[11px] font-semibold text-muted-foreground">
        {isIncoming ? 'Get input from another role:' : 'Send output to another role:'}
      </p>
      <div className="flex gap-1.5">
        <NativeSelect
          aria-label={isIncoming ? 'Source role' : 'Target role'}
          value={effectiveId}
          onChange={(event) => setOtherId(event.target.value)}
          className="flex-1"
        >
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.title}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex gap-1.5">
        <Input
          value={payload}
          maxLength={1000}
          placeholder={isIncoming ? 'What input is received?' : 'What output is sent?'}
          onChange={(event) => setPayload(event.target.value)}
          className="h-8 text-xs"
        />
        <Button type="submit" size="sm" variant="secondary" className="h-8 shrink-0 px-2.5">
          <Plus className="size-3.5" /> Link
        </Button>
      </div>
    </form>
  );
}

export function NodeDetails({ role, readOnly: viewOnly }: NodeDetailsProps): React.JSX.Element {
  // A locked node keeps its content; only the lock itself can be changed.
  const readOnly = viewOnly || Boolean(role.locked);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const customNodeTypes = useGraphStore((state) => state.customNodeTypes);
  const focus = useUiStore((state) => state.focus);
  const color = resolveNodeColor(role.category, role.color);

  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const lane = useMemo(() => laneForNode(role, nodes), [role, nodes]);
  const incoming = edges.filter((edge) => edge.target === role.id);
  const outgoing = edges.filter((edge) => edge.source === role.id);
  const existingOutgoingTargets = useMemo(
    () => new Set(outgoing.map((edge) => edge.target)),
    [outgoing],
  );
  const existingIncomingSources = useMemo(
    () => new Set(incoming.map((edge) => edge.source)),
    [incoming],
  );
  const incomingCandidates = useMemo(
    () => nodes.filter((n) => n.id !== role.id && !existingIncomingSources.has(n.id)),
    [nodes, role.id, existingIncomingSources],
  );
  const outgoingCandidates = useMemo(
    () => nodes.filter((n) => n.id !== role.id && !existingOutgoingTargets.has(n.id)),
    [nodes, role.id, existingOutgoingTargets],
  );

  function update(patch: Partial<RoleNode>, field?: string): void {
    const historyKey = field ? `node:${role.id}:${field}` : undefined;
    useGraphStore.getState().updateNode(role.id, patch, historyKey);
  }

  function updateSysMeta(patch: Partial<SysMeta>): void {
    const current: SysMeta = {
      qps: role.sysMeta?.qps ?? '',
      latencyMs: role.sysMeta?.latencyMs ?? null,
      storage: role.sysMeta?.storage ?? '',
      replicas: role.sysMeta?.replicas ?? null,
      sla: role.sysMeta?.sla ?? '',
      costMonthly: role.sysMeta?.costMonthly ?? null,
    };
    update({ sysMeta: { ...current, ...patch } }, 'sysMeta');
  }

  function toggleFocus(mode: 'neighbors' | 'upstream'): void {
    const isActive = focus?.nodeId === role.id && focus.mode === mode;
    useUiStore.getState().setFocus(isActive ? null : { mode, nodeId: role.id });
  }

  const isFocusActive = focus?.nodeId === role.id && focus.mode === 'neighbors';
  const isFailed = useUiStore((state) => state.failedNodeIds.includes(role.id));
  const isUpstreamActive = focus?.nodeId === role.id && focus.mode === 'upstream';

  const avatarInputRef = useRef<HTMLInputElement>(null);

  async function handleQuickLogoUpload(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      update({ icon: dataUrl });
      toast.success('Custom logo uploaded');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Logo upload failed');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <div className="relative mt-0.5 shrink-0">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => avatarInputRef.current?.click()}
            title={readOnly ? role.title : 'Click to upload custom logo / image'}
            aria-label="Upload custom logo image"
            className={cn(
              'group/avatar relative flex size-11 items-center justify-center overflow-hidden rounded-xl transition-transform',
              !readOnly && 'cursor-pointer hover:scale-105 hover:ring-2 hover:ring-primary/50',
            )}
            style={{ backgroundColor: `${color}22`, color }}
          >
            <RoleAvatar icon={role.icon} color={color} className="size-5" />
            {!readOnly && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover/avatar:opacity-100">
                <Camera className="size-4 text-white" />
              </span>
            )}
          </button>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="hidden"
            onChange={(e) => void handleQuickLogoUpload(e)}
          />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1">
            <RequiredTextInput
              id="node-title"
              ariaLabel="Role title"
              value={role.title}
              readOnly={readOnly}
              className="h-9 border-transparent bg-transparent px-1 text-base font-semibold shadow-none hover:border-input focus-visible:border-input"
              onChange={(title) => update({ title }, 'title')}
            />
            {role.locked && !viewOnly && (
              <Tooltip content="Locked">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="shrink-0 text-amber-700 dark:text-amber-400"
                  onClick={() => update({ locked: false })}
                  aria-label="Unlock (this item is locked)"
                >
                  <Lock className="size-4" />
                </Button>
              </Tooltip>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 px-1">
            {!readOnly && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => useUiStore.getState().startConnectFrom(role.id)}
              >
                <Link2 /> Connect
              </Button>
            )}
            <Button
              variant={isFocusActive ? 'default' : 'outline'}
              size="sm"
              onClick={() => toggleFocus('neighbors')}
              aria-pressed={isFocusActive}
            >
              <Crosshair /> Focus
            </Button>
            <Button
              variant={isUpstreamActive ? 'default' : 'outline'}
              size="sm"
              onClick={() => toggleFocus('upstream')}
              aria-pressed={isUpstreamActive}
            >
              <Radar /> Upstream
            </Button>
            <Tooltip content="What-if: mark this component as down and see what breaks">
              <Button
                variant={isFailed ? 'destructive' : 'outline'}
                size="sm"
                onClick={() => useUiStore.getState().toggleFailedNode(role.id)}
                aria-pressed={isFailed}
              >
                <ServerCrash /> {isFailed ? 'Down' : 'Fail'}
              </Button>
            </Tooltip>
            {!readOnly && (
              <>
                <Tooltip content="Duplicate (Ctrl+D)">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={duplicateSelection}
                    aria-label="Duplicate role"
                  >
                    <Copy />
                  </Button>
                </Tooltip>
                <Tooltip content="Delete (Del)">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={deleteSelection}
                    aria-label="Delete role"
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 />
                  </Button>
                </Tooltip>
              </>
            )}
          </div>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="io">Inputs / Outputs</TabsTrigger>
          <TabsTrigger value="outcome">Outcome</TabsTrigger>
          <TabsTrigger value="connections">
            Links{' '}
            <span className="ml-1 text-muted-foreground">{incoming.length + outgoing.length}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {lane ? (
            <div className="rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
              Swimlane / actor: <span className="font-medium text-foreground">{lane.title}</span>
            </div>
          ) : null}
          {role.shape === 'lane' && !readOnly ? (
            <Button
              variant="outline"
              size="sm"
              className="w-full text-xs"
              onClick={() => fitSwimlanes({ shrink: true })}
            >
              Fit lanes to their contents
            </Button>
          ) : null}
          <Field id="node-one-liner" label="One-liner" hint="A simple, one-sentence definition.">
            <Input
              id="node-one-liner"
              value={role.oneLiner}
              readOnly={readOnly}
              maxLength={200}
              placeholder="e.g. Decide what to build and why."
              onChange={(event) => update({ oneLiner: event.target.value }, 'oneLiner')}
            />
          </Field>
          <Field
            id="node-value-overview"
            label="Value this role brings"
            hint="What value or insight this role contributes (shown on the role card)."
          >
            <Textarea
              id="node-value-overview"
              value={role.outcome}
              readOnly={readOnly}
              maxLength={1000}
              rows={2}
              placeholder="e.g. Turns customer feedback into actionable product insights."
              onChange={(event) => update({ outcome: event.target.value }, 'outcome')}
            />
          </Field>
          <MarkdownEditor
            id="node-description"
            label="Description"
            value={role.description}
            readOnly={readOnly}
            placeholder="Explain what this role does day to day…"
            onChange={(description) => update({ description }, 'description')}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field id="node-category" label="Category">
              <NativeSelect
                id="node-category"
                value={
                  role.customType && customNodeTypes.some((type) => type.id === role.customType)
                    ? `${CUSTOM_TYPE_OPTION_PREFIX}${role.customType}`
                    : role.category
                }
                disabled={readOnly}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === '__manage') {
                    useUiStore.getState().setCustomTypesOpen(true);
                    return;
                  }
                  if (value.startsWith(CUSTOM_TYPE_OPTION_PREFIX)) {
                    const type = customNodeTypes.find(
                      (candidate) => `${CUSTOM_TYPE_OPTION_PREFIX}${candidate.id}` === value,
                    );
                    if (type) update(nodePatchForType(type));
                    return;
                  }
                  update({ category: value as NodeCategory, customType: null });
                }}
              >
                <optgroup label="Built-in">
                  {NODE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {CATEGORY_META[category].label}
                    </option>
                  ))}
                </optgroup>
                {customNodeTypes.length > 0 && (
                  <optgroup label="This sheet's custom types">
                    {customNodeTypes.map((type) => (
                      <option key={type.id} value={`${CUSTOM_TYPE_OPTION_PREFIX}${type.id}`}>
                        {type.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="__manage">＋ New / manage custom types…</option>
              </NativeSelect>
            </Field>
            <Field id="node-icon" label="Logo / Icon">
              <IconPicker
                icon={role.icon}
                color={color}
                readOnly={readOnly}
                onChange={(icon) => update({ icon })}
              />
            </Field>
          </div>
          <Field id="node-color" label="Colour">
            <ColorPicker
              category={role.category}
              color={role.color}
              readOnly={readOnly}
              onChange={(nextColor) => update({ color: nextColor }, 'color')}
            />
          </Field>
          <LinkedSheetField
            role={role}
            readOnly={readOnly}
            onChange={(linkedBoardId) => update({ linkedBoardId })}
          />
          <ModelElementField role={role} readOnly={readOnly} />

          <div className="space-y-3 rounded-lg border bg-muted/25 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Shape &amp; Excalidraw Style
              </span>
              {!viewOnly && (
                <div className="flex items-center gap-1">
                  <Tooltip content="Bring to front">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => useGraphStore.getState().bringToFront([role.id])}
                      aria-label="Bring to front"
                    >
                      <BringToFront className="size-3.5" />
                    </Button>
                  </Tooltip>
                  <Tooltip content="Send to back">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => useGraphStore.getState().sendToBack([role.id])}
                      aria-label="Send to back"
                    >
                      <SendToBack className="size-3.5" />
                    </Button>
                  </Tooltip>
                  <Tooltip content={role.locked ? 'Locked' : 'Unlocked'}>
                    <Button
                      type="button"
                      variant={role.locked ? 'secondary' : 'ghost'}
                      size="icon-sm"
                      className={cn(role.locked && 'text-amber-700 dark:text-amber-400')}
                      onClick={() => update({ locked: !role.locked })}
                      aria-label="Lock"
                      aria-pressed={role.locked}
                    >
                      {role.locked ? (
                        <Lock className="size-3.5" />
                      ) : (
                        <Unlock className="size-3.5" />
                      )}
                    </Button>
                  </Tooltip>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Field id="node-shape" label="Shape">
                <NativeSelect
                  id="node-shape"
                  value={role.shape ?? 'card'}
                  disabled={readOnly}
                  onChange={(event) => {
                    const nextShape = event.target.value as NodeShape;
                    const meta = NODE_SHAPE_META[nextShape];
                    const patch: Partial<RoleNode> = {
                      shape: nextShape,
                      width: meta.defaultWidth,
                      height: nextShape === 'card' ? null : meta.defaultHeight,
                    };
                    const nextZ = defaultZIndexForShape(nextShape);
                    if (nextZ !== 0) {
                      patch.zIndex = nextZ;
                    } else if (
                      role.zIndex !== undefined &&
                      role.zIndex !== 0 &&
                      role.zIndex === defaultZIndexForShape(role.shape)
                    ) {
                      // Frames and lanes sit behind other roles; restore normal stacking when leaving them.
                      patch.zIndex = 0;
                    }
                    update(patch);
                  }}
                >
                  {NODE_SHAPES.map((s) => (
                    <option key={s} value={s}>
                      {NODE_SHAPE_META[s].label}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="node-font" label="Writing Font">
                <NativeSelect
                  id="node-font"
                  value={role.fontFamily ?? 'sans'}
                  disabled={readOnly}
                  onChange={(event) => update({ fontFamily: event.target.value as FontFamily })}
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {FONT_LABELS[f]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {/* Visual Font Style, Size & Alignment Bar */}
            <div className="space-y-2">
              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    { id: 'sans', label: 'Sans', cls: '' },
                    { id: 'hand', label: 'Hand', cls: 'font-hand text-sm' },
                    { id: 'script', label: 'Script', cls: 'font-script text-sm' },
                    { id: 'serif', label: 'Serif', cls: 'font-editorial' },
                    { id: 'mono', label: 'Mono', cls: 'font-code' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => update({ fontFamily: item.id })}
                    className={cn(
                      'rounded-md border py-1 text-center text-[11px] font-medium transition-colors hover:bg-accent',
                      item.cls,
                      (role.fontFamily ?? 'sans') === item.id &&
                        'border-primary bg-primary/10 text-primary',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex flex-1 rounded-md border bg-background p-0.5">
                  {FONT_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      disabled={readOnly}
                      onClick={() => update({ fontSize: sz as FontSize })}
                      className={cn(
                        'flex-1 rounded py-0.5 text-[11px] font-semibold uppercase transition-colors',
                        (role.fontSize ?? 'md') === sz
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
                <div className="flex rounded-md border bg-background p-0.5">
                  {TEXT_ALIGNS.map((al) => {
                    const AlignIcon = ALIGN_ICONS[al];
                    return (
                      <button
                        key={al}
                        type="button"
                        disabled={readOnly}
                        aria-label={`Align ${al}`}
                        onClick={() => update({ textAlign: al })}
                        className={cn(
                          'rounded p-1 transition-colors',
                          (role.textAlign ?? 'left') === al
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <AlignIcon className="size-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Field id="node-fill" label="Fill">
                <NativeSelect
                  id="node-fill"
                  value={role.fillStyle ?? 'solid'}
                  disabled={readOnly}
                  onChange={(event) => update({ fillStyle: event.target.value as FillStyle })}
                >
                  {FILL_STYLES.map((f) => (
                    <option key={f} value={f}>
                      {FILL_LABELS[f]}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field id="node-stroke" label="Border">
                <NativeSelect
                  id="node-stroke"
                  value={role.strokeStyle ?? 'solid'}
                  disabled={readOnly}
                  onChange={(event) => update({ strokeStyle: event.target.value as StrokeStyle })}
                >
                  {STROKE_STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <Field id="node-stroke-width" label={`Stroke (${role.strokeWidth ?? 1}px)`}>
                <input
                  id="node-stroke-width"
                  type="range"
                  min={1}
                  max={6}
                  disabled={readOnly}
                  value={role.strokeWidth ?? 1}
                  onChange={(e) => update({ strokeWidth: Number(e.target.value) }, 'strokeWidth')}
                  className="w-full accent-primary"
                />
              </Field>
              <Field id="node-opacity" label={`Opacity (${role.opacity ?? 100}%)`}>
                <input
                  id="node-opacity"
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  disabled={readOnly}
                  value={role.opacity ?? 100}
                  onChange={(e) => update({ opacity: Number(e.target.value) }, 'opacity')}
                  className="w-full accent-primary"
                />
              </Field>
            </div>
          </div>

          {/* System Design Capacity / QPS / Latency Badges */}
          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              System Capacity &amp; SLA Badges
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field id="node-qps" label="Throughput / QPS">
                <Input
                  id="node-qps"
                  value={role.sysMeta?.qps ?? ''}
                  disabled={readOnly}
                  maxLength={40}
                  placeholder="e.g. 50k RPS"
                  className="h-7 text-xs"
                  onChange={(e) => updateSysMeta({ qps: e.target.value })}
                />
              </Field>
              <Field id="node-latency" label="p99 Latency (ms)">
                <Input
                  id="node-latency"
                  type="number"
                  min={0}
                  max={600000}
                  value={role.sysMeta?.latencyMs ?? ''}
                  disabled={readOnly}
                  placeholder="e.g. 15"
                  className="h-7 text-xs"
                  onChange={(e) =>
                    updateSysMeta({
                      latencyMs: parseBoundedNumber(e.target.value, 0, 600000, false),
                    })
                  }
                />
              </Field>
              <Field id="node-replicas" label="Replicas">
                <Input
                  id="node-replicas"
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={role.sysMeta?.replicas ?? ''}
                  disabled={readOnly}
                  placeholder="e.g. 3"
                  className="h-7 text-xs"
                  onChange={(e) =>
                    updateSysMeta({ replicas: parseBoundedNumber(e.target.value, 1, 10000, true) })
                  }
                />
              </Field>
              <Field id="node-storage" label="Storage">
                <Input
                  id="node-storage"
                  value={role.sysMeta?.storage ?? ''}
                  disabled={readOnly}
                  maxLength={40}
                  placeholder="e.g. 2 TB"
                  className="h-7 text-xs"
                  onChange={(e) => updateSysMeta({ storage: e.target.value })}
                />
              </Field>
              <Field id="node-cost" label="Cost (USD / month)">
                <Input
                  id="node-cost"
                  type="number"
                  min={0}
                  max={100000000}
                  value={role.sysMeta?.costMonthly ?? ''}
                  disabled={readOnly}
                  placeholder="e.g. 450"
                  className="h-7 text-xs"
                  onChange={(e) =>
                    updateSysMeta({
                      costMonthly: parseBoundedNumber(e.target.value, 0, 100000000, false),
                    })
                  }
                />
              </Field>
            </div>
          </div>
          <ChipListEditor
            label="Key Metrics / KPIs"
            items={role.metrics ?? []}
            placeholder="e.g. NRR ≥ 115%, MTTR < 4h, CSAT ≥ 4.6/5"
            readOnly={readOnly}
            onChange={(metrics) => update({ metrics })}
          />
          <ChipListEditor
            label="Tags"
            items={role.tags}
            placeholder="Add a tag and press Enter"
            readOnly={readOnly}
            onChange={(tags) => update({ tags })}
          />
        </TabsContent>

        <TabsContent value="io" className="space-y-5">
          <div className="space-y-3">
            <ChipListEditor
              label="Inputs – what this role receives"
              items={role.inputs}
              placeholder="e.g. customer pain points, requirements"
              readOnly={readOnly}
              onChange={(inputs) => update({ inputs })}
            />
            {!readOnly && (
              <InlineRoleLinkRow direction="incoming" role={role} candidates={incomingCandidates} />
            )}
            {incoming.length > 0 && (
              <div className="space-y-1.5 rounded-lg border bg-sky-500/5 p-2.5">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                  <ArrowDownToLine className="size-3" /> Received from connected roles
                </p>
                <ul className="space-y-1">
                  {incoming.map((edge) => {
                    const sourceRole = nodesById.get(edge.source);
                    const payload = edgePayloadText(edge);
                    const nextInputs =
                      payload === 'Unnamed flow' ? null : appendListItem(role.inputs, payload);
                    return (
                      <li
                        key={edge.id}
                        className="flex items-center justify-between gap-2 rounded bg-background/80 px-2 py-1 text-xs"
                      >
                        <button
                          type="button"
                          className="min-w-0 flex-1 break-words text-left hover:underline"
                          onClick={() => revealEdge(edge.id)}
                        >
                          <span className="font-semibold text-foreground">
                            {sourceRole?.title ?? 'Unknown'}
                          </span>
                          <ArrowRight className="mx-1 inline size-3 text-muted-foreground" />
                          <span className="text-foreground/85">{payload}</span>
                        </button>
                        {!readOnly && nextInputs && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 shrink-0 px-1.5 text-[11px]"
                            onClick={() => update({ inputs: nextInputs })}
                          >
                            + Input
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <ChipListEditor
              label="Outputs – what this role produces"
              items={role.outputs}
              placeholder="e.g. validated specs, insights, bug reports"
              readOnly={readOnly}
              onChange={(outputs) => update({ outputs })}
            />
            {!readOnly && (
              <InlineRoleLinkRow direction="outgoing" role={role} candidates={outgoingCandidates} />
            )}
            {outgoing.length > 0 && (
              <div className="space-y-1.5 rounded-lg border bg-emerald-500/5 p-2.5">
                <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  <ArrowUpFromLine className="size-3" /> Sent to connected roles
                </p>
                <ul className="space-y-1">
                  {outgoing.map((edge) => {
                    const targetRole = nodesById.get(edge.target);
                    const payload = edgePayloadText(edge);
                    const nextOutputs =
                      payload === 'Unnamed flow' ? null : appendListItem(role.outputs, payload);
                    return (
                      <li
                        key={edge.id}
                        className="flex items-center justify-between gap-2 rounded bg-background/80 px-2 py-1 text-xs"
                      >
                        <button
                          type="button"
                          className="min-w-0 flex-1 break-words text-left hover:underline"
                          onClick={() => revealEdge(edge.id)}
                        >
                          <span className="text-foreground/85">{payload}</span>
                          <ArrowRight className="mx-1 inline size-3 text-muted-foreground" />
                          <span className="font-semibold text-foreground">
                            {targetRole?.title ?? 'Unknown'}
                          </span>
                        </button>
                        {!readOnly && nextOutputs && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-6 shrink-0 px-1.5 text-[11px]"
                            onClick={() => update({ outputs: nextOutputs })}
                          >
                            + Output
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </TabsContent>

        <TabsContent value="outcome">
          <Field
            id="node-outcome"
            label="Business outcome"
            hint="Why this role matters to the business."
          >
            <Textarea
              id="node-outcome"
              value={role.outcome}
              readOnly={readOnly}
              maxLength={1000}
              rows={4}
              placeholder="e.g. Protects revenue."
              onChange={(event) => update({ outcome: event.target.value }, 'outcome')}
            />
          </Field>
        </TabsContent>

        <TabsContent value="connections" className="space-y-5">
          {!readOnly && (
            <QuickLinkCreator
              role={role}
              nodes={nodes}
              existingOutgoingTargets={existingOutgoingTargets}
              existingIncomingSources={existingIncomingSources}
            />
          )}
          <ConnectionList
            title="Incoming"
            edges={incoming}
            nodesById={nodesById}
            otherEnd="source"
          />
          <ConnectionList
            title="Outgoing"
            edges={outgoing}
            nodesById={nodesById}
            otherEnd="target"
          />
        </TabsContent>
      </Tabs>

      <CommentSection targetType="node" targetId={role.id} />

      <p className={cn('border-t pt-3 text-[11px] text-muted-foreground')}>
        {role.createdBy ? `Created by ${role.createdBy} · ` : ''}Updated{' '}
        {formatRelativeTime(role.updatedAt)}
      </p>
    </div>
  );
}
