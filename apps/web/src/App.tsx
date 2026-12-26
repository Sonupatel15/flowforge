import { ReactFlowProvider } from '@xyflow/react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Loader2, Plus, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Toaster } from 'sonner';

import { DetailsPanel } from '@/components/details/DetailsPanel';
import { ArchitectureLintDialog } from '@/components/dialogs/ArchitectureLintDialog';
import { CommandPaletteDialog } from '@/components/dialogs/CommandPaletteDialog';
import { CreateRoleDialog } from '@/components/dialogs/CreateRoleDialog';
import { ExportDialog } from '@/components/dialogs/ExportDialog';
import { FlowAnalysisDialog } from '@/components/dialogs/FlowAnalysisDialog';
import { GuideDialog } from '@/components/dialogs/GuideDialog';
import { HelpDialog } from '@/components/dialogs/HelpDialog';
import { InfraImportDialog } from '@/components/dialogs/InfraImportDialog';
import { MermaidImportDialog } from '@/components/dialogs/MermaidImportDialog';
import { NamePromptDialog } from '@/components/dialogs/NamePromptDialog';
import { VersionHistoryDialog } from '@/components/dialogs/VersionHistoryDialog';
import { GraphEditor2D } from '@/components/editor/GraphEditor2D';
import { ComponentLibraryPanel } from '@/components/layout/ComponentLibraryPanel';
import { FocusBanner } from '@/components/layout/FocusBanner';
import { LeftToolbar } from '@/components/layout/LeftToolbar';
import { SheetTabBar } from '@/components/layout/SheetTabBar';
import { TopBar } from '@/components/layout/TopBar';
import { PresentationOverlay } from '@/components/present/PresentationOverlay';
import { StoryEditorDialog } from '@/components/present/StoryEditorDialog';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WebGLErrorBoundary } from '@/components/view3d/WebGLErrorBoundary';
import { useBoardSession } from '@/hooks/useBoardSession';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useResolvedTheme } from '@/hooks/useTheme';
import { createBoard } from '@/lib/actions';
import { isLocalStorageMode, setApiUserName } from '@/lib/api';
import { useRoute } from '@/lib/router';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

const Graph3D = lazy(() => import('@/components/view3d/Graph3D'));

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
  const readOnly = route.readOnly;
  const theme = useResolvedTheme();
  const session = useBoardSession(route.boardId, readOnly);
  const boardId = useGraphStore((state) => state.boardId);
  const viewMode = useUiStore((state) => state.viewMode);
  const libraryOpen = useUiStore((state) => state.libraryOpen);
  const isPresenting = useUiStore((state) => state.presentation !== null);
  const zenMode = useUiStore((state) => state.zenMode);
  const userName = useUiStore((state) => state.userName);
  const [namePromptOpen, setNamePromptOpen] = useState(
    () => !readOnly && !isLocalStorageMode() && !useUiStore.getState().userName,
  );

  useKeyboardShortcuts(readOnly);

  useEffect(() => {
    setApiUserName(userName);
  }, [userName]);

  const showChrome = !isPresenting && !zenMode;

  let canvas: React.ReactNode;
  switch (session.status) {
    case 'loading':
      canvas = <LoadingView />;
      break;
    case 'error':
      canvas = (
        <CenteredMessage>
          <AlertTriangle className="size-8 text-destructive" />
          <h2 className="text-lg font-semibold">Could not load the board</h2>
          <p className="text-sm text-muted-foreground">{session.errorMessage}</p>
          <Button onClick={session.retry}>
            <RefreshCw /> Try again
          </Button>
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
              {showChrome &&
                session.status === 'ready' &&
                !readOnly &&
                viewMode === '2d' &&
                !libraryOpen && (
                  <div className="absolute left-3 top-3 z-30">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 bg-card/95 shadow-md backdrop-blur"
                      onClick={() => useUiStore.getState().setLibraryOpen(true)}
                    >
                      <Plus className="size-3.5 text-primary" />
                      <span className="sm:hidden">Library</span>
                      <span className="hidden sm:inline">Library &amp; Templates</span>
                    </Button>
                  </div>
                )}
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
              {session.status === 'ready' && <PresentationOverlay />}
            </main>
            {showChrome && session.status === 'ready' && <DetailsPanel readOnly={readOnly} />}
          </div>
          {showChrome && <SheetTabBar readOnly={readOnly} />}
        </div>
        <HelpDialog />
        <GuideDialog />
        <FlowAnalysisDialog />
        <ArchitectureLintDialog />
        <ExportDialog />
        <CommandPaletteDialog readOnly={readOnly} />
        {!readOnly && <VersionHistoryDialog />}
        {!readOnly && <InfraImportDialog />}
        {!readOnly && <MermaidImportDialog />}
        {!readOnly && <CreateRoleDialog />}
        {!readOnly && <StoryEditorDialog />}
        <NamePromptDialog open={namePromptOpen} onOpenChange={setNamePromptOpen} />
        <Toaster theme={theme} richColors closeButton position="bottom-right" />
      </ReactFlowProvider>
    </TooltipProvider>
  );
}
