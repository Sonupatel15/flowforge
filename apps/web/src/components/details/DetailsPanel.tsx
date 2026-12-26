import { AnimatePresence, motion } from 'framer-motion';
import { Copy, PanelRightClose, PanelRightOpen, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { deleteSelection, duplicateSelection } from '@/lib/actions';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { BoardOverview } from './BoardOverview';
import { EdgeDetails } from './EdgeDetails';
import { NodeDetails } from './NodeDetails';
import { SaveIndicator } from './SaveIndicator';

interface DetailsPanelProps {
  readOnly: boolean;
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function PanelBody({ readOnly }: DetailsPanelProps): React.JSX.Element {
  const selection = useGraphStore((state) => state.selection);
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const selectedCount = selection.nodeIds.length + selection.edgeIds.length;

  if (selectedCount > 1) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold">{selectedCount} items selected</h2>
        <p className="text-sm text-muted-foreground">
          {pluralize(selection.nodeIds.length, 'role', 'roles')} and{' '}
          {pluralize(selection.edgeIds.length, 'connection', 'connections')}. Drag any of them to
          move the whole group.
        </p>
        {!readOnly && (
          <div className="flex gap-2">
            {selection.nodeIds.length > 0 && (
              <Button variant="outline" size="sm" onClick={duplicateSelection}>
                <Copy /> Duplicate roles
              </Button>
            )}
            <Button variant="destructive" size="sm" onClick={deleteSelection}>
              <Trash2 /> Delete all
            </Button>
          </div>
        )}
      </div>
    );
  }

  const selectedNode = nodes.find((node) => node.id === selection.nodeIds[0]);
  if (selectedNode) {
    return <NodeDetails key={selectedNode.id} role={selectedNode} readOnly={readOnly} />;
  }
  const selectedEdge = edges.find((edge) => edge.id === selection.edgeIds[0]);
  if (selectedEdge) {
    return <EdgeDetails key={selectedEdge.id} connection={selectedEdge} readOnly={readOnly} />;
  }
  return <BoardOverview readOnly={readOnly} />;
}

export function DetailsPanel({ readOnly }: DetailsPanelProps): React.JSX.Element {
  const isOpen = useUiStore((state) => state.detailsOpen);
  const setDetailsOpen = useUiStore((state) => state.setDetailsOpen);
  const selectedId = useGraphStore(
    (state) => state.selection.nodeIds[0] ?? state.selection.edgeIds[0] ?? '',
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  // Start each newly selected item's details from the top instead of the previous scroll offset.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [selectedId]);

  return (
    <>
      <AnimatePresence initial={false}>
        {isOpen && (
          <>
            <motion.div
              key="details-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-30 bg-background/40 backdrop-blur-[1px] md:hidden"
              aria-hidden
              onClick={() => setDetailsOpen(false)}
            />
            <motion.aside
              key="details"
              initial={{ x: 40, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 38 }}
              className="absolute inset-y-0 right-0 z-40 h-full w-[min(380px,calc(100vw-2.5rem))] shrink-0 overflow-hidden border-l bg-background shadow-xl md:static md:z-10 md:w-[380px] md:shadow-none"
              aria-label="Details panel"
            >
              <div className="flex h-full w-full flex-col">
                <header className="flex h-11 shrink-0 items-center justify-between border-b px-4">
                  <span className="text-sm font-semibold">Details</span>
                  <div className="flex items-center gap-2">
                    {!readOnly && <SaveIndicator />}
                    <Tooltip content="Hide panel">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setDetailsOpen(false)}
                        aria-label="Hide details panel"
                      >
                        <PanelRightClose />
                      </Button>
                    </Tooltip>
                  </div>
                </header>
                <div ref={scrollRef} className="flex-1 overflow-y-auto p-4">
                  <PanelBody readOnly={readOnly} />
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
      {!isOpen && (
        <div className="absolute right-3 top-3 z-30">
          <Tooltip
            content="Open Details & Style Sidebar (Alt+D)"
            description="Edit text, fonts, shapes, logos, inputs/outputs, and capacity badges."
            side="left"
          >
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 bg-card/95 shadow-md backdrop-blur"
              onClick={() => setDetailsOpen(true)}
              aria-label="Show details panel"
            >
              <PanelRightOpen className="size-4 text-primary" />
              <span>Inspector</span>
            </Button>
          </Tooltip>
        </div>
      )}
    </>
  );
}
