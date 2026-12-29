import { ArrowDownRight, ArrowUpLeft, Download, Route } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { revealEdge, revealNode } from '@/lib/actions';
import { downloadText } from '@/lib/download';
import {
  computeDependencies,
  dependenciesToMarkdown,
  type DependencyItem,
  describeConnection,
  MAX_DEPENDENCY_DEPTH,
  MIN_DEPENDENCY_DEPTH,
} from '@/lib/model/dependencies';
import { slugify } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';

const DEPTHS = Array.from(
  { length: MAX_DEPENDENCY_DEPTH - MIN_DEPENDENCY_DEPTH + 1 },
  (_, index) => MIN_DEPENDENCY_DEPTH + index,
);

/** Shapes that are not architecture elements (layout helpers and annotations). */
const NON_ELEMENT_SHAPES = new Set(['lane', 'frame', 'sticky', 'text', 'image']);

/**
 * Upstream and downstream dependencies of the selected node (or the one picked here), direct and
 * transitive, plus the connections that pass via it. Read-only: it never edits the sheet.
 */
export function DependenciesTab(_props: { readOnly: boolean }): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const selectedNodeId = useGraphStore((state) => state.selection.nodeIds[0] ?? null);
  const [targetId, setTargetId] = useState<string | null>(selectedNodeId);
  const [depth, setDepth] = useState(1);

  // Follow the canvas selection; the picker covers the case when nothing is selected.
  useEffect(() => {
    if (selectedNodeId) setTargetId(selectedNodeId);
  }, [selectedNodeId]);

  const candidates = useMemo(
    () =>
      nodes
        .filter((node) => !NON_ELEMENT_SHAPES.has(node.shape))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [nodes],
  );
  const target = nodes.find((node) => node.id === targetId) ?? null;
  const report = useMemo(
    () => (target ? computeDependencies(nodes, edges, target.id, depth) : null),
    [nodes, edges, target, depth],
  );
  const titleOf = (nodeId: string): string =>
    nodes.find((node) => node.id === nodeId)?.title || 'Untitled';

  function exportMarkdown(): void {
    if (!report || !target) return;
    downloadText(
      dependenciesToMarkdown(report, titleOf),
      `${slugify(target.title)}-dependencies.md`,
      'text/markdown',
    );
  }

  return (
    <div className="space-y-3 p-3">
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="space-y-1">
          <label htmlFor="dependencies-node" className="text-xs font-medium text-muted-foreground">
            Node
          </label>
          <NativeSelect
            id="dependencies-node"
            value={target?.id ?? ''}
            onChange={(event) => setTargetId(event.target.value || null)}
            className="h-8 text-xs"
          >
            <option value="">Pick a node…</option>
            {candidates.map((node) => (
              <option key={node.id} value={node.id}>
                {node.title || 'Untitled'}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <label htmlFor="dependencies-depth" className="text-xs font-medium text-muted-foreground">
            Depth
          </label>
          <NativeSelect
            id="dependencies-depth"
            value={depth}
            onChange={(event) => setDepth(Number(event.target.value))}
            className="h-8 w-20 text-xs"
          >
            {DEPTHS.map((value) => (
              <option key={value} value={value}>
                {value === 1 ? '1 (direct)' : value}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {!report || !target ? (
        <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
          Select a node on the canvas or pick one above to see what it depends on.
        </p>
      ) : (
        <>
          <DependencySection
            title="Upstream"
            hint="depends on it"
            icon={<ArrowUpLeft className="size-3.5 text-primary" aria-hidden />}
            items={report.upstream}
            titleOf={titleOf}
          />
          <DependencySection
            title="Downstream"
            hint="it depends on"
            icon={<ArrowDownRight className="size-3.5 text-primary" aria-hidden />}
            items={report.downstream}
            titleOf={titleOf}
          />
          <section className="space-y-1.5">
            <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Route className="size-3.5 text-primary" aria-hidden /> Passes through{' '}
              {target.title || 'Untitled'}
              <span className="font-normal">({report.passesThrough.length})</span>
            </h3>
            {report.passesThrough.length === 0 ? (
              <p className="px-1 text-xs text-muted-foreground">No connections pass via it.</p>
            ) : (
              <ul className="space-y-0.5">
                {report.passesThrough.map((item) => (
                  <li key={item.edgeId}>
                    <button
                      type="button"
                      className="w-full truncate rounded-md px-2 py-1 text-left text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => revealEdge(item.edgeId)}
                    >
                      {describeConnection(item.fromId, item.toId, null, titleOf)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Button variant="outline" size="sm" className="w-full" onClick={exportMarkdown}>
            <Download /> Export as Markdown
          </Button>
        </>
      )}
    </div>
  );
}

function DependencySection({
  title,
  hint,
  icon,
  items,
  titleOf,
}: {
  title: string;
  hint: string;
  icon: React.ReactNode;
  items: DependencyItem[];
  titleOf: (nodeId: string) => string;
}): React.JSX.Element {
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {icon} {title} <span className="font-normal normal-case">({hint})</span>
        <span className="ml-auto font-normal">{items.length}</span>
      </h3>
      {items.length === 0 ? (
        <p className="px-1 text-xs text-muted-foreground">None.</p>
      ) : (
        <ul className="space-y-0.5">
          {items.map((item) => (
            <li
              key={item.nodeId}
              className="flex items-center gap-1 rounded-md text-xs hover:bg-accent"
              style={{ paddingLeft: `${(item.depth - 1) * 12}px` }}
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate rounded-md px-2 py-1 text-left font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Show the node on the canvas"
                onClick={() => revealNode(item.nodeId)}
              >
                {titleOf(item.nodeId)}
              </button>
              <button
                type="button"
                className="max-w-[55%] shrink-0 truncate rounded-md px-1.5 py-1 text-[10px] text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Show the connection on the canvas"
                onClick={() => revealEdge(item.edgeId)}
              >
                {describeConnection(item.fromId, item.toId, item.viaId, titleOf)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
