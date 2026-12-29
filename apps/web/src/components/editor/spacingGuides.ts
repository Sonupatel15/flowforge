import type { GapMarker } from './AlignmentGuides';

export interface SpacingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpacingResult {
  gaps: GapMarker[];
  /** Position that makes the gaps on both sides equal, when the dragged box is close to it. */
  snap: { x: number | null; y: number | null };
}

/** Gaps longer than this are not worth a marker. */
const MAX_MARKED_GAP = 800;

function overlapsVertically(a: SpacingBox, b: SpacingBox): boolean {
  return a.y < b.y + b.height && b.y < a.y + a.height;
}

function overlapsHorizontally(a: SpacingBox, b: SpacingBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width;
}

function middleOfOverlap(start1: number, end1: number, start2: number, end2: number): number {
  return (Math.max(start1, start2) + Math.min(end1, end2)) / 2;
}

/**
 * Distances from a dragged box to its nearest neighbours on each side (only neighbours that share
 * a row / column with it), flagging equal spacing and the position that would make it exact.
 */
export function computeSpacing(box: SpacingBox, others: SpacingBox[], threshold: number): SpacingResult {
  let left: SpacingBox | null = null;
  let right: SpacingBox | null = null;
  let above: SpacingBox | null = null;
  let below: SpacingBox | null = null;
  for (const other of others) {
    if (overlapsVertically(box, other)) {
      if (other.x + other.width <= box.x && (!left || other.x + other.width > left.x + left.width)) {
        left = other;
      }
      if (other.x >= box.x + box.width && (!right || other.x < right.x)) {
        right = other;
      }
    }
    if (overlapsHorizontally(box, other)) {
      if (other.y + other.height <= box.y && (!above || other.y + other.height > above.y + above.height)) {
        above = other;
      }
      if (other.y >= box.y + box.height && (!below || other.y < below.y)) {
        below = other;
      }
    }
  }

  const gaps: GapMarker[] = [];
  const snap: SpacingResult['snap'] = { x: null, y: null };

  const gapLeft = left ? box.x - (left.x + left.width) : null;
  const gapRight = right ? right.x - (box.x + box.width) : null;
  const equalX = gapLeft !== null && gapRight !== null && Math.abs(gapLeft - gapRight) <= threshold;
  if (equalX && left && right) {
    snap.x = Math.round((left.x + left.width + right.x - box.width) / 2);
  }
  if (left && gapLeft !== null && gapLeft <= MAX_MARKED_GAP) {
    gaps.push({
      axis: 'x',
      from: left.x + left.width,
      to: box.x,
      at: middleOfOverlap(box.y, box.y + box.height, left.y, left.y + left.height),
      equal: equalX,
    });
  }
  if (right && gapRight !== null && gapRight <= MAX_MARKED_GAP) {
    gaps.push({
      axis: 'x',
      from: box.x + box.width,
      to: right.x,
      at: middleOfOverlap(box.y, box.y + box.height, right.y, right.y + right.height),
      equal: equalX,
    });
  }

  const gapAbove = above ? box.y - (above.y + above.height) : null;
  const gapBelow = below ? below.y - (box.y + box.height) : null;
  const equalY = gapAbove !== null && gapBelow !== null && Math.abs(gapAbove - gapBelow) <= threshold;
  if (equalY && above && below) {
    snap.y = Math.round((above.y + above.height + below.y - box.height) / 2);
  }
  if (above && gapAbove !== null && gapAbove <= MAX_MARKED_GAP) {
    gaps.push({
      axis: 'y',
      from: above.y + above.height,
      to: box.y,
      at: middleOfOverlap(box.x, box.x + box.width, above.x, above.x + above.width),
      equal: equalY,
    });
  }
  if (below && gapBelow !== null && gapBelow <= MAX_MARKED_GAP) {
    gaps.push({
      axis: 'y',
      from: box.y + box.height,
      to: below.y,
      at: middleOfOverlap(box.x, box.x + box.width, below.x, below.x + below.width),
      equal: equalY,
    });
  }
  return { gaps, snap };
}
