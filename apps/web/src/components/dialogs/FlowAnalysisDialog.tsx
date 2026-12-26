import { resolveNodeColor } from '@flowforge/shared';
import { ArrowRight, Copy, Download, GitBranch, Table2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { revealEdge, revealNode } from '@/lib/actions';
import { downloadText } from '@/lib/download';
import { buildFlowChains, buildRoleIOMatrix, formatAnalysisMarkdown } from '@/lib/flowAnalysis';
import { slugify } from '@/lib/utils';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

function buildCurrentMarkdown(): { markdown: string; fileName: string } {
  const { boardName, nodes, edges } = useGraphStore.getState();
  return {
    markdown: formatAnalysisMarkdown(boardName, nodes, edges),
    fileName: `${slugify(boardName)}-io-analysis.md`,
  };
}

export function FlowAnalysisDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.analysisOpen);
  const setOpen = useUiStore((state) => state.setAnalysisOpen);

  async function handleCopyMarkdown(): Promise<void> {
    const { markdown, fileName } = buildCurrentMarkdown();
    try {
      await navigator.clipboard.writeText(markdown);
      toast.success('Copied I/O analysis as Markdown');
    } catch {
      downloadText(markdown, fileName, 'text/markdown');
      toast.success('Clipboard unavailable — downloaded I/O analysis as Markdown');
    }
  }

  function handleDownloadMarkdown(): void {
    const { markdown, fileName } = buildCurrentMarkdown();
    downloadText(markdown, fileName, 'text/markdown');
    toast.success('Downloaded I/O analysis as Markdown');
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <div>
              <DialogTitle>Role Input / Output Flow Analysis</DialogTitle>
              <DialogDescription>
                Formalize what each role receives, produces, and passes to downstream roles.
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => void handleCopyMarkdown()}>
                <Copy className="size-3.5" /> Copy Markdown
              </Button>
              <Button variant="outline" size="sm" onClick={handleDownloadMarkdown}>
                <Download className="size-3.5" /> Export .md
              </Button>
            </div>
          </div>
        </DialogHeader>
        <FlowAnalysisBody onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while open: the matrix/chain analysis is skipped while the dialog is closed. */
