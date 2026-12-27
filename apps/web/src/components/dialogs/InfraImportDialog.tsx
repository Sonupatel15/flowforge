import type { CreateBoardInput } from '@flowforge/shared';
import { Boxes, FileText, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { openImportPreview } from '@/lib/actions';
import { readFileAsText } from '@/lib/download';
import {
  parseCloudFormation,
  parseKubernetes,
  parsePlantUml,
  parseStructurizr,
  parseTerraform,
} from '@/lib/iacImport';
import { parseDockerCompose, parseOpenApiJson } from '@/lib/infraImport';
import { type InfraImportFormat, useUiStore } from '@/store/uiStore';

const SAMPLE_COMPOSE = `services:
  nginx:
    image: nginx:alpine
    depends_on:
      - api
  api:
    image: node:20
    depends_on:
      - postgres
      - redis
      - kafka
  worker:
    image: node:20
    depends_on:
      - kafka
      - postgres
  postgres:
    image: postgres:16
  redis:
    image: redis:7
  kafka:
    image: confluentinc/cp-kafka:7.6`;

const SAMPLE_OPENAPI = `{
  "openapi": "3.0.0",
  "info": { "title": "Commerce API" },
  "paths": {
    "/users": { "get": { "tags": ["Users"] }, "post": { "tags": ["Users"] } },
    "/orders": { "get": { "tags": ["Orders"] }, "post": { "tags": ["Orders"] } },
    "/payments/charge": { "post": { "tags": ["Payments"] } }
  }
}`;

const SAMPLE_TERRAFORM = `resource "aws_lb" "public" {
  name    = "web-alb"
  subnets = var.public_subnets
}

resource "aws_ecs_service" "api" {
  name          = "api"
  load_balancer {
    target_group_arn = aws_lb.public.arn
  }
  depends_on = [aws_db_instance.orders, aws_elasticache_cluster.sessions]
}

resource "aws_db_instance" "orders" {
  engine         = "postgres"
  instance_class = "db.t3.medium"
}

resource "aws_elasticache_cluster" "sessions" {
  engine = "redis"
}

resource "aws_sqs_queue" "events" {
  name = "order-events"
}

resource "aws_lambda_function" "worker" {
  function_name = "order-worker"
  environment {
    variables = { QUEUE_URL = aws_sqs_queue.events.url }
  }
}`;

const SAMPLE_KUBERNETES = `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
spec:
  rules:
    - http:
        paths:
          - path: /
            backend:
              service:
                name: api
---
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector:
    app: api
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 3
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4
          env:
            - name: DATABASE_HOST
              value: postgres
          envFrom:
            - secretRef:
                name: api-secrets
---
apiVersion: v1
kind: Service
metadata:
  name: postgres
spec:
  selector:
    app: postgres
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: postgres
spec:
  replicas: 2
  template:
    metadata:
      labels:
        app: postgres
    spec:
      containers:
        - name: postgres
          image: postgres:16
---
apiVersion: v1
kind: Secret
metadata:
  name: api-secrets`;

const SAMPLE_CLOUDFORMATION = `Description: Orders service
Resources:
  OrdersApi:
    Type: AWS::ApiGateway::RestApi
    Properties:
      Name: orders
  OrdersFunction:
    Type: AWS::Lambda::Function
    Properties:
      Environment:
        Variables:
          TABLE: !Ref OrdersTable
          TOPIC: !Ref OrderEvents
  OrdersTable:
    Type: AWS::DynamoDB::Table
  OrderEvents:
    Type: AWS::SNS::Topic
  ApiIntegration:
    Type: AWS::ApiGateway::Method
    Properties:
      RestApiId: !Ref OrdersApi
      Uri: !Sub "arn:aws:apigateway:lambda:path/functions/\${OrdersFunction.Arn}/invocations"`;

const SAMPLE_STRUCTURIZR = `workspace {
  model {
    customer = person "Customer" "Places orders"
    shop = softwareSystem "Online Shop" {
      web = container "Web App" "Storefront" "React"
      api = container "API" "Order and catalog logic" "Node.js"
      db = container "Database" "Orders and products" "PostgreSQL"
      queue = container "Event Queue" "Order events" "Kafka"
    }
    customer -> web "Browses and buys"
    web -> api "Calls" "HTTPS/JSON"
    api -> db "Reads and writes" "SQL"
    api -> queue "Publishes order events"
  }
  views {
    systemContext shop {
      include *
    }
  }
}`;

const SAMPLE_PLANTUML = `@startuml
!include <C4/C4_Container>
Person(customer, "Customer", "Places orders")
Container(web, "Web App", "React", "Storefront")
Container(api, "API", "Go", "Order logic")
ContainerDb(db, "Orders DB", "PostgreSQL", "Orders")
ContainerQueue(bus, "Event Bus", "Kafka", "Order events")
Rel(customer, web, "Uses", "HTTPS")
Rel(web, api, "Calls", "JSON")
Rel(api, db, "Reads/writes")
Rel(api, bus, "Publishes")
@enduml`;

interface FormatMeta {
  label: string;
  hint: string;
  accept: string;
  sample: string;
  parse: (text: string) => CreateBoardInput;
}

const FORMATS: Record<InfraImportFormat, FormatMeta> = {
  compose: {
    label: 'Docker Compose (docker-compose.yml)',
    hint: 'Services become components; depends_on becomes connections.',
    accept: '.yml,.yaml',
    sample: SAMPLE_COMPOSE,
    parse: (text) => parseDockerCompose(text),
  },
  kubernetes: {
    label: 'Kubernetes manifests (YAML)',
    hint: 'Ingress → Service → workloads (by label selector), plus ConfigMaps, Secrets, volumes and services named in env values.',
    accept: '.yml,.yaml',
    sample: SAMPLE_KUBERNETES,
    parse: (text) => parseKubernetes(text),
  },
  terraform: {
    label: 'Terraform (.tf)',
    hint: 'resource and module blocks become components; references and depends_on become connections. Policies and attachments are skipped.',
    accept: '.tf,.hcl',
    sample: SAMPLE_TERRAFORM,
    parse: (text) => parseTerraform(text),
  },
  cloudformation: {
    label: 'AWS CloudFormation (JSON or YAML)',
    hint: 'Resources become components; Ref, GetAtt, ${Sub} and DependsOn become connections.',
    accept: '.json,.yml,.yaml,.template',
    sample: SAMPLE_CLOUDFORMATION,
    parse: (text) => parseCloudFormation(text),
  },
  openapi: {
    label: 'OpenAPI / Swagger (JSON)',
    hint: 'Endpoints are grouped by tag behind an API gateway.',
    accept: '.json',
    sample: SAMPLE_OPENAPI,
    parse: (text) => parseOpenApiJson(text),
  },
  structurizr: {
    label: 'Structurizr DSL (C4 model)',
    hint: 'person, softwareSystem, container and component elements; -> relationships. Views and styles are ignored.',
    accept: '.dsl,.txt',
    sample: SAMPLE_STRUCTURIZR,
    parse: (text) => parseStructurizr(text),
  },
  plantuml: {
    label: 'PlantUML / C4-PlantUML',
    hint: 'C4 macros (Person, Container, ContainerDb, Rel…) or component diagrams ([A] --> [B] : label).',
    accept: '.puml,.plantuml,.iuml,.txt',
    sample: SAMPLE_PLANTUML,
    parse: (text) => parsePlantUml(text),
  },
};

const FORMAT_ORDER: InfraImportFormat[] = [
  'compose',
  'kubernetes',
  'terraform',
  'cloudformation',
  'openapi',
  'structurizr',
  'plantuml',
];

export function InfraImportDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.infraImportOpen);
  const setOpen = useUiStore((state) => state.setInfraImportOpen);
  const format = useUiStore((state) => state.infraImportFormat);
  const [texts, setTexts] = useState<Partial<Record<InfraImportFormat, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const meta = FORMATS[format];
  const activeText = texts[format] ?? meta.sample;

  useEffect(() => setError(null), [format, open]);

  function setFormat(next: InfraImportFormat): void {
    useUiStore.setState({ infraImportFormat: next });
  }

  function setActiveText(value: string): void {
    setTexts((current) => ({ ...current, [format]: value }));
    setError(null);
  }

  function handlePreview(): void {
    if (!activeText.trim()) return;
    try {
      const sheet = meta.parse(activeText);
      setOpen(false);
      openImportPreview([sheet], meta.label);
    } catch (parseError) {
      const message = parseError instanceof Error ? parseError.message : 'Invalid input';
      setError(message);
      toast.error('Import failed', { description: message });
    }
  }

  async function handleFile(file: File | undefined): Promise<void> {
    if (!file) return;
    try {
      setActiveText(await readFileAsText(file));
    } catch {
      toast.error('Could not read that file');
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Boxes className="size-5 text-primary" />
            Import from infrastructure or architecture code
          </DialogTitle>
          <DialogDescription>
            Paste or open a file, then review the generated sheet before it is created.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect
            aria-label="Source format"
            value={format}
            onChange={(event) => setFormat(event.target.value as InfraImportFormat)}
            className="h-8 min-w-64 flex-1 text-xs"
          >
            {FORMAT_ORDER.map((id) => (
              <option key={id} value={id}>
                {FORMATS[id].label}
              </option>
            ))}
          </NativeSelect>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="size-3.5" /> Open file…
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1.5 text-xs"
            onClick={() => setActiveText(meta.sample)}
          >
            <FileText className="size-3.5" /> Load example
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept={meta.accept}
            className="hidden"
            onChange={(event) => {
              void handleFile(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
        </div>
        <p className="text-xs text-muted-foreground">{meta.hint}</p>
        <Textarea
          value={activeText}
          onChange={(event) => setActiveText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              handlePreview();
            }
          }}
          aria-label={`${meta.label} contents`}
          aria-invalid={error !== null}
          spellCheck={false}
          rows={14}
          className="font-mono text-xs"
        />
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={handlePreview} disabled={!activeText.trim()}>
            Preview import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
