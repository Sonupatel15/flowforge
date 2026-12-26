import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

export interface GraphSnapshot {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}
