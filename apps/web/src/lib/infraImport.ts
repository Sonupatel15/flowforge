import type { CreateBoardInput, NodeCategory, NodeShape } from '@flowforge/shared';

function inferServiceMeta(
  name: string,
  image = '',
): { category: NodeCategory; shape: NodeShape; icon: string; color: string } {
  const hay = `${name} ${image}`.toLowerCase();
  if (hay.includes('postgres') || hay.includes('mysql') || hay.includes('mariadb')) {
    return { category: 'database', shape: 'cylinder', icon: 'sd:postgres', color: '#336791' };
  }
  if (hay.includes('mongo') || hay.includes('cassandra') || hay.includes('dynamo')) {
    return { category: 'database', shape: 'cylinder', icon: 'sd:mongodb', color: '#10b981' };
  }
  if (hay.includes('redis') || hay.includes('memcache')) {
    return { category: 'database', shape: 'cylinder', icon: 'sd:redis', color: '#dc2626' };
  }
  if (hay.includes('kafka') || hay.includes('redpanda')) {
    return { category: 'messaging', shape: 'rectangle', icon: 'sd:kafka', color: '#f59e0b' };
  }
  if (hay.includes('rabbit') || hay.includes('nats') || hay.includes('queue')) {
    return { category: 'messaging', shape: 'rectangle', icon: 'sd:queue', color: '#ea580c' };
  }
  if (hay.includes('nginx') || hay.includes('traefik') || hay.includes('envoy') || hay.includes('haproxy')) {
    return { category: 'network', shape: 'hexagon', icon: 'sd:load-balancer', color: '#06b6d4' };
  }
  if (hay.includes('elastic') || hay.includes('opensearch')) {
    return { category: 'database', shape: 'cylinder', icon: 'sd:search', color: '#0d9488' };
  }
  if (hay.includes('prometheus') || hay.includes('grafana')) {
    return { category: 'observability', shape: 'rectangle', icon: 'sd:monitoring', color: '#ec4899' };
  }
  return { category: 'compute', shape: 'hexagon', icon: 'sd:docker', color: '#6366f1' };
}

/** Lightweight parser for `docker-compose.yml` services & `depends_on` relationships. */
export function parseDockerCompose(yamlText: string, sheetName = 'Docker Compose Architecture'): CreateBoardInput {
  const lines = yamlText.split(/\r?\n/);
  let inServices = false;
  let currentService: string | null = null;
  let inDependsOn = false;

  const services = new Map<string, { image: string; dependsOn: string[] }>();

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '');
    if (!line.trim()) continue;

    if (/^services\s*:/.test(line)) {
      inServices = true;
      currentService = null;
      inDependsOn = false;
      continue;
    }
    if (/^[a-zA-Z0-9_-]+\s*:/.test(line) && !line.startsWith(' ')) {
      inServices = false;
      currentService = null;
      inDependsOn = false;
      continue;
    }
    if (!inServices) continue;

    const svcMatch = /^ {2}([a-zA-Z0-9._-]+)\s*:/.exec(line);
    if (svcMatch) {
      currentService = svcMatch[1];
      inDependsOn = false;
      if (!services.has(currentService)) {
        services.set(currentService, { image: '', dependsOn: [] });
      }
      continue;
    }
    if (!currentService) continue;

    const svc = services.get(currentService);
    if (!svc) continue;

    const imgMatch = /^ {4}image\s*:\s*(.+)$/.exec(line);
    if (imgMatch) {
      svc.image = imgMatch[1].trim().replace(/^["']|["']$/g, '');
      inDependsOn = false;
      continue;
    }
    if (/^ {4}depends_on\s*:/.test(line)) {
      inDependsOn = true;
      continue;
    }
    if (/^ {4}[a-zA-Z0-9_-]+\s*:/.test(line)) {
      inDependsOn = false;
      continue;
    }
    if (inDependsOn) {
      const listMatch = /^ {6}-\s*([a-zA-Z0-9._-]+)/.exec(line);
      const mapMatch = /^ {6}([a-zA-Z0-9._-]+)\s*:/.exec(line);
      const dep = listMatch?.[1] ?? mapMatch?.[1];
      if (dep) svc.dependsOn.push(dep);
    }
  }

  if (services.size === 0) {
    throw new Error('No services found. Paste a docker-compose.yml with a top-level "services:" section.');
  }

  const entries = [...services.entries()];
  const cols = Math.max(2, Math.ceil(Math.sqrt(entries.length)));
  const nodes: NonNullable<CreateBoardInput['nodes']> = entries.map(([name, meta], idx) => {
    const inferred = inferServiceMeta(name, meta.image);
    return {
      id: name,
      title: name,
      oneLiner: meta.image || 'Docker service',
      category: inferred.category,
      shape: inferred.shape,
      icon: inferred.icon,
      color: inferred.color,
      position: { x: 60 + (idx % cols) * 290, y: 60 + Math.floor(idx / cols) * 190 },
    };
  });

  const edges: NonNullable<CreateBoardInput['edges']> = [];
  for (const [name, meta] of entries) {
    for (const dep of meta.dependsOn) {
      if (services.has(dep) && dep !== name) {
        edges.push({
          source: name,
          target: dep,
          label: 'depends_on',
          type: inferServiceMeta(dep, services.get(dep)?.image).category === 'database' ? 'data-flow' : 'http',
          style: 'solid',
        });
      }
    }
  }

  return {
    name: sheetName,
    description: `Imported from docker-compose.yml (${nodes.length} services, ${edges.length} links).`,
    nodes,
    edges,
  };
}

