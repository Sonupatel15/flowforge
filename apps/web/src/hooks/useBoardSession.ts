import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { api, ApiError } from '@/lib/api';
import { navigateHome, navigateToBoard } from '@/lib/router';
import { parseSharedStateFromHash } from '@/lib/shareUrl';
import { BoardSyncEngine } from '@/lib/syncEngine';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

export type SessionStatus = 'loading' | 'ready' | 'no-boards' | 'error';

export interface BoardSession {
  status: SessionStatus;
  errorMessage: string;
  retry: () => void;
}

const REMOTE_TOAST_THROTTLE_MS = 4000;

/** Loads the board from the URL, keeps it saved and live-updated, and handles missing boards. */
export function useBoardSession(boardId: string | null, readOnly: boolean): BoardSession {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const engineRef = useRef<BoardSyncEngine | null>(null);
  const lastRemoteToastRef = useRef(0);

  const retry = useCallback((): void => {
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');

    async function openFirstBoard(): Promise<void> {
      // Zero-backend shared diagram link (#state=...)
      if (window.location.hash.startsWith('#state=')) {
        try {
          const shared = await parseSharedStateFromHash(window.location.hash);
          if (shared && !cancelled) {
            window.history.replaceState(null, '', '/');
            const created = await api.createBoard({
              ...shared,
              name: `${shared.name} (Shared)`,
            });
            toast.success(`Opened shared diagram “${shared.name}”`);
            navigateToBoard(created.id, { replace: true, readOnly });
            return;
          }
        } catch {
          toast.error('Could not decode shared diagram link.');
        }
      }

      const boards = await api.listBoards();
      if (cancelled) {
        return;
      }
      const first = boards[0];
      if (first) {
        navigateToBoard(first.id, { replace: true, readOnly });
      } else if (!readOnly) {
        const fresh = await api.createBoard({ name: 'Sheet 1' });
        if (!cancelled) {
          navigateToBoard(fresh.id, { replace: true, readOnly });
        }
      } else {
        useGraphStore.getState().clearBoard();
        setStatus('no-boards');
      }
    }

    async function openBoard(id: string): Promise<void> {
      const board = await api.getBoard(id);
      if (cancelled) {
        return;
      }
      useGraphStore.getState().loadBoard(board);
      useUiStore.getState().setFocus(null);
      useUiStore.getState().stopPresentation();
      useUiStore.getState().setSaveStatus('idle');

      const engine = new BoardSyncEngine(board, readOnly, {
        onStatusChange: (syncStatus) => useUiStore.getState().setSaveStatus(syncStatus),
        onSaveError: (message) =>
          toast.error('Could not save your change', { description: message }),
        onRemoteChange: (actor) => {
          const now = Date.now();
          if (now - lastRemoteToastRef.current < REMOTE_TOAST_THROTTLE_MS) {
            return;
          }
          lastRemoteToastRef.current = now;
          toast.info(actor ? `${actor} updated this board` : 'This board was updated');
        },
        onBoardDeleted: () => {
          toast.warning('This board was deleted by someone else.');
          navigateHome();
        },
      });
      engine.start();
      engineRef.current = engine;
      setStatus('ready');
    }

    const load = boardId ? openBoard(boardId) : openFirstBoard();
    load.catch((error: unknown) => {
      if (cancelled) {
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        toast.error('That board does not exist any more – opening another one.');
        navigateHome();
        return;
      }
      setErrorMessage(error instanceof Error ? error.message : 'Could not load the board.');
      setStatus('error');
    });

    return () => {
      cancelled = true;
      engineRef.current?.stop();
      engineRef.current = null;
    };
  }, [boardId, readOnly, attempt]);

  useEffect(() => {
    function warnAboutUnsavedChanges(event: BeforeUnloadEvent): void {
      if (engineRef.current?.hasPendingChanges()) {
        event.preventDefault();
      }
    }
    window.addEventListener('beforeunload', warnAboutUnsavedChanges);
    return () => window.removeEventListener('beforeunload', warnAboutUnsavedChanges);
  }, []);

  return { status, errorMessage, retry };
}
