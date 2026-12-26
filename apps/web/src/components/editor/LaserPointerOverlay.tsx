import { useReactFlow } from '@xyflow/react';
import { Flame, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import { useOverlayWheelZoom } from './canvasZoom';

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

interface LaserPointerOverlayProps {
  active: boolean;
  onExit: () => void;
}

/**
 * 60fps tapered glowing laser pointer overlay using HTML5 Canvas + requestAnimationFrame.
 * Renders smooth quadratic segments with neon outer glow, vivid core, and white-hot tip.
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
  const [colorIndex, setColorIndex] = useState(0);
  const colorRef = useRef<(typeof LASER_COLORS)[number]>(LASER_COLORS[0]);
  colorRef.current = LASER_COLORS[colorIndex];

  useOverlayWheelZoom(canvasRef, reactFlow, active);

  useEffect(() => {
    if (!active) {
      pointsRef.current = [];
      cursorRef.current = null;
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
    const pts = pointsRef.current;
    const last = pts[pts.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) >= 2.5) {
      pts.push({ x, y, t: performance.now() });
      if (pts.length > 140) {
        pts.shift();
      }
    }
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-40">
      <canvas
        ref={canvasRef}
        className="pointer-events-auto size-full cursor-none touch-none"
        onPointerDown={(e) => {
          isDownRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          recordPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          recordPoint(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          isDownRef.current = false;
        }}
        onPointerCancel={() => {
          isDownRef.current = false;
        }}
        onPointerLeave={() => {
          isDownRef.current = false;
          cursorRef.current = null;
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
