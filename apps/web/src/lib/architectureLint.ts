import { CATEGORY_META, type ConnectionEdge, type HealthRule, type RoleNode } from '@flowforge/shared';

import { evaluateHealthRules } from './healthRules';

export interface LintFinding {
  id: string;
  severity: 'error' | 'warning' | 'info';
  title: string;
  detail: string;
  nodeIds: string[];
  /** Connections the finding is about, when it concerns specific links. */
  edgeIds?: string[];
  /** Per-item detail (node or connection id → short reason), e.g. which value breaks a rule. */
  itemNotes?: Record<string, string>;
}

export interface ArchitectureReport {
  score: number;
  findings: LintFinding[];
  criticalPathMs: number;
  criticalPathNodes: string[];
  /** System-design components on the sheet (the only ones the circular-dependency check covers). */
  systemComponentCount: number;
}

export interface ArchitectureOptions {
  /**
   * Look for circular dependencies between system-design components. Off by default: loops are
   * normal in org charts and workflows (feedback, escalation), and only meaningful for services.
   */
  detectCycles?: boolean;
}

/** System-design component (client, compute, data, messaging…) as opposed to an org / workflow role. */
export function isSystemComponent(node: RoleNode): boolean {
  return CATEGORY_META[node.category]?.group === 'system';
}

export function analyzeArchitecture(
  nodes: RoleNode[],
  edges: ConnectionEdge[],
  healthRules: HealthRule[] = [],
  options: ArchitectureOptions = {},
): ArchitectureReport {
  const findings: LintFinding[] = [];
  const activeNodes = nodes.filter(
    (n) =>
      n.shape !== 'frame' &&
      n.shape !== 'lane' &&
      n.shape !== 'sticky' &&
      n.shape !== 'text' &&
      n.shape !== 'image',
  );
  const byId = new Map(activeNodes.map((n) => [n.id, n]));
  const incoming = new Map<string, ConnectionEdge[]>();
  const outgoing = new Map<string, ConnectionEdge[]>();

  for (const n of activeNodes) {
    incoming.set(n.id, []);
    outgoing.set(n.id, []);
  }
  for (const e of edges) {
    if (byId.has(e.source) && byId.has(e.target)) {
      outgoing.get(e.source)?.push(e);
      incoming.get(e.target)?.push(e);
    }
  }

  // 1. Orphan nodes
  const orphans = activeNodes.filter(
    (n) => (incoming.get(n.id)?.length ?? 0) === 0 && (outgoing.get(n.id)?.length ?? 0) === 0,
  );
  if (orphans.length > 0 && activeNodes.length > 1) {
    findings.push({
      id: 'orphans',
      severity: 'info',
      title: `${orphans.length} disconnected component${orphans.length === 1 ? '' : 's'}`,
      detail: `Not linked to any flow: ${orphans.map((n) => n.title).join(', ')}.`,
      nodeIds: orphans.map((n) => n.id),
    });
  }

  // 2. Single Point of Failure (SPOF) on high-fan-in databases or gateways
  for (const n of activeNodes) {
    const inCount = incoming.get(n.id)?.length ?? 0;
    const isDb = n.category === 'database' || n.shape === 'cylinder';
    const replicas = n.sysMeta?.replicas ?? null;
    if (isDb && inCount >= 2 && (replicas === null || replicas <= 1)) {
      findings.push({
        id: `spof-${n.id}`,
        severity: 'warning',
        title: `Potential SPOF: ${n.title}`,
        detail: `${inCount} components depend on "${n.title}" with no replication/replicas configured. Consider adding a read replica, failover, or setting Replicas ≥ 2.`,
        nodeIds: [n.id],
      });
    }
  }

  // 3. Direct Client -> Database link
  for (const e of edges) {
    const src = byId.get(e.source);
    const tgt = byId.get(e.target);
    if (src?.category === 'client' && (tgt?.category === 'database' || tgt?.shape === 'cylinder')) {
      findings.push({
        id: `client-db-${e.id}`,
        severity: 'error',
        title: `Client directly connected to Database (${src.title} → ${tgt.title})`,
        detail:
          'Exposing a database directly to client apps is a security & scalability risk. Place an API Gateway or Backend Service in between.',
        nodeIds: [src.id, tgt.id],
        edgeIds: [e.id],
      });
    }
  }

  // 4. Missing Cache check when >=2 compute nodes query a SQL/NoSQL DB
  const hasCache = activeNodes.some(
    (n) =>
      n.icon === 'sd:redis' ||
      n.title.toLowerCase().includes('cache') ||
      n.title.toLowerCase().includes('redis') ||
      n.title.toLowerCase().includes('cdn'),
  );
  const dbNodes = activeNodes.filter((n) => n.category === 'database' || n.shape === 'cylinder');
  if (activeNodes.length >= 4 && dbNodes.length >= 1 && !hasCache) {
    findings.push({
      id: 'no-cache',
      severity: 'info',
      title: 'No Caching Layer detected',
      detail:
        'Adding Redis or an Edge CDN cache in front of hot database reads can cut p99 latency and protect primary storage.',
      nodeIds: dbNodes.map((n) => n.id),
    });
  }

  // 5. Circular dependencies (DFS) — only between system-design components, and only on request.
  const systemIds = new Set(activeNodes.filter(isSystemComponent).map((n) => n.id));
  const visited = new Set<string>();
  const path: string[] = [];
  const onPath = new Set<string>();
  const cycleNodes = new Set<string>();
  function dfs(id: string): void {
    visited.add(id);
    path.push(id);
    onPath.add(id);
    for (const e of outgoing.get(id) ?? []) {
      if (!systemIds.has(e.target)) {
        continue;
      }
      if (!visited.has(e.target)) {
        dfs(e.target);
      } else if (onPath.has(e.target)) {
        // Every component from the target back to here is part of the loop.
        for (const member of path.slice(path.indexOf(e.target))) {
          cycleNodes.add(member);
        }
      }
    }
    path.pop();
    onPath.delete(id);
  }
  if (options.detectCycles) {
    for (const id of systemIds) {
      if (!visited.has(id)) dfs(id);
    }
  }
  if (cycleNodes.size > 0) {
    const list = [...cycleNodes];
    findings.push({
      id: 'cycles',
      severity: 'warning',
      title: 'Circular dependency detected',
      detail: `Cyclic call path involving: ${list.map((id) => byId.get(id)?.title ?? id).join(' ↔ ')}. Consider decoupling with an async queue or event stream.`,
      nodeIds: list,
    });
  }

  // 6. Longest latency path (DAG approx, bounded depth)
  let bestMs = 0;
  let bestPath: string[] = [];
  function walkLatency(id: string, accMs: number, path: string[]): void {
    const node = byId.get(id);
    const total = accMs + (node?.sysMeta?.latencyMs ?? 0);
    const nextPath = [...path, id];
    if (total > bestMs) {
      bestMs = total;
      bestPath = nextPath;
    }
    if (nextPath.length > 16) return;
    for (const e of outgoing.get(id) ?? []) {
      if (!nextPath.includes(e.target)) {
        walkLatency(e.target, total, nextPath);
      }
    }
  }
  for (const n of activeNodes) {
    if ((incoming.get(n.id)?.length ?? 0) === 0) {
      walkLatency(n.id, 0, []);
    }
  }

  // 7. The sheet's own health rules.
  findings.push(...evaluateHealthRules(healthRules, nodes, edges));

  const severityPenalty: Record<string, number> = { error: 22, warning: 12 };
  const penalty = findings.reduce((sum, f) => sum + (severityPenalty[f.severity] ?? 4), 0);
  const score = Math.max(20, Math.min(100, 100 - penalty));

  return {
    score,
    findings,
    criticalPathMs: bestMs,
    criticalPathNodes: bestPath,
    systemComponentCount: systemIds.size,
  };
}

