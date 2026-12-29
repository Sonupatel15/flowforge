import {
  ANCHOR_SIDES,
  type AnchorSide,
  type ConnectionEdge,
  EDGE_DIRECTIONS,
  EDGE_ROUTINGS,
  EDGE_STYLES,
  EDGE_TYPE_META,
  EDGE_TYPES,
  type EdgeRouting,
  type EdgeType,
  resolveEdgeColor,
} from '@flowforge/shared';
import {
  ArrowLeftRight,
  ArrowRight,
  Lock,
  Plus,
  Repeat,
  RotateCcw,
  Trash2,
  Unlock,
} from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip } from '@/components/ui/tooltip';
import { deleteSelection, revealNode, swapEdgeDirection } from '@/lib/actions';
import { CUSTOM_TYPE_OPTION_PREFIX, edgePatchForType } from '@/lib/customTypes';
import { EDGE_ROUTING_DESCRIPTIONS, EDGE_ROUTING_LABELS } from '@/lib/edgeRouting';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { EdgeColorPicker } from './AppearancePicker';
import { CommentSection } from './CommentSection';
import { Field } from './Field';
import { appendListItem } from './listItems';
import { MarkdownEditor } from './MarkdownEditor';

interface EdgeDetailsProps {
  connection: ConnectionEdge;
  readOnly: boolean;
}

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly T[];
  readOnly: boolean;
  onChange: (value: T) => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  readOnly,
  onChange,
}: SegmentedProps<T>): React.JSX.Element {
  return (
    <div className="flex rounded-md bg-muted p-0.5" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          disabled={readOnly}
          onClick={() => onChange(option)}
          className={cn(
            'flex-1 rounded px-2 py-1 text-xs font-medium capitalize text-muted-foreground transition-colors disabled:cursor-not-allowed',
            option === value && 'bg-background text-foreground shadow-sm',
          )}
        >
          {option.replace('-', ' ')}
        </button>
      ))}
    </div>
  );
}

function AnchorPicker({
  id,
  label,
  nodeTitle,
  anchor,
  readOnly,
  onChange,
}: {
  id: string;
  label: string;
  nodeTitle: string;
  anchor: ConnectionEdge['sourceAnchor'];
  readOnly: boolean;
  onChange: (anchor: ConnectionEdge['sourceAnchor']) => void;
}): React.JSX.Element {
  const alongLabel =
    anchor?.side === 'left' || anchor?.side === 'right' ? 'top → bottom' : 'left → right';
  return (
    <Field id={id} label={`${label} (${nodeTitle})`}>
      <div className="space-y-1.5">
        <NativeSelect
          id={id}
          value={anchor?.side ?? ''}
          disabled={readOnly}
          className="h-8 text-xs"
          onChange={(event) => {
            const side = event.target.value as AnchorSide | '';
            onChange(side ? { side, offset: anchor?.offset ?? 0.5 } : null);
          }}
        >
          <option value="">Automatic (shortest route)</option>
          {ANCHOR_SIDES.map((side) => (
            <option key={side} value={side}>
              {side[0].toUpperCase() + side.slice(1)} side
            </option>
          ))}
        </NativeSelect>
        {anchor && (
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            aria-label={`${label} position along the ${anchor.side} side (${alongLabel})`}
            title={`Position along the side (${alongLabel})`}
            value={Math.round(anchor.offset * 100)}
            disabled={readOnly}
            className="w-full accent-primary"
            onChange={(event) =>
              onChange({ side: anchor.side, offset: Number(event.target.value) / 100 })
            }
          />
        )}
      </div>
    </Field>
  );
}

