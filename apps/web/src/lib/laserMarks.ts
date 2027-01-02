import type { Position } from '@flowforge/shared';

import type { LaserTarget } from '@/store/laserStore';

/** Whether a drawn line ends near where it started (a circle / loop rather than a stroke). */
export function isClosedStroke(points: Position[], closeDistance: number): boolean {
  if (points.length < 4) return false;
  const first = points[0];
  const last = points[points.length - 1];
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return (
    Math.hypot(last.x - first.x, last.y - first.y) <= closeDistance && length > closeDistance * 3
  );
}

/**
 * The card or arrow under a screen point, read from the elements stacked there (React Flow tags
 * both with `data-id`). Cards win over arrows, the way clicks work on the canvas.
 */
export function targetAtPoint(elements: Element[]): LaserTarget | null {
  let edge: LaserTarget | null = null;
  for (const element of elements) {
    const node = element.closest('.react-flow__node');
    const id = node?.getAttribute('data-id');
    if (id) return { kind: 'node', id };
    if (!edge) {
      const edgeId = element.closest('.react-flow__edge')?.getAttribute('data-id');
      if (edgeId) edge = { kind: 'edge', id: edgeId };
    }
  }
  return edge;
}

/** Time left until `expiresAt`, as m:ss. */
export function formatRemaining(expiresAt: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
