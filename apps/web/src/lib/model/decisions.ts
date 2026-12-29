import type { ConnectionEdge, DecisionRecord, RoleNode } from '@flowforge/shared';
import { DECISION_STATUSES } from '@flowforge/shared';

import { slugify } from '../utils';

/** Architecture decision records (ADRs): numbering, element links and Markdown export. */

export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const DECISION_STATUS_LABELS: Record<DecisionStatus, string> = {
  proposed: 'Proposed',
  accepted: 'Accepted',
  superseded: 'Superseded',
  deprecated: 'Deprecated',
  rejected: 'Rejected',
};

export function nextDecisionNumber(decisions: DecisionRecord[]): number {
  return decisions.reduce((max, decision) => Math.max(max, decision.number), 0) + 1;
}

/** "ADR-0007" */
export function formatDecisionNumber(number: number): string {
  return `ADR-${String(number).padStart(4, '0')}`;
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDateOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Decisions linked to the node or connection `elementId`, by number. */
export function decisionsForElement(
  decisions: DecisionRecord[],
  elementId: string,
): DecisionRecord[] {
  return sortDecisions(decisions.filter((decision) => decision.elementIds.includes(elementId)));
}

/** Decisions linked to any of `elementIds`, by number. */
export function decisionsForElements(
  decisions: DecisionRecord[],
  elementIds: string[],
): DecisionRecord[] {
  const ids = new Set(elementIds);
  return sortDecisions(
    decisions.filter((decision) => decision.elementIds.some((id) => ids.has(id))),
  );
}

export function sortDecisions(decisions: DecisionRecord[]): DecisionRecord[] {
  return [...decisions].sort((a, b) => a.number - b.number);
}

/** Adds ids that are not linked yet, keeping the existing order. */
export function linkElements(elementIds: string[], added: string[]): string[] {
  const result = [...elementIds];
  for (const id of added) {
    if (!result.includes(id)) result.push(id);
  }
  return result;
}

export interface ElementLabel {
  label: string;
  kind: 'node' | 'connection' | 'missing';
}

/** Readable name of a linked element: the node title, "A → B" for a connection. */
export function elementLabel(
  elementId: string,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): ElementLabel {
  const titleOf = (id: string): string => nodes.find((node) => node.id === id)?.title || 'Untitled';
  const node = nodes.find((candidate) => candidate.id === elementId);
  if (node) return { label: node.title || 'Untitled', kind: 'node' };
  const edge = edges.find((candidate) => candidate.id === elementId);
  if (edge) {
    const arrow = `${titleOf(edge.source)} → ${titleOf(edge.target)}`;
    return { label: edge.label ? `${arrow} (${edge.label})` : arrow, kind: 'connection' };
  }
  return { label: 'Removed element', kind: 'missing' };
}

function sectionText(text: string): string {
  return text.trim() || '_None._';
}

/** One ADR in the usual template: Title, Status, Context, Decision, Consequences. */
export function decisionToMarkdown(
  decision: DecisionRecord,
  labelOf: (elementId: string) => ElementLabel,
): string {
  const related = decision.elementIds.map((id) => {
    const { label, kind } = labelOf(id);
    return `- ${label} (${kind})`;
  });
  return [
    `# ${formatDecisionNumber(decision.number)}: ${decision.title}`,
    '',
    `- Status: ${DECISION_STATUS_LABELS[decision.status]}`,
    `- Date: ${decision.date || 'not set'}`,
    '',
    '## Context',
    '',
    sectionText(decision.context),
    '',
    '## Decision',
    '',
    sectionText(decision.decision),
    '',
    '## Consequences',
    '',
    sectionText(decision.consequences),
    '',
    '## Related elements',
    '',
    ...(related.length > 0 ? related : ['_None._']),
    '',
  ].join('\n');
}

/** Every ADR of the sheet in one document, by number. */
export function decisionsToMarkdown(
  decisions: DecisionRecord[],
  labelOf: (elementId: string) => ElementLabel,
  sheetName: string,
): string {
  const parts = sortDecisions(decisions).map((decision) =>
    // Nest each record under the document title.
    decisionToMarkdown(decision, labelOf).replace(/^(#+) /gm, '#$1 '),
  );
  return [`# Architecture decisions: ${sheetName || 'Untitled sheet'}`, '', ...parts].join('\n');
}

/** "ADR-0003-use-postgres.md" */
export function decisionFileName(decision: DecisionRecord): string {
  return `${formatDecisionNumber(decision.number)}-${slugify(decision.title)}.md`;
}
