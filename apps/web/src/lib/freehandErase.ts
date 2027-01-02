import type { FreehandStroke } from '@flowforge/shared';

/**
 * Partial ("paint-style") erasing of freehand strokes: only the part of a stroke under the eraser
 * is removed, and what is left on either side stays as separate strokes.
 */

type Point = [number, number];

/** Same limit as FreehandStrokeSchema. */
const MAX_STROKE_POINTS = 5000;

/**
 * Adds points along long segments so no two neighbours are further apart than `spacing`; without
 * this a straight Shift-line (two points) could not be cut in the middle. Skipped when it would
 * exceed the saved-point limit.
 */
export function densifyPoints(points: Point[], spacing: number): Point[] {
  if (points.length < 2 || spacing <= 0) return points;
  let extra = 0;
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    extra += Math.max(0, Math.ceil(length / spacing) - 1);
  }
  if (extra === 0 || points.length + extra > MAX_STROKE_POINTS) return points;
  const result: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / spacing));
    for (let step = 1; step < steps; step++) {
      const t = step / steps;
      result.push([
        Math.round((ax + (bx - ax) * t) * 10) / 10,
        Math.round((ay + (by - ay) * t) * 10) / 10,
      ]);
    }
    result.push(points[i]);
  }
  return result;
}

/**
 * Removes the points of `stroke` within `radius` (plus half the line width) of any sample point.
 * Returns null when the eraser does not touch the stroke, otherwise the strokes that remain
 * (possibly none). The first remaining piece keeps the stroke's id; `newId` names the others.
 */
export function eraseStrokePart(
  stroke: FreehandStroke,
  samples: Point[],
  radius: number,
  newId: () => string,
): FreehandStroke[] | null {
  if (samples.length === 0) return null;
  const reach = radius + stroke.width / 2;
  const points = densifyPoints(stroke.points as Point[], Math.max(1, radius / 2));
  const erased = points.map((point) =>
    samples.some((sample) => Math.hypot(point[0] - sample[0], point[1] - sample[1]) <= reach),
  );
  if (!erased.includes(true)) return null;

  const runs: Point[][] = [];
  let current: Point[] = [];
  points.forEach((point, index) => {
    if (erased[index]) {
      if (current.length > 0) runs.push(current);
      current = [];
    } else {
      current.push(point);
    }
  });
  if (current.length > 0) runs.push(current);

  // A single leftover point is too small to see; drop it.
  return runs
    .filter((run) => run.length >= 2)
    .map((run, index) => ({ ...stroke, id: index === 0 ? stroke.id : newId(), points: run }));
}
