import { Boxes, X } from 'lucide-react';
import { lazy, Suspense } from 'react';

import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ARCHITECTURE_TABS, type ArchitectureTab, useUiStore } from '@/store/uiStore';

// Each tab loads on first use, so the panel adds little to the main bundle.
const ModelCatalogTab = lazy(() =>
  import('./ModelCatalogTab').then((m) => ({ default: m.ModelCatalogTab })),
);
const PerspectivesTab = lazy(() =>
  import('./PerspectivesTab').then((m) => ({ default: m.PerspectivesTab })),
);
const DependenciesTab = lazy(() =>
  import('./DependenciesTab').then((m) => ({ default: m.DependenciesTab })),
);
const DecisionsTab = lazy(() =>
  import('./DecisionsTab').then((m) => ({ default: m.DecisionsTab })),
);
const DraftsTab = lazy(() => import('./DraftsTab').then((m) => ({ default: m.DraftsTab })));
const CodeTab = lazy(() => import('./CodeTab').then((m) => ({ default: m.CodeTab })));
const TagStylesTab = lazy(() =>
  import('./TagStylesTab').then((m) => ({ default: m.TagStylesTab })),
);

const TAB_LABELS: Record<ArchitectureTab, string> = {
  model: 'Model',
  perspectives: 'Views',
  dependencies: 'Deps',
  decisions: 'ADRs',
  drafts: 'Drafts',
  code: 'Code',
  styles: 'Styles',
};

const TAB_TITLES: Record<ArchitectureTab, string> = {
  model: 'Model elements shared across sheets',
  perspectives: 'Saved perspectives (tag and category views)',
  dependencies: 'Dependencies of the selected item',
  decisions: 'Architecture decision records',
  drafts: 'Drafts (future-state branches) with compare and merge',
  code: 'Diagram as code (two-way)',
  styles: 'Tag-based style themes',
};

function isArchitectureTab(value: string): value is ArchitectureTab {
  return (ARCHITECTURE_TABS as readonly string[]).includes(value);
}

function TabBody({
  tab,
  readOnly,
}: {
  tab: ArchitectureTab;
  readOnly: boolean;
}): React.JSX.Element {
  switch (tab) {
    case 'model':
      return <ModelCatalogTab readOnly={readOnly} />;
    case 'perspectives':
      return <PerspectivesTab readOnly={readOnly} />;
    case 'dependencies':
      return <DependenciesTab readOnly={readOnly} />;
    case 'decisions':
      return <DecisionsTab readOnly={readOnly} />;
    case 'drafts':
      return <DraftsTab readOnly={readOnly} />;
    case 'code':
      return <CodeTab readOnly={readOnly} />;
    case 'styles':
      return <TagStylesTab readOnly={readOnly} />;
  }
}

/** Side panel for model-based architecture work and diagram-as-code. */
export function ArchitecturePanel({ readOnly }: { readOnly: boolean }): React.JSX.Element | null {
  const open = useUiStore((state) => state.architecturePanelOpen);
  const tab = useUiStore((state) => state.architectureTab);
  if (!open) {
    return null;
  }
  return (
    <aside
      aria-label="Architecture"
      className="absolute bottom-3 left-3 top-3 z-30 flex w-[26rem] max-w-[calc(100%-1.5rem)] flex-col rounded-xl border bg-card/95 shadow-lg backdrop-blur"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Boxes className="size-4 text-primary" aria-hidden />
        <h2 className="text-sm font-semibold">Architecture</h2>
        <span className="truncate text-xs text-muted-foreground">{TAB_TITLES[tab]}</span>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close architecture panel"
          onClick={() => useUiStore.getState().setArchitecturePanelOpen(false)}
        >
          <X className="size-4" />
        </Button>
      </div>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (isArchitectureTab(value)) useUiStore.getState().openArchitecturePanel(value);
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="px-2 pt-2">
          <TabsList>
            {ARCHITECTURE_TABS.map((value) => (
              <TabsTrigger key={value} value={value} title={TAB_TITLES[value]}>
                {TAB_LABELS[value]}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {ARCHITECTURE_TABS.map((value) => (
          <TabsContent key={value} value={value} className="mt-0 min-h-0 flex-1 overflow-auto p-3">
            {value === tab && (
              <Suspense fallback={<p className="text-xs text-muted-foreground">Loading…</p>}>
                <TabBody tab={value} readOnly={readOnly} />
              </Suspense>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </aside>
  );
}
