import {
  Activity,
  ArrowDownWideNarrow,
  Blocks,
  BookOpen,
  Brush,
  Command,
  Download,
  FileCode2,
  Filter,
  Flame,
  Grid3X3,
  Hand,
  History,
  Layers,
  Link2,
  Map as MapIcon,
  Maximize,
  MousePointer2,
  PenTool,
  Play,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  Timer,
} from 'lucide-react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { modKeyLabel } from '@/lib/utils';
import { useUiStore } from '@/store/uiStore';

interface ToolGuideItem {
  icon: React.ComponentType<{ className?: string }>;
  name: string;
  shortcut?: string;
  purpose: string;
}

const LEFT_TOOLBAR_GUIDE: ToolGuideItem[] = [
  {
    icon: Blocks,
    name: 'Component Library & Templates',
    purpose: 'Open/close the stencil drawer to drag & drop System Design symbols, shapes, or launch full templates (Org, Agile, Funnel, ER Schema, System Design).',
  },
  {
    icon: MousePointer2,
    name: 'Select & Move',
    shortcut: 'V',
    purpose: 'Click to select nodes/edges, drag to reposition, or hold Shift + drag to box-select multiple items.',
  },
  {
    icon: Hand,
    name: 'Hand / Pan Canvas',
    shortcut: 'H / Space',
    purpose: 'Move around the infinite canvas freely. Tip: Hold Spacebar anytime to pan temporarily!',
  },
  {
    icon: Link2,
    name: 'Connect Tool',
    shortcut: 'C',
    purpose: 'Click a source node, then click a target node to draw a directional connection arrow between them.',
  },
  {
    icon: Flame,
    name: 'Glowing Laser Pointer',
    shortcut: 'K',
    purpose: 'Present live with a smooth 60fps glowing laser trail (4 colors) that fades automatically.',
  },
  {
    icon: Brush,
    name: 'Freehand Pen, Highlighter & Eraser',
    shortcut: 'D',
    purpose: 'Sketch freehand annotations, circle areas, or highlight flows directly on the sheet (saved automatically).',
  },
  {
    icon: Activity,
    name: 'Live Traffic Simulation',
    purpose: 'Animate flowing packets across all connections to visually demonstrate request/data flow during walkthroughs.',
  },
  {
    icon: ShieldAlert,
    name: 'Architecture Health & SPOF Linter',
    purpose: 'Automatically detects Single Points of Failure, direct Client→DB links, cycles, critical-path p99 latency, and generates Mermaid Sequence Diagrams.',
  },
  {
    icon: Plus,
    name: 'Add Detailed Role / I/O Card',
    shortcut: 'N',
    purpose: 'Create a rich card with custom logo/image upload, Inputs, Outputs, KPIs, and auto-linked connections.',
  },
  {
    icon: FileCode2,
    name: 'Mermaid to Diagram',
    purpose: 'Paste Mermaid flowchart syntax to instantly generate an editable diagram sheet.',
  },
  {
    icon: ArrowDownWideNarrow,
    name: 'Auto-Layout (Top-Down / Left-Right)',
    shortcut: 'L / ⇧L',
    purpose: 'Automatically arrange messy diagrams into clean hierarchical trees.',
  },
  {
    icon: PenTool,
    name: 'Excalidraw Sketch Mode',
    purpose: 'Toggle between crisp engineering styling and hand-drawn Excalidraw whiteboard style.',
  },
  {
    icon: Grid3X3,
    name: 'Snap to Grid',
    purpose: 'Toggle 16px grid snapping vs. freeform pixel placement.',
  },
  {
    icon: SlidersHorizontal,
    name: 'Canvas & Display Options',
    purpose: 'Switch connector routing (Curved / Elbow / Straight), canvas background (Dots / Grid / Blank), and card detail visibility.',
  },
  {
    icon: Filter,
    name: 'Filters & Legend',
    purpose: 'Temporarily hide/show specific categories or connection protocol types to focus on one layer.',
  },
  {
    icon: MapIcon,
    name: 'MiniMap Toggle',
    purpose: 'Show or hide the bird’s-eye overview map in the bottom-right corner.',
  },
  {
    icon: Maximize,
    name: 'Fit to View',
    shortcut: 'F',
    purpose: 'Center and zoom the camera so every element on the sheet fits neatly on screen.',
  },
];

