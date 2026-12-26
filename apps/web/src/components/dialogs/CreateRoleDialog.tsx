import {
  CATEGORY_META,
  DEFAULT_NODE_ICON,
  EDGE_TYPE_META,
  EDGE_TYPES,
  type EdgeType,
  NODE_CATEGORIES,
  type NodeCategory,
  type Position,
} from '@flowforge/shared';
import { ArrowDownToLine, ArrowUpFromLine, Plus, Sparkles } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';

import { IconPicker } from '@/components/details/AppearancePicker';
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
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { getViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const HORIZONTAL_GAP = 340;

export function CreateRoleDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.createRoleOpen);
  const setOpen = useUiStore((state) => state.setCreateRoleOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add New Role</DialogTitle>
          <DialogDescription>
            Define the role, the value it brings, and optionally pick which existing role sends it
            inputs or receives its outputs.
          </DialogDescription>
        </DialogHeader>
        <CreateRoleForm onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted fresh on every open, so the form always starts empty. */
function CreateRoleForm({ onClose }: { onClose: () => void }): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<NodeCategory>('custom');
  const [icon, setIcon] = useState<string>(DEFAULT_NODE_ICON);
  const [oneLiner, setOneLiner] = useState('');
  const [roleValue, setRoleValue] = useState('');

  const [inputFromId, setInputFromId] = useState('');
  const [inputPayload, setInputPayload] = useState('');
  const [inputType, setInputType] = useState<EdgeType>('planned-work');
  const [inputEnhancement, setInputEnhancement] = useState('');

  const [outputToId, setOutputToId] = useState('');
  const [outputPayload, setOutputPayload] = useState('');
  const [outputType, setOutputType] = useState<EdgeType>('planned-work');
  const [outputEnhancement, setOutputEnhancement] = useState('');

  function computeSmartPosition(): Position {
    const inputNode = nodes.find((node) => node.id === inputFromId);
    const outputNode = nodes.find((node) => node.id === outputToId);
    if (inputNode && outputNode) {
      return {
        x: Math.round((inputNode.position.x + outputNode.position.x) / 2),
        y: Math.round((inputNode.position.y + outputNode.position.y) / 2) + 80,
      };
    }
    if (inputNode) {
      return { x: Math.round(inputNode.position.x + HORIZONTAL_GAP), y: inputNode.position.y };
    }
    if (outputNode) {
      return { x: Math.round(outputNode.position.x - HORIZONTAL_GAP), y: outputNode.position.y };
    }
    return getViewCommands().getNewNodePosition();
  }

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      return;
    }

    const graph = useGraphStore.getState();
    const userName = useUiStore.getState().userName;
    const trimmedInput = inputPayload.trim();
    const trimmedOutput = outputPayload.trim();

    const created = graph.addNode({
      title: trimmedTitle,
      category,
      icon,
      oneLiner: oneLiner.trim(),
      outcome: roleValue.trim(),
      inputs: trimmedInput ? [trimmedInput] : [],
      outputs: trimmedOutput ? [trimmedOutput] : [],
      position: computeSmartPosition(),
      createdBy: userName,
    });

    if (!created) {
      return;
    }

    if (inputFromId) {
      const sourceNode = graph.nodes.find((node) => node.id === inputFromId);
      graph.addEdge({
        source: inputFromId,
        target: created.id,
        label: trimmedInput ? trimmedInput.slice(0, 48) : EDGE_TYPE_META[inputType].label,
        whatFlows: trimmedInput,
        outcome: inputEnhancement.trim(),
        type: inputType,
        createdBy: userName,
      });
      if (sourceNode && trimmedInput && !sourceNode.outputs.includes(trimmedInput)) {
        graph.updateNode(sourceNode.id, { outputs: [...sourceNode.outputs, trimmedInput] });
      }
    }

    if (outputToId && outputToId !== created.id) {
      const targetNode = graph.nodes.find((node) => node.id === outputToId);
      graph.addEdge({
        source: created.id,
        target: outputToId,
        label: trimmedOutput ? trimmedOutput.slice(0, 48) : EDGE_TYPE_META[outputType].label,
        whatFlows: trimmedOutput,
        outcome: outputEnhancement.trim(),
        type: outputType,
        createdBy: userName,
      });
      if (targetNode && trimmedOutput && !targetNode.inputs.includes(trimmedOutput)) {
        graph.updateNode(targetNode.id, { inputs: [...targetNode.inputs, trimmedOutput] });
      }
    }

    graph.selectNode(created.id);
    useUiStore.getState().setDetailsOpen(true);
    onClose();
    getViewCommands().focusNodes([created.id]);
    toast.success(`Added role “${created.title}”`);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="create-role-title">Role name *</Label>
          <Input
            id="create-role-title"
            autoFocus
            required
            maxLength={200}
            value={title}
            placeholder="e.g. Technical Team, Product Management"
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="create-role-category">Category</Label>
          <NativeSelect
            id="create-role-category"
            value={category}
            onChange={(event) => setCategory(event.target.value as NodeCategory)}
          >
            {NODE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_META[cat].label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div className="space-y-1">
        <Label>Logo / Custom Image</Label>
        <IconPicker
          icon={icon}
          color={CATEGORY_META[category].color}
          readOnly={false}
          onChange={setIcon}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="create-role-summary">Summary (one-liner)</Label>
        <Input
          id="create-role-summary"
          maxLength={200}
          value={oneLiner}
          placeholder="e.g. Translates customer pain points into technical insights"
          onChange={(event) => setOneLiner(event.target.value)}
        />
      </div>

      <div className="space-y-1">
        <Label htmlFor="create-role-value" className="flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-amber-500" /> Value this role brings
        </Label>
        <Textarea
          id="create-role-value"
          rows={2}
          maxLength={1000}
          value={roleValue}
          placeholder="e.g. Improves product accuracy and reduces customer churn"
          onChange={(event) => setRoleValue(event.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Input from existing role */}
        <section className="space-y-2.5 rounded-lg border bg-sky-500/5 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
            <ArrowDownToLine className="size-3.5" /> Get Input From (Optional)
          </h3>
          <div className="space-y-1">
            <Label htmlFor="create-input-from" className="text-xs">
              Source role
            </Label>
            <NativeSelect
              id="create-input-from"
              value={inputFromId}
              onChange={(event) => setInputFromId(event.target.value)}
            >
              <option value="">None (connect later)</option>
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.title || 'Untitled'}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="create-input-payload" className="text-xs">
              Input received
            </Label>
            <Input
              id="create-input-payload"
              value={inputPayload}
              maxLength={1000}
              placeholder="e.g. Customer tickets & pain points"
              onChange={(event) => setInputPayload(event.target.value)}
            />
          </div>
          {inputFromId && (
            <>
              <div className="space-y-1">
                <Label htmlFor="create-input-type" className="text-xs">
                  Relationship type
                </Label>
                <NativeSelect
                  id="create-input-type"
                  value={inputType}
                  onChange={(event) => setInputType(event.target.value as EdgeType)}
                >
                  {EDGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {EDGE_TYPE_META[type].label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="create-input-enhancement" className="text-xs">
                  How this connection enhances value
                </Label>
                <Input
                  id="create-input-enhancement"
                  value={inputEnhancement}
                  maxLength={1000}
                  placeholder="e.g. Surfaces real user blockers early"
                  onChange={(event) => setInputEnhancement(event.target.value)}
                />
              </div>
            </>
          )}
        </section>

        {/* Output to existing role */}
        <section className="space-y-2.5 rounded-lg border bg-emerald-500/5 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            <ArrowUpFromLine className="size-3.5" /> Send Output To (Optional)
          </h3>
          <div className="space-y-1">
            <Label htmlFor="create-output-to" className="text-xs">
              Target role
            </Label>
            <NativeSelect
              id="create-output-to"
              value={outputToId}
              onChange={(event) => setOutputToId(event.target.value)}
            >
              <option value="">None (connect later)</option>
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.title || 'Untitled'}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="create-output-payload" className="text-xs">
              Output sent
            </Label>
            <Input
              id="create-output-payload"
              value={outputPayload}
              maxLength={1000}
              placeholder="e.g. Technical insights & feasibility"
              onChange={(event) => setOutputPayload(event.target.value)}
            />
          </div>
          {outputToId && (
            <>
              <div className="space-y-1">
                <Label htmlFor="create-output-type" className="text-xs">
                  Relationship type
                </Label>
                <NativeSelect
                  id="create-output-type"
                  value={outputType}
                  onChange={(event) => setOutputType(event.target.value as EdgeType)}
                >
                  {EDGE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {EDGE_TYPE_META[type].label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <Label htmlFor="create-output-enhancement" className="text-xs">
                  How this connection enhances value
                </Label>
                <Input
                  id="create-output-enhancement"
                  value={outputEnhancement}
                  maxLength={1000}
                  placeholder="e.g. Enables data-backed roadmap decisions"
                  onChange={(event) => setOutputEnhancement(event.target.value)}
                />
              </div>
            </>
          )}
        </section>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!title.trim()} className="gap-1.5">
          <Plus className="size-4" /> Create role
        </Button>
      </DialogFooter>
    </form>
  );
}
