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
] as const;

export const FILL_STYLES = ['solid', 'tinted', 'outline'] as const;
export const STROKE_STYLES = ['solid', 'dashed', 'dotted'] as const;
export const FONT_FAMILIES = ['sans', 'hand', 'script', 'serif', 'mono'] as const;
export const FONT_SIZES = ['sm', 'md', 'lg', 'xl'] as const;
export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;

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
export const NodeShapeSchema = z.enum(NODE_SHAPES);
export const FillStyleSchema = z.enum(FILL_STYLES);
export const StrokeStyleSchema = z.enum(STROKE_STYLES);
export const FontFamilySchema = z.enum(FONT_FAMILIES);
export const FontSizeSchema = z.enum(FONT_SIZES);
export const TextAlignSchema = z.enum(TEXT_ALIGNS);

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
});

export const FreehandStrokeSchema = z.object({
  id: z.string().min(1),
  color: HexColorSchema,
  width: z.number().finite().min(1).max(40),
  opacity: z.number().finite().min(0.05).max(1).optional().default(1),
  highlighter: z.boolean().optional().default(false),
  points: z.array(z.tuple([z.number().finite(), z.number().finite()])).min(2).max(5000),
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
  sysMeta: SystemMetaSchema.nullable().optional().default(null),
  createdBy: z.string().max(80),
  updatedAt: z.string(),
});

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
  createdBy: z.string().max(80),
  updatedAt: z.string(),
});

export const BoardCommentSchema = z.object({
  id: z.string().min(1),
  targetType: z.enum(['board', 'node', 'edge']),
  targetId: z.string().nullable(),
  author: z.string().trim().max(80),
  text: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
  resolved: z.boolean().default(false),
  createdAt: z.string(),
});

export const CreateCommentInputSchema = z.object({
  targetType: z.enum(['board', 'node', 'edge']).default('board'),
  targetId: z.string().nullable().default(null),
  author: z.string().trim().max(80).default('Reviewer'),
  text: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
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
});

export const StorySchema = z.object({
  id: z.string().min(1),
  name: shortText.min(1, 'Story name is required'),
  steps: z.array(StoryStepSchema).max(200),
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
  nodeCount: z.number().int(),
  edgeCount: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const BoardSchema = z.object({
  id: z.string().min(1),
  name: shortText.min(1),
  description: z.string().max(2000),
  tabColor: HexColorSchema.nullable().optional().default(null),
  folder: z.string().max(80).nullable().optional().default(null),
  freehandStrokes: z.array(FreehandStrokeSchema).max(2000).optional().default([]),
  versions: z.array(BoardVersionSchema).max(50).optional().default([]),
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
  name: shortText.min(1, 'Board name is required'),
  description: z.string().max(2000).optional(),
  tabColor: HexColorSchema.nullable().optional(),
  folder: z.string().max(80).nullable().optional(),
  freehandStrokes: z.array(FreehandStrokeSchema).max(2000).optional(),
  stories: z.array(StorySchema).optional(),
  comments: z.array(BoardCommentSchema).optional(),
  nodes: z.array(ImportNodeSchema).max(2000).optional(),
  edges: z.array(ImportEdgeSchema).max(5000).optional(),
});

export const UpdateBoardInputSchema = z
  .object({
    name: shortText.min(1, 'Board name is required'),
    description: z.string().max(2000),
    tabColor: HexColorSchema.nullable(),
    folder: z.string().max(80).nullable(),
    freehandStrokes: z.array(FreehandStrokeSchema).max(2000),
    versions: z.array(BoardVersionSchema).max(50),
    stories: z.array(StorySchema),
    comments: z.array(BoardCommentSchema),
  })
  .partial()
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
