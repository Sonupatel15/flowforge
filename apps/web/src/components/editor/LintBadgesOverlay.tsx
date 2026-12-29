import { useEdges, useNodes, ViewportPortal } from '@xyflow/react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { useMemo } from 'react';

import { Tooltip } from '@/components/ui/tooltip';
import { analyzeArchitecture } from '@/lib/architectureLint';
import {
  buildLintMarkers,
  describeMarker,
  type LintMarker,
  type LintMarkers,
} from '@/lib/lintMarkers';
import { cn } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';
import { useViewAidsStore } from '@/store/viewAidsStore';

import type { ConnectionFlowEdge, RoleFlowNode } from './flowTypes';

const BADGE_SIZE = 22;
const EDGE_BADGE_LIFT = 22;

/** Architecture-health findings for the sheet, recomputed only when the sheet content changes. */
function useLintMarkers(enabled: boolean): LintMarkers | null {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const healthRules = useGraphStore((state) => state.healthRules);
  const detectCycles = useViewAidsStore((state) => state.detectCycles);
  return useMemo(() => {
    if (!enabled) {
      return null;
    }
    return buildLintMarkers(
      analyzeArchitecture(nodes, edges, healthRules, { detectCycles }).findings,
    );
  }, [enabled, nodes, edges, healthRules, detectCycles]);
}

function openLintFor(itemId: string): void {
  useViewAidsStore.getState().setLintFocusId(itemId);
  useUiStore.getState().setArchitectureLintOpen(true);
}

function LintBadge({
  itemId,
  itemName,
  marker,
  x,
  y,
}: {
  itemId: string;
  itemName: string;
  marker: LintMarker;
  x: number;
  y: number;
}): React.JSX.Element {
  const isError = marker.severity === 'error';
  const Icon = isError ? ShieldAlert : AlertTriangle;
  const count = marker.messages.length;
  return (
    <Tooltip
      side="top"
      content={
        <ul className="max-w-64 space-y-1 text-left">
          {marker.messages.map((message) => (
            <li key={message.findingId} className="flex gap-1.5">
              <span aria-hidden>{message.severity === 'error' ? '⛔' : '⚠️'}</span>
              <span>
                <span className="font-semibold">{message.title}</span>
                {message.note && <span className="opacity-85"> — {message.note}</span>}
              </span>
            </li>
          ))}
          <li className="pt-0.5 text-[11px] opacity-75">Click to open Architecture Health</li>
        </ul>
      }
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          openLintFor(itemId);
        }}
        aria-label={`${itemName}: ${describeMarker(marker)}. Open in Architecture Health.`}
        className={cn(
          'nodrag nopan pointer-events-auto absolute flex items-center gap-0.5 rounded-full border-2 border-background px-1 text-[11px] font-bold leading-none text-white shadow-md transition-transform hover:scale-110 focus-visible:scale-110',
          isError ? 'bg-red-600' : 'bg-amber-500 text-black',
        )}
        style={{
          left: x - BADGE_SIZE / 2,
          top: y - BADGE_SIZE / 2,
          height: BADGE_SIZE,
          minWidth: BADGE_SIZE,
        }}
      >
        <Icon className="size-3" aria-hidden />
        {count > 1 && <span>{count}</span>}
      </button>
    </Tooltip>
  );
}

/** Small severity badges on cards and connections that break an architecture or health rule. */
export function LintBadgesOverlay(): React.JSX.Element | null {
  const enabled = useViewAidsStore((state) => state.showLintBadges);
  const markers = useLintMarkers(enabled);
  const liveNodes = useNodes<RoleFlowNode>();
  const liveEdges = useEdges<ConnectionFlowEdge>();

  if (!markers || (markers.nodes.size === 0 && markers.edges.size === 0)) {
    return null;
  }
  const boxes = new Map(
    liveNodes.map((node) => [
      node.id,
      {
        x: node.position.x,
        y: node.position.y,
        width: node.measured?.width ?? 0,
        height: node.measured?.height ?? 0,
        title: node.data.role.title,
      },
    ]),
  );

  return (
    <ViewportPortal>
      <div
        className="pointer-events-none absolute left-0 top-0"
        style={{ zIndex: 1500 }}
        data-export-role="lint"
      >
        {[...markers.nodes].map(([nodeId, marker]) => {
          const box = boxes.get(nodeId);
          if (!box || box.width === 0) {
            return null;
          }
          return (
            <LintBadge
              key={`n-${nodeId}`}
              itemId={nodeId}
              itemName={box.title || 'Untitled card'}
              marker={marker}
              x={box.x + box.width - 4}
              y={box.y + 4}
            />
          );
        })}
        {liveEdges.map((edge) => {
          const marker = markers.edges.get(edge.id);
          const source = boxes.get(edge.source);
          const target = boxes.get(edge.target);
          if (!marker || !source || !target) {
            return null;
          }
          return (
            <LintBadge
              key={`e-${edge.id}`}
              itemId={edge.id}
              itemName={`Connection ${source.title} to ${target.title}`}
              marker={marker}
              x={(source.x + source.width / 2 + target.x + target.width / 2) / 2}
              // Sit just above the midpoint so the connection label stays readable.
              y={
                (source.y + source.height / 2 + target.y + target.height / 2) / 2 - EDGE_BADGE_LIFT
              }
            />
          );
        })}
      </div>
    </ViewportPortal>
  );
}