function FlowAnalysisBody({ onClose }: { onClose: () => void }): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const [startRoleId, setStartRoleId] = useState<string>('');

  const matrix = useMemo(() => buildRoleIOMatrix(nodes, edges), [nodes, edges]);
  const chains = useMemo(
    () => buildFlowChains(nodes, edges, { startNodeId: startRoleId || undefined }),
    [nodes, edges, startRoleId],
  );

  function jumpToNode(nodeId: string): void {
    onClose();
    revealNode(nodeId);
  }

  function jumpToEdge(edgeId: string): void {
    onClose();
    revealEdge(edgeId);
  }

  return (
    <Tabs defaultValue="matrix" className="flex min-h-0 flex-1 flex-col">
      <TabsList className="w-fit shrink-0">
        <TabsTrigger value="matrix" className="gap-1.5">
          <Table2 className="size-3.5" /> Role I/O Matrix ({matrix.length})
        </TabsTrigger>
        <TabsTrigger value="chains" className="gap-1.5">
          <GitBranch className="size-3.5" /> Flow Chains ({chains.length})
        </TabsTrigger>
      </TabsList>

      <TabsContent value="matrix" className="min-h-0 flex-1 overflow-auto pt-2">
        {matrix.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Add roles and links to analyze inputs and outputs.
          </p>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
                <th className="p-2.5 font-semibold">Role</th>
                <th className="p-2.5 font-semibold">Inputs (Defined & Received)</th>
                <th className="p-2.5 font-semibold">Outputs (Defined & Sent)</th>
                <th className="p-2.5 font-semibold">Value Brought</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {matrix.map(({ role, receivedFrom, sentTo }) => {
                const color = resolveNodeColor(role.category, role.color);
                return (
                  <tr key={role.id} className="align-top hover:bg-muted/25">
                    <td className="p-2.5">
                      <button
                        type="button"
                        className="flex items-center gap-2 text-left font-semibold text-foreground hover:underline"
                        onClick={() => jumpToNode(role.id)}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: color }}
                        />
                        <span>{role.title}</span>
                      </button>
                      {role.oneLiner && (
                        <p className="mt-1 text-[11px] text-muted-foreground">{role.oneLiner}</p>
                      )}
                    </td>
                    <td className="space-y-1.5 p-2.5">
                      {role.inputs.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {role.inputs.map((item) => (
                            <span
                              key={item}
                              className="rounded bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-800 dark:text-sky-200"
                            >
                              {item}
                            </span>
                          ))}
                        </div>
                      )}
                      {receivedFrom.map((entry) => (
                        <button
                          key={entry.edge.id}
                          type="button"
                          onClick={() => jumpToEdge(entry.edge.id)}
                          className="block w-full rounded border bg-background px-2 py-1 text-left hover:bg-accent"
                        >
                          <span className="font-semibold text-foreground">
                            From {entry.otherRole.title}:
                          </span>{' '}
                          <span className="text-foreground/85">{entry.payload}</span>
                          {entry.edge.outcome && (
                            <span className="mt-0.5 block text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              ✦ {entry.edge.outcome}
                            </span>
                          )}
                        </button>
                      ))}
                      {role.inputs.length === 0 && receivedFrom.length === 0 && (
                        <span className="italic text-muted-foreground">None defined</span>
                      )}
                    </td>
                    <td className="space-y-1.5 p-2.5">
                      {role.outputs.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {role.outputs.map((item) => (
                            <span
                              key={item}
                              className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-800 dark:text-emerald-200"
                            >
                              {item}
                            </span>
                          ))}
                        </div>
                      )}
                      {sentTo.map((entry) => (
                        <button
                          key={entry.edge.id}
                          type="button"
                          onClick={() => jumpToEdge(entry.edge.id)}
                          className="block w-full rounded border bg-background px-2 py-1 text-left hover:bg-accent"
                        >
                          <span className="font-semibold text-foreground">
                            To {entry.otherRole.title}:
                          </span>{' '}
                          <span className="text-foreground/85">{entry.payload}</span>
                          {entry.edge.outcome && (
                            <span className="mt-0.5 block text-[11px] font-medium text-amber-700 dark:text-amber-300">
                              ✦ {entry.edge.outcome}
                            </span>
                          )}
                        </button>
                      ))}
                      {role.outputs.length === 0 && sentTo.length === 0 && (
                        <span className="italic text-muted-foreground">None defined</span>
                      )}
                    </td>
                    <td className="p-2.5 text-foreground/85">
                      {role.outcome || <span className="italic text-muted-foreground">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </TabsContent>

      <TabsContent value="chains" className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto pt-2">
        <div className="flex items-center gap-2">
          <label htmlFor="chain-start-filter" className="text-xs font-medium text-muted-foreground">
            Start from role:
          </label>
          <div className="w-60">
            <NativeSelect
              id="chain-start-filter"
              value={startRoleId}
              onChange={(event) => setStartRoleId(event.target.value)}
            >
              <option value="">All entry roles</option>
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.title || 'Untitled'}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        {chains.length === 0 && startRoleId !== '' && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No outgoing flow chains start from this role. Pick another role or “All entry roles”.
          </p>
        )}
        {chains.length === 0 && startRoleId === '' && (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No connected flow chains yet. Connect roles using the Connect tool (C) or the Links tab.
          </p>
        )}
        {chains.length > 0 && (
          <ul className="space-y-2">
            {chains.map((chain, index) => (
              <li
                key={index}
                className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-card p-3 text-xs"
              >
                {chain.hops.map((hop, hopIndex) => (
                  <div key={hop.edge.id} className="flex items-center gap-1.5">
                    {hopIndex === 0 && (
                      <button
                        type="button"
                        onClick={() => jumpToNode(hop.from.id)}
                        className="rounded-md border bg-muted/60 px-2 py-1 font-semibold text-foreground hover:bg-accent"
                      >
                        {hop.from.title}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => jumpToEdge(hop.edge.id)}
                      className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20"
                      title={
                        hop.edge.outcome
                          ? `Enhances value: ${hop.edge.outcome}`
                          : 'Inspect this link'
                      }
                    >
                      <span>{hop.payload}</span>
                      {hop.edge.outcome && (
                        <span className="text-[10px] text-amber-700 dark:text-amber-300">
                          · ✦ {hop.edge.outcome}
                        </span>
                      )}
                      <ArrowRight className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToNode(hop.to.id)}
                      className="rounded-md border bg-muted/60 px-2 py-1 font-semibold text-foreground hover:bg-accent"
                    >
                      {hop.to.title}
                    </button>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </TabsContent>
    </Tabs>
  );
}
