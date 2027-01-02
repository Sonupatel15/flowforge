import type {
  Board,
  BoardComment,
  BoardSummary,
  ConnectionEdge,
  CreateBoardInput,
  CreateCommentInput,
  CreateEdgeInput,
  CreateNodeInput,
  RoleNode,
  SaveChangesInput,
  Story,
  UpdateBoardInput,
  UpdateCommentInput,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';
import { buildBoardComment, DEFAULT_NODE_ICON, withoutCommentThread } from '@flowforge/shared';

import type { SqlDatabase, SqlStatement, SqlValue } from './db/types.js';
import { HttpError, notFound } from './errors.js';
import { mergeText } from './textMerge.js';

interface BoardRow {
  id: string;
  name: string;
  description: string;
  stories: string;
  comments: string;
  meta?: string;
  created_at: string;
  updated_at: string;
}

interface BoardSummaryRow extends BoardRow {
  node_count: number;
  edge_count: number;
}

interface NodeRow {
  id: string;
  board_id: string;
  title: string;
  one_liner: string;
  description: string;
  inputs: string;
  outputs: string;
  metrics: string;
  outcome: string;
  category: RoleNode['category'];
  color: string | null;
  icon: string;
  pos_x: number;
  pos_y: number;
  tags: string;
  props?: string;
  created_by: string;
  updated_at: string;
}

interface EdgeRow {
  id: string;
  board_id: string;
  source: string;
  target: string;
  label: string;
  what_flows: string;
  description: string;
  outcome: string;
  type: ConnectionEdge['type'];
  direction: ConnectionEdge['direction'];
  style: ConnectionEdge['style'];
  color: string | null;
  control_x: number | null;
  control_y: number | null;
  props?: string;
  created_by: string;
  updated_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function randomUUID(): string {
  return crypto.randomUUID();
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string | undefined): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Sheet settings stored in boards.meta. */
type BoardMeta = Pick<
  Board,
  | 'tabColor'
  | 'folder'
  | 'locked'
  | 'freehandStrokes'
  | 'versions'
  | 'customNodeTypes'
  | 'customEdgeTypes'
  | 'healthRules'
  | 'perspectives'
  | 'decisions'
  | 'tagStyles'
  | 'draftOf'
  | 'votingSession'
>;

function readBoardMeta(raw: string | undefined): BoardMeta {
  const meta = parseJsonObject(raw) as Partial<BoardMeta>;
  return {
    tabColor: meta.tabColor ?? null,
    folder: meta.folder ?? null,
    locked: meta.locked ?? false,
    freehandStrokes: meta.freehandStrokes ?? [],
    versions: meta.versions ?? [],
    customNodeTypes: meta.customNodeTypes ?? [],
    customEdgeTypes: meta.customEdgeTypes ?? [],
    healthRules: meta.healthRules ?? [],
    perspectives: meta.perspectives ?? [],
    decisions: meta.decisions ?? [],
    tagStyles: meta.tagStyles ?? [],
    draftOf: meta.draftOf ?? null,
    votingSession: meta.votingSession ?? null,
  };
}

/** Node fields that live in nodes.props rather than in their own column. */
type NodeProps = Omit<
  RoleNode,
  | 'id'
  | 'boardId'
  | 'title'
  | 'oneLiner'
  | 'description'
  | 'inputs'
  | 'outputs'
  | 'metrics'
  | 'outcome'
  | 'category'
  | 'color'
  | 'icon'
  | 'position'
  | 'tags'
  | 'createdBy'
  | 'updatedAt'
>;

const DEFAULT_NODE_PROPS: NodeProps = {
  shape: 'card',
  width: null,
  height: null,
  fillStyle: 'solid',
  strokeStyle: 'solid',
  strokeWidth: 1,
  opacity: 100,
  fontFamily: 'sans',
  fontSize: 'md',
  textAlign: 'left',
  zIndex: 0,
  locked: false,
  groupId: null,
  imageUrl: null,
  codeLang: null,
  tableColumns: [],
  reactions: {},
  reactors: {},
  sysMeta: null,
  customType: null,
  linkedBoardId: null,
  modelId: null,
  hidden: false,
  masterId: null,
};

function nodeProps(node: RoleNode): NodeProps {
  const props = {} as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_NODE_PROPS)) {
    props[key] = node[key as keyof NodeProps];
  }
  return props as NodeProps;
}

type EdgeProps = Pick<
  ConnectionEdge,
  'sourceAnchor' | 'targetAnchor' | 'routing' | 'waypoints' | 'customType' | 'via' | 'locked'
>;

const DEFAULT_EDGE_PROPS: EdgeProps = {
  sourceAnchor: null,
  targetAnchor: null,
  routing: null,
  waypoints: null,
  customType: null,
  via: null,
  locked: false,
};

