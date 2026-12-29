import { type OnNodeDrag, useReactFlow } from '@xyflow/react';
import { type Dispatch, type SetStateAction, useCallback, useRef, useState } from 'react';
import { toast } from 'sonner';

import { fitSwimlanes, renderedSizeOf } from '@/lib/actions';
import { carriedNodeIds } from '@/lib/containers';
import { createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import type { GuideLines } from './AlignmentGuides';
import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';
import { computeSpacing, type SpacingBox } from './spacingGuides';

/** Distance (screen px) within which a dragged node's edge or centre lines up with another node. */
const ALIGN_THRESHOLD_PX = 6;
export const NO_GUIDES: GuideLines = { x: null, y: null };

/** Left / centre / right (or top / middle / bottom) lines of a node, in flow coordinates. */
function alignmentLines(start: number, size: number): number[] {
  return [start, start + size / 2, start + size];
}

/** Finds the line of `candidates` closest to one of `own`, within `threshold`. */
function closestAlignment(own: number[], candidates: number[], threshold: number): number | null {
  let best: number | null = null;
  let bestDistance = threshold;
  for (const line of own) {
    for (const candidate of candidates) {
      const distance = Math.abs(candidate - line);
      if (distance <= bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best;
}

interface NodeDragHandlers {
  alignGuides: GuideLines;
  handleNodeDragStart: OnNodeDrag<RoleFlowNode>;
  handleNodeDrag: OnNodeDrag<RoleFlowNode>;
  handleNodeDragStop: OnNodeDrag<RoleFlowNode>;
}

/**
 * Node dragging on the canvas: grouped siblings and container contents follow the dragged node,
 * alignment and equal-spacing guides (snapped on drop), and Alt+drag to drop copies.
 */
export function useNodeDragHandlers(
  readOnly: boolean,
  setFlowNodes: Dispatch<SetStateAction<RoleFlowNode[]>>,
): NodeDragHandlers {
  const reactFlow = useReactFlow<RoleFlowNode, ConnectionFlowEdge>();
  const [alignGuides, setAlignGuides] = useState<GuideLines>(NO_GUIDES);
  /** Alt+drag: where the dragged items started, so copies are dropped and the originals stay. */
  const cloneDragRef = useRef<Map<string, { x: number; y: number }> | null>(null);
  /** Equal-spacing position found during the current single-node drag (applied on drop). */
  const spacingSnapRef = useRef<{ x: number | null; y: number | null } | null>(null);
  const frameDragStartRef = useRef<{
    frameId: string;
    startPos: { x: number; y: number };
    childOrigins: Array<{ id: string; x: number; y: number }>;
  } | null>(null);

  const handleNodeDragStart: OnNodeDrag<RoleFlowNode> = useCallback(
    (event, node, draggedNodes): void => {
      const allNodes = useGraphStore.getState().nodes;
      spacingSnapRef.current = null;
      const movingIds = new Set(draggedNodes.map((dragged) => dragged.id));
      movingIds.add(node.id);

      // Grouped siblings (Ctrl+G) travel with any dragged member of their group.
      const groupIds = new Set(
        allNodes.filter((n) => movingIds.has(n.id) && n.groupId).map((n) => n.groupId as string),
      );
      const followerIds = new Set<string>();
      for (const n of allNodes) {
        if (!movingIds.has(n.id) && !n.locked && n.groupId && groupIds.has(n.groupId)) {
          followerIds.add(n.id);
        }
      }
      // Frames and swimlanes (also nested ones) carry the unlocked items inside them.
      const carried = carriedNodeIds([...movingIds, ...followerIds], allNodes, renderedSizeOf());
      for (const id of carried) {
        followerIds.add(id);
      }

      if (followerIds.size > 0) {
        frameDragStartRef.current = {
          frameId: node.id,
          startPos: { x: node.position.x, y: node.position.y },
          childOrigins: allNodes
            .filter((n) => followerIds.has(n.id))
            .map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })),
        };
      } else {
        frameDragStartRef.current = null;
      }
      // Alt (Option) while dragging drops a copy and leaves the originals where they were.
      if (event.altKey && !readOnly) {
        const cloneIds = new Set([...movingIds, ...followerIds]);
        cloneDragRef.current = new Map(
          allNodes
            .filter((n) => cloneIds.has(n.id))
            .map((n) => [n.id, { x: n.position.x, y: n.position.y }]),
        );
      } else {
        cloneDragRef.current = null;
      }
    },
    [readOnly],
  );

  const handleNodeDrag: OnNodeDrag<RoleFlowNode> = useCallback(
    (_event, dragged, draggedNodes): void => {
      const draggedIds = new Set(draggedNodes.map((node) => node.id));

      // Nodes inside a dragged frame follow it live, not only when the drag ends.
      const frameDrag = frameDragStartRef.current;
      if (frameDrag && frameDrag.frameId === dragged.id && frameDrag.childOrigins.length > 0) {
        const dx = dragged.position.x - frameDrag.startPos.x;
        const dy = dragged.position.y - frameDrag.startPos.y;
        const origins = new Map(frameDrag.childOrigins.map((child) => [child.id, child]));
        setFlowNodes((current) =>
          current.map((node) => {
            const origin = origins.get(node.id);
            if (!origin || draggedIds.has(node.id)) {
              return node;
            }
            return { ...node, position: { x: origin.x + dx, y: origin.y + dy } };
          }),
        );
      }

      // Alignment and spacing guides only make sense when a single node is dragged.
      if (draggedNodes.length !== 1) {
        spacingSnapRef.current = null;
        setAlignGuides((current) => (current === NO_GUIDES ? current : NO_GUIDES));
        return;
      }
      const threshold = ALIGN_THRESHOLD_PX / reactFlow.getViewport().zoom;
      const width = dragged.measured?.width ?? 0;
      const height = dragged.measured?.height ?? 0;
      const ownX = alignmentLines(dragged.position.x, width);
      const ownY = alignmentLines(dragged.position.y, height);
      const candidatesX: number[] = [];
      const candidatesY: number[] = [];
      const neighbours: SpacingBox[] = [];
      for (const other of reactFlow.getNodes()) {
        if (draggedIds.has(other.id) || frameDrag?.childOrigins.some((c) => c.id === other.id)) {
          continue;
        }
        const otherWidth = other.measured?.width ?? 0;
        const otherHeight = other.measured?.height ?? 0;
        candidatesX.push(...alignmentLines(other.position.x, otherWidth));
        candidatesY.push(...alignmentLines(other.position.y, otherHeight));
        const shape = other.data.role.shape;
        if (shape !== 'lane' && shape !== 'frame') {
          neighbours.push({
            x: other.position.x,
            y: other.position.y,
            width: otherWidth,
            height: otherHeight,
          });
        }
      }
      const x = closestAlignment(ownX, candidatesX, threshold);
      const y = closestAlignment(ownY, candidatesY, threshold);
      const spacing =
        dragged.data.role.shape === 'lane' || dragged.data.role.shape === 'frame'
          ? { gaps: [], snap: { x: null, y: null } }
          : computeSpacing(
              { x: dragged.position.x, y: dragged.position.y, width, height },
              neighbours,
              threshold,
            );
      spacingSnapRef.current = spacing.snap;
      setAlignGuides(
        x === null && y === null && spacing.gaps.length === 0
          ? NO_GUIDES
          : { x, y, gaps: spacing.gaps },
      );
    },
    [reactFlow, setFlowNodes],
  );

  const handleNodeDragStop: OnNodeDrag<RoleFlowNode> = useCallback(
    (_event, draggedNode, draggedNodes): void => {
      setAlignGuides(NO_GUIDES);
      const positions: Record<string, { x: number; y: number }> = Object.fromEntries(
        draggedNodes.map((node) => [
          node.id,
          { x: Math.round(node.position.x), y: Math.round(node.position.y) },
        ]),
      );
      // Dropped close to equal spacing between two neighbours: make it exact.
      const snap = spacingSnapRef.current;
      spacingSnapRef.current = null;
      if (snap && draggedNodes.length === 1 && positions[draggedNode.id]) {
        positions[draggedNode.id] = {
          x: snap.x ?? positions[draggedNode.id].x,
          y: snap.y ?? positions[draggedNode.id].y,
        };
      }

      // Move child nodes inside a dragged Frame together
      const frameDrag = frameDragStartRef.current;
      if (frameDrag && frameDrag.frameId === draggedNode.id && frameDrag.childOrigins.length > 0) {
        const dx = Math.round(draggedNode.position.x - frameDrag.startPos.x);
        const dy = Math.round(draggedNode.position.y - frameDrag.startPos.y);
        for (const child of frameDrag.childOrigins) {
          if (!positions[child.id]) {
            positions[child.id] = { x: child.x + dx, y: child.y + dy };
          }
        }
      }
      frameDragStartRef.current = null;

      const cloneOrigins = cloneDragRef.current;
      cloneDragRef.current = null;
      if (cloneOrigins && cloneOrigins.size > 0) {
        const graph = useGraphStore.getState();
        const originals = graph.nodes.filter((n) => cloneOrigins.has(n.id) && positions[n.id]);
        const ids = new Set(originals.map((n) => n.id));
        const userName = useUiStore.getState().userName;
        // Copies form their own groups instead of joining the originals' groups.
        const groupIds = new Map<string, string>();
        const copyGroupId = (groupId: string | null | undefined): string | null => {
          if (!groupId) return null;
          if (!groupIds.has(groupId)) groupIds.set(groupId, createId());
          return groupIds.get(groupId) ?? null;
        };
        graph.insertElements(
          originals.map(({ boardId: _b, updatedAt: _u, ...n }) => ({
            ...n,
            position: positions[n.id],
            locked: false,
            groupId: copyGroupId(n.groupId),
            createdBy: userName,
          })),
          graph.edges
            .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
            .map(({ boardId: _b, updatedAt: _u, ...edge }) => ({ ...edge, createdBy: userName })),
        );
        // The originals were never moved in the store; put their cards back.
        setFlowNodes((current) =>
          current.map((n) => {
            const origin = cloneOrigins.get(n.id);
            return origin ? { ...n, position: origin } : n;
          }),
        );
        toast(`Duplicated ${originals.length} item${originals.length === 1 ? '' : 's'}`, {
          action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
        });
        return;
      }

      useGraphStore.getState().moveNodes(positions);
      // A node dropped into a lane makes the lane grow; stacked lanes realign.
      fitSwimlanes();
    },
    [setFlowNodes],
  );

  return { alignGuides, handleNodeDragStart, handleNodeDrag, handleNodeDragStop };
}
