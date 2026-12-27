import {
  CATEGORY_META,
  type ConnectionEdge,
  type HealthRule,
  type RoleNode,
} from '@flowforge/shared';

import type { LintFinding } from './architectureLint';
import { isComponentNode } from './whatIf';

/**
 * Custom health rules stored with each sheet (e.g. "every database needs ≥ 2 replicas",
 * "no service without an owner: tag"). Each enabled rule yields at most one finding listing every
 * node that breaks it; the findings join the built-in checks in Architecture Health.
 */

export const HEALTH_RULE_KIND_META: Record<
  HealthRule['kind'],
  { label: string; needsValue: boolean; valueLabel?: string }
> = {
  'min-replicas': { label: 'Needs at least N replicas', needsValue: true, valueLabel: 'Replicas' },
  'max-latency': { label: 'p99 latency at most N ms', needsValue: true, valueLabel: 'ms' },
  'max-cost': { label: 'Monthly cost at most N USD', needsValue: true, valueLabel: 'USD' },
  'required-field': { label: 'A field must be filled in', needsValue: false },
  'required-tag-prefix': { label: 'Needs a tag starting with…', needsValue: false },
  'forbidden-connection': { label: 'Must not connect directly to…', needsValue: false },
};

type RuleInput = Partial<HealthRule> & Pick<HealthRule, 'id' | 'name' | 'kind'>;

/** Fills the optional parts of a rule, so rules from older files or hand-written JSON evaluate safely. */
export function normalizeRule(rule: RuleInput): HealthRule {
  return {
    enabled: true,
    severity: 'warning',
    categories: [],
    customTypes: [],
    shapes: [],
    value: null,
    field: null,
    text: '',
    targetCategories: [],
    ...rule,
  };
}

export const HEALTH_RULE_PRESETS: HealthRule[] = [
  normalizeRule({
    id: 'db-replicas',
    name: 'Every database needs at least 2 replicas',
    kind: 'min-replicas',
    severity: 'error',
    categories: ['database'],
    value: 2,
  }),
  normalizeRule({
    id: 'service-owner',
    name: 'No service without an owner',
    kind: 'required-tag-prefix',
    categories: ['compute'],
    text: 'owner:',
  }),
  normalizeRule({
    id: 'latency-budget',
    name: 'Components stay under 200 ms p99',
    kind: 'max-latency',
    value: 200,
  }),
  normalizeRule({
    id: 'client-no-db',
    name: 'Clients never talk to databases directly',
    kind: 'forbidden-connection',
    severity: 'error',
    categories: ['client'],
    targetCategories: ['database'],
  }),
];

export function ruleAppliesTo(rule: HealthRule, node: RoleNode): boolean {
  if (!isComponentNode(node)) return false;
  if (rule.categories.length > 0 && !rule.categories.includes(node.category)) return false;
  if (
    rule.customTypes.length > 0 &&
    !(node.customType && rule.customTypes.includes(node.customType))
  ) {
    return false;
  }
  if (rule.shapes.length > 0 && !rule.shapes.includes(node.shape ?? 'card')) return false;
  return true;
}

function isFieldEmpty(node: RoleNode, field: NonNullable<HealthRule['field']>): boolean {
  switch (field) {
    case 'oneLiner':
    case 'description':
    case 'outcome':
      return !node[field]?.trim();
    case 'inputs':
    case 'outputs':
    case 'metrics':
    case 'tags':
      return (node[field] ?? []).length === 0;
    case 'qps':
    case 'storage':
    case 'sla':
      return !node.sysMeta?.[field]?.trim();
    case 'latencyMs':
    case 'replicas':
    case 'costMonthly':
      return node.sysMeta?.[field] == null;
    default:
      return false;
  }
}

function scopeText(rule: HealthRule): string {
  const parts = [
    ...rule.categories.map((category) => CATEGORY_META[category]?.label ?? category),
    ...rule.customTypes,
    ...rule.shapes,
  ];
  return parts.length > 0 ? parts.join(', ') : 'all components';
}

