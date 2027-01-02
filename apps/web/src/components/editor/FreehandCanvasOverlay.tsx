import type { FreehandStroke } from '@flowforge/shared';
import { useReactFlow, useViewport, ViewportPortal } from '@xyflow/react';
import { Eraser, Highlighter, PenTool, Trash2, X } from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { eraseStrokePart } from '@/lib/freehandErase';
import { cn, createId } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { type CanvasTool, isDrawingCanvasTool, useUiStore } from '@/store/uiStore';

import { useOverlayWheelZoom } from './canvasZoom';

type Point = [number, number];

const PEN_COLORS = ['#6366f1', '#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#0f172a', '#ffffff'];
const PEN_WIDTHS = [2, 4, 7, 14];
/** Limits from FreehandStrokeSchema: strokes outside them are rejected when saving. */
const MAX_STROKE_WIDTH = 40;
const MAX_STROKE_POINTS = 5000;
const PEN_OPACITY = 0.95;
const HIGHLIGHTER_OPACITY = 0.35;
/** Eraser radius and point spacing are measured in screen pixels, so they feel the same at any zoom. */
const ERASER_RADIUS_PX = 12;
const MIN_POINT_SPACING_PX = 1.5;

function strokeWidthFor(tool: CanvasTool, penWidth: number): number {
  if (tool === 'highlighter') {
    return Math.min(MAX_STROKE_WIDTH, Math.max(14, penWidth * 3));
  }
  return Math.min(MAX_STROKE_WIDTH, penWidth);
}

function pointsToSvgPath(points: Point[]): string {
  if (points.length < 2) return '';
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i][0] + points[i + 1][0]) / 2;
    const midY = (points[i][1] + points[i + 1][1]) / 2;
    d += ` Q ${points[i][0]} ${points[i][1]} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last[0]} ${last[1]}`;
  return d;
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(p[0] - a[0], p[1] - a[1]);
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function strokeHit(stroke: FreehandStroke, point: Point, radius: number): boolean {
  const reach = radius + stroke.width / 2;
  for (let i = 1; i < stroke.points.length; i++) {
    if (distanceToSegment(point, stroke.points[i - 1], stroke.points[i]) <= reach) {
      return true;
    }
  }
  return false;
}

/** Keeps very long strokes within the saved-point limit by dropping evenly spaced points. */
function limitPoints(points: Point[]): Point[] {
  if (points.length <= MAX_STROKE_POINTS) {
    return points;
  }
  const step = Math.ceil(points.length / (MAX_STROKE_POINTS - 1));
  const reduced = points.filter((_, index) => index % step === 0);
  reduced.push(points[points.length - 1]);
  return reduced;
}

interface FreehandCanvasOverlayProps {
  readOnly: boolean;
  /** True while the user temporarily pans (Space held): pointer input goes to the canvas. */
  suspended: boolean;
  /**
   * While an image of the diagram is captured, the strokes are also drawn inside the React Flow
   * viewport (the only layer a full-diagram capture sees).
   */
  exporting?: boolean;
}

/**
 * Renders persisted freehand pen & highlighter strokes in flow coordinates,
 * and captures pointer input when pen / highlighter / eraser tools are active.
 */
