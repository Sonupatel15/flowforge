import type { Board, BoardExport, CreateBoardInput, WorkbookExport } from '@flowforge/shared';
import { BoardExportSchema, CreateBoardInputSchema, WorkbookExportSchema } from '@flowforge/shared';

import { isExcalidrawFile, parseExcalidrawFile } from './excalidrawInterop';

export function buildBoardExport(
  board: Pick<Board, 'name' | 'description' | 'stories' | 'comments' | 'nodes' | 'edges'>,
): BoardExport {
  return {
    format: 'flowforge-board',
    version: 1,
    exportedAt: new Date().toISOString(),
    board: {
      name: board.name,
      description: board.description,
      stories: board.stories,
      comments: board.comments,
      nodes: board.nodes.map(({ boardId: _boardId, updatedAt: _updatedAt, ...node }) => node),
      edges: board.edges.map(({ boardId: _boardId, updatedAt: _updatedAt, ...edge }) => edge),
    },
  };
}

export function buildWorkbookExport(boards: Board[]): WorkbookExport {
  return {
    format: 'flowforge-workbook',
    version: 1,
    exportedAt: new Date().toISOString(),
    boards: boards.map((board) => ({
      name: board.name,
      description: board.description,
      stories: board.stories,
      comments: board.comments,
      nodes: board.nodes.map(({ boardId: _boardId, updatedAt: _updatedAt, ...node }) => node),
      edges: board.edges.map(({ boardId: _boardId, updatedAt: _updatedAt, ...edge }) => edge),
    })),
  };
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
