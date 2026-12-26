import type { ConnectionEdge, RoleNode } from '@flowforge/shared';
import { EDGE_TYPE_META, resolveNodeColor } from '@flowforge/shared';
import { AnimatePresence } from 'framer-motion';
import { Orbit, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from 'react-force-graph-3d';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useHighlight, useVisibleGraph } from '@/hooks/useDerivedGraph';
import type { ResolvedTheme } from '@/hooks/useTheme';
import { downloadDataUrl } from '@/lib/download';
import { type Highlight, isEdgeDimmed, isNodeDimmed } from '@/lib/highlight';
import { escapeHtml, slugify } from '@/lib/utils';
import { registerViewCommands } from '@/lib/viewCommands';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { FloatingRoleCard } from './FloatingRoleCard';
import { createRoleSphere } from './sceneObjects';

interface SphereData {
  id: string;
  role: RoleNode;
}

interface LinkData {
  id: string;
  connection: ConnectionEdge;
}

type SphereObject = NodeObject<SphereData>;
type LinkLine = LinkObject<SphereData, LinkData>;
type GraphMethods = ForceGraphMethods<SphereObject, LinkLine>;

interface GraphData {
  nodes: SphereObject[];
  links: LinkLine[];
}

interface OrbitLikeControls {
  autoRotate?: boolean;
  autoRotateSpeed?: number;
}

const CAMERA_DISTANCE = 140;
const LINK_DISTANCE = 85;
const CHARGE_STRENGTH = -320;
const INITIAL_FIT_DELAY_MS = 1500;
const DIMMED_LINK_ALPHA = '22';

interface Graph3DProps {
  theme: ResolvedTheme;
}

function hasPosition(
  node: SphereObject,
): node is SphereObject & { x: number; y: number; z: number } {
  return typeof node.x === 'number' && typeof node.y === 'number' && typeof node.z === 'number';
}

