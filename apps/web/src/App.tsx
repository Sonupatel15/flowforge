import { ReactFlowProvider } from '@xyflow/react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Loader2, Plus, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Toaster } from 'sonner';

import { DetailsPanel } from '@/components/details/DetailsPanel';
import { AuthDialogs } from '@/components/dialogs/AuthDialogs';
import { LazyDialogs } from '@/components/dialogs/LazyDialogs';
import { NamePromptDialog } from '@/components/dialogs/NamePromptDialog';
import { GraphEditor2D } from '@/components/editor/GraphEditor2D';
import { ComponentLibraryPanel } from '@/components/layout/ComponentLibraryPanel';
import {
  EmailConfirmationBanner,
  ResendConfirmationButton,
} from '@/components/layout/EmailConfirmationBanner';
import { ExpiredShareScreen } from '@/components/layout/ExpiredShareScreen';
import { FocusBanner } from '@/components/layout/FocusBanner';
import { LeftToolbar } from '@/components/layout/LeftToolbar';
import { OutlinePanel } from '@/components/layout/OutlinePanel';
import { SheetTabBar } from '@/components/layout/SheetTabBar';
import { TopBar } from '@/components/layout/TopBar';
import { WhatIfPanel } from '@/components/layout/WhatIfPanel';
import { PresentationOverlay } from '@/components/present/PresentationOverlay';
import { StoryToolsOverlay } from '@/components/present/StoryToolsOverlay';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WebGLErrorBoundary } from '@/components/view3d/WebGLErrorBoundary';
import { useBoardSession } from '@/hooks/useBoardSession';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { usePresence } from '@/hooks/usePresence';
import { useSheetAccess } from '@/hooks/useSheetAccess';
import { useResolvedTheme } from '@/hooks/useTheme';
import { createBoard } from '@/lib/actions';
import { isLocalStorageMode, setApiUserName } from '@/lib/api';
import { useRoute } from '@/lib/router';
import { useNeedsEmailConfirmation, useSessionStore } from '@/lib/session';
import { useGraphStore } from '@/store/graphStore';
import { usePlatformUiStore } from '@/store/platformUiStore';
import { useUiStore } from '@/store/uiStore';

const Graph3D = lazy(() => import('@/components/view3d/Graph3D'));
const HistoryPanel = lazy(() =>
  import('@/components/layout/HistoryPanel').then((m) => ({ default: m.HistoryPanel })),
);

function CenteredMessage({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex h-full items-center justify-center p-8">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">{children}</div>
    </div>
  );
}

function LoadingView(): React.JSX.Element {
  return (
    <CenteredMessage>
      <Loader2 className="size-6 animate-spin text-primary" />
      <p className="text-sm text-muted-foreground">Loading board…</p>
    </CenteredMessage>
  );
}

