import { z } from 'zod';

export const NODE_CATEGORIES = [
  'revenue',
  'customer',
  'product',
  'delivery',
  'engineering',
  'client',
  'network',
  'compute',
  'database',
  'messaging',
  'observability',
  'cloud',
  'security',
  'ai',
  'custom',
] as const;

export const EDGE_TYPES = [
  'planned-work',
  'escalation',
  'feedback',
  'bug',
  'revenue',
  'http',
  'grpc',
  'async-event',
  'data-flow',
  'cache',
  'replication',
  'auth',
  'custom',
] as const;

export const EDGE_DIRECTIONS = ['one-way', 'two-way'] as const;

export const EDGE_STYLES = ['solid', 'dashed', 'dotted', 'animated'] as const;

/**
 * Line shape of a connection: `l-shape` bends once, `z-shape` bends twice around a movable middle
 * segment, `smart` finds a right-angled route around other cards.
 */
export const EDGE_ROUTINGS = [
  'bezier',
  'smoothstep',
  'straight',
  'l-shape',
  'z-shape',
  'smart',
] as const;

export const NODE_SHAPES = [
  'card',
  'rectangle',
  'diamond',
  'cylinder',
  'pill',
  'hexagon',
  'circle',
  'sticky',
  'text',
  'frame',
  'image',
  'code',
  'table',
  'lane',
] as const;

export const FILL_STYLES = ['solid', 'tinted', 'outline'] as const;
export const STROKE_STYLES = ['solid', 'dashed', 'dotted'] as const;
export const FONT_FAMILIES = ['sans', 'hand', 'script', 'serif', 'mono'] as const;
export const FONT_SIZES = ['sm', 'md', 'lg', 'xl'] as const;
export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export const ANCHOR_SIDES = ['top', 'right', 'bottom', 'left'] as const;
export const HEALTH_RULE_KINDS = [
  'min-replicas',
  'max-latency',
  'max-cost',
  'required-field',
  'required-tag-prefix',
  'forbidden-connection',
] as const;
export const HEALTH_RULE_SEVERITIES = ['error', 'warning', 'info'] as const;
/** Node fields a `required-field` health rule can demand. */
export const HEALTH_RULE_FIELDS = [
  'oneLiner',
  'description',
  'outcome',
  'inputs',
  'outputs',
  'metrics',
  'tags',
  'qps',
  'latencyMs',
  'replicas',
  'storage',
  'sla',
  'costMonthly',
] as const;

const MAX_SHORT_TEXT = 200;
const MAX_NOTE_TEXT = 2_000;
const MAX_LONG_TEXT = 20_000;
const MAX_ICON_DATA = 200_000;

const shortText = z.string().trim().max(MAX_SHORT_TEXT);
const noteText = z.string().max(MAX_NOTE_TEXT);
const longText = z.string().max(MAX_LONG_TEXT);
const textList = z.array(z.string().trim().min(1).max(MAX_SHORT_TEXT)).max(100);

export const NodeCategorySchema = z.enum(NODE_CATEGORIES);
export const EdgeTypeSchema = z.enum(EDGE_TYPES);
export const EdgeDirectionSchema = z.enum(EDGE_DIRECTIONS);
export const EdgeStyleSchema = z.enum(EDGE_STYLES);
export const EdgeRoutingSchema = z.enum(EDGE_ROUTINGS);
export const NodeShapeSchema = z.enum(NODE_SHAPES);
export const FillStyleSchema = z.enum(FILL_STYLES);
export const StrokeStyleSchema = z.enum(STROKE_STYLES);
export const FontFamilySchema = z.enum(FONT_FAMILIES);
export const FontSizeSchema = z.enum(FONT_SIZES);
export const TextAlignSchema = z.enum(TEXT_ALIGNS);
export const AnchorSideSchema = z.enum(ANCHOR_SIDES);
export const HealthRuleKindSchema = z.enum(HEALTH_RULE_KINDS);
export const HealthRuleSeveritySchema = z.enum(HEALTH_RULE_SEVERITIES);
export const HealthRuleFieldSchema = z.enum(HEALTH_RULE_FIELDS);

