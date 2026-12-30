import type { z } from 'zod';

import type {
  BoardCommentSchema,
  BoardEventSchema,
  BoardExportSchema,
  BoardSchema,
  BoardSummarySchema,
  BoardVersionSchema,
  ConnectionEdgeSchema,
  CreateBoardInputSchema,
  CreateCommentInputSchema,
  CreateEdgeInputSchema,
  CreateNodeInputSchema,
  CustomEdgeTypeSchema,
  CustomNodeTypeSchema,
  DecisionRecordSchema,
  EdgeAnchorSchema,
  EdgeDirectionSchema,
  EdgeRoutingSchema,
  EdgeStyleSchema,
  EdgeTypeSchema,
  FillStyleSchema,
  FontFamilySchema,
  FontSizeSchema,
  FreehandStrokeSchema,
  HealthRuleSchema,
  NodeCategorySchema,
  NodeShapeSchema,
  PerspectiveSchema,
  PositionSchema,
  PresenceMessageSchema,
  PresencePeerSchema,
  RoleNodeSchema,
  SaveChangesInputSchema,
  StorySchema,
  StoryStepSchema,
  StrokeStyleSchema,
  SystemMetaSchema,
  TableColumnSchema,
  TagStyleSchema,
  TextAlignSchema,
  UpdateBoardInputSchema,
  UpdateCommentInputSchema,
  UpdateEdgeInputSchema,
  UpdateNodeInputSchema,
  VotingSessionSchema,
  WorkbookExportSchema,
} from './schemas.js';

export type NodeCategory = z.infer<typeof NodeCategorySchema>;
export type EdgeType = z.infer<typeof EdgeTypeSchema>;
export type EdgeDirection = z.infer<typeof EdgeDirectionSchema>;
export type EdgeStyle = z.infer<typeof EdgeStyleSchema>;
export type EdgeRouting = z.infer<typeof EdgeRoutingSchema>;
export type NodeShape = z.infer<typeof NodeShapeSchema>;
export type FillStyle = z.infer<typeof FillStyleSchema>;
export type StrokeStyle = z.infer<typeof StrokeStyleSchema>;
export type FontFamily = z.infer<typeof FontFamilySchema>;
export type FontSize = z.infer<typeof FontSizeSchema>;
export type TextAlign = z.infer<typeof TextAlignSchema>;
export type Position = z.infer<typeof PositionSchema>;
export type TableColumn = z.infer<typeof TableColumnSchema>;
export type SystemMeta = z.infer<typeof SystemMetaSchema>;
export type FreehandStroke = z.infer<typeof FreehandStrokeSchema>;
export type BoardVersion = z.infer<typeof BoardVersionSchema>;
export type EdgeAnchor = z.infer<typeof EdgeAnchorSchema>;
export type AnchorSide = EdgeAnchor['side'];
export type CustomNodeType = z.infer<typeof CustomNodeTypeSchema>;
export type CustomEdgeType = z.infer<typeof CustomEdgeTypeSchema>;
export type HealthRule = z.infer<typeof HealthRuleSchema>;
export type Perspective = z.infer<typeof PerspectiveSchema>;
export type DecisionRecord = z.infer<typeof DecisionRecordSchema>;
export type TagStyle = z.infer<typeof TagStyleSchema>;

export type RoleNode = z.infer<typeof RoleNodeSchema>;
export type ConnectionEdge = z.infer<typeof ConnectionEdgeSchema>;
export type StoryStep = z.infer<typeof StoryStepSchema>;
export type Story = z.infer<typeof StorySchema>;
export type BoardComment = z.infer<typeof BoardCommentSchema>;
export type VotingSession = z.infer<typeof VotingSessionSchema>;
export type PresencePeer = z.infer<typeof PresencePeerSchema>;
export type PresenceMessage = z.infer<typeof PresenceMessageSchema>;
export type Board = z.infer<typeof BoardSchema>;
export type BoardSummary = z.infer<typeof BoardSummarySchema>;
export type BoardEvent = z.infer<typeof BoardEventSchema>;
export type BoardExport = z.infer<typeof BoardExportSchema>;
export type WorkbookExport = z.infer<typeof WorkbookExportSchema>;

export type CreateNodeInput = z.infer<typeof CreateNodeInputSchema>;
export type UpdateNodeInput = z.infer<typeof UpdateNodeInputSchema>;
export type CreateEdgeInput = z.infer<typeof CreateEdgeInputSchema>;
export type UpdateEdgeInput = z.infer<typeof UpdateEdgeInputSchema>;
export type CreateBoardInput = z.infer<typeof CreateBoardInputSchema>;
export type UpdateBoardInput = z.infer<typeof UpdateBoardInputSchema>;
export type SaveChangesInput = z.infer<typeof SaveChangesInputSchema>;
export type CreateCommentInput = z.infer<typeof CreateCommentInputSchema>;
export type UpdateCommentInput = z.infer<typeof UpdateCommentInputSchema>;

/** Machine-readable reason for some errors, so the web app can offer the right next step. */
export type ApiErrorCode = 'sheet-limit' | 'rate-limited' | 'account-suspended';

export interface ApiErrorBody {
  error: string;
  details?: Array<{ path: string; message: string }>;
  code?: ApiErrorCode;
}
