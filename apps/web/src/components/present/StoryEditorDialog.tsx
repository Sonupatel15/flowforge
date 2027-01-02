import type { Story, StoryStep } from '@flowforge/shared';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  Circle,
  FileDown,
  Layers,
  Mic,
  Play,
  Plus,
  Presentation,
  Route,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import {
  exportStoryPptx,
  exportStorySequence,
  saveStories,
  startPresentation,
  startWalkthroughRecording,
} from '@/lib/actions';
import {
  buildCyclePreviewStory,
  PREVIEW_CYCLE_META,
  type PreviewCyclePreset,
} from '@/lib/flowAnalysis';
import { buildFlowStory, detectFlows } from '@/lib/flowStories';
import {
  DEFAULT_STEP_DURATION_SEC,
  MAX_STEP_DURATION_SEC,
  MIN_STEP_DURATION_SEC,
  parseDurationInput,
  STEP_NOTES_MAX,
} from '@/lib/storySlides';
import { exportStory, startStoryRecording } from '@/lib/storyTools';
import { cn, createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

function encodeTarget(step: Pick<StoryStep, 'targetType' | 'targetId'>): string {
  return `${step.targetType}:${step.targetId}`;
}

function decodeTarget(value: string): Pick<StoryStep, 'targetType' | 'targetId'> {
  const separator = value.indexOf(':');
  const targetType = value.slice(0, separator) === 'edge' ? 'edge' : 'node';
  return { targetType, targetId: value.slice(separator + 1) };
}

function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(from, 1);
  copy.splice(to, 0, moved);
  return copy;
}

