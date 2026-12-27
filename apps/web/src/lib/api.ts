import type {
  ApiErrorBody,
  Board,
  BoardComment,
  BoardSummary,
  ConnectionEdge,
  CreateBoardInput,
  CreateCommentInput,
  CreateEdgeInput,
  CreateNodeInput,
  PresenceMessage,
  RoleNode,
  UpdateBoardInput,
  UpdateCommentInput,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';

import { CLIENT_ID } from './identity';
import { localDb, setLocalDbUserName } from './localDb';

export function isLocalStorageMode(): boolean {
  return import.meta.env.VITE_STORAGE_MODE !== 'server';
}

export class ApiError extends Error {
  readonly status: number;
  readonly details: ApiErrorBody['details'];

  constructor(status: number, message: string, details?: ApiErrorBody['details']) {
    super(message);
    this.status = status;
    this.details = details;
  }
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

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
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

export const api = {
  listBoards: (): Promise<BoardSummary[]> =>
    isLocalStorageMode() ? localDb.listBoards() : request('GET', '/boards'),

  listFullBoards: async (): Promise<Board[]> => {
    if (isLocalStorageMode()) {
      return localDb.listFullBoards();
    }
    const summaries = await request<BoardSummary[]>('GET', '/boards');
    return Promise.all(summaries.map((s) => request<Board>('GET', `/boards/${s.id}`)));
  },

  getBoard: async (boardId: string): Promise<Board> =>
    isLocalStorageMode()
      ? requireFound(await localDb.getBoard(boardId), 'Sheet')
      : request('GET', `/boards/${boardId}`),

  createBoard: (input: CreateBoardInput): Promise<Board> =>
    isLocalStorageMode() ? localDb.createBoard(input) : request('POST', '/boards', input),

  duplicateBoard: async (boardId: string): Promise<Board> => {
    if (isLocalStorageMode()) {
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

  boardEventsUrl: (boardId: string): string => `/api/boards/${boardId}/events`,

  /** Server mode only: relays a live cursor/viewport update to everyone on the board. */
  sendPresence: (message: PresenceMessage): Promise<void> =>
    request('POST', `/boards/${message.boardId}/presence`, message),
};