export function FreehandCanvasOverlay({
  readOnly,
  suspended,
  exporting = false,
}: FreehandCanvasOverlayProps): React.JSX.Element {
  const reactFlow = useReactFlow();
  const { x: vpX, y: vpY, zoom } = useViewport();
  const strokes = useGraphStore((state) => state.freehandStrokes);
  const canvasTool = useUiStore((state) => state.canvasTool);
  const penColor = useUiStore((state) => state.penColor);
  const penWidth = useUiStore((state) => state.penWidth);
  const setPenColor = useUiStore((state) => state.setPenColor);
  const setPenWidth = useUiStore((state) => state.setPenWidth);
  const setCanvasTool = useUiStore((state) => state.setCanvasTool);
  const eraserMode = useUiStore((state) => state.eraserMode);
  const setEraserMode = useUiStore((state) => state.setEraserMode);

  const isDrawingTool = !readOnly && isDrawingCanvasTool(canvasTool);
  const capturesInput = isDrawingTool && !suspended;
  const isEraser = canvasTool === 'eraser';

  const svgRef = useRef<SVGSVGElement>(null);
  const [draftPoints, setDraftPoints] = useState<Point[]>([]);
  const draftRef = useRef<Point[]>([]);
  const activePointerRef = useRef<number | null>(null);
  const lastErasePointRef = useRef<Point | null>(null);
  const [eraserCursor, setEraserCursor] = useState<{ x: number; y: number } | null>(null);

  useOverlayWheelZoom(svgRef, reactFlow, capturesInput);

  // Drop an unfinished stroke when the tool changes or panning takes over.
  useEffect(() => {
    if (!capturesInput) {
      activePointerRef.current = null;
      lastErasePointRef.current = null;
      draftRef.current = [];
      setDraftPoints([]);
      setEraserCursor(null);
    }
  }, [capturesInput]);

  const renderedStrokes = useMemo(
    () => strokes.map((stroke) => ({ stroke, d: pointsToSvgPath(stroke.points) })),
    [strokes],
  );

  function toFlowPoint(clientX: number, clientY: number): Point {
    const p = reactFlow.screenToFlowPosition({ x: clientX, y: clientY });
    return [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10];
  }

  function updateEraserCursor(event: ReactPointerEvent<SVGSVGElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    setEraserCursor({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  }

  /**
   * Erases along the pointer path, so fast movements don't skip strokes: whole strokes, or in
   * partial mode only the part under the eraser.
   */
  function eraseAlong(from: Point | null, to: Point): void {
    const radius = ERASER_RADIUS_PX / zoom;
    const samples: Point[] = [to];
    if (from) {
      const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / radius);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        samples.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
      }
    }
    const graph = useGraphStore.getState();
    if (eraserMode === 'partial') {
      for (const stroke of graph.freehandStrokes) {
        const pieces = eraseStrokePart(stroke, samples, radius, createId);
        if (pieces) {
          graph.splitStroke(stroke.id, pieces);
        }
      }
      return;
    }
    const hits = graph.freehandStrokes.filter((stroke) =>
      samples.some((sample) => strokeHit(stroke, sample, radius)),
    );
    for (const stroke of hits) {
      graph.removeStroke(stroke.id);
    }
  }

  function finishStroke(): void {
    const points = draftRef.current;
    draftRef.current = [];
    setDraftPoints([]);
    if (isEraser || points.length === 0) {
      return;
    }
    // A single tap leaves a dot.
    const strokePoints: Point[] =
      points.length === 1 ? [points[0], [points[0][0] + 0.1, points[0][1]]] : limitPoints(points);
    const isHighlighter = canvasTool === 'highlighter';
    useGraphStore.getState().addStroke({
      id: createId(),
      color: penColor,
      width: strokeWidthFor(canvasTool, penWidth),
      opacity: isHighlighter ? HIGHLIGHTER_OPACITY : PEN_OPACITY,
      highlighter: isHighlighter,
      points: strokePoints,
    });
  }

  function handlePointerDown(event: ReactPointerEvent<SVGSVGElement>): void {
    if (!capturesInput || event.button !== 0 || activePointerRef.current !== null) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    activePointerRef.current = event.pointerId;
    const pt = toFlowPoint(event.clientX, event.clientY);
    if (isEraser) {
      lastErasePointRef.current = pt;
      eraseAlong(null, pt);
      return;
    }
    draftRef.current = [pt];
    setDraftPoints([pt]);
  }

  function handlePointerMove(event: ReactPointerEvent<SVGSVGElement>): void {
    if (!capturesInput) return;
    if (isEraser) {
      updateEraserCursor(event);
    }
    if (activePointerRef.current !== event.pointerId) return;
    event.stopPropagation();
    const pt = toFlowPoint(event.clientX, event.clientY);
    if (isEraser) {
      eraseAlong(lastErasePointRef.current, pt);
      lastErasePointRef.current = pt;
      return;
    }
    const current = draftRef.current;
    let next: Point[];
    if (event.shiftKey) {
      // Shift draws a straight line from where the stroke started.
      next = [current[0], pt];
    } else {
      const last = current[current.length - 1];
      if (last && Math.hypot(last[0] - pt[0], last[1] - pt[1]) < MIN_POINT_SPACING_PX / zoom) {
        return;
      }
      next = [...current, pt];
    }
    draftRef.current = next;
    setDraftPoints(next);
  }

  function handlePointerEnd(event: ReactPointerEvent<SVGSVGElement>): void {
    if (activePointerRef.current !== event.pointerId) return;
    event.stopPropagation();
    activePointerRef.current = null;
    lastErasePointRef.current = null;
    finishStroke();
  }

  function clearAllStrokes(): void {
    useGraphStore.getState().clearStrokes();
    toast.success('Cleared all drawings on this sheet', {
      action: { label: 'Undo', onClick: () => useGraphStore.getState().undo() },
    });
  }

  const draftWidth = strokeWidthFor(canvasTool, penWidth);
  const draftOpacity = canvasTool === 'highlighter' ? HIGHLIGHTER_OPACITY : PEN_OPACITY;

  const toolButtons: Array<{ tool: CanvasTool; label: string; icon: typeof PenTool }> = [
    { tool: 'pen', label: 'Pen (D) · hold Shift for a straight line', icon: PenTool },
    { tool: 'highlighter', label: 'Highlighter · hold Shift for a straight line', icon: Highlighter },
    { tool: 'eraser', label: 'Eraser (E)', icon: Eraser },
  ];

  return (
    <>
      {exporting && renderedStrokes.length > 0 && (
        <ViewportPortal>
          <svg
            className="pointer-events-none absolute left-0 top-0 overflow-visible"
            width={1}
            height={1}
            style={{ zIndex: 1100 }}
            data-flowforge-export-strokes="true"
          >
            {renderedStrokes.map(({ stroke, d }) => (
              <path
                key={stroke.id}
                d={d}
                fill="none"
                stroke={stroke.color}
                strokeWidth={stroke.width}
                strokeOpacity={stroke.opacity}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
        </ViewportPortal>
      )}
      <svg
        ref={svgRef}
        data-flowforge-live-strokes="true"
        aria-hidden={!capturesInput}
        className={cn(
          // z-[4] keeps drawings above nodes but below React Flow's controls and minimap.
          'absolute inset-0 z-[4] size-full overflow-visible',
          capturesInput ? 'pointer-events-auto touch-none' : 'pointer-events-none',
          capturesInput && (isEraser ? 'cursor-none' : 'cursor-crosshair'),
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={() => setEraserCursor(null)}
      >
        <g transform={`translate(${vpX}, ${vpY}) scale(${zoom})`}>
          {renderedStrokes.map(({ stroke, d }) => (
            <path
              key={stroke.id}
              d={d}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.width}
              strokeOpacity={stroke.opacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {draftPoints.length >= 2 && (
            <path
              d={pointsToSvgPath(draftPoints)}
              fill="none"
              stroke={penColor}
              strokeWidth={draftWidth}
              strokeOpacity={draftOpacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {draftPoints.length === 1 && (
            <circle
              cx={draftPoints[0][0]}
              cy={draftPoints[0][1]}
              r={draftWidth / 2}
              fill={penColor}
              fillOpacity={draftOpacity}
            />
          )}
        </g>
        {isEraser && eraserCursor && (
          <circle
            cx={eraserCursor.x}
            cy={eraserCursor.y}
            r={ERASER_RADIUS_PX}
            className="fill-background/40 stroke-foreground/70"
            strokeWidth={1.5}
          />
        )}
      </svg>

      {isDrawingTool && (
        <div
          data-export-ignore="true"
          role="toolbar"
          aria-label="Drawing tools"
          className="pointer-events-auto absolute left-1/2 top-3 z-40 flex -translate-x-1/2 items-center gap-1.5 rounded-full border bg-background/95 px-2.5 py-1 text-xs shadow-lg backdrop-blur"
        >
          {toolButtons.map(({ tool, label, icon: Icon }) => (
            <Tooltip key={tool} content={label}>
              <Button
                variant={canvasTool === tool ? 'secondary' : 'ghost'}
                size="icon-sm"
                className={cn(canvasTool === tool && 'bg-primary/15 text-primary')}
                onClick={() => setCanvasTool(tool)}
                aria-label={label}
                aria-pressed={canvasTool === tool}
              >
                <Icon className="size-3.5" />
              </Button>
            </Tooltip>
          ))}

          {isEraser && (
            <>
              <div className="mx-0.5 h-4 w-px bg-border" />
              <div className="flex rounded-full bg-muted p-0.5" role="group" aria-label="Eraser mode">
                {(
                  [
                    { mode: 'stroke', label: 'Whole stroke', title: 'Removes every stroke the eraser touches' },
                    { mode: 'partial', label: 'Partial', title: 'Removes only the part under the eraser, like Paint' },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.mode}
                    type="button"
                    aria-pressed={eraserMode === option.mode}
                    title={option.title}
                    onClick={() => setEraserMode(option.mode)}
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      eraserMode === option.mode && 'bg-background text-foreground shadow-sm',
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="mx-0.5 h-4 w-px bg-border" />

          <div
            className={cn('flex items-center gap-1', isEraser && 'pointer-events-none opacity-40')}
            role="radiogroup"
            aria-label="Ink color"
          >
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={penColor === c}
                aria-label={`Ink color ${c}`}
                title={c}
                onClick={() => setPenColor(c)}
                className={cn(
                  'size-4 rounded-full border border-black/20 transition-transform hover:scale-110 dark:border-white/30',
                  penColor === c && 'scale-110 ring-2 ring-primary ring-offset-1 ring-offset-background',
                )}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <div className="mx-0.5 h-4 w-px bg-border" />

          <div
            className={cn('flex items-center gap-0.5', isEraser && 'pointer-events-none opacity-40')}
            role="radiogroup"
            aria-label="Stroke width"
          >
            {PEN_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                role="radio"
                aria-checked={penWidth === w}
                aria-label={`${w}px stroke`}
                title={`${w}px stroke`}
                onClick={() => setPenWidth(w)}
                className={cn(
                  'flex size-6 items-center justify-center rounded-full transition-colors hover:bg-muted',
                  penWidth === w && 'bg-primary/15 ring-1 ring-primary',
                )}
              >
                <span
                  className="rounded-full bg-foreground"
                  style={{ width: Math.min(12, w + 2), height: Math.min(12, w + 2) }}
                />
              </button>
            ))}
          </div>

          <div className="mx-0.5 h-4 w-px bg-border" />

          <Tooltip content="Clear all drawings on this sheet">
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-destructive hover:text-destructive"
              aria-label="Clear all drawings on this sheet"
              disabled={strokes.length === 0}
              onClick={clearAllStrokes}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </Tooltip>

          <Tooltip content="Exit drawing mode (Esc)">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setCanvasTool('select')}
              aria-label="Exit drawing mode"
            >
              <X className="size-3.5" />
            </Button>
          </Tooltip>
        </div>
      )}
    </>
  );
}