function toNode(row: NodeRow): RoleNode {
  return {
    id: row.id,
    boardId: row.board_id,
    title: row.title,
    oneLiner: row.one_liner,
    description: row.description,
    inputs: parseJsonArray<string>(row.inputs),
    outputs: parseJsonArray<string>(row.outputs),
    metrics: parseJsonArray<string>(row.metrics ?? '[]'),
    outcome: row.outcome,
    category: row.category,
    color: row.color,
    icon: row.icon,
    position: { x: row.pos_x, y: row.pos_y },
    tags: parseJsonArray<string>(row.tags),
    ...DEFAULT_NODE_PROPS,
    ...(parseJsonObject(row.props) as Partial<NodeProps>),
    createdBy: row.created_by,
    updatedAt: row.updated_at,
  };
}

function toEdge(row: EdgeRow): ConnectionEdge {
  return {
    id: row.id,
    boardId: row.board_id,
    source: row.source,
    target: row.target,
    label: row.label,
    whatFlows: row.what_flows,
    description: row.description,
    outcome: row.outcome,
    type: row.type,
    direction: row.direction,
    style: row.style,
    color: row.color ?? null,
    controlPoint:
      row.control_x !== null && row.control_y !== null
        ? { x: row.control_x, y: row.control_y }
        : null,
    ...DEFAULT_EDGE_PROPS,
    ...(parseJsonObject(row.props) as Partial<EdgeProps>),
    createdBy: row.created_by,
    updatedAt: row.updated_at,
  };
}

function nodeToRow(node: RoleNode): NodeRow {
  return {
    id: node.id,
    board_id: node.boardId,
    title: node.title,
    one_liner: node.oneLiner,
    description: node.description,
    inputs: JSON.stringify(node.inputs),
    outputs: JSON.stringify(node.outputs),
    metrics: JSON.stringify(node.metrics ?? []),
    outcome: node.outcome,
    category: node.category,
    color: node.color,
    icon: node.icon,
    pos_x: node.position.x,
    pos_y: node.position.y,
    tags: JSON.stringify(node.tags),
    props: JSON.stringify(nodeProps(node)),
    created_by: node.createdBy,
    updated_at: node.updatedAt,
  };
}

function edgeToRow(edge: ConnectionEdge): EdgeRow {
  return {
    id: edge.id,
    board_id: edge.boardId,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    what_flows: edge.whatFlows,
    description: edge.description,
    outcome: edge.outcome,
    type: edge.type,
    direction: edge.direction,
    style: edge.style,
    color: edge.color ?? null,
    control_x: edge.controlPoint ? edge.controlPoint.x : null,
    control_y: edge.controlPoint ? edge.controlPoint.y : null,
    props: JSON.stringify({
      sourceAnchor: edge.sourceAnchor ?? null,
      targetAnchor: edge.targetAnchor ?? null,
      routing: edge.routing ?? null,
      waypoints: edge.waypoints ?? null,
      customType: edge.customType ?? null,
    } satisfies EdgeProps),
    created_by: edge.createdBy,
    updated_at: edge.updatedAt,
  };
}

function buildNode(boardId: string, input: CreateNodeInput, actor: string): RoleNode {
  return {
    id: input.id ?? randomUUID(),
    boardId,
    title: input.title,
    oneLiner: input.oneLiner ?? '',
    description: input.description ?? '',
    inputs: input.inputs ?? [],
    outputs: input.outputs ?? [],
    metrics: input.metrics ?? [],
    outcome: input.outcome ?? '',
    category: input.category ?? 'custom',
    color: input.color ?? null,
    icon: input.icon ?? DEFAULT_NODE_ICON,
    position: input.position ?? { x: 0, y: 0 },
    tags: input.tags ?? [],
    shape: input.shape ?? 'card',
    width: input.width ?? null,
    height: input.height ?? null,
    fillStyle: input.fillStyle ?? 'solid',
    strokeStyle: input.strokeStyle ?? 'solid',
    strokeWidth: input.strokeWidth ?? 1,
    opacity: input.opacity ?? 100,
    fontFamily: input.fontFamily ?? 'sans',
    fontSize: input.fontSize ?? 'md',
    textAlign: input.textAlign ?? 'left',
    zIndex: input.zIndex ?? 0,
    locked: input.locked ?? false,
    groupId: input.groupId ?? null,
    imageUrl: input.imageUrl ?? null,
    codeLang: input.codeLang ?? null,
    tableColumns: input.tableColumns ?? [],
    reactions: input.reactions ?? {},
    reactors: input.reactors ?? {},
    sysMeta: input.sysMeta ?? null,
    customType: input.customType ?? null,
    linkedBoardId: input.linkedBoardId ?? null,
    modelId: input.modelId ?? null,
    hidden: input.hidden ?? false,
    masterId: input.masterId ?? null,
    createdBy: input.createdBy ?? actor,
    updatedAt: nowIso(),
  };
}