export function StoryEditorDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.storyEditorOpen);
  const setOpen = useUiStore((state) => state.setStoryEditorOpen);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const selection = useGraphStore((state) => state.selection);
  const savedStories = useGraphStore((state) => state.stories);

  const [draft, setDraft] = useState<Story[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [cyclePreset, setCyclePreset] = useState<PreviewCyclePreset>('complete');
  const [firstRoleId, setFirstRoleId] = useState<string>('');
  /** 'sheet', 'selection' or the id of one flow from `detectFlows`. */
  const [scope, setScope] = useState<string>('sheet');
  const stepListRef = useRef<HTMLOListElement>(null);

  /* Start from the saved stories each time the dialog opens; later store updates must not wipe edits in progress. */
  useEffect(() => {
    if (open) {
      const savedStories = useGraphStore.getState().stories;
      setDraft(savedStories);
      setActiveId(savedStories[0]?.id ?? null);
    }
  }, [open]);

  const nodeTitles = useMemo(() => new Map(nodes.map((node) => [node.id, node.title])), [nodes]);
  const edgeIds = useMemo(() => new Set(edges.map((edge) => edge.id)), [edges]);
  const activeStory = draft.find((story) => story.id === activeId) ?? null;
  // While a story path is on the canvas, it follows the story being edited.
  const storyPathShown = useUiStore((state) => state.storyPath !== null);
  useEffect(() => {
    if (open && storyPathShown && activeStory) {
      useUiStore.getState().setStoryPath({ name: activeStory.name, steps: activeStory.steps });
    }
  }, [open, storyPathShown, activeStory]);

  const startRoleId = nodeTitles.has(firstRoleId) ? firstRoleId : '';
  const flows = useMemo(() => (open ? detectFlows(nodes, edges) : []), [open, nodes, edges]);
  const scopeFlow = flows.find((flow) => flow.id === scope);
  const activeScope = scopeFlow || scope === 'selection' ? scope : 'sheet';

  function targetExists(step: Pick<StoryStep, 'targetType' | 'targetId'>): boolean {
    return step.targetType === 'node' ? nodeTitles.has(step.targetId) : edgeIds.has(step.targetId);
  }

  function scrollStepsToEnd(): void {
    window.requestAnimationFrame(() => {
      const list = stepListRef.current;
      list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
    });
  }

  function edgeName(edgeId: string): string {
    const edge = edges.find((candidate) => candidate.id === edgeId);
    if (!edge) {
      return 'Missing connection';
    }
    const from = nodeTitles.get(edge.source) ?? '?';
    const to = nodeTitles.get(edge.target) ?? '?';
    return `${from} → ${to}${edge.label ? ` (${edge.label})` : ''}`;
  }

  function updateActive(update: (story: Story) => Story): void {
    setDraft((current) => current.map((story) => (story.id === activeId ? update(story) : story)));
  }

  function addStory(): void {
    const story: Story = { id: createId(), name: `Story ${draft.length + 1}`, steps: [] };
    setDraft((current) => [...current, story]);
    setActiveId(story.id);
  }

  function deleteStoryFromDraft(storyId: string): void {
    const remaining = draft.filter((story) => story.id !== storyId);
    setDraft(remaining);
    if (storyId === activeId) {
      setActiveId(remaining[0]?.id ?? null);
    }
  }

  function addStep(target?: Pick<StoryStep, 'targetType' | 'targetId'>): void {
    const fallbackTarget = nodes[0] ? { targetType: 'node' as const, targetId: nodes[0].id } : null;
    const chosen = target ?? fallbackTarget;
    if (!chosen) {
      return;
    }
    let title = '';
    if (chosen.targetType === 'node') {
      title = nodeTitles.get(chosen.targetId) ?? '';
    } else {
      title = edges.find((edge) => edge.id === chosen.targetId)?.label ?? '';
    }
    updateActive((story) => ({
      ...story,
      steps: [...story.steps, { id: createId(), ...chosen, title, caption: '' }],
    }));
    scrollStepsToEnd();
  }

  function updateStep(stepId: string, patch: Partial<StoryStep>): void {
    updateActive((story) => ({
      ...story,
      steps: story.steps.map((step) => (step.id === stepId ? { ...step, ...patch } : step)),
    }));
  }

  function generateStory(): Story {
    if (activeScope === 'sheet') {
      return buildCyclePreviewStory(nodes, edges, cyclePreset, startRoleId || undefined);
    }
    const meta = PREVIEW_CYCLE_META[cyclePreset];
    return buildFlowStory(nodes, edges, {
      nodeIds: scopeFlow ? scopeFlow.nodeIds : selection.nodeIds,
      edgeTypes: meta.edgeTypes,
      startNodeId: startRoleId || undefined,
      name: scopeFlow ? scopeFlow.name : `${meta.label} (selection)`,
    });
  }

  /** Adds one story per separate flow on the sheet (each tells its main path, then branches). */
  function addStoryPerFlow(): void {
    const edgeTypes = PREVIEW_CYCLE_META[cyclePreset].edgeTypes;
    const created: Story[] = flows
      .map((flow) => buildFlowStory(nodes, edges, { nodeIds: flow.nodeIds, edgeTypes, name: flow.name }))
      .filter((story) => story.steps.length > 0)
      .map((story) => ({
        id: createId(),
        name: story.name,
        steps: story.steps.map((step) => ({ ...step, id: createId() })),
      }));
    if (created.length === 0) {
      toast.info('No connected flows found for this cycle.');
      return;
    }
    setDraft((current) => [...current, ...created]);
    setActiveId(created[0].id);
    toast.success(`Added ${created.length} flow stor${created.length === 1 ? 'y' : 'ies'}`);
  }

  function generateFromCycle(asNewStory = false): void {
    const generated = generateStory();
    if (generated.steps.length === 0) {
      toast.info('No matching roles or connections found for this cycle yet.');
      return;
    }
    const stepsWithIds = generated.steps.map((step) => ({ ...step, id: createId() }));
    if (activeStory && !asNewStory) {
      updateActive((story) => ({
        ...story,
        name: story.name.startsWith('Story ') ? generated.name : story.name,
        steps: stepsWithIds,
      }));
    } else {
      const story: Story = { id: createId(), name: generated.name, steps: stepsWithIds };
      setDraft((current) => [...current, story]);
      setActiveId(story.id);
    }
  }

  const selectedTarget = (() => {
    if (selection.nodeIds.length === 1) {
      return { targetType: 'node' as const, targetId: selection.nodeIds[0] };
    }
    if (selection.edgeIds.length === 1) {
      return { targetType: 'edge' as const, targetId: selection.edgeIds[0] };
    }
    return null;
  })();

  const hasInvalidStory = draft.some((story) => !story.name.trim());
  const pendingDeleteCount = savedStories.filter(
    (saved) => !draft.some((story) => story.id === saved.id),
  ).length;

  async function handleSave(andPresent: boolean): Promise<void> {
    setIsSaving(true);
    const saved = await saveStories(draft.map((story) => ({ ...story, name: story.name.trim() })));
    setIsSaving(false);
    if (!saved) {
      return;
    }
    setOpen(false);
    if (andPresent && activeId) {
      startPresentation(activeId);
    }
  }

  /** Saves the draft first so recording/export work on what the user sees, then runs the action. */
  async function saveAndThen(action: (storyId: string) => void): Promise<void> {
    if (!activeId || hasInvalidStory) {
      return;
    }
    const storyId = activeId;
    setIsSaving(true);
    const saved = await saveStories(draft.map((story) => ({ ...story, name: story.name.trim() })));
    setIsSaving(false);
    if (!saved) {
      return;
    }
    setOpen(false);
    action(storyId);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Preview Order &amp; Stories</DialogTitle>
          <DialogDescription>
            Choose a cycle (complete board, bug cycle, new feature cycle, or revenue cycle), what to
            include (the whole sheet, the selection, or one flow), pick which role comes first, and
            arrange steps in any order for your preview. Flows with branches are told main path
            first, then each branch.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 rounded-lg border bg-muted/35 p-3 sm:grid-cols-[1fr_1fr_1fr_auto_auto]">
          <div className="space-y-1">
            <label
              htmlFor="preview-cycle-select"
              className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Cycle preset
            </label>
            <NativeSelect
              id="preview-cycle-select"
              value={cyclePreset}
              onChange={(event) => setCyclePreset(event.target.value as PreviewCyclePreset)}
              className="h-8 text-xs"
            >
              {(['complete', 'feature', 'bug', 'revenue'] as const).map((preset) => (
                <option key={preset} value={preset}>
                  {PREVIEW_CYCLE_META[preset].label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="preview-scope"
              className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Include
            </label>
            <NativeSelect
              id="preview-scope"
              value={activeScope}
              onChange={(event) => setScope(event.target.value)}
              className="h-8 text-xs"
            >
              <option value="sheet">Whole sheet</option>
              <option value="selection" disabled={selection.nodeIds.length === 0}>
                Selected items ({selection.nodeIds.length})
              </option>
              {flows.length >= 2 &&
                flows.map((flow) => (
                  <option key={flow.id} value={flow.id}>
                    {flow.name} ({flow.nodeIds.length})
                  </option>
                ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="preview-start-role"
              className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Which role comes first
            </label>
            <NativeSelect
              id="preview-start-role"
              value={startRoleId}
              onChange={(event) => setFirstRoleId(event.target.value)}
              className="h-8 text-xs"
            >
              <option value="">Auto (entry roles)</option>
              {nodes
                .filter((node) => node.shape !== 'lane')
                .map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.title}
                  </option>
                ))}
            </NativeSelect>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 w-full gap-1.5 text-xs"
              disabled={nodes.length === 0}
              title="Replace the selected story's steps with this flow"
              onClick={() => generateFromCycle()}
            >
              <Sparkles className="size-3.5" /> Generate flow
            </Button>
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 w-full gap-1.5 text-xs"
              disabled={nodes.length === 0}
              title="Keep existing stories and add this flow as another one"
              onClick={() => generateFromCycle(true)}
            >
              <Plus className="size-3.5" /> Add as new flow
            </Button>
          </div>
          {flows.length >= 2 && (
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:col-span-5">
              This sheet has {flows.length} separate flows.
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto gap-1 p-0 text-xs"
                onClick={addStoryPerFlow}
              >
                <Layers className="size-3.5" /> Add one story per flow
              </Button>
            </p>
          )}
        </div>

        <div className="grid min-h-[380px] gap-4 md:grid-cols-[220px_1fr]">
          <div className="space-y-2 border-b pb-4 md:border-b-0 md:border-r md:pb-0 md:pr-4">
            <ul className="space-y-1" aria-label="Stories">
              {draft.map((story) => (
                <li key={story.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveId(story.id)}
                    className={cn(
                      'min-w-0 flex-1 truncate rounded-md px-3 py-2 text-left text-sm hover:bg-accent',
                      story.id === activeId && 'bg-primary/10 font-medium text-primary',
                    )}
                  >
                    {story.name || 'Untitled story'}
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({story.steps.length})
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="shrink-0 text-muted-foreground opacity-60 hover:text-destructive group-hover:opacity-100"
                    aria-label={`Delete story ${story.name || 'Untitled story'}`}
                    title="Delete story (applies when you Save)"
                    onClick={() => deleteStoryFromDraft(story.id)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
            <Button variant="outline" size="sm" className="w-full" onClick={addStory}>
              <Plus /> New story
            </Button>
          </div>

          {activeStory ? (
            <div className="min-w-0 space-y-3">
              <div className="flex gap-2">
                <Input
                  aria-label="Story name"
                  value={activeStory.name}
                  maxLength={200}
                  onChange={(event) =>
                    updateActive((story) => ({ ...story, name: event.target.value }))
                  }
                  className={cn(!activeStory.name.trim() && 'border-destructive')}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => deleteStoryFromDraft(activeStory.id)}
                  aria-label="Delete story"
                  title="Delete story (applies when you Save)"
                >
                  <Trash2 className="text-destructive" />
                </Button>
              </div>

              <ol ref={stepListRef} className="max-h-[46vh] space-y-2 overflow-y-auto pr-1">
                {activeStory.steps.length === 0 && (
                  <li className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No steps yet. Add the first step below.
                  </li>
                )}
                {activeStory.steps.map((step, index) => {
                  const isMissingTarget = !targetExists(step);
                  return (
                    <li key={step.id} className="space-y-2 rounded-lg border bg-card p-3">
                      <div className="flex items-center gap-2">
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <NativeSelect
                            aria-label={`Step ${index + 1} target`}
                            value={encodeTarget(step)}
                            onChange={(event) =>
                              updateStep(step.id, decodeTarget(event.target.value))
                            }
                            className={cn('h-8 text-xs', isMissingTarget && 'border-destructive')}
                          >
                            {isMissingTarget && (
                              <option value={encodeTarget(step)} disabled>
                                {step.targetType === 'node' ? 'Deleted role' : 'Deleted connection'}{' '}
                                (skipped when presenting)
                              </option>
                            )}
                            <optgroup label="Roles">
                              {nodes.map((node) => (
                                <option key={node.id} value={`node:${node.id}`}>
                                  {node.title}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Connections">
                              {edges.map((edge) => (
                                <option key={edge.id} value={`edge:${edge.id}`}>
                                  {edgeName(edge.id)}
                                </option>
                              ))}
                            </optgroup>
                          </NativeSelect>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Make first step"
                          title="Make first step"
                          disabled={index === 0}
                          onClick={() =>
                            updateActive((story) => ({
                              ...story,
                              steps: moveItem(story.steps, index, 0),
                            }))
                          }
                        >
                          <ArrowUpToLine />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Move step up"
                          disabled={index === 0}
                          onClick={() =>
                            updateActive((story) => ({
                              ...story,
                              steps: moveItem(story.steps, index, index - 1),
                            }))
                          }
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Move step down"
                          disabled={index === activeStory.steps.length - 1}
                          onClick={() =>
                            updateActive((story) => ({
                              ...story,
                              steps: moveItem(story.steps, index, index + 1),
                            }))
                          }
                        >
                          <ArrowDown />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Remove step"
                          onClick={() =>
                            updateActive((story) => ({
                              ...story,
                              steps: story.steps.filter((candidate) => candidate.id !== step.id),
                            }))
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                      <Input
                        aria-label={`Step ${index + 1} title`}
                        placeholder="Step title, e.g. Support raises a bug"
                        value={step.title}
                        maxLength={200}
                        onChange={(event) => updateStep(step.id, { title: event.target.value })}
                        className="h-8"
                      />
                      <Textarea
                        aria-label={`Step ${index + 1} caption`}
                        placeholder="What should the audience understand at this step?"
                        value={step.caption}
                        maxLength={2000}
                        rows={2}
                        onChange={(event) => updateStep(step.id, { caption: event.target.value })}
                      />
                      <div className="grid gap-2 sm:grid-cols-[1fr_120px]">
                        <Textarea
                          aria-label={`Step ${index + 1} speaker notes`}
                          placeholder="Speaker notes (only shown to the presenter)"
                          value={step.notes ?? ''}
                          maxLength={STEP_NOTES_MAX}
                          rows={2}
                          className="text-xs"
                          onChange={(event) =>
                            updateStep(step.id, { notes: event.target.value || undefined })
                          }
                        />
                        <label className="space-y-1 text-[11px] font-medium text-muted-foreground">
                          <span>Auto-play seconds</span>
                          <Input
                            type="number"
                            inputMode="numeric"
                            min={MIN_STEP_DURATION_SEC}
                            max={MAX_STEP_DURATION_SEC}
                            step={1}
                            placeholder={String(DEFAULT_STEP_DURATION_SEC)}
                            value={step.durationSec ?? ''}
                            className="h-8 text-xs"
                            onChange={(event) =>
                              updateStep(step.id, {
                                durationSec: parseDurationInput(event.target.value),
                              })
                            }
                          />
                        </label>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => addStep()}
                  disabled={nodes.length === 0}
                >
                  <Plus /> Add step
                </Button>
                {selectedTarget && (
                  <Button variant="outline" size="sm" onClick={() => addStep(selectedTarget)}>
                    <Plus /> Add current selection
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSaving || hasInvalidStory || nodes.length === 0}
                  title="Save, close this dialog, then click cards and connections in order to add steps"
                  onClick={() => void saveAndThen((storyId) => startStoryRecording({ storyId }))}
                >
                  <Circle className="fill-red-500 text-red-500" /> Record from clicks
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                  title="Save, present this story and record your voice (and camera) while you step through it. Kept in this browser only."
                  onClick={() => void saveAndThen((storyId) => startWalkthroughRecording(storyId))}
                >
                  <Mic /> Record walkthrough
                </Button>
                <span className="ml-auto flex flex-wrap gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                    title="Save, then open a print-ready page: a title slide plus one landscape page per step (Save as PDF)"
                    onClick={() => void saveAndThen((storyId) => void exportStory(storyId, 'print'))}
                  >
                    <FileDown /> Export PDF
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                    title="Save, then download a self-contained HTML slideshow (arrow keys to navigate, N for notes)"
                    onClick={() => void saveAndThen((storyId) => void exportStory(storyId, 'slides'))}
                  >
                    <Presentation /> Export slides
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                    title="Save, then download one PowerPoint slide per step"
                    onClick={() => void saveAndThen((storyId) => void exportStoryPptx(storyId))}
                  >
                    <Presentation /> PowerPoint
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                    title="Save, then download a Mermaid sequence diagram"
                    onClick={() => void saveAndThen((storyId) => void exportStorySequence(storyId, 'mermaid'))}
                  >
                    <FileDown /> Sequence (.mmd)
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isSaving || hasInvalidStory || activeStory.steps.length === 0}
                    title="Save, then download a PlantUML sequence diagram"
                    onClick={() => void saveAndThen((storyId) => void exportStorySequence(storyId, 'plantuml'))}
                  >
                    <FileDown /> Sequence (.puml)
                  </Button>
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center rounded-lg border border-dashed p-8 text-sm text-muted-foreground">
              Create a story to get started.
            </div>
          )}
        </div>

        <DialogFooter className="flex-wrap items-center">
          {hasInvalidStory && (
            <p className="mr-auto text-xs text-destructive" role="alert">
              Every story needs a name before saving.
            </p>
          )}
          {!hasInvalidStory && pendingDeleteCount > 0 && (
            <p className="mr-auto text-xs text-muted-foreground" role="status">
              {pendingDeleteCount} stor{pendingDeleteCount === 1 ? 'y' : 'ies'} will be deleted when
              you save.
            </p>
          )}
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="outline"
            disabled={isSaving || hasInvalidStory}
            onClick={() => void handleSave(false)}
          >
            Save
          </Button>
          <Button
            variant="outline"
            disabled={isSaving || hasInvalidStory || !activeStory || activeStory.steps.length === 0}
            title="Save, close and draw this story on the canvas as a numbered path"
            onClick={() =>
              void saveAndThen(() => {
                if (activeStory) {
                  useUiStore
                    .getState()
                    .setStoryPath({ name: activeStory.name.trim(), steps: activeStory.steps });
                }
              })
            }
          >
            <Route /> Save &amp; show on canvas
          </Button>
          <Button
            disabled={isSaving || hasInvalidStory || !activeStory || activeStory.steps.length === 0}
            onClick={() => void handleSave(true)}
          >
            <Play /> Save &amp; present
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
