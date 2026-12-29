/** Moving the viewport and selection: reveal, keyboard navigation and screen reader announcements. */
import type { RoleNode } from '@flowforge/shared';

import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { type NavDirection, nearestNodeInDirection, stepFlowOrder } from '../keyboardNav';
import { laneForNode } from '../swimlanes';
import { getViewCommands } from '../viewCommands';
import { renderedSizeOf } from './editing';

export function revealNode(nodeId: string): void {
  useGraphStore.getState().selectNode(nodeId);
  useUiStore.getState().setDetailsOpen(true);
  getViewCommands().focusNodes([nodeId]);
}

const ANNOUNCER_ID = 'flowforge-announcer';

/** Reads a short message to screen readers through the app's polite live region. */
export function announce(message: string): void {
  const region = document.getElementById(ANNOUNCER_ID);
  if (region) {
    region.textContent = message;
  }
}

/** Keyboard navigation: selects the nearest node in a direction and brings it into view. */
export function selectNodeInDirection(direction: NavDirection): void {
  const { nodes, selection } = useGraphStore.getState();
  const next = nearestNodeInDirection(
    nodes,
    selection.nodeIds[0] ?? null,
    direction,
    renderedSizeOf(),
  );
  if (!next) {
    announce(`Nothing further ${direction}.`);
    return;
  }
  selectAndAnnounce(next);
}

/** Tab / Shift+Tab: selects the next (or previous) node in flow order and brings it into view. */
export function selectNodeInFlowOrder(backwards: boolean): void {
  const { nodes, edges, selection } = useGraphStore.getState();
  const next = stepFlowOrder(nodes, edges, selection.nodeIds[0] ?? null, backwards);
  if (!next) {
    announce('There are no items to move to on this sheet.');
    return;
  }
  selectAndAnnounce(next);
}

function selectAndAnnounce(node: RoleNode): void {
  const { nodes, edges, selectNode } = useGraphStore.getState();
  selectNode(node.id);
  getViewCommands().focusNodes([node.id]);
  const outgoing = edges.filter((edge) => edge.source === node.id).length;
  const incoming = edges.filter((edge) => edge.target === node.id).length;
  const lane = laneForNode(node, nodes);
  announce(
    `${node.title}. ${node.oneLiner ? `${node.oneLiner}. ` : ''}${lane ? `In ${lane.title}. ` : ''}${incoming} incoming, ${outgoing} outgoing connections.`,
  );
}

export function revealEdge(edgeId: string): void {
  const edge = useGraphStore.getState().edges.find((candidate) => candidate.id === edgeId);
  if (!edge) {
    return;
  }
  useGraphStore.getState().selectEdge(edgeId);
  useUiStore.getState().setDetailsOpen(true);
  getViewCommands().focusNodes([edge.source, edge.target]);
}