export const PositionSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
});

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Colour must be a hex value like #3b82f6');

export const TableColumnSchema = z.object({
  name: shortText.min(1),
  type: shortText,
  pk: z.boolean().optional().default(false),
  fk: z.boolean().optional().default(false),
});

export const SystemMetaSchema = z.object({
  qps: z.string().max(40).optional().default(''),
  latencyMs: z.number().finite().min(0).max(600_000).nullable().optional().default(null),
  storage: z.string().max(40).optional().default(''),
  replicas: z.number().int().min(1).max(10_000).nullable().optional().default(null),
  sla: z.string().max(24).optional().default(''),
  /** Estimated monthly running cost in USD. */
  costMonthly: z.number().finite().min(0).max(1_000_000_000).nullable().optional(),
});

/** Pins a connection end to a point on a node border; null = attach automatically. */
export const EdgeAnchorSchema = z.object({
  side: AnchorSideSchema,
  /** 0 = start of the side (left/top), 1 = end (right/bottom). */
  offset: z.number().finite().min(0).max(1),
});

const typeId = z.string().trim().min(1).max(80);

/** A sheet-defined node type (e.g. "Data Warehouse") built on a base category. */
export const CustomNodeTypeSchema = z.object({
  id: typeId,
  label: shortText.min(1, 'Type name is required').max(60),
  color: HexColorSchema,
  icon: z.string().max(MAX_ICON_DATA).optional().default(''),
  baseCategory: z.enum(NODE_CATEGORIES),
});

/** A sheet-defined connection type (e.g. "Webhook") built on a base type. */
export const CustomEdgeTypeSchema = z.object({
  id: typeId,
  label: shortText.min(1, 'Type name is required').max(60),
  color: HexColorSchema,
  baseType: z.enum(EDGE_TYPES),
});

export const HealthRuleSchema = z.object({
  id: typeId,
  name: shortText.min(1, 'Rule name is required').max(120),
  enabled: z.boolean().optional().default(true),
  severity: HealthRuleSeveritySchema.optional().default('warning'),
  kind: HealthRuleKindSchema,
  /** Which nodes the rule checks; all empty = every component node. */
  categories: z.array(z.enum(NODE_CATEGORIES)).max(30).optional().default([]),
  customTypes: z.array(typeId).max(100).optional().default([]),
  shapes: z.array(z.enum(NODE_SHAPES)).max(30).optional().default([]),
  /** Threshold for min-replicas / max-latency / max-cost. */
  value: z.number().finite().min(0).nullable().optional().default(null),
  field: HealthRuleFieldSchema.nullable().optional().default(null),
  /** Tag prefix for required-tag-prefix, e.g. "owner:". */
  text: z.string().max(80).optional().default(''),
  /** Target categories for forbidden-connection. */
  targetCategories: z.array(z.enum(NODE_CATEGORIES)).max(30).optional().default([]),
});

export const FreehandStrokeSchema = z.object({
  id: z.string().min(1),
  color: HexColorSchema,
  width: z.number().finite().min(1).max(40),
  opacity: z.number().finite().min(0.05).max(1).optional().default(1),
  highlighter: z.boolean().optional().default(false),
  points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(2).max(5000),
});

/** A saved view of a sheet: items with these tags/categories are highlighted or the rest hidden. */
export const PERSPECTIVE_MODES = ['highlight', 'filter'] as const;
export const PerspectiveSchema = z.object({
  id: z.string().min(1).max(80),
  name: shortText.min(1),
  tags: z.array(z.string().trim().min(1).max(MAX_SHORT_TEXT)).max(50),
  categories: z.array(NodeCategorySchema).max(30).optional().default([]),
  mode: z.enum(PERSPECTIVE_MODES).optional().default('highlight'),
});

/** Architecture decision record (ADR) linked to the elements it is about. */
export const DECISION_STATUSES = ['proposed', 'accepted', 'superseded', 'deprecated', 'rejected'] as const;
export const DecisionRecordSchema = z.object({
  id: z.string().min(1).max(80),
  number: z.number().int().min(1).max(100_000),
  title: shortText.min(1),
  status: z.enum(DECISION_STATUSES),
  date: z.string().max(40),
  context: longText.optional().default(''),
  decision: longText.optional().default(''),
  consequences: longText.optional().default(''),
  elementIds: z.array(z.string().min(1).max(80)).max(200).optional().default([]),
});