/** Nodes breaking the rule, each with a short reason. */
export function ruleViolations(
  rule: HealthRule,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): Array<{ node: RoleNode; reason: string }> {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const scoped = nodes.filter((node) => ruleAppliesTo(rule, node));
  const limit = rule.value ?? 0;
  const result: Array<{ node: RoleNode; reason: string }> = [];

  for (const node of scoped) {
    const meta = node.sysMeta;
    switch (rule.kind) {
      case 'min-replicas': {
        const replicas = meta?.replicas;
        if (replicas == null || replicas < limit) {
          result.push({ node, reason: `${replicas ?? 'no'} replicas` });
        }
        break;
      }
      case 'max-latency':
        if (meta?.latencyMs != null && meta.latencyMs > limit) {
          result.push({ node, reason: `${meta.latencyMs} ms` });
        }
        break;
      case 'max-cost':
        if (meta?.costMonthly != null && meta.costMonthly > limit) {
          result.push({ node, reason: `$${meta.costMonthly}/mo` });
        }
        break;
      case 'required-field':
        if (rule.field && isFieldEmpty(node, rule.field)) {
          result.push({ node, reason: `${rule.field} is empty` });
        }
        break;
      case 'required-tag-prefix': {
        const prefix = rule.text.trim().toLowerCase();
        if (prefix && !node.tags.some((tag) => tag.toLowerCase().startsWith(prefix))) {
          result.push({ node, reason: `no "${rule.text.trim()}" tag` });
        }
        break;
      }
      case 'forbidden-connection': {
        const targets = edges
          .filter((edge) => edge.source === node.id)
          .map((edge) => byId.get(edge.target))
          .filter(
            (target): target is RoleNode =>
              target !== undefined && rule.targetCategories.includes(target.category),
          );
        if (targets.length > 0) {
          result.push({ node, reason: `connects to ${targets.map((t) => t.title).join(', ')}` });
        }
        break;
      }
    }
  }
  return result;
}

const MAX_NAMED = 5;

/** For "must not connect" rules: the offending connections themselves. */
function forbiddenEdgeIds(
  rule: HealthRule,
  violations: Array<{ node: RoleNode }>,
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): string[] | undefined {
  if (rule.kind !== 'forbidden-connection') {
    return undefined;
  }
  const sources = new Set(violations.map((violation) => violation.node.id));
  const categoryById = new Map(nodes.map((node) => [node.id, node.category]));
  return edges
    .filter((edge) => {
      const targetCategory = categoryById.get(edge.target);
      return (
        sources.has(edge.source) &&
        targetCategory !== undefined &&
        rule.targetCategories.includes(targetCategory)
      );
    })
    .map((edge) => edge.id);
}

export function evaluateHealthRules(
  rules: RuleInput[],
  nodes: RoleNode[],
  edges: ConnectionEdge[],
): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const input of rules) {
    const rule = normalizeRule(input);
    if (!rule.enabled) continue;
    const violations = ruleViolations(rule, nodes, edges);
    if (violations.length === 0) continue;
    const named = violations
      .slice(0, MAX_NAMED)
      .map((violation) => `${violation.node.title} (${violation.reason})`)
      .join('; ');
    const more = violations.length > MAX_NAMED ? `; +${violations.length - MAX_NAMED} more` : '';
    findings.push({
      id: `rule:${rule.id}`,
      severity: rule.severity,
      title: `Rule: ${rule.name}`,
      detail: `${violations.length} of the ${scopeText(rule)} break this rule: ${named}${more}.`,
      nodeIds: violations.map((violation) => violation.node.id),
      edgeIds: forbiddenEdgeIds(rule, violations, nodes, edges),
      itemNotes: Object.fromEntries(
        violations.map((violation) => [violation.node.id, violation.reason]),
      ),
    });
  }
  return findings;
}
