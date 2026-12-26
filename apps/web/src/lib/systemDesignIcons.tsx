import type { SVGProps } from 'react';

export interface SystemDesignIconDef {
  id: string;
  label: string;
  color: string;
  render: (props: SVGProps<SVGSVGElement>) => React.JSX.Element;
}

const baseProps: SVGProps<SVGSVGElement> = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

export const SYSTEM_DESIGN_ICONS: Record<string, SystemDesignIconDef> = {
  'sd:cloudflare': {
    id: 'sd:cloudflare',
    label: 'Cloudflare / Edge CDN',
    color: '#f97316',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M6.5 19h11a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 9.5 4.2 4.2 0 0 0 6.5 19Z" />
        <path d="M13 11l-2 4h3l-1 3" />
      </svg>
    ),
  },
  'sd:load-balancer': {
    id: 'sd:load-balancer',
    label: 'Load Balancer',
    color: '#06b6d4',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="5" cy="12" r="2.5" />
        <circle cx="19" cy="6" r="2" />
        <circle cx="19" cy="12" r="2" />
        <circle cx="19" cy="18" r="2" />
        <path d="M7.5 12h4.5m0 0L17 6m-5 6h5m-5 0 5 6" />
      </svg>
    ),
  },
  'sd:api-gateway': {
    id: 'sd:api-gateway',
    label: 'API Gateway',
    color: '#0284c7',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="8" y="3" width="8" height="18" rx="2" />
        <path d="M2 8h6M2 16h6M16 8h6M16 12h6M16 16h6" />
        <circle cx="12" cy="9" r="1" fill="currentColor" />
        <circle cx="12" cy="15" r="1" fill="currentColor" />
      </svg>
    ),
  },
  'sd:dns': {
    id: 'sd:dns',
    label: 'DNS / Route53',
    color: '#0ea5e9',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
    ),
  },
  'sd:waf': {
    id: 'sd:waf',
    label: 'WAF / Firewall',
    color: '#ef4444',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M12 3 4 6.5v5.5c0 4.5 3.3 8.1 8 9.5 4.7-1.4 8-5 8-9.5V6.5L12 3Z" />
        <path d="M8 10h8M8 14h8M12 10v4" />
      </svg>
    ),
  },
  'sd:kubernetes': {
    id: 'sd:kubernetes',
    label: 'Kubernetes (K8s)',
    color: '#326ce5',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="12 2 20.5 6.8 20.5 17.2 12 22 3.5 17.2 3.5 6.8" />
        <circle cx="12" cy="12" r="3" />
        <path d="M12 2v7M12 15v7M3.5 6.8l6 3.5M14.5 13.7l6 3.5M20.5 6.8l-6 3.5M9.5 13.7l-6 3.5" />
      </svg>
    ),
  },
  'sd:docker': {
    id: 'sd:docker',
    label: 'Container / Docker',
    color: '#0db7ed',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="4" y="9" width="4" height="3.5" rx="0.5" />
        <rect x="9" y="9" width="4" height="3.5" rx="0.5" />
        <rect x="14" y="9" width="4" height="3.5" rx="0.5" />
        <rect x="9" y="5" width="4" height="3.5" rx="0.5" />
        <path d="M2 13.5h18c-.5 3.5-3.5 6-8.5 6-5.5 0-9-2.5-9.5-6Z" />
      </svg>
    ),
  },
  'sd:lambda': {
    id: 'sd:lambda',
    label: 'Serverless / Lambda',
    color: '#f59e0b',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M5 4h4l6 16h4" />
        <path d="M11.5 11.5 6 20" />
      </svg>
    ),
  },
  'sd:microservice': {
    id: 'sd:microservice',
    label: 'Microservice',
    color: '#6366f1',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7" />
        <path d="M12 12 21 7M12 12v10M12 12 3 7" />
      </svg>
    ),
  },
  'sd:postgres': {
    id: 'sd:postgres',
    label: 'PostgreSQL / SQL DB',
    color: '#336791',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
        <path d="M4.5 5.5v13c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-13" />
        <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" />
      </svg>
    ),
  },
  'sd:mongodb': {
    id: 'sd:mongodb',
    label: 'MongoDB / NoSQL',
    color: '#10b981',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M12 2.5C8 6.5 6.5 10.5 7 14.5c.4 3 2.5 5 5 6.5 2.5-1.5 4.6-3.5 5-6.5.5-4-1-8-5-12Z" />
        <path d="M12 7v14.5" />
      </svg>
    ),
  },
  'sd:redis': {
    id: 'sd:redis',
    label: 'Redis / In-Memory Cache',
    color: '#dc2626',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="12 3 21 7.5 12 12 3 7.5" />
        <path d="M3 12l9 4.5 9-4.5" />
        <path d="M3 16.5 12 21l9-4.5" />
      </svg>
    ),
  },
  'sd:s3': {
    id: 'sd:s3',
    label: 'Object Storage (S3 / R2)',
    color: '#16a34a',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M5 7h14l-1.5 13h-11L5 7Z" />
        <path d="M4 7c0-1.5 3.6-3 8-3s8 1.5 8 3" />
        <path d="M9 12h6M9 16h6" />
      </svg>
    ),
  },
  'sd:kafka': {
    id: 'sd:kafka',
    label: 'Kafka / Event Stream',
    color: '#f59e0b',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="8" cy="12" r="3" />
        <circle cx="8" cy="4.5" r="2" />
        <circle cx="8" cy="19.5" r="2" />
        <circle cx="17.5" cy="7.5" r="2" />
        <circle cx="17.5" cy="16.5" r="2" />
        <path d="M8 6.5V9M8 15v2.5M10.7 10.7l5-2.3M10.7 13.3l5 2.3" />
      </svg>
    ),
  },
  'sd:queue': {
    id: 'sd:queue',
    label: 'Message Queue (SQS / RabbitMQ)',
    color: '#ea580c',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="2.5" y="6" width="19" height="12" rx="2" />
        <path d="M7.5 6v12M12.5 6v12M17.5 9l2.5 3-2.5 3" />
      </svg>
    ),
  },
  'sd:search': {
    id: 'sd:search',
    label: 'Search Engine (Elasticsearch)',
    color: '#0d9488',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="M15.5 15.5 21 21" />
        <path d="M7.5 10.5h6M10.5 7.5v6" />
      </svg>
    ),
  },
  'sd:vector-db': {
    id: 'sd:vector-db',
    label: 'Vector Database',
    color: '#9333ea',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="6" cy="18" r="2" />
        <circle cx="18" cy="6" r="2" />
        <circle cx="18" cy="18" r="2" />
        <circle cx="6" cy="6" r="2" />
        <path d="M8 6h8M6 8v8M18 8v8M8 18h8M7.5 16.5l9-9" />
      </svg>
    ),
  },
  'sd:ai-llm': {
    id: 'sd:ai-llm',
    label: 'AI / LLM Service',
    color: '#a855f7',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M12 2.5 14.5 9l6.5 2.5-6.5 2.5L12 20.5 9.5 14 3 11.5 9.5 9 12 2.5Z" />
        <circle cx="19" cy="5" r="1.2" fill="currentColor" />
      </svg>
    ),
  },
  'sd:graphql': {
    id: 'sd:graphql',
    label: 'GraphQL API',
    color: '#e11d48',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5" />
        <polygon points="12 3 20 16.5 4 16.5" />
        <circle cx="12" cy="3" r="1.4" fill="currentColor" />
        <circle cx="20" cy="16.5" r="1.4" fill="currentColor" />
        <circle cx="4" cy="16.5" r="1.4" fill="currentColor" />
      </svg>
    ),
  },
  'sd:auth': {
    id: 'sd:auth',
    label: 'Auth / OAuth / IAM',
    color: '#e11d48',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="4" y="10" width="16" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        <circle cx="12" cy="15.5" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  'sd:monitoring': {
    id: 'sd:monitoring',
    label: 'Monitoring (Prometheus / Grafana)',
    color: '#ec4899',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M6 14l3-4 3 3 3-5 3 4" />
      </svg>
    ),
  },
  'sd:cicd': {
    id: 'sd:cicd',
    label: 'CI/CD Pipeline',
    color: '#3b82f6',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <circle cx="5" cy="12" r="2.5" />
        <circle cx="12" cy="12" r="2.5" />
        <circle cx="19" cy="12" r="2.5" />
        <path d="M7.5 12h2M14.5 12h2" />
        <path d="M12 4v5.5M12 14.5V20" />
      </svg>
    ),
  },
  'sd:websocket': {
    id: 'sd:websocket',
    label: 'WebSocket / Realtime',
    color: '#14b8a6',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M17 7H5l4-4M7 17h12l-4 4" />
        <path d="M12 10v4" />
      </svg>
    ),
  },
  'sd:browser': {
    id: 'sd:browser',
    label: 'Web Client / Browser',
    color: '#0ea5e9',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18" />
        <circle cx="6.5" cy="6.5" r="0.8" fill="currentColor" />
        <circle cx="9.5" cy="6.5" r="0.8" fill="currentColor" />
      </svg>
    ),
  },
  'sd:mobile': {
    id: 'sd:mobile',
    label: 'Mobile App (iOS / Android)',
    color: '#0284c7',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="6.5" y="2.5" width="11" height="19" rx="2" />
        <path d="M10.5 18h3" />
      </svg>
    ),
  },
  'sd:cloud-vpc': {
    id: 'sd:cloud-vpc',
    label: 'Cloud VPC / Region',
    color: '#2563eb',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M6.5 18h11a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.6 8.5 4.2 4.2 0 0 0 6.5 18Z" />
      </svg>
    ),
  },
  'sd:aws': {
    id: 'sd:aws',
    label: 'AWS Cloud',
    color: '#ff9900',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M4 15.5c4.5 3.5 11.5 3.5 16 0" />
        <path d="M17.5 14.5 20.5 15.5 19 18.5" />
        <path d="M6 11.5 9 5.5l3 6M7 9.5h4M13.5 5.5l1.5 6 1.5-4 1.5 4 1.5-6" />
      </svg>
    ),
  },
  'sd:gcp': {
    id: 'sd:gcp',
    label: 'Google Cloud (GCP)',
    color: '#4285f4',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.5 8.5 4 4 0 0 0 7 18Z" />
        <circle cx="12" cy="13" r="2" />
      </svg>
    ),
  },
  'sd:azure': {
    id: 'sd:azure',
    label: 'Microsoft Azure',
    color: '#0078d4',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <path d="M13 4 4 19h5l4-7.5L16.5 19H20L13 4Z" />
        <path d="M9.5 16h8" />
      </svg>
    ),
  },
  'sd:terraform': {
    id: 'sd:terraform',
    label: 'Terraform / IaC',
    color: '#7b42bc',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="3 5 9 8.5 9 15 3 11.5" />
        <polygon points="10.5 9 16.5 12.5 16.5 19 10.5 15.5" />
        <polygon points="10.5 2.5 16.5 6 16.5 11.5 10.5 8" />
        <polygon points="18 6 21 7.8 21 14 18 12.2" />
      </svg>
    ),
  },
  'sd:vault': {
    id: 'sd:vault',
    label: 'Secrets Manager / Vault',
    color: '#0f172a',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="3 4 21 4 12 20" />
        <circle cx="12" cy="9.5" r="1.5" fill="currentColor" />
      </svg>
    ),
  },
  'sd:istio': {
    id: 'sd:istio',
    label: 'Service Mesh (Istio/Envoy)',
    color: '#466bb0',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polygon points="6 18 12 4 12 18" />
        <polygon points="13 18 13 9 18 18" />
        <path d="M4 20h16" />
      </svg>
    ),
  },
  'sd:stripe': {
    id: 'sd:stripe',
    label: 'Payment / Ledger',
    color: '#635bff',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
        <path d="M2.5 10h19M7 15h4" />
      </svg>
    ),
  },
  'sd:video': {
    id: 'sd:video',
    label: 'Video / Media Transcoder',
    color: '#e11d48',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <polygon points="10 9 16 12 10 15" fill="currentColor" />
      </svg>
    ),
  },
  'sd:table-er': {
    id: 'sd:table-er',
    label: 'ER Database Table',
    color: '#0d9488',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 9h18M9 9v11" />
      </svg>
    ),
  },
  'sd:code-block': {
    id: 'sd:code-block',
    label: 'Code / JSON / SQL Block',
    color: '#475569',
    render: (p) => (
      <svg {...baseProps} {...p}>
        <polyline points="8 7 3 12 8 17" />
        <polyline points="16 7 21 12 16 17" />
        <line x1="14" y1="5" x2="10" y2="19" />
      </svg>
    ),
  },
};

export const SYSTEM_DESIGN_ICON_IDS: string[] = Object.keys(SYSTEM_DESIGN_ICONS);

export function isSystemDesignIcon(name: string): boolean {
  return name.startsWith('sd:') && name in SYSTEM_DESIGN_ICONS;
}
