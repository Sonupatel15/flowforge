import type { Board, BoardExport, CreateBoardInput, WorkbookExport } from '@flowforge/shared';
import {
  BoardExportSchema,
  CreateBoardInputSchema,
  DEFAULT_NODE_ICON,
  WorkbookExportSchema,
} from '@flowforge/shared';

import { isExcalidrawFile, parseExcalidrawFile } from './excalidrawInterop';

/** Everything a sheet holds that belongs in a JSON file (ids, timestamps and history excluded). */
export type BoardExportSource = Pick<
  Board,
  'name' | 'description' | 'stories' | 'comments' | 'nodes' | 'edges'
> &
  Partial<
    Pick<
      Board,
      | 'id'
      | 'tabColor'
      | 'folder'
      | 'locked'
      | 'freehandStrokes'
      | 'customNodeTypes'
      | 'customEdgeTypes'
      | 'healthRules'
      | 'perspectives'
      | 'decisions'
      | 'tagStyles'
      | 'draftOf'
    >
  >;

export interface JsonExportOptions {
  /** Keep pasted images and uploaded logos (base64). Default true. */
  includeImages?: boolean;
  /** Keep reviewer comments. Default true. */
  includeComments?: boolean;
  /** Keep pen / highlighter drawings. Default true. */
  includeStrokes?: boolean;
  /** Export only these nodes (plus the connections, stories and comments between them). */
  nodeIds?: string[];
}

function isDataUrl(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith('data:');
}

/** The sheet as a lossless import payload (every field the importer understands). */
export function boardToExportInput(
  board: BoardExportSource,
  options: JsonExportOptions = {},
): CreateBoardInput {
  const includeImages = options.includeImages ?? true;
  const keep = options.nodeIds ? new Set(options.nodeIds) : null;
  const nodes = keep ? board.nodes.filter((node) => keep.has(node.id)) : board.nodes;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = board.edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));
  const edgeIds = new Set(edges.map((edge) => edge.id));
  const targetKept = (targetType: string, targetId: string | null): boolean => {
    if (targetType === 'node') return nodeIds.has(targetId ?? '');
    if (targetType === 'edge') return edgeIds.has(targetId ?? '');
    return true;
  };
  const stories = keep
    ? board.stories
        .map((story) => ({
          ...story,
          steps: story.steps.filter((step) => targetKept(step.targetType, step.targetId)),
        }))
        .filter((story) => story.steps.length > 0)
    : board.stories;
  const comments =
    options.includeComments === false
      ? []
      : board.comments.filter((comment) => !keep || targetKept(comment.targetType, comment.targetId));

  return {
    ...(board.id ? { id: board.id } : {}),
    name: board.name,
    description: board.description,
    tabColor: board.tabColor ?? null,
    folder: board.folder ?? null,
    locked: board.locked ?? false,
    freehandStrokes: options.includeStrokes === false || keep ? [] : (board.freehandStrokes ?? []),
    customNodeTypes: board.customNodeTypes ?? [],
    customEdgeTypes: board.customEdgeTypes ?? [],
    healthRules: board.healthRules ?? [],
    perspectives: board.perspectives ?? [],
    decisions: keep ? [] : (board.decisions ?? []),
    tagStyles: board.tagStyles ?? [],
    ...(board.draftOf ? { draftOf: board.draftOf } : {}),
    stories,
    comments,
    nodes: nodes.map(({ boardId: _boardId, updatedAt: _updatedAt, ...node }) => {
      if (includeImages) return node;
      return {
        ...node,
        imageUrl: null,
        icon: isDataUrl(node.icon) ? DEFAULT_NODE_ICON : node.icon,
      };
    }),
    edges: edges.map(({ boardId: _boardId, updatedAt: _updatedAt, ...edge }) => edge),
  };
}

export function buildBoardExport(board: BoardExportSource, options?: JsonExportOptions): BoardExport {
  return {
    format: 'flowforge-board',
    version: 1,
    exportedAt: new Date().toISOString(),
    board: boardToExportInput(board, options),
  };
}

