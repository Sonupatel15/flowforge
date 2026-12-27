import type { BoardSummary, CustomEdgeType, CustomNodeType } from '@flowforge/shared';
import { CATEGORY_META, EDGE_TYPE_META, EDGE_TYPES, NODE_CATEGORIES } from '@flowforge/shared';
import { Plus, Shapes, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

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
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  copyCustomTypesToAllSheets,
  importCustomTypesFromSheet,
  saveCustomTypes,
} from '@/lib/actions';
import { api } from '@/lib/api';
import { createTypeId } from '@/lib/customTypes';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Create, edit and share the sheet's own node and connection types. */
export function CustomTypesDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.customTypesOpen);
  const setOpen = useUiStore((state) => state.setCustomTypesOpen);
  const boardId = useGraphStore((state) => state.boardId);
  const savedNodeTypes = useGraphStore((state) => state.customNodeTypes);
  const savedEdgeTypes = useGraphStore((state) => state.customEdgeTypes);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const [nodeTypes, setNodeTypes] = useState<CustomNodeType[]>([]);
  const [edgeTypes, setEdgeTypes] = useState<CustomEdgeType[]>([]);
  const [otherSheets, setOtherSheets] = useState<BoardSummary[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNodeTypes(savedNodeTypes);
    setEdgeTypes(savedEdgeTypes);
    let cancelled = false;
    api
      .listBoards()
      .then((boards) => {
        if (!cancelled) setOtherSheets(boards.filter((board) => board.id !== boardId));
      })
      .catch(() => setOtherSheets([]));
    return () => {
      cancelled = true;
    };
  }, [open, savedNodeTypes, savedEdgeTypes, boardId]);

  const invalid =
    nodeTypes.some((type) => !type.label.trim() || !HEX.test(type.color)) ||
    edgeTypes.some((type) => !type.label.trim() || !HEX.test(type.color));

  function addNodeType(): void {
    const label = 'New role type';
    setNodeTypes((current) => [
      ...current,
      {
        id: createTypeId(
          label,
          current.map((type) => type.id),
        ),
        label,
        color: '#8b5cf6',
        icon: 'Users',
        baseCategory: 'custom',
      },
    ]);
  }

  function addEdgeType(): void {
    const label = 'New connection type';
    setEdgeTypes((current) => [
      ...current,
      {
        id: createTypeId(
          label,
          current.map((type) => type.id),
        ),
        label,
        color: '#14b8a6',
        baseType: 'custom',
      },
    ]);
  }

  function patchNodeType(id: string, patch: Partial<CustomNodeType>): void {
    setNodeTypes((current) =>
      current.map((type) => (type.id === id ? { ...type, ...patch } : type)),
    );
  }

  function patchEdgeType(id: string, patch: Partial<CustomEdgeType>): void {
    setEdgeTypes((current) =>
      current.map((type) => (type.id === id ? { ...type, ...patch } : type)),
    );
  }

  async function handleSave(): Promise<void> {
    setSaving(true);
    try {
      const trimmedNodes = nodeTypes.map((type) => ({ ...type, label: type.label.trim() }));
      const trimmedEdges = edgeTypes.map((type) => ({ ...type, label: type.label.trim() }));
      if (await saveCustomTypes(trimmedNodes, trimmedEdges)) setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  const usage = (id: string, kind: 'node' | 'edge'): number =>
    kind === 'node'
      ? nodes.filter((node) => node.customType === id).length
      : edges.filter((edge) => edge.customType === id).length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[86vh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Shapes className="size-5 text-primary" />
            Custom Types
          </DialogTitle>
          <DialogDescription>
            Define this sheet&apos;s own role / component types and connection types. Each one
            builds on a base category or connection type, so filters, previews, health checks and
            exports keep working. Changing a type updates every node or connection that uses it.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="nodes" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="w-full">
            <TabsTrigger value="nodes">Role / node types ({nodeTypes.length})</TabsTrigger>
            <TabsTrigger value="edges">Connection types ({edgeTypes.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="nodes" className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {nodeTypes.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No custom node types yet — e.g. “Data Warehouse”, “Partner Agency”, “AI Agent”.
              </p>
            )}
            {nodeTypes.map((type) => (
              <div
                key={type.id}
                className="grid grid-cols-[auto_1fr_auto] items-end gap-2 rounded-lg border bg-card p-2.5"
              >
                <div className="w-28">
                  <span className="mb-1 block text-[11px] font-medium text-muted-foreground">
                    Icon
                  </span>
                  <IconPicker
                    icon={type.icon || 'Circle'}
                    color={type.color}
                    readOnly={false}
                    onChange={(icon) => patchNodeType(type.id, { icon })}
                  />
                </div>
                <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Name
                    </span>
                    <Input
                      value={type.label}
                      maxLength={60}
                      className="h-8 text-xs"
                      aria-invalid={!type.label.trim()}
                      onChange={(e) => patchNodeType(type.id, { label: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Colour
                    </span>
                    <input
                      type="color"
                      value={type.color}
                      className="h-8 w-10 cursor-pointer rounded border bg-transparent"
                      aria-label={`${type.label} colour`}
                      onChange={(e) => patchNodeType(type.id, { color: e.target.value })}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Based on
                    </span>
                    <NativeSelect
                      value={type.baseCategory}
                      className="h-8 text-xs"
                      onChange={(e) =>
                        patchNodeType(type.id, {
                          baseCategory: e.target.value as CustomNodeType['baseCategory'],
                        })
                      }
                    >
                      {NODE_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {CATEGORY_META[category].label}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[10px] text-muted-foreground">
                    used by {usage(type.id, 'node')}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${type.label}`}
                    onClick={() => setNodeTypes((c) => c.filter((t) => t.id !== type.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addNodeType}>
              <Plus /> Add node type
            </Button>
          </TabsContent>

          <TabsContent value="edges" className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {edgeTypes.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                No custom connection types yet — e.g. “Webhook”, “Approval”, “Contract”.
              </p>
            )}
            {edgeTypes.map((type) => (
              <div
                key={type.id}
                className="grid grid-cols-[1fr_auto_1fr_auto] items-end gap-2 rounded-lg border bg-card p-2.5"
              >
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">Name</span>
                  <Input
                    value={type.label}
                    maxLength={60}
                    className="h-8 text-xs"
                    aria-invalid={!type.label.trim()}
                    onChange={(e) => patchEdgeType(type.id, { label: e.target.value })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Colour
                  </span>
                  <input
                    type="color"
                    value={type.color}
                    className="h-8 w-10 cursor-pointer rounded border bg-transparent"
                    aria-label={`${type.label} colour`}
                    onChange={(e) => patchEdgeType(type.id, { color: e.target.value })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    Based on (drives previews)
                  </span>
                  <NativeSelect
                    value={type.baseType}
                    className="h-8 text-xs"
                    onChange={(e) =>
                      patchEdgeType(type.id, {
                        baseType: e.target.value as CustomEdgeType['baseType'],
                      })
                    }
                  >
                    {EDGE_TYPES.map((edgeType) => (
                      <option key={edgeType} value={edgeType}>
                        {EDGE_TYPE_META[edgeType].label}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[10px] text-muted-foreground">
                    used by {usage(type.id, 'edge')}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${type.label}`}
                    onClick={() => setEdgeTypes((c) => c.filter((t) => t.id !== type.id))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addEdgeType}>
              <Plus /> Add connection type
            </Button>
          </TabsContent>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
          <span className="text-muted-foreground">Share across sheets:</span>
          <Button
            variant="outline"
            size="sm"
            disabled={otherSheets.length === 0}
            onClick={() => void copyCustomTypesToAllSheets()}
            title="Saved types of this sheet are added to every other sheet"
          >
            Copy saved types to all sheets
          </Button>
          {otherSheets.length > 0 && (
            <NativeSelect
              value=""
              className="h-8 w-56 text-xs"
              aria-label="Add custom types from another sheet"
              onChange={(e) => {
                if (e.target.value) void importCustomTypesFromSheet(e.target.value);
              }}
            >
              <option value="">Add types from sheet…</option>
              {otherSheets.map((sheet) => (
                <option key={sheet.id} value={sheet.id}>
                  {sheet.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={() => void handleSave()} disabled={saving || invalid}>
            {saving ? 'Saving…' : 'Save types'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
