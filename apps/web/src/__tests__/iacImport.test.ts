import { type CreateBoardInput, CreateBoardInputSchema } from '@flowforge/shared';
import { describe, expect, it, vi } from 'vitest';

import { summarizeImport } from '@/lib/boardFile';
import {
  parseCloudFormation,
  parseKubernetes,
  parsePlantUml,
  parseStructurizr,
  parseTerraform,
} from '@/lib/iacImport';
import { buildCompressedShareUrl, parseSharedStateFromHash } from '@/lib/shareUrl';
import { parseYaml, parseYamlDocuments } from '@/lib/yamlLite';

function edgePairs(sheet: CreateBoardInput): string[] {
  return (sheet.edges ?? []).map((edge) => `${edge.source}->${edge.target}`).sort();
}

function category(sheet: CreateBoardInput, id: string): string | undefined {
  return sheet.nodes?.find((node) => node.id === id)?.category;
}

/** Every importer must produce input the app itself accepts. */
function expectValid(sheet: CreateBoardInput): void {
  const result = CreateBoardInputSchema.safeParse(sheet);
  expect(result.success, JSON.stringify(result.error?.issues?.slice(0, 3))).toBe(true);
}

describe('yamlLite', () => {
  it('reads maps, lists of maps, flow values, quotes, comments and block text', () => {
    const value = parseYaml(`
# comment
name: "api"   # trailing comment
replicas: 3
enabled: true
ports: [80, "443"]
labels: { app: web, tier: "front" }
containers:
  - name: api
    image: node:20
    env:
      - name: URL
        value: http://db:5432/x#frag
  - name: sidecar
script: |
  echo one
  echo two
items:
- a
- b
`);
    expect(value).toEqual({
      name: 'api',
      replicas: 3,
      enabled: true,
      ports: [80, '443'],
      labels: { app: 'web', tier: 'front' },
      containers: [
        { name: 'api', image: 'node:20', env: [{ name: 'URL', value: 'http://db:5432/x#frag' }] },
        { name: 'sidecar' },
      ],
      script: 'echo one\necho two',
      items: ['a', 'b'],
    });
  });

  it('splits multi-document streams and keeps CloudFormation tags as text', () => {
    expect(parseYamlDocuments('a: 1\n---\nb: 2\n---\n')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(parseYaml('Table: !Ref OrdersTable')).toEqual({ Table: '!Ref OrdersTable' });
  });
});

describe('infrastructure importers', () => {
  it('reads Terraform resources, modules and references', () => {
    const sheet = parseTerraform(`
resource "aws_lb" "public" { name = "alb" }
resource "aws_ecs_service" "api" {
  load_balancer { target_group_arn = aws_lb.public.arn }
  depends_on = [aws_db_instance.orders]
}
resource "aws_db_instance" "orders" { engine = "postgres" }
resource "aws_iam_role_policy_attachment" "noise" { role = aws_ecs_service.api.id }
module "vpc" { source = "terraform-aws-modules/vpc/aws" }
resource "aws_sqs_queue" "jobs" { tags = { vpc = module.vpc.id } }
`);
    expectValid(sheet);
    expect(sheet.nodes?.map((node) => node.id).sort()).toEqual([
      'aws_db_instance.orders',
      'aws_ecs_service.api',
      'aws_lb.public',
      'aws_sqs_queue.jobs',
      'module.vpc',
    ]);
    expect(edgePairs(sheet)).toEqual([
      'aws_ecs_service.api->aws_db_instance.orders',
      'aws_ecs_service.api->aws_lb.public',
      'aws_sqs_queue.jobs->module.vpc',
    ]);
    expect(category(sheet, 'aws_db_instance.orders')).toBe('database');
    expect(category(sheet, 'aws_sqs_queue.jobs')).toBe('messaging');
    expect(sheet.edges?.find((edge) => edge.target === 'aws_db_instance.orders')?.label).toBe(
      'depends on',
    );
    expect(() => parseTerraform('variable "x" {}')).toThrow(/No Terraform/);
  });

  it('links Kubernetes ingress → service → workloads, config, secrets and env references', () => {
    const sheet = parseKubernetes(`
kind: Ingress
metadata:
  name: web
spec:
  rules:
    - http:
        paths:
          - backend:
              service:
                name: api
---
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
---
kind: Deployment
metadata:
  name: api
spec:
  replicas: 3
  template:
    metadata:
      labels:
        app: api
        tier: back
    spec:
      containers:
      - name: api
        image: acme/api:1
        env:
        - name: DB_HOST
          value: postgres:5432
        envFrom:
        - configMapRef:
            name: api-config
---
kind: Service
metadata:
  name: postgres
spec:
  selector:
    app: pg
---
kind: StatefulSet
metadata:
  name: pg
spec:
  template:
    metadata:
      labels:
        app: pg
    spec:
      containers:
      - name: main
        image: bitnami/thing:1
---
kind: ConfigMap
metadata:
  name: api-config
`);
    expectValid(sheet);
    expect(edgePairs(sheet)).toEqual([
      'deployment/api->configmap/api-config',
      'deployment/api->service/postgres',
      'ingress/web->service/api',
      'service/api->deployment/api',
      'service/postgres->statefulset/pg',
    ]);
    expect(sheet.nodes?.find((node) => node.id === 'deployment/api')?.sysMeta?.replicas).toBe(3);
    expect(category(sheet, 'statefulset/pg')).toBe('database');
    expect(category(sheet, 'service/api')).toBe('network');
  });

  it('reads CloudFormation JSON and YAML with Ref, GetAtt, Sub and DependsOn', () => {
    const yaml = parseCloudFormation(`
Resources:
  Fn:
    Type: AWS::Lambda::Function
    Properties:
      Env: !Ref Table
      Arn: !GetAtt Topic.Arn
  Table:
    Type: AWS::DynamoDB::Table
  Topic:
    Type: AWS::SNS::Topic
  Api:
    Type: AWS::ApiGateway::RestApi
    DependsOn: Fn
    Properties:
      Uri: !Sub "arn:\${Fn.Arn}/x"
  Perm:
    Type: AWS::Lambda::Permission
    Properties:
      FunctionName: !Ref Fn
`);
    expectValid(yaml);
    expect(yaml.nodes?.map((node) => node.id)).toEqual(['Fn', 'Table', 'Topic', 'Api']);
    expect(edgePairs(yaml)).toEqual(['Api->Fn', 'Fn->Table', 'Fn->Topic']);
    expect(category(yaml, 'Table')).toBe('database');
    expect(category(yaml, 'Topic')).toBe('messaging');

    const json = parseCloudFormation(
      JSON.stringify({
        Resources: {
          Bucket: { Type: 'AWS::S3::Bucket' },
          Fn: {
            Type: 'AWS::Lambda::Function',
            Properties: { B: { Ref: 'Bucket' }, C: { 'Fn::GetAtt': ['Bucket', 'Arn'] } },
          },
        },
      }),
    );
    expect(edgePairs(json)).toEqual(['Fn->Bucket']);
    expect(() => parseCloudFormation('{"Resources": 1}')).toThrow(/Resources/);
  });

  it('reads Structurizr DSL elements, implicit and hierarchical relationships, ignoring views', () => {
    const sheet = parseStructurizr(`
workspace {
  model {
    user = person "Customer" "Buys things"
    shop = softwareSystem "Shop" {
      api = container "API" "Logic" "Go" {
        -> db "Reads" "SQL"
      }
      db = container "Orders DB" "" "PostgreSQL"
    }
    user -> shop.api "Uses" // comment
  }
  views {
    systemContext shop {
      include *
    }
  }
}`);
    expectValid(sheet);
    expect(sheet.nodes?.map((node) => node.id)).toEqual(['user', 'shop', 'api', 'db']);
    expect(edgePairs(sheet)).toEqual(['api->db', 'user->api']);
    expect(sheet.edges?.find((edge) => edge.source === 'api')?.label).toBe('Reads (SQL)');
    expect(category(sheet, 'user')).toBe('client');
    expect(category(sheet, 'db')).toBe('database');
  });

  it('reads PlantUML C4 macros and component arrows', () => {
    const c4 = parsePlantUml(`
@startuml
Person(cust, "Customer", "Shops")
System_Boundary(b, "Shop") {
Container(api, "API", "Go", "Logic")
ContainerDb(db, "Orders, archive", "PostgreSQL", "Data")
}
Rel(cust, api, "Uses", "HTTPS")
Rel_D(api, db, "Reads")
@enduml`);
    expectValid(c4);
    expect(c4.nodes?.map((node) => [node.id, node.title])).toEqual([
      ['cust', 'Customer'],
      ['api', 'API'],
      ['db', 'Orders, archive'],
    ]);
    expect(edgePairs(c4)).toEqual(['api->db', 'cust->api']);
    expect(category(c4, 'db')).toBe('database');

    const components = parsePlantUml(`
actor "Shopper" as S
database "Stock" as DB
[Web] --> [API] : HTTPS
[API] -[#red]-> DB
S -> [Web]
DB <.. [Reports]
`);
    expectValid(components);
    expect(edgePairs(components)).toEqual(['API->DB', 'Reports->DB', 'S->Web', 'Web->API']);
    expect(components.edges?.find((edge) => edge.source === 'Web')?.label).toBe('HTTPS');
  });
});

describe('import preview summary', () => {
  it('renames clashing sheets and counts what will be created, minus dropped edges', () => {
    const summary = summarizeImport(
      [
        {
          name: 'Plan',
          nodes: [{ id: 'a', title: 'A' }],
          edges: [
            { source: 'a', target: 'a2' },
            { source: 'a', target: 'a' },
          ],
          customNodeTypes: [
            { id: 't', label: 'T', color: '#000000', icon: '', baseCategory: 'custom' },
          ],
          healthRules: [{ id: 'r', name: 'R', kind: 'max-cost', value: 1 }],
        },
        { name: 'Plan', nodes: [] },
      ] as CreateBoardInput[],
      ['Plan'],
    );
    expect(summary.map((sheet) => sheet.finalName)).toEqual([
      'Plan (imported)',
      'Plan (imported 2)',
    ]);
    expect(summary[0]).toMatchObject({ nodes: 1, edges: 1, customTypes: 1, healthRules: 1 });
    expect(summary[0].report.droppedEdges).toHaveLength(1);
  });
});

describe('share links', () => {
  it('carry every sheet field and drop only very large images', async () => {
    vi.stubGlobal('window', { location: { origin: 'https://app.test' } });
    const sheet: CreateBoardInput = {
      name: 'Shared',
      tabColor: '#ff0000',
      folder: 'Team',
      nodes: [
        {
          id: 'a',
          title: 'A',
          shape: 'lane',
          customType: 't',
          imageUrl: `data:image/png;base64,${'x'.repeat(9000)}`,
        },
        {
          id: 'b',
          title: 'B',
          sysMeta: { qps: '', latencyMs: null, storage: '', replicas: 2, sla: '', costMonthly: 30 },
        },
      ],
      edges: [{ id: 'e', source: 'a', target: 'b', sourceAnchor: { side: 'bottom', offset: 0.5 } }],
      comments: [{ id: 'c', targetType: 'board', targetId: null, author: 'x', text: 'hi' }],
      customNodeTypes: [
        { id: 't', label: 'T', color: '#000000', icon: '', baseCategory: 'custom' },
      ],
      healthRules: [{ id: 'r', name: 'R', kind: 'max-cost', value: 10 }],
    } as CreateBoardInput;
    const url = await buildCompressedShareUrl(sheet);
    expect(url.startsWith('https://app.test/#state=')).toBe(true);
    const parsed = await parseSharedStateFromHash(url.slice('https://app.test/'.length));
    expect(parsed).toMatchObject({
      tabColor: '#ff0000',
      folder: 'Team',
      customNodeTypes: sheet.customNodeTypes,
      healthRules: sheet.healthRules,
      comments: sheet.comments,
      edges: sheet.edges,
    });
    expect(parsed?.nodes?.[0]).toMatchObject({ shape: 'lane', customType: 't', imageUrl: null });
    expect(parsed?.nodes?.[1].sysMeta?.costMonthly).toBe(30);
    vi.unstubAllGlobals();
  });
});
