import {
  type ConnectionEdge,
  EDGE_DIRECTIONS,
  EDGE_STYLES,
  EDGE_TYPE_META,
  EDGE_TYPES,
  type EdgeType,
  resolveEdgeColor,
} from '@flowforge/shared';
import { ArrowLeftRight, ArrowRight, Plus, Repeat, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip } from '@/components/ui/tooltip';
import { deleteSelection, revealNode } from '@/lib/actions';
import { cn, formatRelativeTime } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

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

export function EdgeDetails({ connection, readOnly }: EdgeDetailsProps): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const source = nodes.find((node) => node.id === connection.source);
  const target = nodes.find((node) => node.id === connection.target);
  const color = resolveEdgeColor(connection.type, connection.color);

  function update(patch: Partial<ConnectionEdge>, field?: string): void {
    const historyKey = field ? `edge:${connection.id}:${field}` : undefined;
    useGraphStore.getState().updateEdge(connection.id, patch, historyKey);
  }

  const DirectionIcon = connection.direction === 'two-way' ? ArrowLeftRight : ArrowRight;
  const payload = connection.whatFlows.trim();
  const nextTargetInputs = target ? appendListItem(target.inputs, payload) : null;

  function swapDirection(): void {
    const reverseExists = useGraphStore
      .getState()
      .edges.some((edge) => edge.source === connection.target && edge.target === connection.source);
    if (reverseExists) {
      toast.info('A connection already exists in the opposite direction.');
      return;
    }
    update({ source: connection.target, target: connection.source });
  }

  return (
    <div className="space-y-4">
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
              value={connection.type}
              disabled={readOnly}
              onChange={(event) => update({ type: event.target.value as EdgeType })}
            >
              {EDGE_TYPES.map((edgeType) => (
                <option key={edgeType} value={edgeType}>
                  {EDGE_TYPE_META[edgeType].label}
                </option>
              ))}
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