function buildEdge(boardId: string, input: CreateEdgeInput, actor: string): ConnectionEdge {
  return {
    id: input.id ?? randomUUID(),
    boardId,
    source: input.source,
    target: input.target,
    label: input.label ?? '',
    whatFlows: input.whatFlows ?? '',
    description: input.description ?? '',
    outcome: input.outcome ?? '',
    type: input.type ?? 'custom',
    direction: input.direction ?? 'one-way',
    style: input.style ?? 'solid',
    color: input.color ?? null,
    controlPoint: input.controlPoint ?? null,
    sourceAnchor: input.sourceAnchor ?? null,
    targetAnchor: input.targetAnchor ?? null,
    routing: input.routing ?? null,
    waypoints: input.waypoints ?? null,
    customType: input.customType ?? null,
    via: input.via ?? null,
    locked: input.locked ?? false,
    createdBy: input.createdBy ?? actor,
    updatedAt: nowIso(),
  };
}

const NODE_COLUMNS = [
  'id', 'board_id', 'title', 'one_liner', 'description', 'inputs', 'outputs', 'metrics', 'outcome',
  'category', 'color', 'icon', 'pos_x', 'pos_y', 'tags', 'props', 'created_by', 'updated_at',
] as const satisfies ReadonlyArray<keyof NodeRow>;

const EDGE_COLUMNS = [
  'id', 'board_id', 'source', 'target', 'label', 'what_flows', 'description', 'outcome', 'type',
  'direction', 'style', 'color', 'control_x', 'control_y', 'props', 'created_by', 'updated_at',
] as const satisfies ReadonlyArray<keyof EdgeRow>;

function rowValues<Row>(row: Row, columns: ReadonlyArray<keyof Row>): SqlValue[] {
  return columns.map((column) => (row[column] ?? null) as SqlValue);
}

function insertSql(table: string, columns: readonly string[]): string {
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
}

function updateSql(table: string, columns: readonly string[]): string {
  const assignments = columns
    .filter((column) => column !== 'id' && column !== 'board_id')
    .map((column) => `${column} = ?`)
    .join(', ');
  return `UPDATE ${table} SET ${assignments} WHERE id = ?`;
}

function updateValues<Row extends { id: string }>(
  row: Row,
  columns: ReadonlyArray<keyof Row>,
): SqlValue[] {
  const values = columns
    .filter((column) => column !== 'id' && column !== 'board_id')
    .map((column) => (row[column] ?? null) as SqlValue);
  return [...values, row.id];
}

const INSERT_NODE_SQL = insertSql('nodes', NODE_COLUMNS);
const UPDATE_NODE_SQL = updateSql('nodes', NODE_COLUMNS);
const INSERT_EDGE_SQL = insertSql('edges', EDGE_COLUMNS);
const UPDATE_EDGE_SQL = updateSql('edges', EDGE_COLUMNS);

/** Result of one bulk save. `skipped` changes referred to things someone else deleted meanwhile. */
export interface SaveChangesResult {
  added: number;
  changed: number;
  removed: number;
  skipped: number;
  /** Text fields someone else had also changed; both edits were merged into the saved text. */
  textMerged: number;
  /** Text fields where two people's edits overlapped and this save's text won. */
  textConflicts: number;
}

/** Merges concurrent text edits into `patch` (in place) and counts them in `result`. */
function mergeTextFields(
  patch: Record<string, unknown>,
  base: Record<string, string> | undefined,
  current: Record<string, unknown>,
  result: SaveChangesResult,
): void {
  for (const [key, baseValue] of Object.entries(base ?? {})) {
    const mine = patch[key];
    const theirs = current[key];
    if (typeof mine !== 'string' || typeof theirs !== 'string') {
      continue;
    }
    if (theirs === baseValue || theirs === mine) {
      continue;
    }
    const merge = mergeText(baseValue, mine, theirs);
    patch[key] = merge.text;
    if (merge.merged) {
      result.textMerged += 1;
    } else {
      result.textConflicts += 1;
    }
  }
}

const JSON_IDS = 'SELECT value FROM json_each(?)';

/** Which sheets a listing returns. */
export type BoardListScope =
  /** No accounts: sheets without an owner (local / legacy server mode). */
  | { kind: 'open' }
  /** A signed-in person: their own sheets, plus those shared with their (verified) email. */
  | { kind: 'user'; userId: string; email: string | null };

/** All data access for boards, nodes and edges, through the database-neutral SqlDatabase. */
export class BoardRepository {
  readonly db: SqlDatabase;

  constructor(db: SqlDatabase) {
    this.db = db;
  }

  async isEmpty(): Promise<boolean> {
    const row = await this.db.first<{ count: number }>('SELECT COUNT(*) AS count FROM boards');
    return (row?.count ?? 0) === 0;
  }