/** Style applied to every node carrying `tag` (a theme as data, editable as JSON). */
export const TagStyleSchema = z.object({
  tag: z.string().trim().min(1).max(MAX_SHORT_TEXT),
  color: HexColorSchema.nullable().optional(),
  shape: NodeShapeSchema.optional(),
  icon: z.string().max(200).optional(),
  fillStyle: FillStyleSchema.optional(),
  strokeStyle: StrokeStyleSchema.optional(),
});

export const RoleNodeSchema = z.object({
  id: z.string().min(1),
  boardId: z.string().min(1),
  title: shortText.min(1, 'Title is required'),
  oneLiner: noteText,
  description: longText,
  inputs: textList,
  outputs: textList,
  metrics: textList.optional().default([]),
  outcome: z.string().max(1000),
  category: NodeCategorySchema,
  color: HexColorSchema.nullable(),
  icon: z.string().max(MAX_ICON_DATA),
  position: PositionSchema,
  tags: textList,
  shape: NodeShapeSchema.optional().default('card'),
  width: z.number().finite().min(60).max(4000).nullable().optional().default(null),
  height: z.number().finite().min(40).max(4000).nullable().optional().default(null),
  fillStyle: FillStyleSchema.optional().default('solid'),
  strokeStyle: StrokeStyleSchema.optional().default('solid'),
  strokeWidth: z.number().int().min(1).max(6).optional().default(1),
  opacity: z.number().int().min(10).max(100).optional().default(100),
  fontFamily: FontFamilySchema.optional().default('sans'),
  fontSize: FontSizeSchema.optional().default('md'),
  textAlign: TextAlignSchema.optional().default('left'),
  zIndex: z.number().int().min(-100).max(1000).optional().default(0),
  locked: z.boolean().optional().default(false),
  groupId: z.string().max(80).nullable().optional().default(null),
  imageUrl: z.string().max(1_500_000).nullable().optional().default(null),
  codeLang: z.string().max(32).nullable().optional().default(null),
  tableColumns: z.array(TableColumnSchema).max(60).optional().default([]),
  reactions: z.record(z.string().max(16), z.number().int().min(0).max(9999)).optional().default({}),
  /** Names of who added each reaction (older votes may have a count but no name). */
  reactors: z
    .record(z.string().max(16), z.array(z.string().max(80)).max(500))
    .optional(),
  sysMeta: SystemMetaSchema.nullable().optional().default(null),
  customType: typeId.nullable().optional(),
  /** Another sheet this node drills down into (C4-style "zoom in"); null/absent = no link. */
  linkedBoardId: z.string().max(200).nullable().optional(),
  /** Shared model element: nodes on different sheets with the same modelId are one element. */
  modelId: z.string().max(80).nullable().optional(),
  /** Hidden from the canvas (Layers panel); still part of the sheet and its exports' data. */
  hidden: z.boolean().optional(),
  /** Master (reusable linked component) this node mirrors; editing the master updates it. */
  masterId: z.string().max(80).nullable().optional(),
  createdBy: z.string().max(80),
  updatedAt: z.string(),
});

/** Most hand-placed waypoints one connection may carry. */
export const MAX_EDGE_WAYPOINTS = 20;

