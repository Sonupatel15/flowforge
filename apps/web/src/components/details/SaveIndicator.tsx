import { AnimatePresence, motion } from 'framer-motion';
import { Check, CloudOff, Loader2 } from 'lucide-react';

import { useUiStore } from '@/store/uiStore';

export function SaveIndicator(): React.JSX.Element {
  const status = useUiStore((state) => state.saveStatus);

  return (
    <div className="flex h-5 items-center text-xs text-muted-foreground" aria-live="polite">
      <AnimatePresence mode="wait">
        {status === 'saving' && (
          <motion.span
            key="saving"
            className="flex items-center gap-1"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <Loader2 className="size-3.5 animate-spin" /> Saving…
          </motion.span>
        )}
        {status === 'saved' && (
          <motion.span
            key="saved"
            className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <Check className="size-3.5" /> Saved
          </motion.span>
        )}
        {status === 'error' && (
          <motion.span
            key="error"
            className="flex items-center gap-1 text-destructive"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <CloudOff className="size-3.5" /> Not saved
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