export function EdgeDetails({ connection, readOnly: viewOnly }: EdgeDetailsProps): React.JSX.Element {
  // A locked connection keeps its content; only the lock itself can be changed.
  const locked = Boolean(connection.locked);
  const readOnly = viewOnly || locked;
  const nodes = useGraphStore((state) => state.nodes);
  const customEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const source = nodes.find((node) => node.id === connection.source);
  const target = nodes.find((node) => node.id === connection.target);
  const color = resolveEdgeColor(connection.type, connection.color);
  const viaId = connection.via ?? '';
  const viaMissing = viaId !== '' && !nodes.some((node) => node.id === viaId);
  const viaOptions = nodes
    .filter((node) => node.id !== connection.source && node.id !== connection.target)
    .map((node) => ({ id: node.id, title: node.title.trim() || 'Untitled' }))
    .sort((a, b) => a.title.localeCompare(b.title));

  function update(patch: Partial<ConnectionEdge>, field?: string): void {
    const historyKey = field ? `edge:${connection.id}:${field}` : undefined;
    useGraphStore.getState().updateEdge(connection.id, patch, historyKey);
  }

  const DirectionIcon = connection.direction === 'two-way' ? ArrowLeftRight : ArrowRight;
  const payload = connection.whatFlows.trim();
  const nextTargetInputs = target ? appendListItem(target.inputs, payload) : null;

  function swapDirection(): void {
    swapEdgeDirection(connection.id);
  }

  return (
    <div className="space-y-4">
      {locked && !viewOnly && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Lock className="size-3.5" aria-hidden /> This connection is locked
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7"
            onClick={() => update({ locked: false })}
          >
            <Unlock className="size-3.5" /> Unlock
          </Button>
        </div>
      )}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <Input
            aria-label="Connection label"
            value={connection.label}
            readOnly={readOnly}
            maxLength={200}
            placeholder="Short label, e.g. bugs"
            className="h-9 border-transparent bg-transparent px-1 text-base font-semibold shadow-none hover:border-input focus-visible:border-input"
            onChange={(event) => update({ label: event.target.value }, 'label')}
          />
          {!viewOnly && (
            <Tooltip content={locked ? 'Unlock' : 'Lock (no editing, re-routing or deleting)'}>
              <Button
                type="button"
                variant={locked ? 'secondary' : 'ghost'}
                size="icon-sm"
                onClick={() => update({ locked: !locked })}
                aria-label={locked ? 'Unlock connection' : 'Lock connection'}
                aria-pressed={locked}
              >
                {locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
              </Button>
            </Tooltip>
          )}
          {!readOnly && (
            <Tooltip content="Delete connection (Del)">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={deleteSelection}
                aria-label="Delete connection"
                className="text-destructive hover:text-destructive"
              >
                <Trash2 />
              </Button>
            </Tooltip>
          )}
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2 text-sm">
          <button
            type="button"
            className="min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left font-medium hover:bg-background"
            title={source?.title}
            disabled={!source}
            onClick={() => source && revealNode(source.id)}
          >
            {source?.title ?? 'Unknown'}
          </button>
          <DirectionIcon
            className="size-4 shrink-0"
            style={{ color }}
            aria-label={connection.direction}
          />
          <button
            type="button"
            className="min-w-0 flex-1 truncate rounded-md px-2 py-1 text-right font-medium hover:bg-background"
            title={target?.title}
            disabled={!target}
            onClick={() => target && revealNode(target.id)}
          >
            {target?.title ?? 'Unknown'}
          </button>
          {!readOnly && (
            <Tooltip content="Swap direction">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Swap direction"
                onClick={swapDirection}
              >
                <Repeat />
              </Button>
            </Tooltip>
          )}
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="outcome">Outcome</TabsTrigger>
          <TabsTrigger value="connections">Roles</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <Field
            id="edge-what-flows"
            label={`Input sent (${source?.title ?? 'Source'} → ${target?.title ?? 'Target'})`}
            hint="What the source role passes as input to the target role (shown directly on the link)."
          >
            <Input
              id="edge-what-flows"
              value={connection.whatFlows}
              readOnly={readOnly}
              maxLength={1000}
              placeholder="e.g. Customer insights, reproducible bug reports"
              onChange={(event) => update({ whatFlows: event.target.value }, 'whatFlows')}
            />
          </Field>

          {!readOnly && source && source.outputs.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">
                Quick-pick from {source.title}’s outputs:
              </p>
              <div className="flex flex-wrap gap-1">
                {source.outputs.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={item === payload}
                    onClick={() => update({ whatFlows: item }, 'whatFlows')}
                    className={cn(
                      'max-w-full break-words rounded-full border bg-muted/60 px-2 py-0.5 text-left text-[11px] font-medium text-foreground transition-colors hover:bg-accent',
                      item === payload && 'border-primary bg-primary/10 text-primary',
                    )}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!readOnly && target && nextTargetInputs && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-auto min-h-8 w-full justify-start gap-1.5 whitespace-normal py-1.5 text-left text-xs"
              onClick={() => {
                useGraphStore.getState().updateNode(target.id, { inputs: nextTargetInputs });
                toast.success(`Added to ${target.title}’s inputs`);
              }}
            >
              <Plus className="size-3.5" />
              <span className="min-w-0 break-words">
                Add “{payload}” to {target.title}’s inputs
              </span>
            </Button>
          )}
          <Field
            id="edge-type"
            label="Relationship type"
            hint="What kind of relation connects these two roles."
          >
            <NativeSelect
              id="edge-type"
              value={
                connection.customType &&
                customEdgeTypes.some((type) => type.id === connection.customType)
                  ? `${CUSTOM_TYPE_OPTION_PREFIX}${connection.customType}`
                  : connection.type
              }
              disabled={readOnly}
              onChange={(event) => {
                const value = event.target.value;
                if (value === '__manage') {
                  useUiStore.getState().setCustomTypesOpen(true);
                  return;
                }
                if (value.startsWith(CUSTOM_TYPE_OPTION_PREFIX)) {
                  const type = customEdgeTypes.find(
                    (candidate) => `${CUSTOM_TYPE_OPTION_PREFIX}${candidate.id}` === value,
                  );
                  if (type) update(edgePatchForType(type));
                  return;
                }
                update({ type: value as EdgeType, customType: null });
              }}
            >
              <optgroup label="Built-in">
                {EDGE_TYPES.map((edgeType) => (
                  <option key={edgeType} value={edgeType}>
                    {EDGE_TYPE_META[edgeType].label}
                  </option>
                ))}
              </optgroup>
              {customEdgeTypes.length > 0 && (
                <optgroup label="This sheet's custom types">
                  {customEdgeTypes.map((type) => (
                    <option key={type.id} value={`${CUSTOM_TYPE_OPTION_PREFIX}${type.id}`}>
                      {type.label} ({EDGE_TYPE_META[type.baseType].label})
                    </option>
                  ))}
                </optgroup>
              )}
              <option value="__manage">＋ New / manage custom types…</option>
            </NativeSelect>
          </Field>
          <Field
            id="edge-outcome-overview"
            label="How this connection enhances value"
            hint="What value or insight is gained because these roles are connected (shown on the link)."
          >
            <Textarea
              id="edge-outcome-overview"
              value={connection.outcome}
              readOnly={readOnly}
              maxLength={1000}
              rows={2}
              placeholder="e.g. Gives Product Management real field evidence before prioritizing."
              onChange={(event) => update({ outcome: event.target.value }, 'outcome')}
            />
          </Field>
          <Field
            id="edge-via"
            label="Via"
            hint="A card this flow passes through on its way, e.g. a gateway or a queue (shown under the label)."
          >
            <NativeSelect
              id="edge-via"
              value={viaId}
              disabled={readOnly}
              className="h-8 text-xs"
              onChange={(event) => update({ via: event.target.value || null })}
            >
              <option value="">None</option>
              {viaMissing && <option value={viaId}>Missing card (deleted)</option>}
              {viaOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="edge-color" label="Line colour">
            <EdgeColorPicker
              edgeType={connection.type}
              color={connection.color ?? null}
              readOnly={readOnly}
              onChange={(nextColor) => update({ color: nextColor }, 'color')}
            />
          </Field>
          <div className="space-y-3">
            <Field id="edge-direction" label="Direction">
              <Segmented
                label="Direction"
                value={connection.direction}
                options={EDGE_DIRECTIONS}
                readOnly={readOnly}
                onChange={(direction) => update({ direction })}
              />
            </Field>
            <Field id="edge-style" label="Line style">
              <Segmented
                label="Line style"
                value={connection.style}
                options={EDGE_STYLES}
                readOnly={readOnly}
                onChange={(style) => update({ style })}
              />
            </Field>
            <Field
              id="edge-routing"
              label="Line shape"
              hint="L-shape bends once (drag towards the other corner to flip it); Z-shape bends twice (drag the middle); Smart goes around other cards."
            >
              <NativeSelect
                id="edge-routing"
                value={connection.routing ?? ''}
                disabled={readOnly}
                className="h-8 text-xs"
                onChange={(event) =>
                  update({
                    routing: (event.target.value || null) as EdgeRouting | null,
                    controlPoint: null,
                    waypoints: null,
                  })
                }
              >
                <option value="">Canvas default</option>
                {EDGE_ROUTINGS.map((routing) => (
                  <option key={routing} value={routing}>
                    {EDGE_ROUTING_LABELS[routing]} — {EDGE_ROUTING_DESCRIPTIONS[routing]}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <AnchorPicker
              id="edge-source-anchor"
              label="Starts from"
              nodeTitle={source?.title ?? 'source'}
              anchor={connection.sourceAnchor ?? null}
              readOnly={readOnly}
              onChange={(sourceAnchor) => update({ sourceAnchor }, 'sourceAnchor')}
            />
            <AnchorPicker
              id="edge-target-anchor"
              label="Arrow lands on"
              nodeTitle={target?.title ?? 'target'}
              anchor={connection.targetAnchor ?? null}
              readOnly={readOnly}
              onChange={(targetAnchor) => update({ targetAnchor }, 'targetAnchor')}
            />
          </div>
          {!readOnly && connection.controlPoint && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full gap-1.5 text-xs"
              onClick={() => update({ controlPoint: null })}
            >
              <RotateCcw className="size-3.5" /> Reset custom line bend
            </Button>
          )}
          <MarkdownEditor
            id="edge-description"
            label="Description"
            value={connection.description}
            readOnly={readOnly}
            placeholder="Explain how this hand-off works…"
            onChange={(description) => update({ description }, 'description')}
          />
        </TabsContent>

        <TabsContent value="outcome">
          <Field id="edge-outcome" label="Result of this interaction">
            <Textarea
              id="edge-outcome"
              value={connection.outcome}
              readOnly={readOnly}
              maxLength={1000}
              rows={4}
              placeholder="e.g. Product defects get fixed."
              onChange={(event) => update({ outcome: event.target.value }, 'outcome')}
            />
          </Field>
        </TabsContent>

        <TabsContent value="connections" className="space-y-2">
          {[
            { label: 'From', node: source },
            { label: 'To', node: target },
          ].map(({ label, node }) => (
            <button
              key={label}
              type="button"
              disabled={!node}
              onClick={() => node && revealNode(node.id)}
              className="flex w-full items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-left hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="shrink-0 text-xs uppercase tracking-wide text-muted-foreground">
                {label}
              </span>
              <span className="min-w-0 truncate text-sm font-medium" title={node?.title}>
                {node?.title ?? 'Unknown'}
              </span>
            </button>
          ))}
        </TabsContent>
      </Tabs>

      <CommentSection targetType="edge" targetId={connection.id} />

      <p className="border-t pt-3 text-[11px] text-muted-foreground">
        {connection.createdBy ? `Created by ${connection.createdBy} · ` : ''}Updated{' '}
        {formatRelativeTime(connection.updatedAt)}
      </p>
    </div>
  );
}