export const ConnectionEdgeSchema = z.object({
  id: z.string().min(1),
  boardId: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  label: shortText,
  whatFlows: z.string().max(1000),
  description: longText,
  outcome: z.string().max(1000),
  type: EdgeTypeSchema,
  direction: EdgeDirectionSchema,
  style: EdgeStyleSchema,
  color: HexColorSchema.nullable().optional().default(null),
  controlPoint: PositionSchema.nullable().optional().default(null),
  sourceAnchor: EdgeAnchorSchema.nullable().optional(),
  targetAnchor: EdgeAnchorSchema.nullable().optional(),
  /** Per-connection line shape; null/absent follows the canvas-wide connector style. */
  routing: EdgeRoutingSchema.nullable().optional(),
  /** Hand-placed bend points a Smart line must pass through, in order. */
  waypoints: z.array(PositionSchema).max(MAX_EDGE_WAYPOINTS).nullable().optional(),
  customType: typeId.nullable().optional(),
  /** Node (id) the flow passes through on its way, e.g. a gateway or queue. */
  via: z.string().max(200).nullable().optional(),
  /** A locked connection cannot be edited, re-routed or deleted until unlocked. */
  locked: z.boolean().optional(),
  createdBy: z.string().max(80),
  updatedAt: z.string(),
});

export const COMMENT_TARGET_TYPES = ['board', 'node', 'edge', 'canvas'] as const;

export const BoardCommentSchema = z.object({
  id: z.string().min(1),
  targetType: z.enum(COMMENT_TARGET_TYPES),
  targetId: z.string().nullable(),
  /** Canvas position of a comment pinned to the canvas (targetType 'canvas'). */
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  /** Set on a reply: the comment that starts the thread (threads are one level deep). */
  parentId: z.string().min(1).nullable().optional(),
  author: z.string().trim().max(80),
  text: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
  resolved: z.boolean().default(false),
  createdAt: z.string(),
});

export const CreateCommentInputSchema = z.object({
  targetType: z.enum(COMMENT_TARGET_TYPES).default('board'),
  targetId: z.string().nullable().default(null),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  author: z.string().trim().max(80).default('Reviewer'),
  text: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
  /** Reply to this comment; it takes the thread's place (target and canvas spot). */
  parentId: z.string().min(1).nullable().optional(),
});

export const UpdateCommentInputSchema = z
  .object({
    resolved: z.boolean(),
    text: z.string().trim().min(1).max(2000),
  })
  .partial()
  .strict();

export const StoryStepSchema = z.object({
  id: z.string().min(1),
  targetType: z.enum(['node', 'edge']),
  targetId: z.string().min(1),
  title: shortText,
  caption: z.string().max(2000),
  /** Speaker notes, shown only in the presenter's notes panel. */
  notes: z.string().max(4000).optional(),
  /** Seconds this step stays on screen during auto-play. */
  durationSec: z.number().int().min(1).max(600).optional(),
});

export const StorySchema = z.object({
  id: z.string().min(1),
  name: shortText.min(1, 'Story name is required'),
  steps: z.array(StoryStepSchema).max(200),
});

/** A dot-voting round: each person gets `votesPerPerson` votes of `emoji` until it ends. */
export const VotingSessionSchema = z.object({
  id: z.string().min(1),
  emoji: z.string().min(1).max(16),
  votesPerPerson: z.number().int().min(1).max(50),
  startedBy: z.string().max(80),
  startedAt: z.string(),
  /** Deadline from the timer; null means it runs until someone ends it. */
  endsAt: z.string().nullable(),
  /** Set when someone ends the vote early. */
  endedAt: z.string().nullable(),
});

export const BoardVersionSchema = z.object({
  id: z.string().min(1),
  name: shortText.min(1),
  createdAt: z.string(),
  nodes: z.array(RoleNodeSchema),
  edges: z.array(ConnectionEdgeSchema),
});

