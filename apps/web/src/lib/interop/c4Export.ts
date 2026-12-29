import {
  CATEGORY_META,
  type ConnectionEdge,
  EDGE_TYPE_META,
  type NodeShape,
  type RoleNode,
} from '@flowforge/shared';

import { defaultSizeOf } from '@/lib/swimlanes';

/**
 * Architecture-as-code exporters: Structurizr DSL and C4-PlantUML. Mapping rules:
 * - frames and swimlanes are boundaries; a node belongs to the smallest boundary whose rectangle
 *   holds its top-left corner (the frame-membership rule used when dragging and in cost.ts);
 * - customer nodes, client nodes that look like people, and nodes imported as C4 people → person;
 * - boundary members → containers (technology from a `tech:` tag, else the category label);
 *   everything else → software system;
 * - cylinder shape or database category → database flavour, messaging category → queue flavour;
 * - sticky, text, image and code shapes are annotations and become comments;
 * - edges become relationships (description = label || whatFlows, technology = edge type label).
 *   Self-loops and edges to annotations are dropped; Structurizr also drops parent↔child edges,
 *   which it does not allow.
 * Both outputs read back through parseStructurizr / parsePlantUml in iacImport.ts.
 */

export interface C4Sheet {
  name: string;
  description?: string;
  nodes: RoleNode[];
  edges: ConnectionEdge[];
}

type Flavor = 'plain' | 'database' | 'queue';

interface Boundary {
  node: RoleNode;
  members: RoleNode[];
}

interface SheetModel {
  ids: Map<string, string>;
  people: RoleNode[];
  systems: RoleNode[];
  boundaries: Boundary[];
  annotations: RoleNode[];
  edges: ConnectionEdge[];
}

const ANNOTATION_SHAPES = new Set<NodeShape>(['sticky', 'text', 'image', 'code']);
const PERSON_TITLE =
  /\b(users?|person|people|actors?|customers?|admins?|operators?|visitors?|staff|members?)\b/i;
const PERSON_ICON = /user|person|people/i;

// Words the Structurizr DSL (or the app's own Structurizr reader) treats as keywords.
const RESERVED_IDENTIFIERS = new Set([
  'workspace',
  'model',
  'views',
  'styles',
  'configuration',
  'branding',
  'terminology',
  'person',
  'softwaresystem',
  'container',
  'component',
  'group',
  'enterprise',
  'element',
  'relationship',
  'deploymentenvironment',
  'deploymentnode',
  'infrastructurenode',
  'softwaresysteminstance',
  'containerinstance',
  'systemlandscape',
  'systemcontext',
  'dynamic',
  'deployment',
  'filtered',
  'custom',
  'image',
  'include',
  'exclude',
  'autolayout',
  'title',
  'description',
  'technology',
  'tags',
  'url',
  'properties',
  'perspectives',
  'this',
]);

function isBoundaryShape(node: RoleNode): boolean {
  return node.shape === 'frame' || node.shape === 'lane';
}

function isAnnotation(node: RoleNode): boolean {
  return ANNOTATION_SHAPES.has(node.shape);
}

function isPerson(node: RoleNode): boolean {
  if (node.tags.some((tag) => tag.toLowerCase() === 'c4:person')) return true;
  if (node.category === 'customer') return true;
  if (node.category !== 'client') return false;
  const iconHint = !node.icon.startsWith('data:') && PERSON_ICON.test(node.icon);
  return iconHint || PERSON_TITLE.test(node.title);
}

function flavorOf(node: RoleNode): Flavor {
  if (node.shape === 'cylinder' || node.category === 'database') return 'database';
  if (node.category === 'messaging') return 'queue';
  return 'plain';
}

function technologyOf(node: RoleNode): string {
  const tag = node.tags.find((value) => value.toLowerCase().startsWith('tech:'));
  return tag ? tag.slice('tech:'.length).trim() : (CATEGORY_META[node.category]?.label ?? '');
}

function singleLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** A unique snake_case identifier (letters, digits, underscore) derived from `title`. */
function uniqueIdentifier(title: string, used: Set<string>): string {
  const words = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  let base = words.join('_').toLowerCase().slice(0, 40) || 'element';
  if (/^\d/.test(base)) base = `n_${base}`;
  let candidate = RESERVED_IDENTIFIERS.has(base) ? `${base}_1` : base;
  for (let n = 2; used.has(candidate); n++) candidate = `${base}_${n}`;
  used.add(candidate);
  return candidate;
}

function area(node: RoleNode): number {
  const size = defaultSizeOf(node);
  return size.width * size.height;
}

function holdsTopLeft(boundary: RoleNode, node: RoleNode): boolean {
  const size = defaultSizeOf(boundary);
  return (
    node.position.x >= boundary.position.x &&
    node.position.y >= boundary.position.y &&
    node.position.x <= boundary.position.x + size.width &&
    node.position.y <= boundary.position.y + size.height
  );
}

