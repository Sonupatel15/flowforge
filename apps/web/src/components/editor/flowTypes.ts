import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import type { Edge, Node } from '@xyflow/react';

import type { FailureState } from '@/lib/whatIf';

export interface RoleNodeData extends Record<string, unknown> {
  role: RoleNode;
  dimmed: boolean;
  readOnly: boolean;
  isConnectSource?: boolean;
  failureState?: FailureState | null;
}

export interface ConnectionEdgeData extends Record<string, unknown> {
  connection: ConnectionEdge;
  dimmed: boolean;
  readOnly?: boolean;
  broken?: boolean;
  /** ±1 when another connection runs the opposite way between the same two cards; else 0. */
  parallelSide?: number;
}

export type RoleFlowNode = Node<RoleNodeData, 'role'>;
export type ConnectionFlowEdge = Edge<ConnectionEdgeData, 'connection'>;
