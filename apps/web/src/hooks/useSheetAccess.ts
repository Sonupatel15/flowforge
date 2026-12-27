import { useEffect, useState } from 'react';

import { useRoute } from '@/lib/router';
import {
  canCommentWith,
  isCanvasReadOnlyFor,
  isGrantExpired,
  type ShareGrant,
} from '@/lib/shareAccess';
import { usePlatformUiStore } from '@/store/platformUiStore';

export interface SheetAccess {
  /** The share grant that applies to the open sheet, or null for the person's own sheets. */
  grant: ShareGrant | null;
  expired: boolean;
  canvasReadOnly: boolean;
  canComment: boolean;
}

/** Longest delay setTimeout supports (~24.8 days). */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * What the open sheet's share link allows. Server-mode links carry the grant in the URL; sheets
 * opened from a static link remember theirs in this browser. Enforced by the app only.
 */
export function useSheetAccess(): SheetAccess {
  const route = useRoute();
  const storedGrant = usePlatformUiStore((state) =>
    route.boardId ? (state.sheetGrants[route.boardId] ?? null) : null,
  );
  const grant = route.share ?? storedGrant;
  const [now, setNow] = useState(() => Date.now());

  // Re-render when the grant expires while the sheet is open.
  const expiresAt = grant?.expiresAt ?? null;
  useEffect(() => {
    if (!expiresAt) return;
    const delay = Date.parse(expiresAt) - Date.now();
    if (delay <= 0) return;
    const handle = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(delay + 50, MAX_TIMEOUT_MS),
    );
    return () => window.clearTimeout(handle);
  }, [expiresAt, now]);

  if (!grant) {
    return { grant: null, expired: false, canvasReadOnly: false, canComment: true };
  }
  return {
    grant,
    expired: isGrantExpired(grant, Math.max(now, Date.now())),
    canvasReadOnly: isCanvasReadOnlyFor(grant.permission),
    canComment: canCommentWith(grant.permission),
  };
}
