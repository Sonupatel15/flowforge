import type { LintFinding } from './architectureLint';

/** Lint findings regrouped per card / connection, for the severity badges on the canvas. */

export type MarkerSeverity = 'error' | 'warning';

export interface LintMarkerMessage {
  findingId: string;
  severity: LintFinding['severity'];
  title: string;
  /** Item-specific reason, when the finding provides one. */
  note?: string;
}

export interface LintMarker {
  severity: MarkerSeverity;
  messages: LintMarkerMessage[];
}

export interface LintMarkers {
  nodes: Map<string, LintMarker>;
  edges: Map<string, LintMarker>;
}

function addMessage(
  target: Map<string, LintMarker>,
  id: string,
  severity: MarkerSeverity,
  message: LintMarkerMessage,
): void {
  const existing = target.get(id);
  if (!existing) {
    target.set(id, { severity, messages: [message] });
    return;
  }
  existing.messages.push(message);
  if (severity === 'error') {
    existing.severity = 'error';
  }
}

/**
 * Only errors and warnings become badges: info findings (e.g. "no cache layer") would otherwise
 * mark large parts of the sheet. Errors are listed before warnings within each marker.
 */
export function buildLintMarkers(findings: LintFinding[]): LintMarkers {
  const markers: LintMarkers = { nodes: new Map(), edges: new Map() };
  for (const finding of findings) {
    if (finding.severity === 'info') {
      continue;
    }
    const severity = finding.severity;
    for (const nodeId of new Set(finding.nodeIds)) {
      addMessage(markers.nodes, nodeId, severity, {
        findingId: finding.id,
        severity,
        title: finding.title,
        note: finding.itemNotes?.[nodeId],
      });
    }
    for (const edgeId of new Set(finding.edgeIds ?? [])) {
      addMessage(markers.edges, edgeId, severity, {
        findingId: finding.id,
        severity,
        title: finding.title,
        note: finding.itemNotes?.[edgeId],
      });
    }
  }
  for (const marker of [...markers.nodes.values(), ...markers.edges.values()]) {
    marker.messages.sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
  }
  return markers;
}

/** True when the finding concerns this card or connection. */
export function findingTargets(finding: LintFinding, itemId: string): boolean {
  return finding.nodeIds.includes(itemId) || (finding.edgeIds ?? []).includes(itemId);
}

export function describeMarker(marker: LintMarker): string {
  const lines = marker.messages.map((message) =>
    message.note ? `${message.title} — ${message.note}` : message.title,
  );
  const errors = marker.messages.filter((message) => message.severity === 'error').length;
  const warnings = marker.messages.length - errors;
  const parts: string[] = [];
  if (errors > 0) {
    parts.push(`${errors} error${errors === 1 ? '' : 's'}`);
  }
  if (warnings > 0) {
    parts.push(`${warnings} warning${warnings === 1 ? '' : 's'}`);
  }
  return `${parts.join(', ')}: ${lines.join('; ')}`;
}