const TOP_BAR_GUIDE: ToolGuideItem[] = [
  {
    icon: Timer,
    name: 'Workshop / Interview Timer',
    purpose: 'Countdown timer with presets (5m–45m), +/-1m buttons, and custom minutes for System Design interviews & workshops.',
  },
  {
    icon: Command,
    name: 'Command Palette',
    shortcut: `${modKeyLabel}+K`,
    purpose: 'Quickly add any component, run any action, or search & jump to nodes across ALL sheets in your workbook.',
  },
  {
    icon: Table2,
    name: 'Analyze I/O',
    purpose: 'Inspect a structured Input/Output matrix and end-to-end flow chains across all roles or services.',
  },
  {
    icon: Play,
    name: 'Preview & Stories',
    shortcut: 'P',
    purpose: 'Walk an audience step-by-step through operating cycles or custom presentation stories in fullscreen (2D or 3D).',
  },
  {
    icon: Download,
    name: 'Export & Import Center',
    purpose: 'Export PNG (up to 4×), Copy PNG, SVG, .excalidraw, .drawio, Mermaid, HTML/PDF, CSV, WebM video, or shareable links.',
  },
  {
    icon: History,
    name: 'Multi-Sheet Tabs & Version History',
    purpose: 'Bottom bar lets you create unlimited browser-saved sheets, drag-reorder tabs, color-code tabs, and save/restore named checkpoints.',
  },
];

const SHAPES_GUIDE: Array<{ name: string; when: string }> = [
  { name: 'Rich I/O Card', when: 'Org roles, business units, or services needing Inputs, Outputs, KPIs, and Value Brought.' },
  { name: 'Rectangle / Hexagon / Pill', when: 'Microservices, API Gateways, Load Balancers, Clients, and start/end terminals.' },
  { name: 'Database Cylinder', when: 'PostgreSQL, MongoDB, Redis, S3/R2, Elasticsearch, or Vector Databases.' },
  { name: 'Decision Diamond', when: 'Conditional branches, QA gates, SEV triage, or routing rules.' },
  { name: 'Sticky Note', when: 'Miro-style notes, assumptions, capacity math, or workshop brainstorming.' },
  { name: 'Group Frame (Cloud VPC / Cluster)', when: 'Visual containers (AWS VPC, K8s Cluster, Data Tier) — dragging a Frame moves all child nodes inside it!' },
  { name: 'DB Table (ER Entity)', when: 'Relational database schema design with inline + Add Column, PK, and FK badges.' },
  { name: 'Code / SQL / JSON Block', when: 'Embed API payloads, event schemas, or SQL queries right on the canvas.' },
  { name: 'Image Node', when: 'Paste screenshots from clipboard (Ctrl+V) or drag-and-drop image files onto the canvas.' },
];