export default function Graph3D({ theme }: Graph3DProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<GraphMethods | undefined>(undefined);
  const sphereCacheRef = useRef(new Map<string, SphereObject>());
  const linkCacheRef = useRef(new Map<string, LinkLine>());
  const graphDataRef = useRef<{ key: string; data: GraphData } | null>(null);
  const highlightRef = useRef<Highlight | null>(null);
  const hasFittedRef = useRef(false);
  const [size, setSize] = useState({ width: 800, height: 600 });

  const { nodes, edges } = useVisibleGraph();
  const highlight = useHighlight();
  const selection = useGraphStore((state) => state.selection);
  const autoRotate = useUiStore((state) => state.autoRotate);
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const darkTheme = theme === 'dark';

  /* Keep the canvas the size of its container (measured before the first paint). */
  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) {
      return;
    }
    const updateSize = (width: number, height: number): void => {
      const next = {
        width: Math.max(1, Math.floor(width)),
        height: Math.max(1, Math.floor(height)),
      };
      setSize((current) =>
        current.width === next.width && current.height === next.height ? current : next,
      );
    };
    const rect = element.getBoundingClientRect();
    updateSize(rect.width, rect.height);
    const observer = new ResizeObserver(([entry]) => {
      updateSize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /*
   * Re-use node and link objects between renders so the force layout keeps its positions.
   * Content-only edits (titles, colours, labels) keep the same graphData object, so the
   * simulation is not re-heated and the graph does not jump while someone types.
   */
  const graphData = useMemo(() => {
    const sphereCache = sphereCacheRef.current;
    const spheres: SphereObject[] = nodes.map((role) => {
      const cached = sphereCache.get(role.id);
      if (cached) {
        cached.role = role;
        return cached;
      }
      const created: SphereObject = { id: role.id, role };
      sphereCache.set(role.id, created);
      return created;
    });
    const linkCache = linkCacheRef.current;
    const links: LinkLine[] = edges.map((connection) => {
      const cacheKey = `${connection.id}:${connection.source}>${connection.target}`;
      const cached = linkCache.get(cacheKey);
      if (cached) {
        cached.connection = connection;
        return cached;
      }
      const created: LinkLine = {
        id: connection.id,
        source: connection.source,
        target: connection.target,
        connection,
      };
      linkCache.set(cacheKey, created);
      return created;
    });
    const key = `${nodes.map((role) => role.id).join('|')}#${edges
      .map((connection) => `${connection.id}:${connection.source}>${connection.target}`)
      .join('|')}`;
    if (graphDataRef.current?.key === key) {
      return graphDataRef.current.data;
    }
    const data: GraphData = { nodes: spheres, links };
    graphDataRef.current = { key, data };
    return data;
  }, [nodes, edges]);

  const flyToNodes = useCallback((nodeIds: string[]): void => {
    const graph = graphRef.current;
    if (!graph) {
      return;
    }
    const targets = nodeIds
      .map((id) => sphereCacheRef.current.get(id))
      .filter((node): node is SphereObject => node !== undefined && hasPosition(node));
    if (targets.length === 0) {
      return;
    }
    const center = {
      x: targets.reduce((sum, node) => sum + (node.x ?? 0), 0) / targets.length,
      y: targets.reduce((sum, node) => sum + (node.y ?? 0), 0) / targets.length,
      z: targets.reduce((sum, node) => sum + (node.z ?? 0), 0) / targets.length,
    };
    const length = Math.hypot(center.x, center.y, center.z);
    const distance = CAMERA_DISTANCE + (targets.length > 1 ? 60 : 0);
    const cameraPosition =
      length < 1
        ? { x: 0, y: 0, z: distance }
        : {
            x: center.x * (1 + distance / length),
            y: center.y * (1 + distance / length),
            z: center.z * (1 + distance / length),
          };
    graph.cameraPosition(cameraPosition, center, 1200);
  }, []);

  const resetCamera = useCallback((): void => {
    graphRef.current?.zoomToFit(800, 90);
  }, []);

  /* First framing: the active presentation step or focus if there is one, otherwise the whole graph. */
  const frameInitialView = useCallback((): void => {
    if (hasFittedRef.current) {
      return;
    }
    hasFittedRef.current = true;
    const highlightedIds = highlightRef.current?.nodeIds;
    if (highlightedIds && highlightedIds.size > 0) {
      flyToNodes([...highlightedIds]);
    } else {
      resetCamera();
    }
  }, [flyToNodes, resetCamera]);

  useEffect(() => {
    highlightRef.current = highlight;
  }, [highlight]);

  /*
   * Release the WebGL context when the view unmounts; browsers only allow a handful of live
   * contexts, so toggling 2D/3D repeatedly would otherwise eventually break the 3D view.
   * Deferred so React StrictMode's simulated unmount/remount does not kill the live context.
   */
  const isMountedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    const renderer = graphRef.current?.renderer();
    return () => {
      isMountedRef.current = false;
      window.setTimeout(() => {
        if (!isMountedRef.current) {
          renderer?.forceContextLoss();
        }
      }, 0);
    };
  }, []);

  useEffect(() => {
    return registerViewCommands({
      fitView: resetCamera,
      focusNodes: flyToNodes,
      getNewNodePosition: () => ({
        x: Math.round(Math.random() * 400),
        y: Math.round(Math.random() * 300),
      }),
      getNodeSizes: () => new Map(),
      exportPng: async () => {
        const graph = graphRef.current;
        if (!graph) {
          throw new Error('The 3D view is not ready yet.');
        }
        const boardName = useGraphStore.getState().boardName;
        downloadDataUrl(
          graph.renderer().domElement.toDataURL('image/png'),
          `${slugify(boardName)}-3d.png`,
        );
        toast.success('Exported the current 3D view as PNG');
      },
      capturePngDataUrl: async () =>
        graphRef.current?.renderer().domElement.toDataURL('image/png') ?? null,
      exportSvg: null,
    });
  }, [flyToNodes, resetCamera]);

  /* Spread the spheres out so labels stay readable, and frame the graph once it has settled a bit. */
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) {
      return;
    }
    graph.d3Force('link')?.distance(LINK_DISTANCE);
    graph.d3Force('charge')?.strength(CHARGE_STRENGTH);
    graph.d3ReheatSimulation();
    const timer = window.setTimeout(frameInitialView, INITIAL_FIT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [frameInitialView]);

  /* Auto-rotate (orbit controls) */
  useEffect(() => {
    const controls = graphRef.current?.controls() as OrbitLikeControls | undefined;
    if (controls) {
      controls.autoRotate = autoRotate;
      controls.autoRotateSpeed = 1.2;
    }
  }, [autoRotate]);

  const selectedNodeId = selection.nodeIds.length === 1 ? selection.nodeIds[0] : null;
  const selectedRole = selectedNodeId
    ? nodes.find((role) => role.id === selectedNodeId)
    : undefined;
  const selectedEdgeIds = useMemo(() => new Set(selection.edgeIds), [selection.edgeIds]);
  const selectedNodeIds = useMemo(() => new Set(selection.nodeIds), [selection.nodeIds]);

  const roleById = useMemo(() => new Map(nodes.map((role) => [role.id, role])), [nodes]);
  const connectionById = useMemo(
    () => new Map(edges.map((connection) => [connection.id, connection])),
    [edges],
  );
  const connectionOf = useCallback(
    (link: LinkLine): ConnectionEdge => connectionById.get(link.id) ?? link.connection,
    [connectionById],
  );

  const buildNodeObject = useCallback(
    (node: SphereObject) => {
      const role = roleById.get(node.id) ?? node.role;
      return createRoleSphere({
        title: role.title,
        color: resolveNodeColor(role.category, role.color),
        dimmed: isNodeDimmed(highlight, node.id),
        selected: selectedNodeIds.has(node.id),
        darkTheme,
      });
    },
    [highlight, selectedNodeIds, darkTheme, roleById],
  );

  /*
   * Link accessors are memoised: three-forcegraph rebuilds every link (and restarts the
   * particles) whenever one of them changes identity. Reading through `connectionOf` keeps
   * them fresh after content edits that leave graphData untouched.
   */
  const linkColor = useCallback(
    (link: LinkLine): string => {
      const color = EDGE_TYPE_META[connectionOf(link).type].color;
      return isEdgeDimmed(highlight, link.id) ? `${color}${DIMMED_LINK_ALPHA}` : color;
    },
    [highlight, connectionOf],
  );

  const linkParticles = useCallback(
    (link: LinkLine): number => {
      if (isEdgeDimmed(highlight, link.id)) {
        return 0;
      }
      return highlight.edgeIds ? 6 : 3;
    },
    [highlight],
  );

  const linkWidth = useCallback(
    (link: LinkLine): number => (selectedEdgeIds.has(link.id) ? 2.5 : 1),
    [selectedEdgeIds],
  );

  const linkCurvature = useCallback(
    (link: LinkLine): number => (connectionOf(link).direction === 'two-way' ? 0.15 : 0),
    [connectionOf],
  );

  const linkParticleColor = useCallback(
    (link: LinkLine): string => EDGE_TYPE_META[connectionOf(link).type].color,
    [connectionOf],
  );

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden"
      aria-label="3D explain view"
    >
      <ForceGraph3D<SphereData, LinkData>
        ref={graphRef}
        width={size.width}
        height={size.height}
        graphData={graphData}
        backgroundColor={darkTheme ? '#070b16' : '#f1f4f9'}
        showNavInfo={false}
        controlType="orbit"
        rendererConfig={{ preserveDrawingBuffer: true, antialias: true, alpha: false }}
        nodeThreeObject={buildNodeObject}
        nodeLabel={(node) =>
          `<div class="flowforge-3d-tooltip"><strong>${escapeHtml(node.role.title)}</strong>${escapeHtml(node.role.oneLiner)}</div>`
        }
        linkLabel={(link) =>
          `<div class="flowforge-3d-tooltip"><strong>${escapeHtml(link.connection.label || 'Connection')}</strong>${escapeHtml(link.connection.whatFlows || 'No details yet')}</div>`
        }
        linkColor={linkColor}
        linkWidth={linkWidth}
        linkOpacity={0.55}
        linkCurvature={linkCurvature}
        linkDirectionalArrowLength={5}
        linkDirectionalArrowRelPos={0.92}
        linkDirectionalArrowColor={linkColor}
        linkDirectionalParticles={linkParticles}
        linkDirectionalParticleSpeed={0.006}
        linkDirectionalParticleWidth={2.6}
        linkDirectionalParticleColor={linkParticleColor}
        linkHoverPrecision={6}
        onNodeClick={(node) => {
          // While presenting, clicks only move the camera so the story's state is left intact.
          if (!useUiStore.getState().presentation) {
            useGraphStore.getState().selectNode(node.id);
          }
          flyToNodes([node.id]);
        }}
        onLinkClick={(link) => {
          if (useUiStore.getState().presentation) {
            return;
          }
          useGraphStore.getState().selectEdge(link.id);
          useUiStore.getState().setDetailsOpen(true);
        }}
        onBackgroundClick={() => {
          if (!useUiStore.getState().presentation) {
            useGraphStore.getState().clearSelection();
          }
        }}
        onEngineStop={frameInitialView}
        cooldownTicks={120}
        enableNodeDrag
      />

      {!isPresenting && (
        <div className="absolute bottom-4 left-4 flex items-center gap-3 rounded-lg border bg-card/90 px-3 py-2 shadow-sm backdrop-blur">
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

      <AnimatePresence>
        {selectedRole && !isPresenting && (
          <FloatingRoleCard
            key={selectedRole.id}
            role={selectedRole}
            onClose={() => useGraphStore.getState().clearSelection()}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
