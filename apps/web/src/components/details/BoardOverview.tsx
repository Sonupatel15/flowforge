import { CATEGORY_META, EDGE_TYPE_META } from '@flowforge/shared';
import { Lightbulb, Table2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { updateBoardDescription } from '@/lib/actions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { CommentSection } from './CommentSection';

interface BoardOverviewProps {
  readOnly: boolean;
}

const TIPS = [
  'Double-click the canvas (or press N) to add a role.',
  'Connect roles with the Connect tool (C), by dragging from a role’s edge handle, or inside a role’s Links tab.',
  'Drag any role anywhere for freeform placement (auto-saved), or use Top-Down / Left-Right auto-layout.',
  'Open “Analyze I/O” in the top bar to view the full Input/Output matrix and flow chains.',
  'Press ? to see every keyboard shortcut.',
];

export function BoardOverview({ readOnly }: BoardOverviewProps): React.JSX.Element {
  const boardName = useGraphStore((state) => state.boardName);
  const description = useGraphStore((state) => state.boardDescription);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const stories = useGraphStore((state) => state.stories);
  const [draft, setDraft] = useState(description);

  useEffect(() => setDraft(description), [description]);

  const categoryCounts = Object.entries(CATEGORY_META)
    .map(([category, meta]) => ({
      ...meta,
      count: nodes.filter((node) => node.category === category).length,
    }))
    .filter((entry) => entry.count > 0);

  const typeCounts = Object.entries(EDGE_TYPE_META)
    .map(([edgeType, meta]) => ({
      ...meta,
      count: edges.filter((edge) => edge.type === edgeType).length,
    }))
    .filter((entry) => entry.count > 0);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Board</p>
        <h2 className="break-words text-lg font-semibold leading-tight">{boardName}</h2>
      </div>

      <Textarea
        aria-label="Board description"
        value={draft}
        readOnly={readOnly}
        rows={3}
        maxLength={2000}
        placeholder={readOnly ? 'No description.' : 'What does this board explain?'}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== description) {
            void updateBoardDescription(draft);
          }
        }}
      />

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: 'Roles', value: nodes.length },
          { label: 'Connections', value: edges.length },
          { label: 'Stories', value: stories.length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border bg-muted/40 py-2">
            <div className="text-xl font-semibold">{stat.value}</div>
            <div className="text-[11px] text-muted-foreground">{stat.label}</div>
          </div>
        ))}
      </div>

      <Button
        variant="outline"
        size="sm"
        className="w-full gap-1.5"
        onClick={() => useUiStore.getState().setAnalysisOpen(true)}
      >
        <Table2 className="size-4" /> Open Role I/O Flow Analysis
      </Button>

      {categoryCounts.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Role categories
          </h3>
          <ul className="space-y-1">
            {categoryCounts.map((entry) => (
              <li key={entry.label} className="flex items-center gap-2 text-sm">
                <span className="size-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                <span className="flex-1">{entry.label}</span>
                <span className="text-muted-foreground">{entry.count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {typeCounts.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Connection types
          </h3>
          <ul className="space-y-1">
            {typeCounts.map((entry) => (
              <li key={entry.label} className="flex items-center gap-2 text-sm">
                <span className="h-0.5 w-4 rounded" style={{ backgroundColor: entry.color }} />
                <span className="flex-1">{entry.label}</span>
                <span className="text-muted-foreground">{entry.count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!readOnly && (
        <section className="space-y-2 rounded-lg border border-dashed p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold">
            <Lightbulb className="size-3.5 text-amber-500" /> Tips
          </h3>
          <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
            {TIPS.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </section>
      )}
      <CommentSection targetType="board" targetId={null} title="Board comments" />
    </div>
  );
}
