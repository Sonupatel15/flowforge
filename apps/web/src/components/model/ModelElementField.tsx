import type { RoleNode } from '@flowforge/shared';
import { Boxes, RefreshCcw, Unlink } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Field } from '@/components/details/Field';
import { Button } from '@/components/ui/button';
import {
  makeModelElement,
  syncModelElementFromNode,
  unlinkModelElement,
} from '@/lib/actions/model';
import { isDraftLink, modelKeyOf } from '@/lib/model/modelElements';
import { useGraphStore } from '@/store/graphStore';

import { useWorkbook } from './useWorkbook';

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** Details-panel row: is this node a shared model element, where else it appears, make/unlink/sync. */
export function ModelElementField({
  role,
  readOnly,
}: {
  role: RoleNode;
  readOnly: boolean;
}): React.JSX.Element {
  const boardId = useGraphStore((state) => state.boardId);
  const modelId = modelKeyOf(role);
  const { boards, loading } = useWorkbook(modelId !== null);
  const [syncing, setSyncing] = useState(false);

  const usage = useMemo(() => {
    let otherSheets = 0;
    let otherCopies = 0;
    if (!modelId) return { otherSheets, otherCopies };
    for (const board of boards) {
      if (board.draftOf && board.id !== boardId) continue;
      const copies = board.nodes.filter(
        (node) => node.id !== role.id && modelKeyOf(node) === modelId,
      ).length;
      if (copies === 0) continue;
      otherCopies += copies;
      if (board.id !== boardId) otherSheets += 1;
    }
    return { otherSheets, otherCopies };
  }, [boards, boardId, modelId, role.id]);

  async function handleSync(): Promise<void> {
    setSyncing(true);
    await syncModelElementFromNode(role.id);
    setSyncing(false);
  }

  if (isDraftLink(role.modelId)) {
    return (
      <Field id="node-model-element" label="Model element">
        <p id="node-model-element" className="text-xs text-muted-foreground">
          Draft copy of an item on the original sheet; compare and merge it from Architecture →
          Drafts.
        </p>
      </Field>
    );
  }

  let status = 'Not shared with other sheets.';
  if (modelId && loading && boards.length === 0) {
    status = 'Shared model element…';
  } else if (modelId && usage.otherCopies === 0) {
    status = 'Shared model element, not placed anywhere else yet.';
  } else if (modelId) {
    status = `Shared model element: ${plural(usage.otherCopies, 'other copy')} on ${plural(
      usage.otherSheets,
      'other sheet',
    )}.`;
  }

  return (
    <Field
      id="node-model-element"
      label="Model element"
      hint={modelId ? undefined : 'Share this component so other sheets can place and sync it.'}
    >
      <div className="space-y-1.5">
        <p id="node-model-element" className="text-xs text-muted-foreground">
          {status}
        </p>
        {!readOnly && (
          <div className="flex flex-wrap gap-1.5">
            {!modelId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => makeModelElement(role.id)}
              >
                <Boxes /> Make model element
              </Button>
            )}
            {modelId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncing}
                title="Copy title, description, one-liner, category, icon and tags to every copy"
                onClick={() => void handleSync()}
              >
                <RefreshCcw /> Sync copies
              </Button>
            )}
            {modelId && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => unlinkModelElement(role.id)}
              >
                <Unlink /> Unlink
              </Button>
            )}
          </div>
        )}
      </div>
    </Field>
  );
}