export const BoardSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  tabColor: HexColorSchema.nullable().optional().default(null),
  folder: z.string().max(80).nullable().optional().default(null),
  /** Sheet-level edit lock: the canvas is view-only until someone unlocks it. */
  locked: z.boolean().optional(),
  draftOf: z.string().max(200).nullable().optional(),
  nodeCount: z.number().int(),
  edgeCount: z.number().int(),
  /** Signed-in server mode: the caller's access (own sheet, or shared with them). */
  role: z.enum(['owner', 'edit', 'comment', 'view']).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BoardSchema = z.object({
  id: z.string().min(1),
  name: shortText.min(1),
  description: z.string().max(2000),
  tabColor: HexColorSchema.nullable().optional().default(null),
  folder: z.string().max(80).nullable().optional().default(null),
  /** Sheet-level edit lock: the canvas is view-only until someone unlocks it. */
  locked: z.boolean().optional(),
  freehandStrokes: z.array(FreehandStrokeSchema).max(2000).optional().default([]),
  versions: z.array(BoardVersionSchema).max(50).optional().default([]),
  customNodeTypes: z.array(CustomNodeTypeSchema).max(100).optional(),
  customEdgeTypes: z.array(CustomEdgeTypeSchema).max(100).optional(),
  healthRules: z.array(HealthRuleSchema).max(100).optional(),
  perspectives: z.array(PerspectiveSchema).max(50).optional(),
  decisions: z.array(DecisionRecordSchema).max(500).optional(),
  tagStyles: z.array(TagStyleSchema).max(200).optional(),
  /** Draft (future-state branch) of another sheet; compare and merge back from the draft. */
  draftOf: z.string().max(200).nullable().optional(),
  votingSession: VotingSessionSchema.nullable().optional(),
  stories: z.array(StorySchema),
  comments: z.array(BoardCommentSchema).default([]),
  nodes: z.array(RoleNodeSchema),
  edges: z.array(ConnectionEdgeSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/* ---------- Request payloads ---------- */

export const CreateNodeInputSchema = RoleNodeSchema.omit({
  boardId: true,
  updatedAt: true,
})
  .partial()
  .extend({
    title: shortText.min(1, 'Title is required'),
  });

export const UpdateNodeInputSchema = RoleNodeSchema.omit({
  id: true,
  boardId: true,
  updatedAt: true,
})
  .partial()
  .strict();

export const CreateEdgeInputSchema = ConnectionEdgeSchema.omit({
  boardId: true,
  updatedAt: true,
})
  .partial()
  .extend({
    source: z.string().min(1, 'Source node is required'),
    target: z.string().min(1, 'Target node is required'),
  });

export const UpdateEdgeInputSchema = ConnectionEdgeSchema.omit({
  id: true,
  boardId: true,
  updatedAt: true,
})
  .partial()
  .strict();

/** Nodes/edges inside an imported board: ids are kept only to wire edges, then re-generated. */
const ImportNodeSchema = CreateNodeInputSchema.extend({ id: z.string().min(1) });
const ImportEdgeSchema = CreateEdgeInputSchema.extend({ id: z.string().min(1).optional() });

export const CreateBoardInputSchema = z.object({
  /** Original sheet id in an exported workbook; only used to re-wire drill-down links on import. */
  id: z.string().max(200).optional(),
  name: shortText.min(1, 'Board name is required'),
  description: z.string().max(2000).optional(),
  tabColor: HexColorSchema.nullable().optional(),
  folder: z.string().max(80).nullable().optional(),
  locked: z.boolean().optional(),
  freehandStrokes: z.array(FreehandStrokeSchema).max(2000).optional(),
  customNodeTypes: z.array(CustomNodeTypeSchema).max(100).optional(),
  customEdgeTypes: z.array(CustomEdgeTypeSchema).max(100).optional(),
  healthRules: z.array(HealthRuleSchema).max(100).optional(),
  perspectives: z.array(PerspectiveSchema).max(50).optional(),
  decisions: z.array(DecisionRecordSchema).max(500).optional(),
  tagStyles: z.array(TagStyleSchema).max(200).optional(),
  /** Draft (future-state branch) of another sheet; compare and merge back from the draft. */
  draftOf: z.string().max(200).nullable().optional(),
  stories: z.array(StorySchema).optional(),
  comments: z.array(BoardCommentSchema).optional(),
  nodes: z.array(ImportNodeSchema).max(2000).optional(),
  edges: z.array(ImportEdgeSchema).max(5000).optional(),
  /**
   * Importer hint: arrange the nodes with the built-in layered layout (top-down / left-right)
   * instead of trusting `position`, e.g. for AI-generated files without coordinates.
   */
  autoLayout: z.enum(['TB', 'LR']).optional(),
});

export const UpdateBoardInputSchema = z
  .object({
    name: shortText.min(1, 'Board name is required'),
    description: z.string().max(2000),
    tabColor: HexColorSchema.nullable(),
    folder: z.string().max(80).nullable(),
    locked: z.boolean(),
    freehandStrokes: z.array(FreehandStrokeSchema).max(2000),
    versions: z.array(BoardVersionSchema).max(50),
    customNodeTypes: z.array(CustomNodeTypeSchema).max(100),
    customEdgeTypes: z.array(CustomEdgeTypeSchema).max(100),
    healthRules: z.array(HealthRuleSchema).max(100),
    perspectives: z.array(PerspectiveSchema).max(50),
    decisions: z.array(DecisionRecordSchema).max(500),
    tagStyles: z.array(TagStyleSchema).max(200),
    draftOf: z.string().max(200).nullable(),
    votingSession: VotingSessionSchema.nullable(),
    stories: z.array(StorySchema),
    comments: z.array(BoardCommentSchema),
  })
  .partial()
  .strict();

/** Previous values of the text fields an update changes, so concurrent edits can be merged. */
const TextBaseSchema = z.record(z.string().max(100_000)).optional();

const MAX_CHANGES_PER_SAVE = 2000;

/**
 * POST /api/boards/:id/changes: every node/edge change of one autosave, applied atomically.
 * Applied in this order: create nodes, update nodes, delete edges, create edges, update edges,
 * delete nodes (so edges never point at missing nodes).
 */
export const SaveChangesInputSchema = z
  .object({
    nodes: z
      .object({
        create: z.array(CreateNodeInputSchema.extend({ id: z.string().min(1).max(200) })).max(MAX_CHANGES_PER_SAVE),
        update: z
          .array(z.object({ id: z.string().min(1), patch: UpdateNodeInputSchema, base: TextBaseSchema }))
          .max(MAX_CHANGES_PER_SAVE),
        delete: z.array(z.string().min(1)).max(MAX_CHANGES_PER_SAVE),
      })
      .partial()
      .default({}),
    edges: z
      .object({
        create: z.array(CreateEdgeInputSchema.extend({ id: z.string().min(1).max(200) })).max(MAX_CHANGES_PER_SAVE),
        update: z
          .array(z.object({ id: z.string().min(1), patch: UpdateEdgeInputSchema, base: TextBaseSchema }))
          .max(MAX_CHANGES_PER_SAVE),
        delete: z.array(z.string().min(1)).max(MAX_CHANGES_PER_SAVE),
      })
      .partial()
      .default({}),
  })
  .strict();

/** Shape of an exported board JSON file. */
export const BoardExportSchema = z.object({
  format: z.literal('flowforge-board'),
  version: z.literal(1),
  exportedAt: z.string(),
  board: CreateBoardInputSchema,
});

/** Shape of an exported multi-sheet workbook JSON file. */
export const WorkbookExportSchema = z.object({
  format: z.literal('flowforge-workbook'),
  version: z.literal(1),
  exportedAt: z.string(),
  boards: z.array(CreateBoardInputSchema).min(1).max(200),
});

export const BoardEventSchema = z.object({
  type: z.enum(['board-updated', 'board-deleted']),
  boardId: z.string(),
  clientId: z.string().nullable(),
  actor: z.string().nullable(),
  at: z.string(),
});

const PresencePointSchema = z.object({ x: z.number().finite(), y: z.number().finite() });

/** Live, never-stored state of one browser tab looking at a board (cursor, viewport, follow mode). */
export const PresencePeerSchema = z.object({
  clientId: z.string().min(1).max(80),
  name: z.string().max(80),
  cursor: PresencePointSchema.nullable(),
  /** Centre of the visible canvas in flow coordinates, plus zoom. */
  view: PresencePointSchema.extend({ zoom: z.number().finite().positive() }).nullable(),
  presenting: z
    .object({ storyId: z.string().min(1).max(200), stepIndex: z.number().int().min(0) })
    .nullable(),
  /** True while this person asks everyone to follow their view. */
  leading: z.boolean(),
});

export const PresenceMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('state'), boardId: z.string().min(1), peer: PresencePeerSchema }),
  z.object({
    kind: z.literal('leave'),
    boardId: z.string().min(1),
    clientId: z.string().min(1).max(80),
  }),
]);
