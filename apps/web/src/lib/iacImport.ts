import type { CreateBoardInput, EdgeType, NodeCategory, NodeShape } from '@flowforge/shared';

import { isYamlMap, parseYaml, parseYamlDocuments, type YamlValue } from './yamlLite';

/**
 * Importers for infrastructure-as-code and architecture-as-code files: Terraform (HCL),
 * Kubernetes manifests, CloudFormation (JSON or YAML), Structurizr DSL and PlantUML (incl. C4).
 * Each returns one sheet (CreateBoardInput) laid out left → right by dependency depth, ready for
 * the import preview. They read the common shapes of these files, not every language feature.
 */

type SheetNode = NonNullable<CreateBoardInput['nodes']>[number];
type SheetEdge = NonNullable<CreateBoardInput['edges']>[number];

interface Look {
  category: NodeCategory;
  shape: NodeShape;
  icon: string;
  color: string;
}

const LOOKS: Array<[RegExp, Look]> = [
  [
    /redis|memcache|elasticache|cache/,
    { category: 'database', shape: 'cylinder', icon: 'sd:redis', color: '#dc2626' },
  ],
  [
    /rds|aurora|postgres|mysql|maria|sql|dynamo|mongo|cosmos|spanner|bigtable|firestore|database|_db\b|dbinstance|dbcluster|db_instance|statefulset.*db|\bdb\b/,
    { category: 'database', shape: 'cylinder', icon: 'sd:database', color: '#336791' },
  ],
  [
    /s3|bucket|storage|blob|efs|ebs|volume|persistentvolumeclaim|disk/,
    { category: 'database', shape: 'cylinder', icon: 'sd:storage', color: '#0d9488' },
  ],
  [
    /sqs|sns|kinesis|kafka|msk|pubsub|eventbridge|eventhub|servicebus|queue|topic|rabbit|nats|stream/,
    { category: 'messaging', shape: 'rectangle', icon: 'sd:queue', color: '#f59e0b' },
  ],
  [
    /\blb\b|_lb|alb|elb|loadbalancer|load_balancer|elasticloadbalancing|ingress|gateway|apigateway|api_gateway|cloudfront|cdn|route53|dns|nginx|traefik|envoy|\bservice\b/,
    { category: 'network', shape: 'hexagon', icon: 'sd:load-balancer', color: '#06b6d4' },
  ],
  [
    /iam|kms|secret|waf|security|cognito|auth|certificate|acm|vault/,
    { category: 'security', shape: 'rectangle', icon: 'sd:shield', color: '#7c3aed' },
  ],
  [
    /cloudwatch|monitor|log|prometheus|grafana|alarm|trace|xray|datadog/,
    { category: 'observability', shape: 'rectangle', icon: 'sd:monitoring', color: '#ec4899' },
  ],
  [
    /vpc|subnet|network|vnet/,
    { category: 'cloud', shape: 'rectangle', icon: 'sd:cloud-vpc', color: '#64748b' },
  ],
  [
    /person|user|actor|customer|browser|mobile|client/,
    { category: 'client', shape: 'card', icon: 'sd:browser', color: '#0ea5e9' },
  ],
  [
    /sagemaker|bedrock|openai|llm|\bml\b|model/,
    { category: 'ai', shape: 'rectangle', icon: 'sd:ai', color: '#a855f7' },
  ],
];

const DEFAULT_LOOK: Look = {
  category: 'compute',
  shape: 'hexagon',
  icon: 'sd:microservice',
  color: '#6366f1',
};

export function lookFor(...hints: string[]): Look {
  const hay = hints.join(' ').toLowerCase();
  return LOOKS.find(([pattern]) => pattern.test(hay))?.[1] ?? DEFAULT_LOOK;
}

function edgeTypeFor(target: SheetNode | undefined): EdgeType {
  if (target?.category === 'database') return 'data-flow';
  if (target?.category === 'messaging') return 'async-event';
  if (target?.category === 'security') return 'auth';
  return 'http';
}

/** Collects nodes and edges, de-duplicates edges, lays the sheet out by dependency depth. */
class SheetBuilder {
  readonly nodes = new Map<string, SheetNode>();
  private readonly edges: SheetEdge[] = [];
  private readonly edgeKeys = new Set<string>();

