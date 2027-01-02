import { EDGE_TYPE_META, resolveNodeColor } from '@flowforge/shared';
import { Info, Orbit, RotateCcw } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useVisibleGraph } from '@/hooks/useDerivedGraph';
import type { ResolvedTheme } from '@/hooks/useTheme';
import { downloadDataUrl } from '@/lib/download';
import {
  buildScene,
  type Camera,
  hitEdge,
  hitNode,
  MAX_PITCH,
  type Projected,
  projectScene,
  sceneRadius,
} from '@/lib/lite3d';
import { slugify } from '@/lib/utils';
import { registerViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const NODE_RADIUS = 16;
const START_CAMERA: Camera = { yaw: -0.5, pitch: 0.35, zoom: 1 };
/** Pixels the pointer may move and still count as a click (not a drag). */
const CLICK_SLOP = 4;

interface Lite3DViewProps {
  theme: ResolvedTheme;
  /** Why the WebGL view is not used, shown in the corner. */
  reason: string;
}

/**
 * A 3D view that works without WebGL (e.g. hardware acceleration off): the graph is drawn on a 2D
 * canvas with perspective, depth shading and rotation. Drag to rotate, scroll to zoom, click a card
 * or connection to select it; arrow keys rotate when the view has focus.
 */
export function Lite3DView({ theme, reason }: Lite3DViewProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraRef = useRef<Camera>({ ...START_CAMERA });
  const projectedRef = useRef<Projected[]>([]);
  const dragRef = useRef<{ x: number; y: number; moved: boolean; pointerId: number } | null>(null);
  const frameRef = useRef<number | null>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [hoverId, setHoverId] = useState<string | null>(null);

  const { nodes, edges } = useVisibleGraph();
  const selection = useGraphStore((state) => state.selection);
  const autoRotate = useUiStore((state) => state.autoRotate);
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const dark = theme === 'dark';

  const scene = useMemo(() => buildScene(nodes), [nodes]);
  const radius = useMemo(() => sceneRadius(scene), [scene]);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.max(1, Math.floor(entry.contentRect.width));
      const height = Math.max(1, Math.floor(entry.contentRect.height));
      setSize((current) =>
        current.width === width && current.height === height ? current : { width, height },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = size;
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(height * ratio)) canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = dark ? '#070b16' : '#f1f4f9';
    context.fillRect(0, 0, width, height);

    const projected = projectScene(scene, cameraRef.current, width, height, radius);
    projectedRef.current = projected;
    const byId = new Map(projected.map((point) => [point.id, point]));
    const depths = projected.map((point) => point.depth);
    const nearest = Math.max(...depths, 1);
    const farthest = Math.min(...depths, -1);
    // Far things fade a little, like fog, so depth reads at a glance.
    const fade = (depth: number): number =>
      0.45 + (0.55 * (depth - farthest)) / (nearest - farthest || 1);

    for (const edge of edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b || a === b) continue;
      const selected = selection.edgeIds.includes(edge.id) || hoverId === edge.id;
      context.globalAlpha = fade((a.depth + b.depth) / 2) * (selected ? 1 : 0.7);
      context.strokeStyle = edge.color ?? EDGE_TYPE_META[edge.type]?.color ?? '#94a3b8';
      context.lineWidth = selected ? 3 : 1.6;
      context.beginPath();
      context.moveTo(a.sx, a.sy);
      context.lineTo(b.sx, b.sy);
      context.stroke();
      // Arrowhead just outside the target sphere.
      const angle = Math.atan2(b.sy - a.sy, b.sx - a.sx);
      const tipX = b.sx - Math.cos(angle) * NODE_RADIUS * b.scale;
      const tipY = b.sy - Math.sin(angle) * NODE_RADIUS * b.scale;
      context.fillStyle = context.strokeStyle;
      context.beginPath();
      context.moveTo(tipX, tipY);
      context.lineTo(tipX - Math.cos(angle - 0.4) * 9, tipY - Math.sin(angle - 0.4) * 9);
      context.lineTo(tipX - Math.cos(angle + 0.4) * 9, tipY - Math.sin(angle + 0.4) * 9);
      context.closePath();
      context.fill();
    }

    // Painter's order: far spheres first.
    for (const point of [...projected].sort((p, q) => p.depth - q.depth)) {
      const role = nodeById.get(point.id);
      if (!role) continue;
      const r = NODE_RADIUS * point.scale;
      const color = resolveNodeColor(role.category, role.color);
      context.globalAlpha = fade(point.depth);
      const gradient = context.createRadialGradient(
        point.sx - r * 0.35,
        point.sy - r * 0.35,
        r * 0.1,
        point.sx,
        point.sy,
        r,
      );
      gradient.addColorStop(0, '#ffffff');
      gradient.addColorStop(0.25, color);
      gradient.addColorStop(1, dark ? '#020617' : '#1e293b');
      context.fillStyle = gradient;
      context.beginPath();
      context.arc(point.sx, point.sy, r, 0, Math.PI * 2);
      context.fill();
      if (selection.nodeIds.includes(point.id) || hoverId === point.id) {
        context.strokeStyle = dark ? '#f8fafc' : '#0f172a';
        context.lineWidth = 2.5;
        context.stroke();
      }
      const title = role.title.length > 28 ? `${role.title.slice(0, 27)}…` : role.title;
      context.font = `600 ${Math.max(9, Math.min(16, 12 * point.scale))}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'top';
      context.fillStyle = dark ? '#e2e8f0' : '#0f172a';
      context.fillText(title, point.sx, point.sy + r + 4);
    }
    context.globalAlpha = 1;
  }, [size, dark, scene, radius, edges, nodeById, selection, hoverId]);

  const requestDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    requestDraw();
  }, [requestDraw]);

  useEffect(() => {
    if (!autoRotate) return;
    let handle = 0;
    const tick = (): void => {
      if (!dragRef.current) cameraRef.current.yaw += 0.004;
      draw();
      handle = window.requestAnimationFrame(tick);
    };
    handle = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(handle);
  }, [autoRotate, draw]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const resetCamera = useCallback(() => {
    cameraRef.current = { ...START_CAMERA };
    requestDraw();
  }, [requestDraw]);

  // Scroll to zoom (a non-passive listener, so the page itself does not scroll).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    function handleWheel(event: WheelEvent): void {
      event.preventDefault();
      const camera = cameraRef.current;
      camera.zoom = Math.min(4, Math.max(0.3, camera.zoom * Math.exp(-event.deltaY * 0.0015)));
      requestDraw();
    }
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, [requestDraw]);

  useEffect(
    () =>
      registerViewCommands({
        fitView: resetCamera,
        focusNodes: (nodeIds) => {
          if (nodeIds.length === 1) useGraphStore.getState().selectNode(nodeIds[0]);
        },
        getNewNodePosition: () => ({
          x: Math.round(Math.random() * 400),
          y: Math.round(Math.random() * 300),
        }),
        getNodeSizes: () => new Map(),
        exportPng: async () => {
          const canvas = canvasRef.current;
          if (!canvas) throw new Error('The 3D view is not ready yet.');
          const boardName = useGraphStore.getState().boardName;
          downloadDataUrl(canvas.toDataURL('image/png'), `${slugify(boardName)}-3d.png`);
          toast.success('Exported the current 3D view as PNG');
        },
        capturePngDataUrl: async () => canvasRef.current?.toDataURL('image/png') ?? null,
        exportSvg: null,
      }),
    [resetCamera],
  );

  function localPoint(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function pick(x: number, y: number): { kind: 'node' | 'edge'; id: string } | null {
    const nodeId = hitNode(projectedRef.current, x, y, NODE_RADIUS);
    if (nodeId) return { kind: 'node', id: nodeId };
    const byId = new Map(projectedRef.current.map((point) => [point.id, point]));
    const edgeId = hitEdge(byId, edges, x, y);
    return edgeId ? { kind: 'edge', id: edgeId } : null;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLCanvasElement>): void {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      pointerId: event.pointerId,
    };
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < CLICK_SLOP) return;
      drag.moved = true;
      drag.x = event.clientX;
      drag.y = event.clientY;
      const camera = cameraRef.current;
      camera.yaw += dx * 0.006;
      camera.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, camera.pitch + dy * 0.006));
      requestDraw();
      return;
    }
    const { x, y } = localPoint(event);
    const hit = pick(x, y);
    setHoverId(hit?.id ?? null);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLCanvasElement>): void {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moved || isPresenting) return;
    const { x, y } = localPoint(event);
    const hit = pick(x, y);
    const graph = useGraphStore.getState();
    if (!hit) {
      graph.clearSelection();
    } else if (hit.kind === 'node') {
      graph.selectNode(hit.id);
      useUiStore.getState().setDetailsOpen(true);
    } else {
      graph.selectEdge(hit.id);
      useUiStore.getState().setDetailsOpen(true);
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLCanvasElement>): void {
    const step = 0.12;
    const camera = cameraRef.current;
    if (event.key === 'ArrowLeft') camera.yaw -= step;
    else if (event.key === 'ArrowRight') camera.yaw += step;
    else if (event.key === 'ArrowUp') camera.pitch = Math.max(-MAX_PITCH, camera.pitch - step);
    else if (event.key === 'ArrowDown') camera.pitch = Math.min(MAX_PITCH, camera.pitch + step);
    else if (event.key === '+' || event.key === '=') camera.zoom = Math.min(4, camera.zoom * 1.15);
    else if (event.key === '-') camera.zoom = Math.max(0.3, camera.zoom / 1.15);
    else return;
    event.preventDefault();
    event.stopPropagation();
    requestDraw();
  }

  return (
    <div ref={containerRef} className="relative size-full overflow-hidden">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className={hoverId ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}
        tabIndex={0}
        role="img"
        aria-label={`3D view of ${nodes.length} cards and ${edges.length} connections. Drag or use the arrow keys to rotate, scroll or plus and minus to zoom.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onPointerLeave={() => setHoverId(null)}
        onKeyDown={handleKeyDown}
      />
      {hoverId && nodeById.get(hoverId) && (
        <div className="pointer-events-none absolute right-4 top-4 max-w-xs rounded-md border bg-card/95 px-3 py-2 text-xs shadow-sm">
          <strong className="block">{nodeById.get(hoverId)?.title}</strong>
          <span className="text-muted-foreground">{nodeById.get(hoverId)?.oneLiner}</span>
        </div>
      )}
      {!isPresenting && (
        <div className="absolute bottom-4 left-4 flex flex-wrap items-center gap-3 rounded-lg border bg-card/90 px-3 py-2 shadow-sm backdrop-blur">
          <span
            className="flex max-w-xs items-start gap-1.5 text-[11px] text-muted-foreground"
            role="note"
          >
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Lightweight 3D — {reason}
          </span>
          <label className="flex items-center gap-2 text-xs font-medium">
            <Orbit className="size-4 text-muted-foreground" aria-hidden />
            Auto-rotate
            <Switch
              checked={autoRotate}
              onCheckedChange={(checked) => useUiStore.getState().setAutoRotate(checked)}
              aria-label="Auto-rotate"
            />
          </label>
          <Button variant="outline" size="sm" onClick={resetCamera}>
            <RotateCcw /> Reset camera
          </Button>
        </div>
      )}
    </div>
  );
}