/** Generates a Mermaid `sequenceDiagram` from the current sheet's nodes & connections. */
export function buildSequenceDiagram(nodes: RoleNode[], edges: ConnectionEdge[]): string {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const safeAlias = (id: string, idx: number): string =>
    `P${idx}_${id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`;

  const aliasMap = new Map<string, string>();
  const lines: string[] = ['sequenceDiagram'];

  const usedNodeIds = new Set<string>();
  for (const e of edges) {
    if (byId.has(e.source) && byId.has(e.target)) {
      usedNodeIds.add(e.source);
      usedNodeIds.add(e.target);
    }
  }

  let idx = 1;
  for (const id of usedNodeIds) {
    const node = byId.get(id);
    if (!node) continue;
    const alias = safeAlias(id, idx++);
    aliasMap.set(id, alias);
    const label = node.title.replace(/[\r\n:]/g, ' ').trim();
    lines.push(`  participant ${alias} as ${label}`);
  }

  for (const e of edges) {
    const src = aliasMap.get(e.source);
    const tgt = aliasMap.get(e.target);
    if (!src || !tgt) continue;
    const arrow = e.style === 'dashed' || e.style === 'dotted' ? '-->>' : '->>';
    const label = (e.label || e.whatFlows || 'request').replace(/[\r\n]/g, ' ').trim();
    lines.push(`  ${src}${arrow}${tgt}: ${label}`);
    if (e.direction === 'two-way') {
      lines.push(`  ${tgt}-->>${src}: response`);
    }
  }

  return lines.join('\n');
}
