import type { EdgeRouting } from '@flowforge/shared';

/** Short names for each connection line shape, shared by every picker. */
export const EDGE_ROUTING_LABELS: Record<EdgeRouting, string> = {
  bezier: 'Curved',
  smoothstep: 'Elbow',
  straight: 'Straight',
  'l-shape': 'L-shape',
  'z-shape': 'Z-shape',
  smart: 'Smart',
};

export const EDGE_ROUTING_DESCRIPTIONS: Record<EdgeRouting, string> = {
  bezier: 'Smooth curve',
  smoothstep: 'Right angles with rounded steps',
  straight: 'Direct line',
  'l-shape': 'One bend · drag to flip the corner',
  'z-shape': 'Two bends · drag the middle segment',
  smart: 'Right angles that go around other cards',
};
