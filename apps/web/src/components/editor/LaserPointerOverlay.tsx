import type { Position } from '@flowforge/shared';
import { useReactFlow } from '@xyflow/react';
import { Eraser, Flame, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { formatRemaining, isClosedStroke, targetAtPoint } from '@/lib/laserMarks';
import { type LassoItem, lassoSelection } from '@/lib/lasso';
import { cn, createId } from '@/lib/utils';
import {
  LASER_KEEP_OPTIONS,
  type LaserKeep,
  type LaserTarget,
  useLaserStore,
} from '@/store/laserStore';

import { useOverlayWheelZoom } from './canvasZoom';
import type { RoleNodeData } from './flowTypes';

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

const LASER_COLORS = [
  { id: 'crimson', label: 'Crimson', hex: '#ff2a55', glow: 'rgba(255, 42, 85, 0.55)' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4', glow: 'rgba(6, 182, 212, 0.55)' },
  { id: 'emerald', label: 'Emerald', hex: '#10b981', glow: 'rgba(16, 185, 129, 0.55)' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b', glow: 'rgba(245, 158, 11, 0.55)' },
] as const;

const TRAIL_LIFETIME_MS = 720;
/** Screen pixels the pointer must move while held before a click becomes a drawn line. */
const DRAG_THRESHOLD = 4;
/** A line that ends this close (screen pixels) to its start is a loop: it marks what it encloses. */
const LOOP_CLOSE_DISTANCE = 40;
const CONTAINER_SHAPES = new Set(['lane', 'frame']);

function keepLabel(keep: LaserKeep): string {
  return keep === 0 ? 'Until cleared' : `${keep} min`;
}

function targetKey(target: LaserTarget): string {
  return `${target.kind}:${target.id}`;
}

function targetUnder(clientX: number, clientY: number): LaserTarget | null {
  return targetAtPoint(document.elementsFromPoint(clientX, clientY));
}

interface LaserPointerOverlayProps {
  active: boolean;
  onExit: () => void;
}

/**
 * 60fps tapered glowing laser pointer overlay using HTML5 Canvas + requestAnimationFrame.
 * Renders smooth quadratic segments with neon outer glow, vivid core, and white-hot tip.
 *
 * Besides the fading trail: the card or arrow under the pointer glows; a click marks (or unmarks)
 * it; click-and-drag draws a solid line that stays on the diagram. A loop marks everything inside
 * it, an open line marks what it passes over. Marks and lines live in the laser store and are drawn
 * by LaserMarksLayer, so they stay after the laser is put away until cleared or timed out.
 */
export function LaserPointerOverlay({
  active,
  onExit,
}: LaserPointerOverlayProps): React.JSX.Element | null {
  const reactFlow = useReactFlow();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointsRef = useRef<TrailPoint[]>([]);
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const isDownRef = useRef(false);
  /** The press in progress: where it started, the line so far (client coords) and what it crossed. */
  const pressRef = useRef<{
    pointerId: number;
    start: Position;
    dragging: boolean;
    clientPoints: Position[];
    crossed: Map<string, LaserTarget>;
  } | null>(null);
  /** The line being drawn, in canvas-local pixels, painted solid by the render loop. */
  const draftRef = useRef<Position[]>([]);
  const [colorIndex, setColorIndex] = useState(0);
  const colorRef = useRef<(typeof LASER_COLORS)[number]>(LASER_COLORS[0]);
  colorRef.current = LASER_COLORS[colorIndex];
  const keep = useLaserStore((state) => state.keep);
  const markCount = useLaserStore((state) => state.marks.length + state.strokes.length);
  const nextExpiry = useLaserStore((state) => {
    let soonest: number | null = null;
    for (const item of [...state.marks, ...state.strokes]) {
      if (item.expiresAt !== null && (soonest === null || item.expiresAt < soonest)) {
        soonest = item.expiresAt;
      }
    }
    return soonest;
  });
  const [now, setNow] = useState(() => Date.now());

  useOverlayWheelZoom(canvasRef, reactFlow, active);

  useEffect(() => {
    useLaserStore.getState().setColor(LASER_COLORS[colorIndex].hex);
  }, [colorIndex]);

  // Ticks the countdown in the toolbar.
  useEffect(() => {
    if (!active || nextExpiry === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, nextExpiry]);

  useEffect(() => {
    if (!active) {
      pointsRef.current = [];
      cursorRef.current = null;
      pressRef.current = null;
      draftRef.current = [];
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    function syncSize(): void {
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    syncSize();
    const resizeObserver = new ResizeObserver(syncSize);
    resizeObserver.observe(canvas);

    let rafId = 0;
    const render = (): void => {
      const now = performance.now();
      const rect = canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);

      // Prune expired points
      const pts = pointsRef.current.filter((p) => now - p.t < TRAIL_LIFETIME_MS);
      pointsRef.current = pts;

      const palette = colorRef.current;

      if (pts.length >= 2) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let i = 1; i < pts.length; i++) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const age = (now - curr.t) / TRAIL_LIFETIME_MS;
          const life = Math.max(0, 1 - age);
          const progress = i / pts.length;
          const weight = life * progress;

          const midX = (prev.x + curr.x) / 2;
          const midY = (prev.y + curr.y) / 2;

          // Outer neon halo
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
          ctx.strokeStyle = palette.glow;
          ctx.globalAlpha = weight * 0.45;
          ctx.lineWidth = Math.max(2, weight * 18);
          ctx.stroke();

          // Vivid mid-beam
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
          ctx.strokeStyle = palette.hex;
          ctx.globalAlpha = weight * 0.92;
          ctx.lineWidth = Math.max(1.5, weight * 7.5);
          ctx.stroke();

          // White-hot inner core near the tip
          if (weight > 0.35) {
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
            ctx.strokeStyle = '#ffffff';
            ctx.globalAlpha = (weight - 0.35) * 1.1;
            ctx.lineWidth = Math.max(1, weight * 2.8);
            ctx.stroke();
          }
        }
      }

      // The line being drawn: solid, like the kept lines LaserMarksLayer shows.
      const draft = draftRef.current;
      if (draft.length >= 2) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(draft[0].x, draft[0].y);
        for (let i = 1; i < draft.length; i++) {
          ctx.lineTo(draft[i].x, draft[i].y);
        }
        ctx.strokeStyle = palette.glow;
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 10;
        ctx.stroke();
        ctx.strokeStyle = palette.hex;
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }

      // Draw glowing laser dot at live cursor position
      const tip = cursorRef.current;
      if (tip) {
        ctx.globalAlpha = 1;
        const grad = ctx.createRadialGradient(tip.x, tip.y, 1, tip.x, tip.y, isDownRef.current ? 18 : 13);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.28, palette.hex);
        grad.addColorStop(0.65, palette.glow);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, isDownRef.current ? 18 : 13, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
    };
  }, [active]);

  if (!active) {
    return null;
  }

  function recordPoint(clientX: number, clientY: number): void {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    cursorRef.current = { x, y };
    trackPress(clientX, clientY, x, y);
    const pts = pointsRef.current;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) >= 2.5) {
      pts.push({ x, y, t: performance.now() });
      if (pts.length > 140) {
        pts.shift();
      }
    }
  }

  /** While the button is held: turn the press into a line once it moves, and note what it crosses. */
  function trackPress(clientX: number, clientY: number, x: number, y: number): void {
    const press = pressRef.current;
    if (!press) return;
    if (!press.dragging) {
      if (Math.hypot(clientX - press.start.x, clientY - press.start.y) < DRAG_THRESHOLD) return;
      press.dragging = true;
      const rect = canvasRef.current?.getBoundingClientRect();
      draftRef.current = rect ? [{ x: press.start.x - rect.left, y: press.start.y - rect.top }] : [];
    }
    const last = press.clientPoints[press.clientPoints.length - 1];
    if (last && Math.hypot(clientX - last.x, clientY - last.y) < 2.5) return;
    press.clientPoints.push({ x: clientX, y: clientY });
    draftRef.current.push({ x, y });
    const target = targetUnder(clientX, clientY);
    if (target) press.crossed.set(targetKey(target), target);
  }

  /** Cards and arrows inside a loop drawn on screen (points in client coordinates). */
  function enclosedTargets(clientPoints: Position[]): LaserTarget[] {
    const polygon = clientPoints.map((point) => reactFlow.screenToFlowPosition(point));
    const items: LassoItem[] = [];
    for (const node of reactFlow.getNodes()) {
      if (node.hidden) continue;
      const internal = reactFlow.getInternalNode(node.id);
      const width = node.measured?.width ?? node.width ?? 0;
      const height = node.measured?.height ?? node.height ?? 0;
      if (!internal || width === 0 || height === 0) continue;
      items.push({
        id: node.id,
        x: internal.internals.positionAbsolute.x,
        y: internal.internals.positionAbsolute.y,
        width,
        height,
        container: CONTAINER_SHAPES.has((node.data as RoleNodeData | undefined)?.role?.shape ?? ''),
      });
    }
    const picked = lassoSelection(items, reactFlow.getEdges(), polygon);
    return [
      ...picked.nodeIds.map((id): LaserTarget => ({ kind: 'node', id })),
      ...picked.edgeIds.map((id): LaserTarget => ({ kind: 'edge', id })),
    ];
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>): void {
    isDownRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.button === 0) {
      pressRef.current = {
        pointerId: event.pointerId,
        start: { x: event.clientX, y: event.clientY },
        dragging: false,
        clientPoints: [{ x: event.clientX, y: event.clientY }],
        crossed: new Map(),
      };
      const target = targetUnder(event.clientX, event.clientY);
      if (target) pressRef.current.crossed.set(targetKey(target), target);
    }
    recordPoint(event.clientX, event.clientY);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>): void {
    isDownRef.current = false;
    const press = pressRef.current;
    pressRef.current = null;
    draftRef.current = [];
    if (!press || press.pointerId !== event.pointerId) return;
    const laser = useLaserStore.getState();
    const color = colorRef.current.hex;
    if (!press.dragging) {
      const target = targetUnder(event.clientX, event.clientY);
      if (target) laser.toggleMark(target, color);
      return;
    }
    const points = press.clientPoints;
    laser.addStroke(
      createId(),
      points.map((point) => reactFlow.screenToFlowPosition(point)),
      color,
    );
    const targets = isClosedStroke(points, LOOP_CLOSE_DISTANCE)
      ? enclosedTargets(points)
      : [...press.crossed.values()];
    if (targets.length > 0) laser.mark(targets, color);
  }

  function handlePointerCancel(): void {
    isDownRef.current = false;
    pressRef.current = null;
    draftRef.current = [];
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      <canvas
        ref={canvasRef}
        className="pointer-events-auto size-full cursor-none touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={(e) => {
          recordPoint(e.clientX, e.clientY);
          if (!pressRef.current) {
            useLaserStore.getState().setHover(targetUnder(e.clientX, e.clientY));
          }
        }}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          if (!pressRef.current) isDownRef.current = false;
          cursorRef.current = null;
          useLaserStore.getState().setHover(null);
        }}
      />

      <div className="pointer-events-auto absolute left-1/2 top-3 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur">
        <Flame className="size-3.5" style={{ color: LASER_COLORS[colorIndex].hex }} />
        <span className="font-semibold">Laser Pointer</span>
        <div className="mx-1 flex items-center gap-1">
          {LASER_COLORS.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              title={`${c.label} laser`}
              aria-label={`${c.label} laser`}
              onClick={() => setColorIndex(idx)}
              className={cn(
                'size-4 rounded-full border border-white/40 transition-transform',
                idx === colorIndex && 'scale-125 ring-2 ring-primary ring-offset-1 ring-offset-background',
              )}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
        <label className="flex items-center gap-1 border-l pl-2 text-muted-foreground">
          Keep marks
          <select
            value={keep}
            onChange={(event) =>
              useLaserStore.getState().setKeep(Number(event.target.value) as LaserKeep)
            }
            className="h-6 rounded border border-input bg-background px-1 text-xs text-foreground"
            title="How long marks and lines stay on the sheet"
          >
            {LASER_KEEP_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {keepLabel(option)}
              </option>
            ))}
          </select>
        </label>
        {nextExpiry !== null && (
          <span className="tabular-nums text-muted-foreground" title="Time until the next mark clears">
            {formatRemaining(nextExpiry, now)}
          </span>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 px-2 text-xs"
          disabled={markCount === 0}
          onClick={() => useLaserStore.getState().clearAll()}
          title="Remove every laser line and mark"
        >
          <Eraser className="size-3.5" /> Clear all{markCount > 0 ? ` (${markCount})` : ''}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6"
          onClick={onExit}
          aria-label="Exit laser pointer (Esc)"
          title="Exit laser pointer (Esc)"
        >
          <X className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