export function buildWorkbookExport(boards: Board[], options?: JsonExportOptions): WorkbookExport {
  return {
    format: 'flowforge-workbook',
    version: 1,
    exportedAt: new Date().toISOString(),
    boards: boards.map((board) => boardToExportInput(board, { ...options, nodeIds: undefined })),
  };
}

export interface JsonFileStats {
  bytes: number;
  sheets: number;
  nodes: number;
  edges: number;
  stories: number;
  comments: number;
  strokes: number;
  images: number;
  /** Bytes taken by embedded images and logos (base64 data URLs). */
  imageBytes: number;
}

/** Size and contents of a JSON file before it is saved. */
export function measureJsonFile(text: string, sheets: CreateBoardInput[]): JsonFileStats {
  const stats: JsonFileStats = {
    bytes: new TextEncoder().encode(text).length,
    sheets: sheets.length,
    nodes: 0,
    edges: 0,
    stories: 0,
    comments: 0,
    strokes: 0,
    images: 0,
    imageBytes: 0,
  };
  for (const sheet of sheets) {
    stats.nodes += sheet.nodes?.length ?? 0;
    stats.edges += sheet.edges?.length ?? 0;
    stats.stories += sheet.stories?.length ?? 0;
    stats.comments += sheet.comments?.length ?? 0;
    stats.strokes += sheet.freehandStrokes?.length ?? 0;
    for (const node of sheet.nodes ?? []) {
      for (const value of [node.imageUrl, node.icon]) {
        if (isDataUrl(value)) {
          stats.images += 1;
          stats.imageBytes += (value as string).length;
        }
      }
    }
  }
  return stats;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Accepts an FlowForge sheet (.flowforge.json), a raw board object, a multi-sheet workbook
 * (.flowforge-workbook.json), or an Excalidraw file (.excalidraw), returning one or more sheets.
 */
export function parseImportFile(text: string, filename = 'Imported Sheet'): CreateBoardInput[] {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }

  if (isExcalidrawFile(raw)) {
    const baseName = filename.replace(/\.(excalidraw|json)$/i, '') || 'Imported Excalidraw';
    return [parseExcalidrawFile(text, baseName)];
  }

  const asWorkbook = WorkbookExportSchema.safeParse(raw);
  if (asWorkbook.success) {
    return asWorkbook.data.boards;
  }

  const asExport = BoardExportSchema.safeParse(raw);
  if (asExport.success) {
    return [asExport.data.board];
  }

  const asBoard = CreateBoardInputSchema.safeParse(raw);
  if (asBoard.success) {
    return [asBoard.data];
  }

  const issue = asExport.error.issues[0];
  const where = issue?.path.length ? ` (at ${issue.path.join('.')})` : '';
  throw new Error(`Unsupported file format${where}. Expected .flowforge.json or .excalidraw.`);
}

export function parseBoardFile(text: string): CreateBoardInput {
  return parseImportFile(text)[0];
}

/**
 * Pulls the JSON document out of pasted text such as an AI agent's reply: the first ```json
 * (or plain ```) fenced block when present, otherwise everything from the first `{` to the last `}`.
 */
export function extractJsonText(text: string): string {
  const fenced = /```(?:json|jsonc)?[^\S\r\n]*\r?\n([\s\S]*?)```/i.exec(text);
  if (fenced && fenced[1].trim().startsWith('{')) {
    return fenced[1].trim();
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('No JSON object found in the pasted text.');
  }
  return text.slice(start, end + 1);
}

export interface DanglingReferenceReport {
  sheetName: string;
  /** Connections whose source or target is not a node in the sheet; import drops them. */
  droppedEdges: string[];
  /** Story steps pointing at a missing node/edge; they are skipped when presenting. */
  brokenStorySteps: string[];
  /** Comments attached to a missing node/edge. */
  orphanedComments: string[];
}