/** Parses an OpenAPI 3 / Swagger 2 JSON spec into an API Gateway → Resource Groups diagram. */
export function parseOpenApiJson(jsonText: string, sheetName = 'OpenAPI Architecture'): CreateBoardInput {
  let spec: { info?: { title?: string }; paths?: Record<string, Record<string, { tags?: string[] }>> };
  try {
    spec = JSON.parse(jsonText) as typeof spec;
  } catch {
    throw new Error('OpenAPI input must be valid JSON.');
  }
  if (!spec.paths || typeof spec.paths !== 'object') {
    throw new Error('No "paths" found in OpenAPI JSON.');
  }

  const groups = new Map<string, string[]>();
  for (const [pathKey, methods] of Object.entries(spec.paths)) {
    const firstMethod = Object.values(methods ?? {})[0];
    const tag = firstMethod?.tags?.[0] ?? (pathKey.split('/').filter(Boolean)[0] || 'Core');
    const list = groups.get(tag) ?? [];
    for (const method of Object.keys(methods ?? {})) {
      if (['get', 'post', 'put', 'patch', 'delete'].includes(method.toLowerCase())) {
        list.push(`${method.toUpperCase()} ${pathKey}`);
      }
    }
    groups.set(tag, list);
  }

  const nodes: NonNullable<CreateBoardInput['nodes']> = [
    {
      id: 'client',
      title: 'API Consumers',
      oneLiner: 'Web / Mobile / Partner Clients',
      category: 'client',
      shape: 'rectangle',
      icon: 'sd:browser',
      color: '#0ea5e9',
      position: { x: 40, y: 180 },
    },
    {
      id: 'gateway',
      title: spec.info?.title || 'API Gateway',
      oneLiner: `${Object.keys(spec.paths).length} endpoints`,
      category: 'network',
      shape: 'hexagon',
      icon: 'sd:api-gateway',
      color: '#0284c7',
      position: { x: 320, y: 180 },
    },
  ];

  const edges: NonNullable<CreateBoardInput['edges']> = [
    { source: 'client', target: 'gateway', label: 'HTTPS / REST', type: 'http', style: 'animated' },
  ];

  let idx = 0;
  for (const [tag, endpoints] of groups.entries()) {
    const id = `svc-${idx}`;
    nodes.push({
      id,
      title: `${tag} Service`,
      oneLiner: `${endpoints.length} route${endpoints.length === 1 ? '' : 's'}`,
      outputs: endpoints.slice(0, 8),
      category: 'compute',
      shape: 'card',
      icon: 'sd:microservice',
      color: '#6366f1',
      position: { x: 640, y: 40 + idx * 210 },
    });
    edges.push({
      source: 'gateway',
      target: id,
      label: `/${tag.toLowerCase()}`,
      type: 'http',
      style: 'solid',
    });
    idx++;
  }

  return {
    name: spec.info?.title || sheetName,
    description: `Generated from OpenAPI spec (${groups.size} service groups).`,
    nodes,
    edges,
  };
}