  async deleteEverything(): Promise<void> {
    await this.db.batch([
      { sql: 'DELETE FROM board_members' },
      { sql: 'DELETE FROM edges' },
      { sql: 'DELETE FROM nodes' },
      { sql: 'DELETE FROM boards' },
    ]);
  }

  /* ---------- Boards ---------- */

  async listBoards(scope: BoardListScope = { kind: 'open' }): Promise<BoardSummary[]> {
    const counts = `
      (SELECT COUNT(*) FROM nodes n WHERE n.board_id = b.id) AS node_count,
      (SELECT COUNT(*) FROM edges e WHERE e.board_id = b.id) AS edge_count`;
    let rows: Array<BoardSummaryRow & { role: BoardSummary['role'] | null }>;
    if (scope.kind === 'open') {
      rows = await this.db.all(
        `SELECT b.*, ${counts}, NULL AS role FROM boards b
         WHERE b.owner_id IS NULL ORDER BY b.created_at ASC`,
      );
    } else {
      rows = await this.db.all(
        `SELECT b.*, ${counts},
           CASE WHEN b.owner_id = ? THEN 'owner' ELSE m.role END AS role
         FROM boards b
         LEFT JOIN board_members m ON m.board_id = b.id AND m.email = ?
         WHERE b.owner_id = ? OR m.email IS NOT NULL
         ORDER BY b.created_at ASC`,
        [scope.userId, scope.email ?? '', scope.userId],
      );
    }

    return rows.map((row) => {
      const meta = readBoardMeta(row.meta);
      return {
        id: row.id,
        name: row.name,
        description: row.description,
        tabColor: meta.tabColor,
        folder: meta.folder,
        locked: meta.locked,
        draftOf: meta.draftOf,
        nodeCount: row.node_count,
        edgeCount: row.edge_count,
        ...(row.role ? { role: row.role } : {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  async getBoard(boardId: string): Promise<Board> {
    const row = await this.db.first<BoardRow>('SELECT * FROM boards WHERE id = ?', [boardId]);
    if (!row) {
      throw notFound('Board', boardId);
    }

    const nodeRows = await this.db.all<NodeRow>(
      'SELECT * FROM nodes WHERE board_id = ? ORDER BY rowid ASC',
      [boardId],
    );
    const edgeRows = await this.db.all<EdgeRow>(
      'SELECT * FROM edges WHERE board_id = ? ORDER BY rowid ASC',
      [boardId],
    );

    return {
      id: row.id,
      name: row.name,
      description: row.description,
      ...readBoardMeta(row.meta),
      stories: parseJsonArray<Story>(row.stories),
      comments: parseJsonArray<BoardComment>(row.comments ?? '[]'),
      nodes: nodeRows.map(toNode),
      edges: edgeRows.map(toEdge),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async getBoardName(boardId: string): Promise<string> {
    const row = await this.db.first<{ name: string }>('SELECT name FROM boards WHERE id = ?', [boardId]);
    if (!row) {
      throw notFound('Board', boardId);
    }
    return row.name;
  }

  /** Owner of a sheet (null = open sheet), or throws 404 when it does not exist. */
  async getBoardOwner(boardId: string): Promise<string | null> {
    const row = await this.db.first<{ owner_id: string | null }>(
      'SELECT owner_id FROM boards WHERE id = ?',
      [boardId],
    );
    if (!row) {
      throw notFound('Board', boardId);
    }
    return row.owner_id ?? null;
  }

  /** Makes an open (no-owner) sheet belong to someone, e.g. when they first share it. */
  async claimOpenBoard(boardId: string, ownerId: string): Promise<void> {
    await this.db.run('UPDATE boards SET owner_id = ? WHERE id = ? AND owner_id IS NULL', [
      ownerId,
      boardId,
    ]);
  }

  /**
   * Creates a board. When nodes/edges are supplied (import or seed) every id is re-generated
   * so the same file can be imported many times; edges and story steps are re-wired. Everything
   * is written in one atomic batch.
   */
  async createBoard(
    input: CreateBoardInput,
    actor: string,
    ownerId: string | null = null,
  ): Promise<Board> {
    const boardId = randomUUID();
    const timestamp = nowIso();
    const nodeIdMap = new Map<string, string>();
    const edgeIdMap = new Map<string, string>();

    const importNodes = input.nodes ?? [];
    const importEdges = input.edges ?? [];

    for (const node of importNodes) {
      nodeIdMap.set(node.id, randomUUID());
    }

    const nodeRows = importNodes.map((node) =>
      rowValues(
        nodeToRow(buildNode(boardId, { ...node, id: nodeIdMap.get(node.id) as string }, actor)),
        NODE_COLUMNS,
      ),
    );
    const edgeRows = importEdges.map((edge) => {
      const source = nodeIdMap.get(edge.source);
      const target = nodeIdMap.get(edge.target);
      if (!source || !target) {
        throw new HttpError(
          400,
          `Edge "${edge.label ?? edge.id ?? ''}" points to a node that is not in the board.`,
        );
      }
      const newId = randomUUID();
      if (edge.id) {
        edgeIdMap.set(edge.id, newId);
      }
      return rowValues(
        edgeToRow(buildEdge(boardId, { ...edge, id: newId, source, target }, actor)),
        EDGE_COLUMNS,
      );
    });

    const stories = remapStories(input.stories ?? [], nodeIdMap, edgeIdMap);
    const comments = (input.comments ?? []).map((comment) => {
      let targetId = comment.targetId;
      if (targetId && comment.targetType === 'node') targetId = nodeIdMap.get(targetId) ?? targetId;
      if (targetId && comment.targetType === 'edge') targetId = edgeIdMap.get(targetId) ?? targetId;
      return { ...comment, id: randomUUID(), targetId };
    });

    const statements: SqlStatement[] = [
      {
        sql: `INSERT INTO boards (id, name, description, stories, comments, meta, owner_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          boardId,
          input.name,
          input.description ?? '',
          JSON.stringify(stories),
          JSON.stringify(comments),
          JSON.stringify({
            tabColor: input.tabColor ?? null,
            folder: input.folder ?? null,
            locked: input.locked ?? false,
            freehandStrokes: input.freehandStrokes ?? [],
            versions: [],
            customNodeTypes: input.customNodeTypes ?? [],
            customEdgeTypes: input.customEdgeTypes ?? [],
            healthRules: input.healthRules ?? [],
            perspectives: input.perspectives ?? [],
            decisions: input.decisions ?? [],
            tagStyles: input.tagStyles ?? [],
            draftOf: input.draftOf ?? null,
          } satisfies BoardMeta),
          ownerId,
          timestamp,
          timestamp,
        ],
      },
    ];
    if (nodeRows.length > 0) {
      statements.push(this.db.insertMany('nodes', NODE_COLUMNS, nodeRows));
    }
    if (edgeRows.length > 0) {
      statements.push(this.db.insertMany('edges', EDGE_COLUMNS, edgeRows));
    }
    await this.db.batch(statements);
    return this.getBoard(boardId);
  }

  async updateBoard(boardId: string, patch: UpdateBoardInput): Promise<Board> {
    const current = await this.getBoard(boardId);
    const meta: BoardMeta = {
      tabColor: patch.tabColor !== undefined ? patch.tabColor : current.tabColor,
      folder: patch.folder !== undefined ? patch.folder : current.folder,
      locked: patch.locked ?? current.locked,
      freehandStrokes: patch.freehandStrokes ?? current.freehandStrokes,
      versions: patch.versions ?? current.versions,
      customNodeTypes: patch.customNodeTypes ?? current.customNodeTypes,
      customEdgeTypes: patch.customEdgeTypes ?? current.customEdgeTypes,
      healthRules: patch.healthRules ?? current.healthRules,
      perspectives: patch.perspectives ?? current.perspectives,
      decisions: patch.decisions ?? current.decisions,
      tagStyles: patch.tagStyles ?? current.tagStyles,
      draftOf: patch.draftOf !== undefined ? patch.draftOf : current.draftOf,
      votingSession:
        patch.votingSession !== undefined ? patch.votingSession : current.votingSession,
    };
    await this.db.run(
      'UPDATE boards SET name = ?, description = ?, stories = ?, comments = ?, meta = ?, updated_at = ? WHERE id = ?',
      [
        patch.name ?? current.name,
        patch.description ?? current.description,
        JSON.stringify(patch.stories ?? current.stories),
        JSON.stringify(patch.comments ?? current.comments),
        JSON.stringify(meta),
        nowIso(),
        boardId,
      ],
    );
    return this.getBoard(boardId);
  }

  private async readComments(boardId: string): Promise<BoardComment[]> {
    const row = await this.db.first<{ comments: string }>(
      'SELECT comments FROM boards WHERE id = ?',
      [boardId],
    );
    if (!row) {
      throw notFound('Board', boardId);
    }
    return parseJsonArray<BoardComment>(row.comments ?? '[]');
  }

  private async writeComments(boardId: string, comments: BoardComment[]): Promise<void> {
    await this.db.run('UPDATE boards SET comments = ?, updated_at = ? WHERE id = ?', [
      JSON.stringify(comments),
      nowIso(),
      boardId,
    ]);
  }

  async addComment(boardId: string, input: CreateCommentInput, actor: string): Promise<BoardComment> {
    const current = await this.readComments(boardId);
    // Keeps the canvas spot and reply thread too (see buildBoardComment).
    const comment = buildBoardComment(current, input, {
      id: randomUUID(),
      author: input.author.trim() || actor || 'Reviewer',
      createdAt: nowIso(),
    });
    await this.writeComments(boardId, [...current, comment]);
    return comment;
  }

  async updateComment(
    boardId: string,
    commentId: string,
    patch: UpdateCommentInput,
  ): Promise<BoardComment> {
    const current = await this.readComments(boardId);
    const existing = current.find((c) => c.id === commentId);
    if (!existing) {
      throw notFound('Comment', commentId);
    }
    const updated: BoardComment = { ...existing, ...patch };
    await this.writeComments(
      boardId,
      current.map((c) => (c.id === commentId ? updated : c)),
    );
    return updated;
  }

  async deleteComment(boardId: string, commentId: string): Promise<void> {
    const current = await this.readComments(boardId);
    if (!current.some((c) => c.id === commentId)) {
      throw notFound('Comment', commentId);
    }
    // Deleting the first comment of a thread deletes its replies too.
    const nextComments = withoutCommentThread(current, commentId);
    if (nextComments.length === current.length) {
      throw notFound('Comment', commentId);
    }
    await this.writeComments(boardId, nextComments);
  }

  async deleteBoard(boardId: string): Promise<void> {
    const result = await this.db.run('DELETE FROM boards WHERE id = ?', [boardId]);
    if (result.changes === 0) {
      throw notFound('Board', boardId);
    }
  }

  /* ---------- Bulk save (one request per autosave) ---------- */

  /**
   * Applies every node/edge change of one autosave in a single atomic batch of a few statements,
   * however many items changed. Retried creates are idempotent; updates/deletes of items someone
   * else deleted, and edges whose node is gone, are skipped and counted.
   */
  async applyChanges(
    boardId: string,
    input: SaveChangesInput,
    actor: string,
  ): Promise<SaveChangesResult> {
    await this.assertBoardExists(boardId);
    const nodeOps = input.nodes ?? {};
    const edgeOps = input.edges ?? {};
    const result: SaveChangesResult = {
      added: 0,
      changed: 0,
      removed: 0,
      skipped: 0,
      textMerged: 0,
      textConflicts: 0,
    };

    const nodeIds = [
      ...(nodeOps.create ?? []).map((node) => node.id),
      ...(nodeOps.update ?? []).map((update) => update.id),
      ...(edgeOps.create ?? []).flatMap((edge) => [edge.source, edge.target]),
      ...(edgeOps.update ?? []).flatMap((update) =>
        [update.patch.source, update.patch.target].filter((id): id is string => Boolean(id)),
      ),
    ];
    const edgeIds = [
      ...(edgeOps.create ?? []).map((edge) => edge.id),
      ...(edgeOps.update ?? []).map((update) => update.id),
    ];
    const existingNodes = nodeIds.length
      ? await this.db.all<NodeRow>(`SELECT * FROM nodes WHERE id IN (${JSON_IDS})`, [
          JSON.stringify([...new Set(nodeIds)]),
        ])
      : [];
    const existingEdges = edgeIds.length
      ? await this.db.all<EdgeRow>(`SELECT * FROM edges WHERE id IN (${JSON_IDS})`, [
          JSON.stringify([...new Set(edgeIds)]),
        ])
      : [];
    const nodesById = new Map(existingNodes.map((row) => [row.id, row]));
    const edgesById = new Map(existingEdges.map((row) => [row.id, row]));
    const assertSameBoard = (row: { board_id: string } | undefined, kind: string, id: string) => {
      if (row && row.board_id !== boardId) {
        throw new HttpError(409, `A ${kind} with id "${id}" already exists on another board.`);
      }
    };

    // Nodes on this board once the save is applied, for checking edge endpoints.
    const deletedNodeIds = new Set(nodeOps.delete ?? []);
    const liveNodeIds = new Set(
      existingNodes.filter((row) => row.board_id === boardId).map((row) => row.id),
    );

    const nodeRows: SqlValue[][] = [];
    for (const input of nodeOps.create ?? []) {
      assertSameBoard(nodesById.get(input.id), 'node', input.id);
      nodeRows.push(rowValues(nodeToRow(buildNode(boardId, input, actor)), NODE_COLUMNS));
      liveNodeIds.add(input.id);
      result.added += 1;
    }
    for (const update of nodeOps.update ?? []) {
      const row = nodesById.get(update.id);
      if (!row || row.board_id !== boardId) {
        result.skipped += 1;
        continue;
      }
      const current = toNode(row);
      const patch: Record<string, unknown> = { ...update.patch };
      mergeTextFields(patch, update.base, current as unknown as Record<string, unknown>, result);
      const updated: RoleNode = { ...current, ...(patch as UpdateNodeInput), updatedAt: nowIso() };
      nodeRows.push(rowValues(nodeToRow(updated), NODE_COLUMNS));
      result.changed += 1;
    }
    for (const id of deletedNodeIds) {
      liveNodeIds.delete(id);
    }

    const edgeRows: SqlValue[][] = [];
    for (const input of edgeOps.create ?? []) {
      assertSameBoard(edgesById.get(input.id), 'edge', input.id);
      if (!liveNodeIds.has(input.source) || !liveNodeIds.has(input.target)) {
        result.skipped += 1;
        continue;
      }
      edgeRows.push(rowValues(edgeToRow(buildEdge(boardId, input, actor)), EDGE_COLUMNS));
      result.added += 1;
    }
    for (const update of edgeOps.update ?? []) {
      const row = edgesById.get(update.id);
      if (!row || row.board_id !== boardId) {
        result.skipped += 1;
        continue;
      }
      const current = toEdge(row);
      const patch: Record<string, unknown> = { ...update.patch };
      mergeTextFields(patch, update.base, current as unknown as Record<string, unknown>, result);
      const updated: ConnectionEdge = { ...current, ...(patch as UpdateEdgeInput), updatedAt: nowIso() };
      // Unchanged endpoints still exist (deleting a node deletes its edges); moved ones are checked.
      const movedTo = [update.patch.source, update.patch.target].filter(Boolean) as string[];
      if (movedTo.some((id) => !liveNodeIds.has(id))) {
        result.skipped += 1;
        continue;
      }
      edgeRows.push(rowValues(edgeToRow(updated), EDGE_COLUMNS));
      result.changed += 1;
    }

    const statements: SqlStatement[] = [];
    if (nodeRows.length > 0) {
      statements.push(this.db.upsertMany('nodes', NODE_COLUMNS, nodeRows, 'id', ['board_id']));
    }
    if ((edgeOps.delete ?? []).length > 0) {
      statements.push({
        sql: `DELETE FROM edges WHERE board_id = ? AND id IN (${JSON_IDS})`,
        params: [boardId, JSON.stringify(edgeOps.delete)],
      });
      result.removed += edgeOps.delete?.length ?? 0;
    }
    if (edgeRows.length > 0) {
      statements.push(this.db.upsertMany('edges', EDGE_COLUMNS, edgeRows, 'id', ['board_id']));
    }
    if (deletedNodeIds.size > 0) {
      statements.push({
        sql: `DELETE FROM nodes WHERE board_id = ? AND id IN (${JSON_IDS})`,
        params: [boardId, JSON.stringify([...deletedNodeIds])],
      });
      result.removed += deletedNodeIds.size;
    }
    if (statements.length > 0) {
      statements.push(this.touchBoardStatement(boardId));
      await this.db.batch(statements);
    }
    return result;
  }

  /* ---------- Ownership ---------- */

  /**
   * Hands a sheet to another account. The new owner stops being a member; the previous owner
   * stays on as an editor (they can leave or be removed afterwards).
   */
  async transferOwnership(
    boardId: string,
    previousOwnerEmail: string,
    newOwner: { id: string; email: string },
    addedBy: string,
  ): Promise<void> {
    await this.db.batch([
      { sql: 'UPDATE boards SET owner_id = ?, updated_at = ? WHERE id = ?', params: [newOwner.id, nowIso(), boardId] },
      { sql: 'DELETE FROM board_members WHERE board_id = ? AND email = ?', params: [boardId, newOwner.email] },
      {
        sql: `INSERT INTO board_members (board_id, email, role, added_by, added_at) VALUES (?, ?, 'edit', ?, ?)
              ON CONFLICT (board_id, email) DO UPDATE SET role = 'edit'`,
        params: [boardId, previousOwnerEmail, addedBy, nowIso()],
      },
    ]);
  }

  private touchBoardStatement(boardId: string): SqlStatement {
    return { sql: 'UPDATE boards SET updated_at = ? WHERE id = ?', params: [nowIso(), boardId] };
  }

  private async assertBoardExists(boardId: string): Promise<void> {
    const row = await this.db.first('SELECT id FROM boards WHERE id = ?', [boardId]);
    if (!row) {
      throw notFound('Board', boardId);
    }
  }

  /* ---------- Nodes ---------- */

  async getNode(nodeId: string): Promise<RoleNode> {
    const row = await this.db.first<NodeRow>('SELECT * FROM nodes WHERE id = ?', [nodeId]);
    if (!row) {
      throw notFound('Node', nodeId);
    }
    return toNode(row);
  }

  /** Board a node belongs to (for access checks), or throws 404. */
  async getNodeBoardId(nodeId: string): Promise<string> {
    const row = await this.db.first<{ board_id: string }>(
      'SELECT board_id FROM nodes WHERE id = ?',
      [nodeId],
    );
    if (!row) {
      throw notFound('Node', nodeId);
    }
    return row.board_id;
  }

  async createNode(boardId: string, input: CreateNodeInput, actor: string): Promise<RoleNode> {
    await this.assertBoardExists(boardId);
    if (input.id && (await this.db.first('SELECT id FROM nodes WHERE id = ?', [input.id]))) {
      throw new HttpError(409, `A node with id "${input.id}" already exists.`);
    }
    const node = buildNode(boardId, input, actor);
    await this.db.batch([
      { sql: INSERT_NODE_SQL, params: rowValues(nodeToRow(node), NODE_COLUMNS) },
      this.touchBoardStatement(boardId),
    ]);
    return node;
  }

  async updateNode(nodeId: string, patch: UpdateNodeInput): Promise<RoleNode> {
    const current = await this.getNode(nodeId);
    const updated: RoleNode = { ...current, ...patch, updatedAt: nowIso() };
    await this.db.batch([
      { sql: UPDATE_NODE_SQL, params: updateValues(nodeToRow(updated), NODE_COLUMNS) },
      this.touchBoardStatement(updated.boardId),
    ]);
    return updated;
  }

  /** Deletes the node (connected edges are removed by ON DELETE CASCADE). Returns its board id. */
  async deleteNode(nodeId: string): Promise<string> {
    const boardId = await this.getNodeBoardId(nodeId);
    await this.db.batch([
      { sql: 'DELETE FROM nodes WHERE id = ?', params: [nodeId] },
      this.touchBoardStatement(boardId),
    ]);
    return boardId;
  }

  /* ---------- Edges ---------- */

  async getEdge(edgeId: string): Promise<ConnectionEdge> {
    const row = await this.db.first<EdgeRow>('SELECT * FROM edges WHERE id = ?', [edgeId]);
    if (!row) {
      throw notFound('Edge', edgeId);
    }
    return toEdge(row);
  }

  /** Board an edge belongs to (for access checks), or throws 404. */
  async getEdgeBoardId(edgeId: string): Promise<string> {
    const row = await this.db.first<{ board_id: string }>(
      'SELECT board_id FROM edges WHERE id = ?',
      [edgeId],
    );
    if (!row) {
      throw notFound('Edge', edgeId);
    }
    return row.board_id;
  }

  async createEdge(boardId: string, input: CreateEdgeInput, actor: string): Promise<ConnectionEdge> {
    await this.assertBoardExists(boardId);
    if (input.id && (await this.db.first('SELECT id FROM edges WHERE id = ?', [input.id]))) {
      throw new HttpError(409, `An edge with id "${input.id}" already exists.`);
    }
    await this.assertNodesInBoard([input.source, input.target], boardId);
    const edge = buildEdge(boardId, input, actor);
    await this.db.batch([
      { sql: INSERT_EDGE_SQL, params: rowValues(edgeToRow(edge), EDGE_COLUMNS) },
      this.touchBoardStatement(boardId),
    ]);
    return edge;
  }

  async updateEdge(edgeId: string, patch: UpdateEdgeInput): Promise<ConnectionEdge> {
    const current = await this.getEdge(edgeId);
    const updated: ConnectionEdge = { ...current, ...patch, updatedAt: nowIso() };
    if (updated.source !== current.source || updated.target !== current.target) {
      await this.assertNodesInBoard([updated.source, updated.target], updated.boardId);
    }
    await this.db.batch([
      { sql: UPDATE_EDGE_SQL, params: updateValues(edgeToRow(updated), EDGE_COLUMNS) },
      this.touchBoardStatement(updated.boardId),
    ]);
    return updated;
  }

  async deleteEdge(edgeId: string): Promise<string> {
    const boardId = await this.getEdgeBoardId(edgeId);
    await this.db.batch([
      { sql: 'DELETE FROM edges WHERE id = ?', params: [edgeId] },
      this.touchBoardStatement(boardId),
    ]);
    return boardId;
  }

  private async assertNodesInBoard(nodeIds: string[], boardId: string): Promise<void> {
    const unique = [...new Set(nodeIds)];
    const rows = await this.db.all<{ id: string }>(
      `SELECT id FROM nodes WHERE board_id = ? AND id IN (${unique.map(() => '?').join(', ')})`,
      [boardId, ...unique],
    );
    const found = new Set(rows.map((row) => row.id));
    const missing = unique.find((id) => !found.has(id));
    if (missing) {
      throw new HttpError(400, `Node "${missing}" does not exist on this board.`);
    }
  }
}

function remapStories(
  stories: Story[],
  nodeIdMap: Map<string, string>,
  edgeIdMap: Map<string, string>,
): Story[] {
  return stories.map((story) => ({
    ...story,
    id: randomUUID(),
    steps: story.steps
      .map((step) => {
        const idMap = step.targetType === 'node' ? nodeIdMap : edgeIdMap;
        const targetId = idMap.get(step.targetId);
        if (!targetId) {
          return null;
        }
        return { ...step, id: randomUUID(), targetId };
      })
      .filter((step): step is NonNullable<typeof step> => step !== null),
  }));
}
