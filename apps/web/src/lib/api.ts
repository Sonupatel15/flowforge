import {
  type AddMemberInput,
  type ApiErrorBody,
  type ApiErrorCode,
  APP_CONFIG,
  type Board,
  type BoardAccessInfo,
  type BoardActivity,
  type BoardComment,
  type BoardSummary,
  type ConnectionEdge,
  type CreateBoardInput,
  type CreateCommentInput,
  type CreateEdgeInput,
  type CreateNodeInput,
  type PresenceMessage,
  type RoleNode,
  type SaveChangesInput,
  type SheetRole,
  type UpdateBoardInput,
  type UpdateCommentInput,
  type UpdateEdgeInput,
  type UpdateNodeInput,
} from '@flowforge/shared';

import { CLIENT_ID } from './identity';
import { localDb, setLocalDbUserName } from './localDb';
import { storageMode, useSessionStore } from './session';

/** True while sheets live in this browser (nobody signed in, or no API); see lib/session.ts. */
export function isLocalStorageMode(): boolean {
  return storageMode() === 'local';
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: ApiErrorBody['details'];
  readonly code: ApiErrorCode | undefined;

  constructor(
    status: number,
    message: string,
    details?: ApiErrorBody['details'],
    code?: ApiErrorCode,
  ) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

/**
 * Not signed in: browser sheets are capped (APP_CONFIG.sheets.guestMaxSheets) to nudge people to
 * create an account. Only on servers that offer accounts; without them there is nothing to sign in to.
 */
async function assertGuestSheetSlot(): Promise<void> {
  const { auth, user } = useSessionStore.getState();
  if (!auth?.enabled || user) {
    return;
  }
  const limit = APP_CONFIG.sheets.guestMaxSheets;
  if ((await localDb.listBoards()).length >= limit) {
    throw new ApiError(
      403,
      `Without an account you can keep ${limit} sheets in this browser. Sign in (free) for more, or delete a sheet.`,
      undefined,
      'sheet-limit',
    );
  }
}

/** Answer of api.uploadLocalBoards. */
export interface UploadLocalBoardsResult {
  copied: number;
  total: number;
  /** Set when the account's sheet limit stopped the copy part-way. */
  limitMessage: string | null;
}

let currentUserName = '';

/** The name is sent with every request so the server or local store can record `createdBy`. */
export function setApiUserName(name: string): void {
  currentUserName = name;
  setLocalDbUserName(name);
}

function describeError(body: ApiErrorBody | null, status: number): string {
  if (!body) {
    return `Request failed (${status}).`;
  }
  const firstDetail = body.details?.[0];
  if (firstDetail) {
    const field = firstDetail.path ? `${firstDetail.path}: ` : '';
    return `${body.error} ${field}${firstDetail.message}`;
  }
  return body.error;
}

/** JSON request to /api{path}; throws ApiError with the server's message on failure. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Id': CLIENT_ID,
        'X-User-Name': encodeURIComponent(currentUserName),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the FlowForge server. Is it running?');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const errorBody = payload as ApiErrorBody | null;
    throw new ApiError(
      response.status,
      describeError(errorBody, response.status),
      errorBody?.details,
      errorBody?.code,
    );
  }
  return payload as T;
}

async function requireFound<T>(value: T | null, entity: string): Promise<T> {
  if (value === null) {
    throw new ApiError(404, `${entity} not found.`);
  }
  return value;
}

/** Server listings carry the caller's role per sheet; remember it for read-only handling. */
async function listServerBoards(): Promise<BoardSummary[]> {
  const summaries = await request<BoardSummary[]>('GET', '/boards');
  const roles: Record<string, NonNullable<BoardSummary['role']>> = {};
  for (const summary of summaries) {
    if (summary.role) roles[summary.id] = summary.role;
  }
  useSessionStore.getState().setRoles(roles);
  return summaries;
}

/** Answer of POST /api/boards/:id/changes. */
export interface SaveChangesResult {
  added: number;
  changed: number;
  removed: number;
  /** Changes to things someone else deleted meanwhile; the next refresh shows the real state. */
  skipped: number;
  /** Text fields someone else had also changed; the saved text merges both edits. */
  textMerged: number;
  /** Text edits that overlapped someone else's; this save's text was kept. */
  textConflicts: number;
}

const memberPath = (boardId: string, email?: string): string =>
  `/boards/${encodeURIComponent(boardId)}/members${email ? `/${encodeURIComponent(email)}` : ''}`;

export const api = {
  listBoards: (): Promise<BoardSummary[]> =>
    isLocalStorageMode() ? localDb.listBoards() : listServerBoards(),

  listFullBoards: async (): Promise<Board[]> => {
    if (isLocalStorageMode()) {
      return localDb.listFullBoards();
    }
    const summaries = await listServerBoards();
    return Promise.all(summaries.map((s) => request<Board>('GET', `/boards/${s.id}`)));
  },

  getBoard: async (boardId: string): Promise<Board> =>
    isLocalStorageMode()
      ? requireFound(await localDb.getBoard(boardId), 'Sheet')
      : request('GET', `/boards/${boardId}`),

  createBoard: async (input: CreateBoardInput): Promise<Board> => {
    if (isLocalStorageMode()) {
      await assertGuestSheetSlot();
      return localDb.createBoard(input);
    }
    return request('POST', '/boards', input);
  },

  duplicateBoard: async (boardId: string): Promise<Board> => {
    if (isLocalStorageMode()) {
      await assertGuestSheetSlot();
      return requireFound(await localDb.duplicateBoard(boardId), 'Sheet');
    }
    const existing = await request<Board>('GET', `/boards/${boardId}`);
    return request('POST', '/boards', {
      name: `${existing.name} (Copy)`,
      description: existing.description,
      stories: existing.stories,
      comments: existing.comments,
      nodes: existing.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
      edges: existing.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
    });
  },

  updateBoard: async (boardId: string, patch: UpdateBoardInput): Promise<Board> =>
    isLocalStorageMode()
      ? requireFound(await localDb.updateBoard(boardId, patch), 'Sheet')
      : request('PUT', `/boards/${boardId}`, patch),

  deleteBoard: async (boardId: string): Promise<void> => {
    if (isLocalStorageMode()) {
      const ok = await localDb.deleteBoard(boardId);
      if (!ok) {
        throw new ApiError(404, 'Sheet not found.');
      }
      return;
    }
    return request('DELETE', `/boards/${boardId}`);
  },

  createNode: async (boardId: string, input: CreateNodeInput): Promise<RoleNode> =>
    isLocalStorageMode()
      ? requireFound(await localDb.createNode(boardId, input), 'Sheet')
      : request('POST', `/boards/${boardId}/nodes`, input),

  updateNode: async (nodeId: string, patch: UpdateNodeInput): Promise<RoleNode> =>
    isLocalStorageMode()
      ? requireFound(await localDb.updateNode(nodeId, patch), 'Node')
      : request('PATCH', `/nodes/${nodeId}`, patch),

  deleteNode: async (nodeId: string): Promise<void> => {
    if (isLocalStorageMode()) {
      const ok = await localDb.deleteNode(nodeId);
      if (!ok) {
        throw new ApiError(404, 'Node not found.');
      }
      return;
    }
    return request('DELETE', `/nodes/${nodeId}`);
  },

  createEdge: async (boardId: string, input: CreateEdgeInput): Promise<ConnectionEdge> =>
    isLocalStorageMode()
      ? requireFound(await localDb.createEdge(boardId, input), 'Sheet')
      : request('POST', `/boards/${boardId}/edges`, input),

  updateEdge: async (edgeId: string, patch: UpdateEdgeInput): Promise<ConnectionEdge> =>
    isLocalStorageMode()
      ? requireFound(await localDb.updateEdge(edgeId, patch), 'Edge')
      : request('PATCH', `/edges/${edgeId}`, patch),

  deleteEdge: async (edgeId: string): Promise<void> => {
    if (isLocalStorageMode()) {
      const ok = await localDb.deleteEdge(edgeId);
      if (!ok) {
        throw new ApiError(404, 'Edge not found.');
      }
      return;
    }
    return request('DELETE', `/edges/${edgeId}`);
  },

  addComment: async (boardId: string, input: CreateCommentInput): Promise<BoardComment> =>
    isLocalStorageMode()
      ? requireFound(await localDb.addComment(boardId, input), 'Sheet')
      : request('POST', `/boards/${boardId}/comments`, input),

  updateComment: async (
    boardId: string,
    commentId: string,
    patch: UpdateCommentInput,
  ): Promise<BoardComment> =>
    isLocalStorageMode()
      ? requireFound(await localDb.updateComment(boardId, commentId, patch), 'Comment')
      : request('PATCH', `/boards/${boardId}/comments/${commentId}`, patch),

  deleteComment: async (boardId: string, commentId: string): Promise<void> => {
    if (isLocalStorageMode()) {
      const ok = await localDb.deleteComment(boardId, commentId);
      if (!ok) {
        throw new ApiError(404, 'Comment not found.');
      }
      return;
    }
    return request('DELETE', `/boards/${boardId}/comments/${commentId}`);
  },

  /* ---------- Sharing with people (signed-in server mode only) ---------- */

  getBoardAccess: async (boardId: string): Promise<BoardAccessInfo> => {
    const info = await request<BoardAccessInfo>('GET', memberPath(boardId));
    useSessionStore.getState().setRole(boardId, info.role);
    return info;
  },

  addMember: (boardId: string, input: AddMemberInput): Promise<BoardAccessInfo> =>
    request('POST', memberPath(boardId), input),

  updateMember: (boardId: string, email: string, role: SheetRole): Promise<BoardAccessInfo> =>
    request('PATCH', memberPath(boardId, email), { role }),

  removeMember: (boardId: string, email: string): Promise<void> =>
    request('DELETE', memberPath(boardId, email)),

  transferOwnership: (boardId: string, email: string): Promise<BoardAccessInfo> =>
    request('POST', `/boards/${encodeURIComponent(boardId)}/owner`, { email }),

  getActivity: (boardId: string): Promise<BoardActivity[]> =>
    request('GET', `/boards/${encodeURIComponent(boardId)}/activity`),

  /** Server mode only: every node/edge change of one autosave in one request. */
  saveChanges: (boardId: string, changes: SaveChangesInput): Promise<SaveChangesResult> =>
    request('POST', `/boards/${encodeURIComponent(boardId)}/changes`, changes),

  /**
   * Copies sheets kept in this browser into the signed-in account (new ids, same content), in
   * order, until the account's sheet limit is reached.
   */
  uploadLocalBoards: async (): Promise<UploadLocalBoardsResult> => {
    const boards = await localDb.listFullBoards();
    let copied = 0;
    for (const board of boards) {
      try {
        await request('POST', '/boards', {
          name: board.name,
          description: board.description,
          tabColor: board.tabColor,
          folder: board.folder,
          locked: board.locked,
          freehandStrokes: board.freehandStrokes,
          customNodeTypes: board.customNodeTypes,
          customEdgeTypes: board.customEdgeTypes,
          healthRules: board.healthRules,
          stories: board.stories,
          comments: board.comments,
          nodes: board.nodes.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
          edges: board.edges.map(({ boardId: _b, updatedAt: _u, ...rest }) => rest),
        } satisfies CreateBoardInput);
      } catch (error) {
        if (error instanceof ApiError && error.code === 'sheet-limit') {
          return { copied, total: boards.length, limitMessage: error.message };
        }
        throw error;
      }
      copied += 1;
    }
    return { copied, total: boards.length, limitMessage: null };
  },

  boardEventsUrl: (boardId: string): string => `/api/boards/${boardId}/events`,

  /** Server mode only: relays a live cursor/viewport update to everyone on the board. */
  sendPresence: (message: PresenceMessage): Promise<void> =>
    request('POST', `/boards/${message.boardId}/presence`, message),
};