/** Parses a Draw.io / diagrams.net `.drawio` XML file into a CreateBoardInput. */
export function parseDrawioXml(xmlText: string, sheetName = 'Imported Draw.io'): CreateBoardInput {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const cells = Array.from(doc.querySelectorAll('mxCell'));
  if (cells.length === 0) {
    throw new Error('Could not find any mxCell elements in this .drawio XML file.');
  }

  const nodes: NonNullable<CreateBoardInput['nodes']> = [];
  const nodeIds = new Set<string>();

  for (const cell of cells) {
    if (cell.getAttribute('vertex') !== '1') continue;
    const id = cell.getAttribute('id');
    if (!id) continue;
    const rawValue = (cell.getAttribute('value') ?? 'Node').replace(/<[^>]+>/g, ' ').trim();
    const style = cell.getAttribute('style') ?? '';
    const geo = cell.querySelector('mxGeometry');
    const x = Math.round(Number(geo?.getAttribute('x') ?? 100));
    const y = Math.round(Number(geo?.getAttribute('y') ?? 100));
    const w = Math.max(80, Math.round(Number(geo?.getAttribute('width') ?? 180)));
    const h = Math.max(44, Math.round(Number(geo?.getAttribute('height') ?? 80)));

    let shape: NodeShape = 'rectangle';
    if (style.includes('cylinder')) shape = 'cylinder';
    else if (style.includes('rhombus')) shape = 'diamond';
    else if (style.includes('hexagon')) shape = 'hexagon';
    else if (style.includes('ellipse')) shape = 'circle';
    else if (style.includes('note')) shape = 'sticky';

    const colorMatch = /strokeColor=(#[0-9a-fA-F]{6})/.exec(style);
    nodes.push({
      id,
      title: (rawValue || 'Node').slice(0, 200),
      category: shape === 'cylinder' ? 'database' : 'custom',
      shape,
      color: colorMatch?.[1] ?? null,
      icon: shape === 'cylinder' ? 'sd:postgres' : 'Box',
      position: { x, y },
      width: w,
      height: h,
    });
    nodeIds.add(id);
  }

  const edges: NonNullable<CreateBoardInput['edges']> = [];
  for (const cell of cells) {
    if (cell.getAttribute('edge') !== '1') continue;
    const source = cell.getAttribute('source');
    const target = cell.getAttribute('target');
    if (!source || !target || source === target || !nodeIds.has(source) || !nodeIds.has(target)) {
      continue;
    }
    const label = (cell.getAttribute('value') ?? '').replace(/<[^>]+>/g, ' ').trim();
    const style = cell.getAttribute('style') ?? '';
    edges.push({
      source,
      target,
      label: label.slice(0, 200),
      whatFlows: label.slice(0, 200),
      type: 'custom',
      direction: style.includes('startArrow=classic') ? 'two-way' : 'one-way',
      style: style.includes('dashed=1') ? 'dashed' : 'solid',
    });
  }

  return {
    name: sheetName,
    description: `Imported from Draw.io (${nodes.length} shapes, ${edges.length} links).`,
    nodes,
    edges,
  };
}
