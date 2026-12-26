import { motion } from 'framer-motion';
import { MousePointerClick, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { addNode } from '@/lib/actions';

interface EmptyCanvasHintProps {
  readOnly: boolean;
}

export function EmptyCanvasHint({ readOnly }: EmptyCanvasHintProps): React.JSX.Element {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/80 p-8 text-center shadow-sm backdrop-blur"
      >
        <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MousePointerClick className="size-6" aria-hidden />
        </div>
        {readOnly ? (
          <p className="text-sm text-muted-foreground">This board is empty.</p>
        ) : (
          <>
            <div>
              <p className="font-semibold">Double-click to add your first role</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Then drag from a role’s edge dot to another role to connect them.
              </p>
            </div>
            <Button onClick={() => addNode()}>
              <Plus /> Add a role
            </Button>
          </>
        )}
      </motion.div>
    </div>
  );
}
