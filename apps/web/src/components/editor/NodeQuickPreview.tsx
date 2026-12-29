import { useReactFlow, useViewport } from '@xyflow/react';
import { ArrowDownToLine, ArrowUpFromLine, ExternalLink, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { openLinkedBoard } from '@/lib/actions';
import { useGraphStore } from '@/store/graphStore';

import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';

const GAP = 12;
const MARGIN = 8;
const DESCRIPTION_EXCERPT = 280;
const MAX_LIST_ITEMS = 6;

interface NodeQuickPreviewProps {
  nodeId: string;
  onClose: () => void;
}

function excerpt(markdown: string): string {
  const plain = markdown
    .replace(/[#*_>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > DESCRIPTION_EXCERPT ? `${plain.slice(0, DESCRIPTION_EXCERPT)}…` : plain;
}

function PreviewList({
  label,
  items,
  icon: Icon,
}: {
  label: string;
  items: string[];
  icon: typeof ArrowDownToLine;
}): React.JSX.Element | null {
  if (items.length === 0) {
    return null;
  }
  const shown = items.slice(0, MAX_LIST_ITEMS);
  return (
    <div className="min-w-0 flex-1">
      <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className="size-3" aria-hidden /> {label}
      </div>
      <ul className="space-y-0.5">
        {shown.map((item, index) => (
          <li key={`${index}-${item}`} className="truncate">
            {item}
          </li>
        ))}
        {items.length > shown.length && (
          <li className="text-muted-foreground">+{items.length - shown.length} more</li>
        )}
      </ul>
    </div>
  );
}

/**
 * Read-only popover with a node's key details, opened with Space on the selected node. Escape
 * (or Space again) closes it; it follows the node while the canvas pans and zooms.
 */
export function NodeQuickPreview({
  nodeId,
  onClose,
}: NodeQuickPreviewProps): React.JSX.Element | null {
  const role = useGraphStore((state) => state.nodes.find((node) => node.id === nodeId));
  const reactFlow = useReactFlow<RoleFlowNode, ConnectionFlowEdge>();
  // Re-render on pan and zoom so the popover stays next to the node.
  const viewport = useViewport();
  const panelRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  // Capture phase, so Escape closes the preview without also clearing the selection.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const internal = reactFlow.getInternalNode(nodeId);
    if (!panel || !internal) {
      setPosition(null);
      return;
    }
    const topLeft = reactFlow.flowToScreenPosition(internal.internals.positionAbsolute);
    const nodeWidth = (internal.measured.width ?? 0) * viewport.zoom;
    const { width, height } = panel.getBoundingClientRect();
    // Right of the node when there is room, otherwise left of it.
    let left = topLeft.x + nodeWidth + GAP;
    if (left + width > window.innerWidth - MARGIN) {
      left = topLeft.x - width - GAP;
    }
    setPosition({
      left: Math.max(MARGIN, Math.min(left, window.innerWidth - width - MARGIN)),
      top: Math.max(MARGIN, Math.min(topLeft.y, window.innerHeight - height - MARGIN)),
    });
  }, [reactFlow, nodeId, viewport, role]);

  if (!role) {
    return null;
  }
  const description = excerpt(role.description);
  const linkedBoardId = role.linkedBoardId ?? null;

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label={`Quick preview of ${role.title}`}
      data-export-ignore="true"
      className="fixed z-40 w-72 space-y-2 rounded-xl border bg-popover p-3 text-xs text-popover-foreground shadow-xl"
      style={position ?? { left: -9999, top: -9999 }}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-semibold">{role.title || 'Untitled'}</h3>
        <button
          type="button"
          aria-label="Close quick preview"
          onClick={onClose}
          className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {role.oneLiner.trim() && <p className="font-medium text-foreground/90">{role.oneLiner}</p>}
      {description && <p className="text-muted-foreground">{description}</p>}
      {(role.inputs.length > 0 || role.outputs.length > 0) && (
        <div className="flex gap-3">
          <PreviewList label="Inputs" items={role.inputs} icon={ArrowDownToLine} />
          <PreviewList label="Outputs" items={role.outputs} icon={ArrowUpFromLine} />
        </div>
      )}
      {role.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {role.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium">
              {tag}
            </span>
          ))}
        </div>
      )}
      {linkedBoardId && (
        <button
          type="button"
          onClick={() => void openLinkedBoard(linkedBoardId)}
          className="flex items-center gap-1 font-medium text-primary hover:underline"
        >
          <ExternalLink className="size-3" aria-hidden />
          {linkedBoardId.startsWith('name:')
            ? `Open linked sheet “${linkedBoardId.slice(5)}”`
            : 'Open linked sheet'}
        </button>
      )}
      <p className="border-t pt-1.5 text-[10px] text-muted-foreground">
        Space or Esc to close · Enter for full details
      </p>
    </div>
  );
}