/** Lists references in an import that do not resolve inside the same sheet. */
export function findDanglingReferences(input: CreateBoardInput): DanglingReferenceReport {
  const nodes = input.nodes ?? [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const titleOf = (id: string): string => nodes.find((node) => node.id === id)?.title ?? id;

  const droppedEdges: string[] = [];
  const keptEdgeIds = new Set<string>();
  for (const edge of input.edges ?? []) {
    const missing = [edge.source, edge.target].filter((id) => !nodeIds.has(id));
    if (missing.length === 0) {
      if (edge.id) keptEdgeIds.add(edge.id);
      continue;
    }
    const name = edge.label?.trim() || edge.id || 'unnamed';
    droppedEdges.push(
      `“${name}” (${titleOf(edge.source)} → ${titleOf(edge.target)}): missing node ${missing.map((id) => `“${id}”`).join(' and ')}`,
    );
  }

  const resolves = (targetType: string, targetId: string | null): boolean => {
    if (targetType === 'node') return nodeIds.has(targetId ?? '');
    if (targetType === 'edge') return keptEdgeIds.has(targetId ?? '');
    return true;
  };

  const brokenStorySteps: string[] = [];
  for (const story of input.stories ?? []) {
    story.steps.forEach((step, index) => {
      if (!resolves(step.targetType, step.targetId)) {
        brokenStorySteps.push(
          `“${story.name}” step ${index + 1}${step.title ? ` (${step.title})` : ''}: missing ${step.targetType} “${step.targetId}”`,
        );
      }
    });
  }

  const orphanedComments: string[] = [];
  for (const comment of input.comments ?? []) {
    if (!resolves(comment.targetType, comment.targetId)) {
      const preview = comment.text.length > 40 ? `${comment.text.slice(0, 40)}…` : comment.text;
      orphanedComments.push(`“${preview}”: missing ${comment.targetType} “${comment.targetId}”`);
    }
  }

  return { sheetName: input.name, droppedEdges, brokenStorySteps, orphanedComments };
}

export function hasDanglingReferences(report: DanglingReferenceReport): boolean {
  return (
    report.droppedEdges.length + report.brokenStorySteps.length + report.orphanedComments.length > 0
  );
}

/** Short human-readable summary for a toast; lists the first few problems. */
export function formatDanglingReferences(reports: DanglingReferenceReport[], maxLines = 6): string {
  const lines: string[] = [];
  for (const report of reports.filter(hasDanglingReferences)) {
    const prefix = reports.length > 1 ? `[${report.sheetName}] ` : '';
    for (const item of report.droppedEdges) lines.push(`${prefix}Dropped connection ${item}`);
    for (const item of report.brokenStorySteps) lines.push(`${prefix}Story ${item}`);
    for (const item of report.orphanedComments) lines.push(`${prefix}Comment ${item}`);
  }
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) {
    shown.push(`…and ${lines.length - maxLines} more`);
  }
  return shown.join('\n');
}

export interface ImportSheetSummary {
  name: string;
  /** Final tab name after avoiding clashes with existing sheets. */
  finalName: string;
  nodes: number;
  edges: number;
  stories: number;
  comments: number;
  customTypes: number;
  healthRules: number;
  report: DanglingReferenceReport;
}

/** Counts and reference problems for each sheet of a pending import, plus its final tab name. */
export function summarizeImport(
  sheets: CreateBoardInput[],
  existingNames: Iterable<string>,
): ImportSheetSummary[] {
  const taken = new Set(existingNames);
  return sheets.map((sheet) => {
    let finalName = sheet.name;
    if (taken.has(finalName)) {
      finalName = `${sheet.name} (imported)`;
      for (let n = 2; taken.has(finalName); n++) {
        finalName = `${sheet.name} (imported ${n})`;
      }
    }
    taken.add(finalName);
    const report = findDanglingReferences(sheet);
    return {
      name: sheet.name,
      finalName,
      nodes: sheet.nodes?.length ?? 0,
      edges: (sheet.edges?.length ?? 0) - report.droppedEdges.length,
      stories: sheet.stories?.length ?? 0,
      comments: sheet.comments?.length ?? 0,
      customTypes: (sheet.customNodeTypes?.length ?? 0) + (sheet.customEdgeTypes?.length ?? 0),
      healthRules: sheet.healthRules?.length ?? 0,
      report,
    };
  });
}
