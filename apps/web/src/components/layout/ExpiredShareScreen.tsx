import { Clock, Home, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { formatExpiry } from '@/lib/shareAccess';
import { openOwnSheet, removeSharedCopy } from '@/lib/sharedCopies';
import { usePlatformUiStore } from '@/store/platformUiStore';

interface ExpiredShareScreenProps {
  sheetName: string;
  expiresAt: string | null;
  /** Set when the expired sheet is a local copy that can be removed. */
  copyBoardId: string | null;
}

/** Full-page notice shown instead of a shared sheet whose link has expired. */
export function ExpiredShareScreen({
  sheetName,
  expiresAt,
  copyBoardId,
}: ExpiredShareScreenProps): React.JSX.Element {
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<void>, failure: string): Promise<void> {
    setBusy(true);
    try {
      await task();
      usePlatformUiStore.getState().setExpiredShare(null);
    } catch (error) {
      toast.error(failure, { description: error instanceof Error ? error.message : undefined });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full items-center justify-center bg-background p-8" role="alert">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <Clock className="size-10 text-muted-foreground" aria-hidden />
        <h1 className="text-xl font-semibold">This share link has expired</h1>
        <p className="text-sm text-muted-foreground">
          “{sheetName}” was shared until {formatExpiry(expiresAt)}. Ask the person who shared it for
          a new link.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {copyBoardId && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(() => removeSharedCopy(copyBoardId), 'Could not remove the copy')
              }
            >
              <Trash2 /> Remove this copy
            </Button>
          )}
          <Button
            disabled={busy}
            onClick={() => void run(openOwnSheet, 'Could not open your sheets')}
          >
            <Home /> Go to my sheets
          </Button>
        </div>
      </div>
    </div>
  );
}