export function App(): React.JSX.Element {
  const route = useRoute();
  const access = useSheetAccess();
  // Share links can make a sheet read-only (view / comment) or expire; enforced by the app only.
  const readOnly = route.readOnly || access.canvasReadOnly || access.expired;
  const expiredShare = usePlatformUiStore((state) => state.expiredShare);
  const historyPanelOpen = usePlatformUiStore((state) => state.historyPanelOpen);
  const theme = useResolvedTheme();
  const session = useBoardSession(route.boardId, readOnly);
  const boardId = useGraphStore((state) => state.boardId);
  const boardName = useGraphStore((state) => state.boardName);
  const viewMode = useUiStore((state) => state.viewMode);
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const zenMode = useUiStore((state) => state.zenMode);
  const userName = useUiStore((state) => state.userName);
  const needsEmailConfirmation = useNeedsEmailConfirmation();
  const signedInEmail = useSessionStore((state) => state.user?.email ?? null);
  const [namePromptOpen, setNamePromptOpen] = useState(
    () => !readOnly && !isLocalStorageMode() && !useUiStore.getState().userName,
  );

  useKeyboardShortcuts(readOnly);
  usePresence(session.status === 'ready' ? boardId : null);

  useEffect(() => {
    setApiUserName(userName);
  }, [userName]);

  const showChrome = !isPresenting && !zenMode;

  if (expiredShare || access.expired) {
    return (
      <>
        <ExpiredShareScreen
          sheetName={expiredShare?.sheetName ?? (boardName || 'This sheet')}
          expiresAt={expiredShare ? expiredShare.expiresAt : (access.grant?.expiresAt ?? null)}
          copyBoardId={!expiredShare && !route.share ? route.boardId : null}
        />
        <Toaster theme={theme} richColors closeButton position="bottom-right" />
      </>
    );
  }

  let canvas: React.ReactNode;
  switch (session.status) {
    case 'loading':
      canvas = <LoadingView />;
      break;
    case 'error':
      canvas = (
        <CenteredMessage>
          <AlertTriangle className="size-8 text-destructive" />
          <h2 className="text-lg font-semibold">
            {session.errorStatus === 403 ? 'You cannot open this sheet yet' : 'Could not load the board'}
          </h2>
          <p className="text-sm text-muted-foreground">{session.errorMessage}</p>
          {session.errorStatus === 403 && needsEmailConfirmation && (
            <p className="text-sm text-muted-foreground">
              After confirming, come back to this link and press “Try again”.
            </p>
          )}
          {session.errorStatus === 403 && !needsEmailConfirmation && signedInEmail && (
            <p className="text-sm text-muted-foreground">
              You are signed in as <strong>{signedInEmail}</strong>. Ask the sheet’s owner to share it
              with this address.
            </p>
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {session.errorStatus === 403 && needsEmailConfirmation && <ResendConfirmationButton size="default" />}
            <Button
              variant={session.errorStatus === 403 && needsEmailConfirmation ? 'outline' : 'default'}
              onClick={session.retry}
            >
              <RefreshCw /> Try again
            </Button>
          </div>
        </CenteredMessage>
      );
      break;
    case 'no-boards':
      canvas = (
        <CenteredMessage>
          <h2 className="text-lg font-semibold">No boards yet</h2>
          <p className="text-sm text-muted-foreground">
            Create a board to start mapping how roles connect. Run <code>pnpm seed</code> to restore
            the example board.
          </p>
          {!readOnly && (
            <Button onClick={() => void createBoard('Org Overview')}>
              <Plus /> Create a board
            </Button>
          )}
        </CenteredMessage>
      );
      break;
    case 'ready':
      canvas =
        viewMode === '2d' ? (
          <GraphEditor2D key={boardId} readOnly={readOnly} theme={theme} />
        ) : (
          <WebGLErrorBoundary>
            <Suspense fallback={<LoadingView />}>
              <Graph3D key={boardId} theme={theme} />
            </Suspense>
          </WebGLErrorBoundary>
        );
      break;
  }

  return (
    <TooltipProvider delayDuration={300}>
      <ReactFlowProvider>
        <div className="flex h-full flex-col bg-background">
          {showChrome && <EmailConfirmationBanner />}
          <AnimatePresence initial={false}>
            {showChrome && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="relative z-30 shrink-0"
              >
                <TopBar readOnly={readOnly} />
              </motion.div>
            )}
          </AnimatePresence>
          <div className="relative flex min-h-0 flex-1">
            {showChrome && session.status === 'ready' && <LeftToolbar readOnly={readOnly} />}
            {showChrome && session.status === 'ready' && !readOnly && viewMode === '2d' && (
              <ComponentLibraryPanel />
            )}
            <main className="relative min-w-0 flex-1 bg-canvas" aria-label="Canvas">
              {canvas}
              {zenMode && !isPresenting && (
                <div className="absolute right-4 top-4 z-40">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="shadow-md"
                    onClick={() => useUiStore.getState().setZenMode(false)}
                  >
                    Exit Zen Mode (Esc)
                  </Button>
                </div>
              )}
              {session.status === 'ready' && <FocusBanner />}
              {session.status === 'ready' && <WhatIfPanel />}
              {session.status === 'ready' && <OutlinePanel />}
              {session.status === 'ready' && !readOnly && historyPanelOpen && (
                <Suspense fallback={null}>
                  <HistoryPanel />
                </Suspense>
              )}
              <div id="flowforge-announcer" aria-live="polite" className="sr-only" />
              {session.status === 'ready' && <PresentationOverlay />}
              {session.status === 'ready' && <StoryToolsOverlay />}
            </main>
            {showChrome && session.status === 'ready' && <DetailsPanel readOnly={readOnly} />}
          </div>
          {showChrome && <SheetTabBar readOnly={readOnly} />}
        </div>
        <LazyDialogs readOnly={readOnly} />
        <NamePromptDialog open={namePromptOpen} onOpenChange={setNamePromptOpen} />
        <AuthDialogs />
        <Toaster theme={theme} richColors closeButton position="bottom-right" />
      </ReactFlowProvider>
    </TooltipProvider>
  );
}
