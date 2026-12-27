import type { XYPosition } from '@xyflow/react';
import { useEffect, useMemo } from 'react';
import { create } from 'zustand';

import { type Bridge, computeBridges, type EdgePolyline } from './edgeGeometry';

/**
 * Shared registry of the drawn polylines of straight and right-angled connections, so each line
 * can tell where it crosses the others. Curved lines are not registered and never get hops.
 */
interface EdgeLinesState {
  lines: Record<string, XYPosition[]>;
}

const useEdgeLinesStore = create<EdgeLinesState>(() => ({ lines: {} }));

// Lines publish from effects; batch them so one render pass causes one registry update.
const pending = new Map<string, XYPosition[] | null>();
let flushScheduled = false;

function flushPending(): void {
  flushScheduled = false;
  if (pending.size === 0) return;
  const lines = { ...useEdgeLinesStore.getState().lines };
  for (const [id, points] of pending) {
    if (points) {
      lines[id] = points;
    } else {
      delete lines[id];
    }
  }
  pending.clear();
  useEdgeLinesStore.setState({ lines });
}

function publishLine(id: string, points: XYPosition[] | null): void {
  pending.set(id, points);
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushPending);
  }
}

// All crossings are worked out once per registry change, then each line reads its own hops.
let cachedLines: Record<string, XYPosition[]> | null = null;
let cachedBridges = new Map<string, string>();

function bridgesKeyFor(lines: Record<string, XYPosition[]>, id: string): string {
  if (lines !== cachedLines) {
    const all: EdgePolyline[] = Object.entries(lines).map(([lineId, points]) => ({
      id: lineId,
      points,
    }));
    cachedBridges = new Map(
      all.map((line) => [
        line.id,
        computeBridges(line, all)
          .map((bridge) => `${bridge.segment}:${bridge.x}:${bridge.y}`)
          .join(';'),
      ]),
    );
    cachedLines = lines;
  }
  return cachedBridges.get(id) ?? '';
}

function pointsKey(points: XYPosition[] | null): string {
  return points ? points.map((point) => `${point.x},${point.y}`).join(' ') : '';
}

/**
 * Registers this connection's polyline (null = curved / not drawn) and returns the hops it should
 * draw where it crosses other registered lines. Does nothing while `enabled` is false.
 */
export function useEdgeBridges(
  id: string,
  points: XYPosition[] | null,
  enabled: boolean,
): Bridge[] {
  const key = enabled ? pointsKey(points) : '';
  useEffect(() => {
    if (!key) {
      publishLine(id, null);
      return;
    }
    publishLine(
      id,
      key.split(' ').map((pair) => {
        const [x, y] = pair.split(',').map(Number);
        return { x, y };
      }),
    );
  }, [id, key]);
  useEffect(() => () => publishLine(id, null), [id]);

  const bridgesKey = useEdgeLinesStore((state) => (key ? bridgesKeyFor(state.lines, id) : ''));
  return useMemo(
    () =>
      bridgesKey
        ? bridgesKey.split(';').map((part) => {
            const [segment, x, y] = part.split(':').map(Number);
            return { segment, x, y };
          })
        : [],
    [bridgesKey],
  );
}