function smallestBoundary(node: RoleNode, boundaries: RoleNode[]): RoleNode | undefined {
  let best: RoleNode | undefined;
  for (const boundary of boundaries) {
    if (!holdsTopLeft(boundary, node)) continue;
    if (!best || area(boundary) < area(best)) best = boundary;
  }
  return best;
}

function buildSheetModel(sheet: Omit<C4Sheet, 'description'>, used: Set<string>): SheetModel {
  const boundaryNodes = sheet.nodes.filter(isBoundaryShape);
  const membersOf = new Map<string, RoleNode[]>(boundaryNodes.map((node) => [node.id, []]));
  const model: SheetModel = {
    ids: new Map(),
    people: [],
    systems: [],
    boundaries: [],
    annotations: [],
    edges: [],
  };

  for (const node of sheet.nodes) {
    if (isAnnotation(node)) {
      model.annotations.push(node);
      continue;
    }
    model.ids.set(node.id, uniqueIdentifier(node.title, used));
    if (isBoundaryShape(node)) continue;
    const boundary = smallestBoundary(node, boundaryNodes);
    if (boundary) membersOf.get(boundary.id)?.push(node);
    else if (isPerson(node)) model.people.push(node);
    else model.systems.push(node);
  }
  model.boundaries = boundaryNodes.map((node) => ({ node, members: membersOf.get(node.id) ?? [] }));
  model.edges = sheet.edges.filter(
    (edge) =>
      edge.source !== edge.target && model.ids.has(edge.source) && model.ids.has(edge.target),
  );
  return model;
}

function relationshipText(edge: ConnectionEdge): { description: string; technology: string } {
  return {
    description: singleLine(edge.label || edge.whatFlows),
    technology: EDGE_TYPE_META[edge.type]?.label ?? edge.type,
  };
}

/* ---------- Structurizr DSL ---------- */

function dslString(text: string): string {
  return `"${singleLine(text).replace(/"/g, '\\"')}"`;
}

/** Quoted DSL arguments; trailing empty ones are left out, inner ones kept as "". */
function dslArgs(values: string[]): string {
  const kept = [...values];
  while (kept.length > 0 && !kept[kept.length - 1]) kept.pop();
  return kept.map(dslString).join(' ');
}

function flavorTag(node: RoleNode): string {
  const flavor = flavorOf(node);
  if (flavor === 'database') return 'Database';
  if (flavor === 'queue') return 'Queue';
  return '';
}

function dslElement(id: string, keyword: string, args: string[], opens = false): string {
  const argText = dslArgs(args);
  return [`${id} =`, keyword, argText, opens ? '{' : ''].filter(Boolean).join(' ');
}

function structurizrModelLines(model: SheetModel, indent: string): string[] {
  const id = (node: Pick<RoleNode, 'id'>): string => model.ids.get(node.id) ?? '';
  const lines: string[] = [];
  const personMembers: RoleNode[] = [];
  for (const boundary of model.boundaries) {
    personMembers.push(...boundary.members.filter(isPerson));
  }

  // People cannot sit inside a software system, so boundary members that are people are hoisted.
  for (const person of [...model.people, ...personMembers]) {
    lines.push(indent + dslElement(id(person), 'person', [person.title, person.oneLiner]));
  }
  for (const system of model.systems) {
    lines.push(
      indent +
        dslElement(id(system), 'softwareSystem', [
          system.title,
          system.oneLiner,
          flavorTag(system),
        ]),
    );
  }
  for (const { node, members } of model.boundaries) {
    const containers = members.filter((member) => !isPerson(member));
    const args = [node.title, node.oneLiner];
    if (containers.length === 0) {
      lines.push(indent + dslElement(id(node), 'softwareSystem', args));
      continue;
    }
    lines.push(indent + dslElement(id(node), 'softwareSystem', args, true));
    for (const member of containers) {
      const memberArgs = [member.title, member.oneLiner, technologyOf(member), flavorTag(member)];
      lines.push(`${indent}  ${dslElement(id(member), 'container', memberArgs)}`);
    }
    lines.push(`${indent}}`);
  }
  for (const note of model.annotations) {
    lines.push(`${indent}// ${note.shape}: ${singleLine(note.title)}`);
  }

  const parentOf = new Map<string, string>();
  for (const { node, members } of model.boundaries) {
    for (const member of members) if (!isPerson(member)) parentOf.set(member.id, node.id);
  }
  for (const edge of model.edges) {
    const source = id({ id: edge.source });
    const target = id({ id: edge.target });
    if (parentOf.get(edge.source) === edge.target || parentOf.get(edge.target) === edge.source) {
      lines.push(
        `${indent}// skipped ${source} -> ${target}: parent/child relationships are not allowed`,
      );
      continue;
    }
    const { description, technology } = relationshipText(edge);
    lines.push(`${indent}${source} -> ${target} ${dslArgs([description, technology])}`);
  }
  return lines;
}

