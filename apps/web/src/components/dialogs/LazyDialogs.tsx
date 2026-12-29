import { lazy, Suspense, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { usePlatformUiStore } from '@/store/platformUiStore';
import { useUiStore } from '@/store/uiStore';

/*
 * Dialogs are code-split: each one's module is only downloaded the first time it opens, then
 * stays mounted so Radix can animate it closed and keep its local state as before.
 */
const HelpDialog = lazy(() => import('./HelpDialog').then((m) => ({ default: m.HelpDialog })));
const GuideDialog = lazy(() => import('./GuideDialog').then((m) => ({ default: m.GuideDialog })));
const FlowAnalysisDialog = lazy(() =>
  import('./FlowAnalysisDialog').then((m) => ({ default: m.FlowAnalysisDialog })),
);
const ArchitectureLintDialog = lazy(() =>
  import('./ArchitectureLintDialog').then((m) => ({ default: m.ArchitectureLintDialog })),
);
const ExportDialog = lazy(() =>
  import('./ExportDialog').then((m) => ({ default: m.ExportDialog })),
);
const JsonExportDialog = lazy(() =>
  import('./JsonExportDialog').then((m) => ({ default: m.JsonExportDialog })),
);
const QuickInsertDialog = lazy(() =>
  import('./QuickInsertDialog').then((m) => ({ default: m.QuickInsertDialog })),
);
const FindReplaceDialog = lazy(() =>
  import('./FindReplaceDialog').then((m) => ({ default: m.FindReplaceDialog })),
);
const loadCommandPalette = () =>
  import('./CommandPaletteDialog').then((m) => ({ default: m.CommandPaletteDialog }));
const CommandPaletteDialog = lazy(loadCommandPalette);
const VersionHistoryDialog = lazy(() =>
  import('./VersionHistoryDialog').then((m) => ({ default: m.VersionHistoryDialog })),
);
const InfraImportDialog = lazy(() =>
  import('./InfraImportDialog').then((m) => ({ default: m.InfraImportDialog })),
);
const MermaidImportDialog = lazy(() =>
  import('./MermaidImportDialog').then((m) => ({ default: m.MermaidImportDialog })),
);
const JsonImportDialog = lazy(() =>
  import('./JsonImportDialog').then((m) => ({ default: m.JsonImportDialog })),
);
const ImportPreviewDialog = lazy(() =>
  import('./ImportPreviewDialog').then((m) => ({ default: m.ImportPreviewDialog })),
);
const CustomTypesDialog = lazy(() =>
  import('./CustomTypesDialog').then((m) => ({ default: m.CustomTypesDialog })),
);
const CreateRoleDialog = lazy(() =>
  import('./CreateRoleDialog').then((m) => ({ default: m.CreateRoleDialog })),
);
const StoryEditorDialog = lazy(() =>
  import('@/components/present/StoryEditorDialog').then((m) => ({ default: m.StoryEditorDialog })),
);
const ShareDialog = lazy(() => import('./ShareDialog').then((m) => ({ default: m.ShareDialog })));
const SaveTemplateDialog = lazy(() =>
  import('./SaveTemplateDialog').then((m) => ({ default: m.SaveTemplateDialog })),
);

/** True from the first time `open` is true onwards. */
function useOpenedOnce(open: boolean): boolean {
  const [opened, setOpened] = useState(open);
  useEffect(() => {
    if (open) setOpened(true);
  }, [open]);
  return opened || open;
}

function WhenOpened({
  open,
  children,
}: {
  open: boolean;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const opened = useOpenedOnce(open);
  if (!opened) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}

export function LazyDialogs({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const ui = useUiStore(
    useShallow((state) => ({
      helpOpen: state.helpOpen,
      guideOpen: state.guideOpen,
      analysisOpen: state.analysisOpen,
      architectureLintOpen: state.architectureLintOpen,
      exportDialogOpen: state.exportDialogOpen,
      jsonExportOpen: state.jsonExportOpen,
      findReplaceOpen: state.findReplaceOpen,
      quickInsertOpen: state.quickInsertOpen,
      commandPaletteOpen: state.commandPaletteOpen,
      versionHistoryOpen: state.versionHistoryOpen,
      infraImportOpen: state.infraImportOpen,
      mermaidDialogOpen: state.mermaidDialogOpen,
      jsonImportOpen: state.jsonImportOpen,
      pendingImport: state.pendingImport !== null,
      customTypesOpen: state.customTypesOpen,
      createRoleOpen: state.createRoleOpen,
      storyEditorOpen: state.storyEditorOpen,
    })),
  );
  const platform = usePlatformUiStore(
    useShallow((state) => ({
      shareDialogOpen: state.shareDialogOpen,
      saveTemplateOpen: state.saveTemplateOpen,
    })),
  );

  useEffect(() => {
    // The command palette is a keyboard shortcut away, so warm it up once the app is idle.
    const handle = window.setTimeout(() => {
      loadCommandPalette().catch((error: unknown) => {
        console.warn('Could not prefetch the command palette', error);
      });
    }, 3000);
    return () => window.clearTimeout(handle);
  }, []);

  return (
    <>
      <WhenOpened open={ui.helpOpen}>
        <HelpDialog />
      </WhenOpened>
      <WhenOpened open={ui.guideOpen}>
        <GuideDialog readOnly={readOnly} />
      </WhenOpened>
      <WhenOpened open={ui.analysisOpen}>
        <FlowAnalysisDialog />
      </WhenOpened>
      <WhenOpened open={ui.architectureLintOpen}>
        <ArchitectureLintDialog readOnly={readOnly} />
      </WhenOpened>
      <WhenOpened open={ui.exportDialogOpen}>
        <ExportDialog />
      </WhenOpened>
      <WhenOpened open={ui.jsonExportOpen}>
        <JsonExportDialog />
      </WhenOpened>
      <WhenOpened open={ui.quickInsertOpen}>
        <QuickInsertDialog
          open={ui.quickInsertOpen}
          onOpenChange={(open) => useUiStore.getState().setQuickInsertOpen(open)}
          readOnly={readOnly}
        />
      </WhenOpened>
      <WhenOpened open={ui.findReplaceOpen}>
        <FindReplaceDialog readOnly={readOnly} />
      </WhenOpened>
      <WhenOpened open={ui.commandPaletteOpen}>
        <CommandPaletteDialog readOnly={readOnly} />
      </WhenOpened>
      <WhenOpened open={platform.shareDialogOpen}>
        <ShareDialog readOnly={readOnly} />
      </WhenOpened>
      {!readOnly && (
        <>
          <WhenOpened open={ui.versionHistoryOpen}>
            <VersionHistoryDialog />
          </WhenOpened>
          <WhenOpened open={ui.infraImportOpen}>
            <InfraImportDialog />
          </WhenOpened>
          <WhenOpened open={ui.mermaidDialogOpen}>
            <MermaidImportDialog />
          </WhenOpened>
          <WhenOpened open={ui.jsonImportOpen}>
            <JsonImportDialog />
          </WhenOpened>
          <WhenOpened open={ui.pendingImport}>
            <ImportPreviewDialog />
          </WhenOpened>
          <WhenOpened open={ui.customTypesOpen}>
            <CustomTypesDialog />
          </WhenOpened>
          <WhenOpened open={ui.createRoleOpen}>
            <CreateRoleDialog />
          </WhenOpened>
          <WhenOpened open={ui.storyEditorOpen}>
            <StoryEditorDialog />
          </WhenOpened>
          <WhenOpened open={platform.saveTemplateOpen}>
            <SaveTemplateDialog />
          </WhenOpened>
        </>
      )}
    </>
  );
}
