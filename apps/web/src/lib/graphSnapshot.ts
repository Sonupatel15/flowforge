import type { ConnectionEdge, RoleNode } from '@orgflow/shared';

export interface GraphSnapshot {
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}