export function GuideDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.guideOpen);
  const setOpen = useUiStore((state) => state.setGuideOpen);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[86vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-lg">
            <BookOpen className="size-5 text-primary" />
            Platform Guide &amp; Instructions
          </DialogTitle>
          <DialogDescription>
            Everything you need to know about each tool, component, shape, and workflow — all
            auto-saved in your browser with unlimited sheets.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="start" className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b px-6 py-2">
            <TabsList className="w-full">
              <TabsTrigger value="start" className="flex-1">
                Quick Start
              </TabsTrigger>
              <TabsTrigger value="tools" className="flex-1">
                Sidebar &amp; Top Tools
              </TabsTrigger>
              <TabsTrigger value="shapes" className="flex-1">
                Shapes &amp; System Design
              </TabsTrigger>
              <TabsTrigger value="interop" className="flex-1">
                Import / Export / Share
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 pb-10">
            <TabsContent value="start" className="mt-0 space-y-4 text-sm">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border bg-muted/25 p-3.5">
                  <h3 className="font-semibold">1. Add Components &amp; Templates</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Click or drag any stencil from the <strong>Library &amp; Stencils</strong> panel
                    on the left, double-click empty canvas space, or press <Kbd>N</Kbd> to add a
                    detailed role card with a custom uploaded logo. Switch to the{' '}
                    <strong>Templates</strong> tab for ready-made Org, Agile, Funnel, ER Schema, and
                    System Design boards.
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-3.5">
                  <h3 className="font-semibold">2. Connect &amp; Describe Flows</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Drag from any blue dot handle on a node to another node (or drop on empty space
                    to auto-create &amp; link a new node). Or press <Kbd>C</Kbd> to click source
                    then target. Select any arrow to set its protocol (HTTP, gRPC, Kafka, Revenue,
                    Bug, etc.) and direction.
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-3.5">
                  <h3 className="font-semibold">3. Style, Resize &amp; Upload Logos</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Select any node to see the floating quick-style toolbar (colors, shape switcher,
                    emoji votes, group, lock). Drag corner handles to resize. Click a node&apos;s
                    avatar in the right <strong>Details</strong> panel to upload any custom PNG/SVG
                    logo — it&apos;s saved in <strong>My Uploaded Logos</strong> for reuse!
                  </p>
                </div>
                <div className="rounded-xl border bg-muted/25 p-3.5">
                  <h3 className="font-semibold">4. Unlimited Sheets &amp; Auto-Save</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Every edit is automatically saved inside your browser (IndexedDB). Use the
                    bottom <strong>Sheet Tab Bar</strong> to add unlimited sheets, drag tabs to
                    reorder, assign tab colors, or open <strong>History</strong> to save &amp;
                    restore checkpoints.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 text-xs">
                <strong className="text-primary">Pro Tips:</strong> Paste screenshots anywhere with{' '}
                <Kbd>{modKeyLabel}+V</Kbd>, hold <Kbd>Space</Kbd> to pan, use Arrow keys to nudge
                nodes, press <Kbd>{modKeyLabel}+K</Kbd> to search across all sheets, and press{' '}
                <Kbd>Alt+Z</Kbd> for distraction-free Zen Mode.
              </div>
            </TabsContent>

            <TabsContent value="tools" className="mt-0 space-y-5">
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Left Sidebar Tools
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {LEFT_TOOLBAR_GUIDE.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.name} className="flex gap-2.5 rounded-lg border bg-card p-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold">{item.name}</span>
                            {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {item.purpose}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Top Bar &amp; Bottom Sheet Controls
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {TOP_BAR_GUIDE.map((item) => {
                    const Icon = item.icon;
                    return (
                      <div key={item.name} className="flex gap-2.5 rounded-lg border bg-card p-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-foreground">
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold">{item.name}</span>
                            {item.shortcut && <Kbd>{item.shortcut}</Kbd>}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                            {item.purpose}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="shapes" className="mt-0 space-y-4">
              <div className="grid gap-2 sm:grid-cols-2">
                {SHAPES_GUIDE.map((item) => (
                  <div key={item.name} className="rounded-lg border bg-card p-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Layers className="size-3.5 text-primary" />
                      {item.name}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                      {item.when}
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border bg-muted/25 p-3 text-xs leading-relaxed text-muted-foreground">
                <strong className="text-foreground">System Capacity Badges &amp; Linter:</strong> In
                the right Details panel, set <em>Throughput/QPS</em>, <em>p99 Latency (ms)</em>,{' '}
                <em>Replicas</em>, and <em>Storage</em> on any node. Then click the{' '}
                <strong>Architecture Health &amp; SPOF Linter</strong> icon in the left bar to check
                for Single Points of Failure and compute your critical-path latency!
              </div>
            </TabsContent>

            <TabsContent value="interop" className="mt-0 space-y-3 text-xs leading-relaxed">
              <div className="rounded-lg border bg-card p-3.5">
                <h3 className="font-semibold text-foreground">Image, Report &amp; Video Exports</h3>
                <p className="mt-1 text-muted-foreground">
                  Open <strong>Export → Export Center</strong> for 2× / 3× / 4× PNG (with optional
                  transparent background), <strong>Copy PNG</strong> straight to clipboard for
                  Slack/Notion, Vector SVG, Interactive HTML Report, Single or All-Sheets PDF, and{' '}
                  <strong>Record Walkthrough (.webm)</strong>.
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3.5">
                <h3 className="font-semibold text-foreground">Excalidraw, Draw.io, Mermaid &amp; Infra</h3>
                <p className="mt-1 text-muted-foreground">
                  Export or import <code>.excalidraw</code>, <code>.drawio</code>,{' '}
                  <code>.mmd</code> (Mermaid), <code>.flowforge.json</code>, and multi-sheet{' '}
                  <code>.flowforge-workbook.json</code> files. You can also paste{' '}
                  <code>docker-compose.yml</code> or OpenAPI JSON to generate system diagrams.
                </p>
              </div>
              <div className="rounded-lg border bg-card p-3.5">
                <h3 className="font-semibold text-foreground">Shareable Links</h3>
                <p className="mt-1 text-muted-foreground">
                  Click <strong>Export → Copy shareable link</strong> to pack your sheet directly
                  into the URL (<code>#state=...</code>). Anyone who opens the link gets the full
                  diagram without needing an account or server.
                </p>
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