  addNode(id: string, title: string, look: Look, extra: Partial<SheetNode> = {}): void {
    if (this.nodes.has(id)) return;
    this.nodes.set(id, {
      id,
      title: title.slice(0, 120) || id,
      category: look.category,
      shape: look.shape,
      icon: look.icon,
      color: look.color,
      position: { x: 0, y: 0 },
      ...extra,
    });
  }

  addEdge(source: string, target: string, label = '', type?: EdgeType): void {
    if (source === target || !this.nodes.has(source) || !this.nodes.has(target)) return;
    const key = `${source}->${target}`;
    if (this.edgeKeys.has(key)) return;
    this.edgeKeys.add(key);
    this.edges.push({
      source,
      target,
      label: label.slice(0, 200),
      type: type ?? edgeTypeFor(this.nodes.get(target)),
      style: 'solid',
    });
  }

  build(name: string, description: string, emptyMessage: string): CreateBoardInput {
    if (this.nodes.size === 0) throw new Error(emptyMessage);
    const ids = [...this.nodes.keys()];
    const depth = new Map(ids.map((id) => [id, 0]));
    // Longest-path layering; bounded so cycles cannot loop forever.
    for (let pass = 0; pass < ids.length; pass++) {
      let changed = false;
      for (const edge of this.edges) {
        const next = (depth.get(edge.source) ?? 0) + 1;
        if (next > (depth.get(edge.target) ?? 0) && next < ids.length) {
          depth.set(edge.target, next);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const rows = new Map<number, number>();
    for (const id of ids) {
      const column = depth.get(id) ?? 0;
      const row = rows.get(column) ?? 0;
      rows.set(column, row + 1);
      const node = this.nodes.get(id) as SheetNode;
      node.position = { x: 60 + column * 300, y: 60 + row * 170 };
    }
    return {
      name: name.slice(0, 120),
      description,
      nodes: [...this.nodes.values()],
      edges: this.edges,
    };
  }
}

const NOISY_RESOURCE =
  /(_policy|_attachment|_association|_rule|_route|_version|_permission|_document|policy|attachment|association|permission|routetable|route\b|ingressrule|egressrule)$|^random_|^null_resource|^time_|^local_|^tls_/i;

/* ---------- Terraform (HCL) ---------- */

/** Reads `resource`/`module` blocks and turns references between them into connections. */
export function parseTerraform(
  text: string,
  sheetName = 'Terraform Architecture',
): CreateBoardInput {
  const builder = new SheetBuilder();
  const blocks: Array<{ id: string; body: string }> = [];
  const header = /^\s*(resource|module)\s+"([^"]+)"(?:\s+"([^"]+)")?\s*\{/gm;
  let match: RegExpExecArray | null;
  while ((match = header.exec(text))) {
    const [, kind, first, second] = match;
    let depth = 1;
    let index = header.lastIndex;
    while (index < text.length && depth > 0) {
      if (text[index] === '{') depth++;
      else if (text[index] === '}') depth--;
      index++;
    }
    const body = text.slice(header.lastIndex, index - 1);
    if (kind === 'module') {
      const source = /source\s*=\s*"([^"]+)"/.exec(body)?.[1] ?? '';
      const id = `module.${first}`;
      builder.addNode(id, first, lookFor(first, source), {
        oneLiner: source ? `Module: ${source}` : 'Terraform module',
      });
      blocks.push({ id, body });
    } else if (second && !NOISY_RESOURCE.test(first)) {
      const id = `${first}.${second}`;
      builder.addNode(id, second.replace(/_/g, ' '), lookFor(first, second), {
        oneLiner: first,
        tags: [`terraform:${first}`],
      });
      blocks.push({ id, body });
    }
  }
  for (const block of blocks) {
    const dependsOn = /depends_on\s*=\s*\[([^\]]*)\]/.exec(block.body)?.[1] ?? '';
    for (const ref of block.body.matchAll(
      /\b(module\.[A-Za-z0-9_-]+|[a-z][a-z0-9]*_[a-z0-9_]+\.[A-Za-z0-9_-]+)/g,
    )) {
      builder.addEdge(block.id, ref[1], dependsOn.includes(ref[1]) ? 'depends on' : 'uses');
    }
  }
  return builder.build(
    sheetName,
    `Imported from Terraform (${builder.nodes.size} resources and modules).`,
    'No Terraform resource or module blocks found. Paste .tf content with resource "type" "name" { … } blocks.',
  );
}

/* ---------- Kubernetes ---------- */

