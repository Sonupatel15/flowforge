import { AlertTriangle, Check, CheckCircle2, Copy, Info, ShieldAlert } from 'lucide-react';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { renderedSizeOf, revealNode } from '@/lib/actions';
import { analyzeArchitecture, buildSequenceDiagram } from '@/lib/architectureLint';
import { costBreakdown, formatCost, isContainer, nodeCost, sheetCostTotal } from '@/lib/cost';
import { useGraphStore } from '@/store/graphStore';
import { useUiStore } from '@/store/uiStore';

import { HealthRulesEditor } from './HealthRulesEditor';

type Severity = 'error' | 'warning' | 'info';

function scoreLabel(score: number): string {
  if (score >= 85) return 'Healthy';
  if (score >= 65) return 'Review suggested';
  return 'Needs attention';
}

function SeverityIcon({ severity }: { severity: Severity }): React.JSX.Element {
  if (severity === 'error') {
    return <ShieldAlert className="mt-0.5 size-4 shrink-0 text-destructive" />;
  }
  if (severity === 'warning') {
    return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />;
  }
  return <Info className="mt-0.5 size-4 shrink-0 text-sky-500" />;
}

export function ArchitectureLintDialog({ readOnly }: { readOnly: boolean }): React.JSX.Element {
  const open = useUiStore((state) => state.architectureLintOpen);
  const setOpen = useUiStore((state) => state.setArchitectureLintOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-5 text-primary" />
            Architecture Health, SPOF Linter &amp; Sequence View
          </DialogTitle>
          <DialogDescription>
            Automated checks for Single Points of Failure, direct client-to-DB links, cycles,
            critical-path latency, and sequence diagram export.
          </DialogDescription>
        </DialogHeader>
        <ArchitectureLintBody readOnly={readOnly} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so the analysis never runs on every edit in the background. */
function ArchitectureLintBody({
  readOnly,
  onClose,
}: {
  readOnly: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const healthRules = useGraphStore((state) => state.healthRules);
  const [copiedSeq, setCopiedSeq] = useState(false);

  const report = useMemo(
    () => analyzeArchitecture(nodes, edges, healthRules),
    [nodes, edges, healthRules],
  );
  const cost = useMemo(() => {
    return {
      total: sheetCostTotal(nodes),
      rows: costBreakdown(nodes, renderedSizeOf()),
      top: nodes
        .filter((node) => !isContainer(node) && nodeCost(node) > 0)
        .sort((a, b) => nodeCost(b) - nodeCost(a))
        .slice(0, 8),
    };
  }, [nodes]);
  const sequenceCode = useMemo(() => buildSequenceDiagram(nodes, edges), [nodes, edges]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  async function handleCopySequence(): Promise<void> {
    try {
      await navigator.clipboard.writeText(sequenceCode);
      setCopiedSeq(true);
      toast.success('Copied Mermaid Sequence Diagram');
      window.setTimeout(() => setCopiedSeq(false), 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }

  return (
    <Tabs defaultValue="health">
      <TabsList className="w-full">
        <TabsTrigger value="health" className="flex-1">
          Health &amp; SPOF ({report.findings.length})
        </TabsTrigger>
        <TabsTrigger value="rules" className="flex-1">
          Rules ({healthRules.length})
        </TabsTrigger>
        <TabsTrigger value="cost" className="flex-1">
          Cost
        </TabsTrigger>
        <TabsTrigger value="sequence" className="flex-1">
          Sequence (Mermaid)
        </TabsTrigger>
      </TabsList>

      <TabsContent value="health" className="space-y-4 pt-2">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border bg-muted/25 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Architecture Score
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold">{report.score}/100</span>
              <span className="text-xs text-muted-foreground">{scoreLabel(report.score)}</span>
            </div>
          </div>
          <div className="rounded-xl border bg-muted/25 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Critical-Path p99 Latency
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold">
                {report.criticalPathMs > 0 ? `${report.criticalPathMs} ms` : '—'}
              </span>
              <span className="text-xs text-muted-foreground">
                {report.criticalPathMs > 0
                  ? `${report.criticalPathNodes.length} hops`
                  : 'Set p99 latency on nodes'}
              </span>
            </div>
          </div>
        </div>

        {report.criticalPathNodes.length > 0 && report.criticalPathMs > 0 && (
          <div className="rounded-lg border bg-amber-500/10 p-2.5 text-xs">
            <span className="font-semibold">Longest latency path: </span>
            {report.criticalPathNodes.map((id) => byId.get(id)?.title ?? id).join(' → ')}
          </div>
        )}

        <div className="max-h-64 space-y-2 overflow-y-auto">
          {report.findings.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-5 shrink-0" />
              <span>No SPOFs, circular dependencies, or architectural anti-patterns found!</span>
            </div>
          ) : (
            report.findings.map((finding) => (
              <div
                key={finding.id}
                className="flex items-start gap-2.5 rounded-lg border bg-card p-3 text-xs"
              >
                <SeverityIcon severity={finding.severity} />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold text-foreground">{finding.title}</div>
                  <p className="text-muted-foreground">{finding.detail}</p>
                  {finding.nodeIds.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {finding.nodeIds.slice(0, 4).map((nid) => (
                        <button
                          key={nid}
                          type="button"
                          onClick={() => {
                            onClose();
                            revealNode(nid);
                          }}
                          className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20"
                        >
                          Focus {byId.get(nid)?.title || 'node'}
                        </button>
                      ))}
                      {finding.nodeIds.length > 4 && (
                        <span className="px-1 py-0.5 text-[10px] text-muted-foreground">
                          +{finding.nodeIds.length - 4} more
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </TabsContent>

      <TabsContent value="rules" className="pt-2">
        <HealthRulesEditor readOnly={readOnly} />
      </TabsContent>

      <TabsContent value="cost" className="space-y-3 pt-2">
        <div className="rounded-xl border bg-muted/25 p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Estimated sheet cost
          </div>
          <div className="mt-1 text-2xl font-bold">{formatCost(cost.total)}</div>
          <p className="text-xs text-muted-foreground">
            Sum of &quot;Cost (USD / month)&quot; on every component. Set it in a node&apos;s
            Details → System Capacity.
          </p>
        </div>
        {cost.rows.length > 0 && (
          <section className="space-y-1.5" aria-label="Cost per frame and swimlane">
            <h4 className="text-xs font-semibold">Per frame / swimlane</h4>
            {cost.rows.map((row) => (
              <button
                key={row.container.id}
                type="button"
                className="flex w-full items-center justify-between rounded-md border bg-card px-2.5 py-1.5 text-xs hover:bg-accent"
                onClick={() => {
                  onClose();
                  revealNode(row.container.id);
                }}
              >
                <span className="truncate">
                  {row.container.title}{' '}
                  <span className="text-muted-foreground">({row.members} nodes)</span>
                </span>
                <span className="font-semibold">{formatCost(row.total)}</span>
              </button>
            ))}
          </section>
        )}
        {cost.top.length > 0 ? (
          <section className="space-y-1.5" aria-label="Most expensive components">
            <h4 className="text-xs font-semibold">Most expensive components</h4>
            {cost.top.map((node) => (
              <div
                key={node.id}
                className="flex items-center justify-between rounded-md border bg-card px-2.5 py-1.5 text-xs"
              >
                <span className="truncate">{node.title}</span>
                <span>{formatCost(nodeCost(node))}</span>
              </div>
            ))}
          </section>
        ) : (
          <p className="text-xs italic text-muted-foreground">No costs entered yet.</p>
        )}
      </TabsContent>

      <TabsContent value="sequence" className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <p className="text-xs text-muted-foreground">
            Auto-generated Mermaid sequence diagram from your sheet&apos;s connections.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={() => void handleCopySequence()}
          >
            {copiedSeq ? (
              <Check className="size-3.5 text-emerald-600" />
            ) : (
              <Copy className="size-3.5" />
            )}
            {copiedSeq ? 'Copied!' : 'Copy Mermaid'}
          </Button>
        </div>
        <pre className="max-h-72 overflow-auto rounded-lg border bg-slate-950 p-3 font-mono text-xs text-emerald-300">
          {sequenceCode}
        </pre>
      </TabsContent>
    </Tabs>
  );
}
