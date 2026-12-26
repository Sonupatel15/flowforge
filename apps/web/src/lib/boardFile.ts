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
