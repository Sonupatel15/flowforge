import type { EdgeType, NodeCategory, NodeShape } from './types.js';

export interface CategoryMeta {
  label: string;
  color: string;
  group: 'system' | 'org';
}

export const CATEGORY_META: Record<NodeCategory, CategoryMeta> = {
  client: { label: 'Client & Edge', color: '#0ea5e9', group: 'system' },
  network: { label: 'Network & LB', color: '#06b6d4', group: 'system' },
  compute: { label: 'Compute & API', color: '#6366f1', group: 'system' },
  database: { label: 'Data & Storage', color: '#10b981', group: 'system' },
  messaging: { label: 'Messaging & Queue', color: '#f59e0b', group: 'system' },
  observability: { label: 'Observability', color: '#ec4899', group: 'system' },
  cloud: { label: 'Cloud & Infra', color: '#3b82f6', group: 'system' },
  security: { label: 'Security & IAM', color: '#ef4444', group: 'system' },
  ai: { label: 'AI & ML', color: '#a855f7', group: 'system' },
  revenue: { label: 'Revenue', color: '#10b981', group: 'org' },
  customer: { label: 'Customer', color: '#0ea5e9', group: 'org' },
  product: { label: 'Product', color: '#8b5cf6', group: 'org' },
  delivery: { label: 'Delivery', color: '#f59e0b', group: 'org' },
  engineering: { label: 'Engineering', color: '#6366f1', group: 'org' },
  custom: { label: 'Custom', color: '#64748b', group: 'org' },
};

export interface EdgeTypeMeta {
  label: string;
  color: string;
  group: 'system' | 'org';
}

export const EDGE_TYPE_META: Record<EdgeType, EdgeTypeMeta> = {
  http: { label: 'HTTP / REST', color: '#3b82f6', group: 'system' },
  grpc: { label: 'gRPC / RPC', color: '#6366f1', group: 'system' },
  'async-event': { label: 'Async Event / Queue', color: '#f59e0b', group: 'system' },
  'data-flow': { label: 'SQL / Data Query', color: '#10b981', group: 'system' },
  cache: { label: 'Cache Read/Write', color: '#ec4899', group: 'system' },
  replication: { label: 'Replication / Sync', color: '#06b6d4', group: 'system' },
  auth: { label: 'Auth / Token', color: '#ef4444', group: 'system' },
  'planned-work': { label: 'Planned work', color: '#3b82f6', group: 'org' },
  escalation: { label: 'Escalation', color: '#ef4444', group: 'org' },
  feedback: { label: 'Feedback', color: '#f59e0b', group: 'org' },
  bug: { label: 'Bug', color: '#f97316', group: 'org' },
  revenue: { label: 'Revenue', color: '#10b981', group: 'org' },
  custom: { label: 'Custom', color: '#94a3b8', group: 'org' },
};

export interface ShapeMeta {
  label: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const NODE_SHAPE_META: Record<NodeShape, ShapeMeta> = {
  card: { label: 'Rich Card', defaultWidth: 276, defaultHeight: 150 },
  rectangle: { label: 'Rectangle', defaultWidth: 200, defaultHeight: 96 },
  diamond: { label: 'Decision', defaultWidth: 168, defaultHeight: 148 },
  cylinder: { label: 'Database', defaultWidth: 180, defaultHeight: 112 },
  pill: { label: 'Start / End', defaultWidth: 190, defaultHeight: 72 },
  hexagon: { label: 'Service', defaultWidth: 196, defaultHeight: 108 },
  circle: { label: 'Circle', defaultWidth: 136, defaultHeight: 136 },
  sticky: { label: 'Sticky Note', defaultWidth: 220, defaultHeight: 180 },
  text: { label: 'Text Label', defaultWidth: 200, defaultHeight: 48 },
  frame: { label: 'Group Frame', defaultWidth: 460, defaultHeight: 320 },
  image: { label: 'Image', defaultWidth: 280, defaultHeight: 200 },
  code: { label: 'Code Block', defaultWidth: 300, defaultHeight: 180 },
  table: { label: 'DB Table (ER)', defaultWidth: 250, defaultHeight: 190 },
  lane: { label: 'Swimlane', defaultWidth: 1200, defaultHeight: 220 },
};

export const DEFAULT_NODE_ICON = 'Circle';

export function resolveNodeColor(category: NodeCategory, override: string | null): string {
  if (override) {
    return override;
  }
  return CATEGORY_META[category]?.color ?? '#64748b';
}

export function resolveEdgeColor(type: EdgeType, override?: string | null): string {
  if (override) {
    return override;
  }
  return EDGE_TYPE_META[type]?.color ?? '#94a3b8';
}