const WORKLOAD_KINDS = new Set([
  'Deployment',
  'StatefulSet',
  'DaemonSet',
  'Job',
  'CronJob',
  'Pod',
  'ReplicaSet',
]);

function get(value: YamlValue | undefined, ...path: string[]): YamlValue | undefined {
  let current = value;
  for (const key of path) {
    if (!isYamlMap(current)) return undefined;
    current = current[key];
  }
  return current;
}

function text(value: YamlValue | undefined): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/** Visits every map in a YAML tree. */
function eachMap(
  value: YamlValue | undefined,
  visit: (map: { [key: string]: YamlValue }) => void,
): void {
  if (Array.isArray(value)) {
    for (const item of value) eachMap(item, visit);
  } else if (isYamlMap(value)) {
    visit(value);
    for (const child of Object.values(value)) eachMap(child, visit);
  }
}

function podTemplate(doc: YamlValue): YamlValue | undefined {
  const kind = text(get(doc, 'kind'));
  if (kind === 'Pod') return doc;
  if (kind === 'CronJob') return get(doc, 'spec', 'jobTemplate', 'spec', 'template');
  return get(doc, 'spec', 'template');
}

export function parseKubernetes(
  source: string,
  sheetName = 'Kubernetes Architecture',
): CreateBoardInput {
  const docs: YamlValue[] = [];
  for (const doc of parseYamlDocuments(source)) {
    if (text(get(doc, 'kind')) === 'List' && Array.isArray(get(doc, 'items'))) {
      docs.push(...(get(doc, 'items') as YamlValue[]));
    } else if (isYamlMap(doc) && get(doc, 'kind')) {
      docs.push(doc);
    }
  }

  const builder = new SheetBuilder();
  const idOf = (kind: string, name: string): string => `${kind.toLowerCase()}/${name}`;
  const services: Array<{ id: string; name: string; selector: Record<string, string> }> = [];
  const workloads: Array<{
    id: string;
    labels: Record<string, string>;
    template: YamlValue | undefined;
  }> = [];

  for (const doc of docs) {
    const kind = text(get(doc, 'kind'));
    const name = text(get(doc, 'metadata', 'name'));
    if (!kind || !name) continue;
    const id = idOf(kind, name);
    if (WORKLOAD_KINDS.has(kind)) {
      const template = podTemplate(doc);
      const images: string[] = [];
      eachMap(get(template, 'spec'), (map) => {
        if (typeof map.image === 'string') images.push(map.image);
      });
      let look = lookFor(name, images.join(' '));
      // A StatefulSet with nothing else to go on is most likely a data store.
      if (look === DEFAULT_LOOK && kind === 'StatefulSet') look = lookFor('database');
      builder.addNode(id, name, look.category === 'network' ? DEFAULT_LOOK : look, {
        oneLiner: `${kind}${images.length ? ` · ${images.join(', ')}` : ''}`.slice(0, 200),
        sysMeta: {
          qps: '',
          latencyMs: null,
          storage: '',
          replicas:
            typeof get(doc, 'spec', 'replicas') === 'number'
              ? (get(doc, 'spec', 'replicas') as number)
              : null,
          sla: '',
        },
        tags: [`k8s:${kind}`],
      });
      const labels = get(template, 'metadata', 'labels');
      workloads.push({
        id,
        labels: isYamlMap(labels)
          ? Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, text(v)]))
          : {},
        template,
      });
    } else if (kind === 'Service' || kind === 'Ingress') {
      builder.addNode(id, name, lookFor('loadbalancer'), {
        oneLiner:
          kind === 'Service'
            ? `Service (${text(get(doc, 'spec', 'type')) || 'ClusterIP'})`
            : 'Ingress',
        tags: [`k8s:${kind}`],
      });
      if (kind === 'Service') {
        const selector = get(doc, 'spec', 'selector');
        services.push({
          id,
          name,
          selector: isYamlMap(selector)
            ? Object.fromEntries(Object.entries(selector).map(([k, v]) => [k, text(v)]))
            : {},
        });
      }
    } else if (['ConfigMap', 'Secret', 'PersistentVolumeClaim'].includes(kind)) {
      builder.addNode(id, name, lookFor(kind), { oneLiner: kind, tags: [`k8s:${kind}`] });
    } else if (kind === 'HorizontalPodAutoscaler') {
      builder.addNode(id, name, lookFor('monitor'), {
        oneLiner: 'Autoscaler',
        tags: [`k8s:${kind}`],
      });
      const target = get(doc, 'spec', 'scaleTargetRef');
      builder.addEdge(
        id,
        idOf(text(get(target, 'kind')), text(get(target, 'name'))),
        'scales',
        'planned-work',
      );
    }
  }

  // Ingress → Service backends.
  for (const doc of docs) {
    if (text(get(doc, 'kind')) !== 'Ingress') continue;
    const id = idOf('Ingress', text(get(doc, 'metadata', 'name')));
    eachMap(get(doc, 'spec'), (map) => {
      const serviceName = text(get(map, 'service', 'name')) || text(map.serviceName);
      if (serviceName) builder.addEdge(id, idOf('Service', serviceName), 'routes');
    });
  }

  // Service → workloads whose pod labels match the selector.
  for (const service of services) {
    const entries = Object.entries(service.selector);
    if (entries.length === 0) continue;
    for (const workload of workloads) {
      if (entries.every(([key, value]) => workload.labels[key] === value)) {
        builder.addEdge(service.id, workload.id, 'selects', 'http');
      }
    }
  }

  // Workload → config, secrets, volumes, and services named in env values.
  for (const workload of workloads) {
    eachMap(get(workload.template, 'spec'), (map) => {
      const refs: Array<[string, string]> = [
        ['ConfigMap', text(get(map, 'configMapRef', 'name'))],
        ['ConfigMap', text(get(map, 'configMapKeyRef', 'name'))],
        ['ConfigMap', text(get(map, 'configMap', 'name'))],
        ['Secret', text(get(map, 'secretRef', 'name'))],
        ['Secret', text(get(map, 'secretKeyRef', 'name'))],
        ['Secret', text(get(map, 'secret', 'secretName'))],
        ['PersistentVolumeClaim', text(get(map, 'persistentVolumeClaim', 'claimName'))],
      ];
      for (const [kind, name] of refs) {
        if (name)
          builder.addEdge(
            workload.id,
            idOf(kind, name),
            kind === 'PersistentVolumeClaim' ? 'mounts' : 'reads',
          );
      }
      const value = text(map.value);
      if (typeof map.name === 'string' && value) {
        for (const service of services) {
          if (
            new RegExp(
              `(^|[/@])${service.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([.:/]|$)`,
            ).test(value)
          ) {
            builder.addEdge(workload.id, service.id, `env ${map.name}`);
          }
        }
      }
    });
  }

  return builder.build(
    sheetName,
    `Imported from Kubernetes manifests (${docs.length} objects).`,
    'No Kubernetes objects found. Paste manifests with "kind:" and "metadata: name:".',
  );
}

