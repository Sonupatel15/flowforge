import { AnimatePresence, motion } from 'framer-motion';
import { Crosshair, Radar, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

/** Shown while "Focus" or "What reaches this?" is active, with a quick way out. */
export function FocusBanner(): React.JSX.Element {
  const focus = useUiStore((state) => state.focus);
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const title = useGraphStore(
    (state) => state.nodes.find((node) => node.id === focus?.nodeId)?.title,
  );
  const visible = focus !== null && title !== undefined && !isPresenting;

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm shadow-md"
          role="status"
        >
          {focus?.mode === 'upstream' ? (
            <Radar className="size-4 text-primary" />
          ) : (
            <Crosshair className="size-4 text-primary" />
          )}
          <span>
            {focus?.mode === 'upstream' ? 'Everything that reaches ' : 'Focused on '}
            <strong>{title}</strong>
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            aria-label="Clear focus"
            onClick={() => useUiStore.getState().setFocus(null)}
          >
            <X />
          </Button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
