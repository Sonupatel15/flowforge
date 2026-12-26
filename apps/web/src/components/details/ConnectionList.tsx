import { type ConnectionEdge, EDGE_TYPE_META, type RoleNode } from '@flowforge/shared';
import { ArrowLeft, ArrowLeftRight, ArrowRight } from 'lucide-react';

import { revealEdge, revealNode } from '@/lib/actions';

interface ConnectionListProps {
  title: string;
  edges: ConnectionEdge[];
  nodesById: Map<string, RoleNode>;
  /** Which end of each edge is "the other role" for this list. */
  otherEnd: 'source' | 'target';
}

export function ConnectionList({
  title,
  edges,
  nodesById,
  otherEnd,
}: ConnectionListProps): React.JSX.Element {
  return (
    <section className="space-y-2" aria-label={title}>
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title} <span className="font-normal normal-case">({edges.length})</span>
      </h4>
      {edges.length === 0 && <p className="text-xs italic text-muted-foreground">None.</p>}
      <ul className="space-y-1.5">
        {edges.map((edge) => {
          const otherId = otherEnd === 'source' ? edge.source : edge.target;
          const other = nodesById.get(otherId);
          const color = EDGE_TYPE_META[edge.type].color;
          let DirectionIcon = otherEnd === 'source' ? ArrowLeft : ArrowRight;
          if (edge.direction === 'two-way') {
            DirectionIcon = ArrowLeftRight;
          }
          return (
            <li
              key={edge.id}
              className="flex items-stretch overflow-hidden rounded-lg border bg-card"
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left hover:bg-accent"
                onClick={() => revealEdge(edge.id)}
                title="Show this connection"
              >
                <span
                  className="h-6 w-1 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {edge.label || 'Unnamed connection'}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {EDGE_TYPE_META[edge.type].label}
                    {edge.whatFlows ? ` · ${edge.whatFlows}` : ''}
                  </span>
                </span>
                <DirectionIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
              {other && (
                <button
                  type="button"
                  className="max-w-[40%] truncate border-l px-2.5 text-xs font-medium hover:bg-accent"
                  onClick={() => revealNode(other.id)}
                  title={`Go to ${other.title}`}
                >
                  {other.title}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
