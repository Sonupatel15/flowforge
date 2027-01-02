import type { ConnectionEdge, RoleNode } from '@flowforge/shared';

/**
 * Maths for the lightweight 3D view (drawn with a 2D canvas, no WebGL): cards become points in 3D
 * space (their sheet position, with depth by category), rotated by a camera and projected with
 * perspective.
 */

export interface ScenePoint {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface Camera {
  /** Rotation around the vertical axis, radians. */
  yaw: number;
  /** Tilt, radians (clamped to ±80°). */
  pitch: number;
  /** 1 = the whole graph fits the view. */
  zoom: number;
}

export interface Projected {
  id: string;
  sx: number;
  sy: number;
  /** Larger is closer to the viewer; used for draw order. */
  depth: number;
  /** Perspective scale for sizes (radius, font). */
  scale: number;
}

const DEPTH_STEP = 140;
const CAMERA_DISTANCE = 1400;
export const MAX_PITCH = (80 * Math.PI) / 180;

const CONTAINERS = new Set(['lane', 'frame']);

/** Cards as 3D points centred on the origin; lanes and frames are left out. */
export function buildScene(nodes: RoleNode[]): ScenePoint[] {
  const cards = nodes.filter((node) => !CONTAINERS.has(node.shape ?? 'card'));
  if (cards.length === 0) return [];
  const categories = [...new Set(cards.map((node) => node.category))];
  const middle = (categories.length - 1) / 2;
  const raw = cards.map((node) => ({
    id: node.id,
    x: node.position.x + (node.width ?? 200) / 2,
    y: node.position.y + (node.height ?? 100) / 2,
    z: (categories.indexOf(node.category) - middle) * DEPTH_STEP,
  }));
  const cx = raw.reduce((sum, point) => sum + point.x, 0) / raw.length;
  const cy = raw.reduce((sum, point) => sum + point.y, 0) / raw.length;
  return raw.map((point) => ({ ...point, x: point.x - cx, y: point.y - cy }));
}

/** Half the size of the scene's largest extent (used to fit it in view). */
export function sceneRadius(points: ScenePoint[]): number {
  let radius = 1;
  for (const point of points) {
    radius = Math.max(radius, Math.hypot(point.x, point.y, point.z));
  }
  return radius;
}

/** Screen positions for the points in a `width` × `height` view. */
export function projectScene(
  points: ScenePoint[],
  camera: Camera,
  width: number,
  height: number,
  radius: number,
): Projected[] {
  const fit = (Math.min(width, height) * 0.42 * camera.zoom) / radius;
  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  const cosP = Math.cos(camera.pitch);
  const sinP = Math.sin(camera.pitch);
  return points.map((point) => {
    // Yaw around the vertical axis, then pitch around the horizontal one.
    const x1 = point.x * cosY + point.z * sinY;
    const z1 = -point.x * sinY + point.z * cosY;
    const y2 = point.y * cosP - z1 * sinP;
    const z2 = point.y * sinP + z1 * cosP;
    const perspective = CAMERA_DISTANCE / (CAMERA_DISTANCE - z2 * (CAMERA_DISTANCE / (radius * 3)));
    const scale = Math.max(0.2, perspective);
    return {
      id: point.id,
      sx: width / 2 + x1 * fit * scale,
      sy: height / 2 + y2 * fit * scale,
      depth: z2,
      scale,
    };
  });
}

/** The closest card under the pointer (within its drawn radius), or null. */
export function hitNode(
  projected: Projected[],
  x: number,
  y: number,
  baseRadius: number,
): string | null {
  let best: { id: string; depth: number } | null = null;
  for (const point of projected) {
    if (Math.hypot(point.sx - x, point.sy - y) <= baseRadius * point.scale + 3) {
      if (!best || point.depth > best.depth) best = { id: point.id, depth: point.depth };
    }
  }
  return best?.id ?? null;
}

/** The connection whose line passes within `tolerance` pixels of the pointer, or null. */
export function hitEdge(
  projected: Map<string, Projected>,
  edges: Pick<ConnectionEdge, 'id' | 'source' | 'target'>[],
  x: number,
  y: number,
  tolerance = 5,
): string | null {
  let best: { id: string; distance: number } | null = null;
  for (const edge of edges) {
    const a = projected.get(edge.source);
    const b = projected.get(edge.target);
    if (!a || !b) continue;
    const dx = b.sx - a.sx;
    const dy = b.sy - a.sy;
    const lengthSq = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.sx) * dx + (y - a.sy) * dy) / lengthSq));
    const distance = Math.hypot(a.sx + t * dx - x, a.sy + t * dy - y);
    if (distance <= tolerance && (!best || distance < best.distance))
      best = { id: edge.id, distance };
  }
  return best?.id ?? null;
}