function structurizrViewLines(
  sheet: C4Sheet,
  model: SheetModel,
  usedKeys: Set<string>,
  includeAll: boolean,
): string[] {
  const id = (node: RoleNode): string => model.ids.get(node.id) ?? '';
  const topLevel = [
    ...model.people,
    ...model.boundaries.flatMap((boundary) => boundary.members.filter(isPerson)),
    ...model.systems,
    ...model.boundaries.map((boundary) => boundary.node),
  ];
  if (topLevel.length === 0) return [];
  const include = includeAll ? '*' : topLevel.map(id).join(' ');
  const lines = [
    `    systemLandscape "${uniqueIdentifier(`${sheet.name} landscape`, usedKeys)}" {`,
    `      title ${dslString(sheet.name)}`,
    `      include ${include}`,
    '      autoLayout lr',
    '    }',
  ];
  for (const { node, members } of model.boundaries) {
    if (!members.some((member) => !isPerson(member))) continue;
    lines.push(
      `    container ${id(node)} "${uniqueIdentifier(`${id(node)} containers`, usedKeys)}" {`,
      `      title ${dslString(node.title)}`,
      '      include *',
      '      autoLayout lr',
      '    }',
    );
  }
  return lines;
}

export function buildStructurizrDsl(sheets: C4Sheet[]): string {
  const usedIds = new Set<string>();
  const usedKeys = new Set<string>();
  const models = sheets.map((sheet) => buildSheetModel(sheet, usedIds));
  const single = sheets.length === 1 ? sheets[0] : undefined;
  const header = single
    ? `workspace ${dslArgs([single.name, single.description ?? ''])} {`
    : 'workspace "FlowForge workspace" {';

  const lines = [header, '  model {'];
  sheets.forEach((sheet, index) => {
    if (sheets.length > 1) lines.push(`    // Sheet: ${singleLine(sheet.name)}`);
    lines.push(...structurizrModelLines(models[index], '    '));
  });
  lines.push('  }', '', '  views {');
  sheets.forEach((sheet, index) => {
    lines.push(...structurizrViewLines(sheet, models[index], usedKeys, sheets.length === 1));
  });
  lines.push(
    '    styles {',
    '      element "Person" {',
    '        shape person',
    '      }',
    '      element "Database" {',
    '        shape cylinder',
    '      }',
    '      element "Queue" {',
    '        shape pipe',
    '      }',
    '    }',
    '  }',
    '}',
  );
  return lines.join('\n');
}

/* ---------- C4-PlantUML ---------- */

function pumlString(text: string): string {
  // C4-PlantUML macro arguments have no escape for double quotes.
  return `"${singleLine(text).replace(/"/g, "'")}"`;
}

function pumlMacro(name: string, id: string, args: string[]): string {
  const kept = [...args];
  while (kept.length > 0 && !kept[kept.length - 1]) kept.pop();
  return `${name}(${[id, ...kept.map(pumlString)].join(', ')})`;
}

function pumlElement(node: RoleNode, id: string, inBoundary: boolean): string {
  if (isPerson(node)) return pumlMacro('Person', id, [node.title, node.oneLiner]);
  const flavor = flavorOf(node);
  let suffix = '';
  if (flavor === 'database') suffix = 'Db';
  if (flavor === 'queue') suffix = 'Queue';
  if (inBoundary) {
    return pumlMacro(`Container${suffix}`, id, [node.title, technologyOf(node), node.oneLiner]);
  }
  return pumlMacro(`System${suffix}`, id, [node.title, node.oneLiner]);
}

export function buildC4PlantUml(sheet: Omit<C4Sheet, 'description'>): string {
  const model = buildSheetModel(sheet, new Set());
  const id = (nodeId: string): string => model.ids.get(nodeId) ?? '';
  const lines = [
    '@startuml',
    '!include <C4/C4_Container>',
    '',
    `title ${singleLine(sheet.name)}`,
    '',
  ];

  for (const node of [...model.people, ...model.systems]) {
    lines.push(pumlElement(node, id(node.id), false));
  }
  for (const { node, members } of model.boundaries) {
    const macro = node.shape === 'frame' ? 'System_Boundary' : 'Boundary';
    lines.push(`${pumlMacro(macro, id(node.id), [node.title])} {`);
    for (const member of members) lines.push(`  ${pumlElement(member, id(member.id), true)}`);
    lines.push('}');
  }
  for (const note of model.annotations) {
    lines.push(`' ${note.shape}: ${singleLine(note.title)}`);
  }
  if (model.edges.length > 0) lines.push('');
  for (const edge of model.edges) {
    const { description, technology } = relationshipText(edge);
    const macro = edge.direction === 'two-way' ? 'BiRel' : 'Rel';
    const args = [id(edge.target), pumlString(description), pumlString(technology)];
    lines.push(`${macro}(${[id(edge.source), ...args].join(', ')})`);
  }
  lines.push('@enduml');
  return lines.join('\n');
}