/* ---------- CloudFormation ---------- */

export function parseCloudFormation(
  source: string,
  sheetName = 'CloudFormation Architecture',
): CreateBoardInput {
  let template: YamlValue;
  const trimmed = source.trim();
  if (trimmed.startsWith('{')) {
    try {
      template = JSON.parse(trimmed) as YamlValue;
    } catch {
      throw new Error('CloudFormation JSON is not valid JSON.');
    }
  } else {
    template = parseYaml(source);
  }
  const resources = get(template, 'Resources');
  if (!isYamlMap(resources)) {
    throw new Error('No "Resources" section found in the CloudFormation template.');
  }

  const builder = new SheetBuilder();
  const kept: Array<[string, YamlValue]> = [];
  for (const [logicalId, resource] of Object.entries(resources)) {
    const type = text(get(resource, 'Type'));
    const compactType = type.replace(/::/g, '').toLowerCase();
    if (!type || NOISY_RESOURCE.test(compactType)) continue;
    builder.addNode(logicalId, logicalId, lookFor(type.replace(/::/g, ' ')), {
      oneLiner: type,
      tags: [`cfn:${type}`],
    });
    kept.push([logicalId, resource]);
  }
  for (const [logicalId, resource] of kept) {
    const body = JSON.stringify(get(resource, 'Properties') ?? {});
    const targets = new Set<string>();
    for (const ref of body.matchAll(
      /"Ref":"([A-Za-z0-9]+)"|!Ref\s+([A-Za-z0-9]+)|"Fn::GetAtt":\["([A-Za-z0-9]+)"|!GetAtt\s+([A-Za-z0-9]+)|\$\{([A-Za-z0-9]+)[.}]/g,
    )) {
      const target = ref.slice(1).find(Boolean);
      if (target) targets.add(target);
    }
    for (const target of targets) builder.addEdge(logicalId, target, 'uses');
    const dependsOn = get(resource, 'DependsOn');
    for (const target of Array.isArray(dependsOn) ? dependsOn : [dependsOn]) {
      if (typeof target === 'string') builder.addEdge(logicalId, target, 'depends on');
    }
  }
  const description = text(get(template, 'Description'));
  return builder.build(
    sheetName,
    description || `Imported from CloudFormation (${kept.length} resources).`,
    'The CloudFormation template has no resources to show.',
  );
}

/* ---------- Structurizr DSL ---------- */

const QUOTED = /"((?:[^"\\]|\\.)*)"/g;

function quotedArgs(line: string): string[] {
  return [...line.matchAll(QUOTED)].map((match) => match[1]);
}

export function parseStructurizr(
  source: string,
  sheetName = 'C4 Model (Structurizr)',
): CreateBoardInput {
  const builder = new SheetBuilder();
  const relations: Array<{ from: string; to: string; label: string }> = [];
  const stack: Array<string | null> = [];
  let skipDepth = 0;
  let anonymous = 0;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/(^|\s)(#|\/\/).*$/, '').trim();
    if (!line) continue;
    if (skipDepth > 0) {
      skipDepth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
      continue;
    }
    if (/^(views|styles|configuration|branding|terminology)\b.*\{$/.test(line)) {
      skipDepth = 1;
      continue;
    }
    if (line === '}') {
      stack.pop();
      continue;
    }
    const opens = line.endsWith('{');

    const element =
      /^(?:([\w.]+)\s*=\s*)?(person|softwareSystem|container|component)\b\s*(.*)$/i.exec(line);
    if (element) {
      const [, alias, keyword, rest] = element;
      const [name = keyword, description = '', technology = ''] = quotedArgs(rest);
      const id = alias ?? `element-${++anonymous}`;
      const kind = keyword.toLowerCase();
      const look =
        kind === 'person'
          ? lookFor('person')
          : lookFor(name, technology, kind === 'container' ? '' : 'system');
      builder.addNode(
        id,
        name,
        look.category === 'network' && kind !== 'container' ? DEFAULT_LOOK : look,
        {
          oneLiner: description.slice(0, 200),
          tags: [`c4:${kind}`, ...(technology ? [`tech:${technology}`] : [])],
        },
      );
      if (opens) stack.push(id);
      continue;
    }

    const relation = /^([\w.]+)?\s*-\/?>\s*([\w.]+)\s*(.*)$/.exec(line);
    if (relation) {
      const from = relation[1] ?? [...stack].reverse().find((id) => id !== null) ?? null;
      const [label = '', technology = ''] = quotedArgs(relation[3]);
      if (from)
        relations.push({
          from,
          to: relation[2],
          label: technology ? `${label} (${technology})` : label,
        });
      if (opens) stack.push(null);
      continue;
    }
    if (opens) stack.push(null);
  }

  // Hierarchical identifiers ("system.api") may be referenced by their last part.
  const resolve = (ref: string): string => {
    if (builder.nodes.has(ref)) return ref;
    const last = ref.split('.').pop() ?? ref;
    return builder.nodes.has(last) ? last : ref;
  };
  for (const relation of relations) {
    builder.addEdge(resolve(relation.from), resolve(relation.to), relation.label);
  }
  return builder.build(
    sheetName,
    `Imported from Structurizr DSL (${builder.nodes.size} elements, ${relations.length} relationships).`,
    'No Structurizr elements found. Use lines such as: api = container "API" "Handles requests" "Node.js".',
  );
}

/* ---------- PlantUML (component / deployment / C4) ---------- */

const PLANTUML_ELEMENTS =
  /^(actor|person|component|database|queue|node|cloud|rectangle|participant|boundary|control|entity|collections|storage|interface|usecase|agent|artifact|file|folder|frame|package|stack)\s+(.+)$/i;

export function parsePlantUml(source: string, sheetName = 'PlantUML Diagram'): CreateBoardInput {
  const builder = new SheetBuilder();
  const relations: Array<{ from: string; to: string; label: string }> = [];

  const ensure = (ref: string): string => {
    const cleaned = ref
      .trim()
      .replace(/^\[|\]$/g, '')
      .replace(/^"|"$/g, '');
    if (!builder.nodes.has(cleaned)) builder.addNode(cleaned, cleaned, lookFor(cleaned));
    return cleaned;
  };

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/^\s*'.*$/, '').trim();
    if (
      !line ||
      line.startsWith('@') ||
      line.startsWith('!') ||
      line.startsWith('skinparam') ||
      line.startsWith('title')
    )
      continue;

    // C4 macros: Person(alias, "Label", "Description"), ContainerDb(alias, "Label", "Tech", "Desc"), Rel(a, b, "label").
    const macro = /^(\w+)\s*\((.*)\)\s*\{?$/.exec(line);
    if (macro) {
      const [, name, argText] = macro;
      const args = argText
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((arg) => arg.trim().replace(/^"|"$/g, ''));
      if (/^(Bi)?Rel(_\w+)?$/.test(name) && args.length >= 2) {
        relations.push({
          from: args[0],
          to: args[1],
          label: [args[2], args[3] ? `(${args[3]})` : ''].filter(Boolean).join(' '),
        });
        continue;
      }
      if (
        /Boundary$/.test(name) ||
        /^(Lay_|SHOW_|LAYOUT_|UpdateElementStyle|AddElementTag)/.test(name)
      )
        continue;
      if (args[0]) {
        const isComponentLike = /^(Container|Component)/.test(name);
        const label = args[1] || args[0];
        const technology = isComponentLike ? (args[2] ?? '') : '';
        const description = (isComponentLike ? args[3] : args[2]) ?? '';
        const lower = name.toLowerCase();
        let look = lookFor(
          lower.includes('db') ? 'database' : '',
          lower.includes('queue') ? 'queue' : '',
          lower.startsWith('person') ? 'person' : '',
          label,
          technology,
        );
        if (look.category === 'network' && !/gateway|balancer|cdn|dns|ingress/i.test(label))
          look = DEFAULT_LOOK;
        builder.addNode(args[0], label, look, {
          oneLiner: description.slice(0, 200),
          tags: [`c4:${name}`, ...(technology ? [`tech:${technology}`] : [])],
        });
      }
      continue;
    }

    // Arrows: A --> B : label, [X] ..> [Y], "A" -> "B"
    const arrow =
      /^(\[[^\]]+\]|"[^"]+"|[\w.]+)\s*(<)?[-.=]+(?:\[[^\]]*\]|\w+)?[-.=]*(>)?\s*(\[[^\]]+\]|"[^"]+"|[\w.]+)\s*(?::\s*(.*))?$/.exec(
        line,
      );
    if (arrow && (arrow[2] || arrow[3])) {
      const left = ensure(arrow[1]);
      const right = ensure(arrow[4]);
      const label = arrow[5]?.trim() ?? '';
      if (arrow[3]) relations.push({ from: left, to: right, label });
      else relations.push({ from: right, to: left, label });
      continue;
    }

    const element = PLANTUML_ELEMENTS.exec(line);
    if (element) {
      const [, keyword, rest] = element;
      const aliasMatch = /^(?:"([^"]+)"|\[([^\]]+)\]|(\S+))(?:\s+as\s+(\S+))?/.exec(rest);
      if (!aliasMatch) continue;
      const label = aliasMatch[1] ?? aliasMatch[2] ?? aliasMatch[3];
      const alias = aliasMatch[4] ?? label;
      if (
        /^(frame|package|folder|stack|node|cloud|rectangle)$/i.test(keyword) &&
        rest.trim().endsWith('{')
      )
        continue;
      builder.addNode(alias.replace(/^\[|\]$/g, ''), label, lookFor(keyword, label));
      continue;
    }

    // Bracket shorthand: [Component] as C
    const bracket = /^\[([^\]]+)\](?:\s+as\s+(\S+))?$/.exec(line);
    if (bracket) builder.addNode(bracket[2] ?? bracket[1], bracket[1], lookFor(bracket[1]));
  }

  for (const relation of relations) {
    if (!builder.nodes.has(relation.from)) ensure(relation.from);
    if (!builder.nodes.has(relation.to)) ensure(relation.to);
    builder.addEdge(relation.from, relation.to, relation.label);
  }
  return builder.build(
    sheetName,
    `Imported from PlantUML (${builder.nodes.size} elements, ${relations.length} relationships).`,
    'No PlantUML elements or arrows found. Use lines such as: [Web] --> [API] : HTTPS, or C4 macros like Container(api, "API", "Go").',
  );
}
