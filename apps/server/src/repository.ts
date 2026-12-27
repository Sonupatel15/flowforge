import { randomUUID } from 'node:crypto';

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
  Story,
  UpdateBoardInput,
  UpdateCommentInput,
  UpdateEdgeInput,
  UpdateNodeInput,
} from '@flowforge/shared';
import { DEFAULT_NODE_ICON } from '@flowforge/shared';

import type { SqliteDatabase } from './db.js';
import { HttpError, notFound } from './errors.js';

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
  | 'freehandStrokes'
  | 'versions'
  | 'customNodeTypes'
  | 'customEdgeTypes'
  | 'healthRules'
  | 'votingSession'
>;

function readBoardMeta(raw: string | undefined): BoardMeta {
  const meta = parseJsonObject(raw) as Partial<BoardMeta>;
  return {
    tabColor: meta.tabColor ?? null,
    folder: meta.folder ?? null,
    freehandStrokes: meta.freehandStrokes ?? [],
    versions: meta.versions ?? [],
    customNodeTypes: meta.customNodeTypes ?? [],
    customEdgeTypes: meta.customEdgeTypes ?? [],
    healthRules: meta.healthRules ?? [],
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
  'sourceAnchor' | 'targetAnchor' | 'routing' | 'waypoints' | 'customType'
>;

const DEFAULT_EDGE_PROPS: EdgeProps = {
  sourceAnchor: null,
  targetAnchor: null,
  routing: null,
  waypoints: null,
  customType: null,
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
    createdBy: input.createdBy ?? actor,
    updatedAt: nowIso(),
  };
}

const INSERT_NODE_SQL = `
  INSERT INTO nodes (id, board_id, title, one_liner, description, inputs, outputs, metrics, outcome, category,
                     color, icon, pos_x, pos_y, tags, props, created_by, updated_at)
  VALUES (@id, @board_id, @title, @one_liner, @description, @inputs, @outputs, @metrics, @outcome, @category,
          @color, @icon, @pos_x, @pos_y, @tags, @props, @created_by, @updated_at)`;

const UPDATE_NODE_SQL = `
  UPDATE nodes SET title = @title, one_liner = @one_liner, description = @description, inputs = @inputs,
    outputs = @outputs, metrics = @metrics, outcome = @outcome, category = @category, color = @color, icon = @icon,
    pos_x = @pos_x, pos_y = @pos_y, tags = @tags, props = @props, created_by = @created_by, updated_at = @updated_at
  WHERE id = @id`;

const INSERT_EDGE_SQL = `
  INSERT INTO edges (id, board_id, source, target, label, what_flows, description, outcome, type,
                     direction, style, color, control_x, control_y, props, created_by, updated_at)
  VALUES (@id, @board_id, @source, @target, @label, @what_flows, @description, @outcome, @type,
          @direction, @style, @color, @control_x, @control_y, @props, @created_by, @updated_at)`;

const UPDATE_EDGE_SQL = `
  UPDATE edges SET source = @source, target = @target, label = @label, what_flows = @what_flows,
    description = @description, outcome = @outcome, type = @type, direction = @direction,
    style = @style, color = @color, control_x = @control_x, control_y = @control_y,
    props = @props, created_by = @created_by, updated_at = @updated_at
  WHERE id = @id`;

/** All data access for boards, nodes and edges. Every method is synchronous (better-sqlite3). */
export class BoardRepository {
  private readonly db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.db = db;
  }

  isEmpty(): boolean {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM boards').get() as { count: number };
    return row.count === 0;
  }

  deleteEverything(): void {
    this.db.exec('DELETE FROM edges; DELETE FROM nodes; DELETE FROM boards;');
  }

  /* ---------- Boards ---------- */

  listBoards(): BoardSummary[] {
    const rows = this.db
      .prepare(
        `SELECT b.*,
           (SELECT COUNT(*) FROM nodes n WHERE n.board_id = b.id) AS node_count,
           (SELECT COUNT(*) FROM edges e WHERE e.board_id = b.id) AS edge_count
         FROM boards b ORDER BY b.created_at ASC`,
      )
      .all() as BoardSummaryRow[];

    return rows.map((row) => {
      const meta = readBoardMeta(row.meta);
      return {
      id: row.id,
      name: row.name,
      description: row.description,
      tabColor: meta.tabColor,
      folder: meta.folder,
      nodeCount: row.node_count,
      edgeCount: row.edge_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      };
    });
  }

  getBoard(boardId: string): Board {
    const row = this.db.prepare('SELECT * FROM boards WHERE id = ?').get(boardId) as
      BoardRow | undefined;
    if (!row) {
      throw notFound('Board', boardId);
    }

    const nodeRows = this.db
      .prepare('SELECT * FROM nodes WHERE board_id = ? ORDER BY rowid ASC')
      .all(boardId) as NodeRow[];
    const edgeRows = this.db
      .prepare('SELECT * FROM edges WHERE board_id = ? ORDER BY rowid ASC')
      .all(boardId) as EdgeRow[];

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

  /**
   * Creates a board. When nodes/edges are supplied (import or seed) every id is re-generated
   * so the same file can be imported many times; edges and story steps are re-wired.
   */
  createBoard(input: CreateBoardInput, actor: string): Board {
    const boardId = randomUUID();
    const timestamp = nowIso();
    const nodeIdMap = new Map<string, string>();
    const edgeIdMap = new Map<string, string>();

    const importNodes = input.nodes ?? [];
    const importEdges = input.edges ?? [];

    for (const node of importNodes) {
      nodeIdMap.set(node.id, randomUUID());
    }

    const create = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO boards (id, name, description, stories, meta, created_at, updated_at)
           VALUES (?, ?, ?, '[]', ?, ?, ?)`,
        )
        .run(
          boardId,
          input.name,
          input.description ?? '',
          JSON.stringify({
            tabColor: input.tabColor ?? null,
            folder: input.folder ?? null,
            freehandStrokes: input.freehandStrokes ?? [],
            versions: [],
            customNodeTypes: input.customNodeTypes ?? [],
            customEdgeTypes: input.customEdgeTypes ?? [],
            healthRules: input.healthRules ?? [],
          } satisfies BoardMeta),
          timestamp,
          timestamp,
        );

      const insertNode = this.db.prepare(INSERT_NODE_SQL);
      for (const node of importNodes) {
        const newId = nodeIdMap.get(node.id) as string;
        insertNode.run(nodeToRow(buildNode(boardId, { ...node, id: newId }, actor)));
      }

      const insertEdge = this.db.prepare(INSERT_EDGE_SQL);
      for (const edge of importEdges) {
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
        insertEdge.run(
          edgeToRow(buildEdge(boardId, { ...edge, id: newId, source, target }, actor)),
        );
      }

      const stories = remapStories(input.stories ?? [], nodeIdMap, edgeIdMap);
      const comments = (input.comments ?? []).map((comment) => {
        let targetId = comment.targetId;
        if (targetId && comment.targetType === 'node') targetId = nodeIdMap.get(targetId) ?? targetId;
        if (targetId && comment.targetType === 'edge') targetId = edgeIdMap.get(targetId) ?? targetId;
        return { ...comment, id: randomUUID(), targetId };
      });
      this.db
        .prepare('UPDATE boards SET stories = ?, comments = ? WHERE id = ?')
        .run(JSON.stringify(stories), JSON.stringify(comments), boardId);
    });

    create();
    return this.getBoard(boardId);
  }

  updateBoard(boardId: string, patch: UpdateBoardInput): Board {
    const current = this.getBoard(boardId);
    const meta: BoardMeta = {
      tabColor: patch.tabColor !== undefined ? patch.tabColor : current.tabColor,
      folder: patch.folder !== undefined ? patch.folder : current.folder,
      freehandStrokes: patch.freehandStrokes ?? current.freehandStrokes,
      versions: patch.versions ?? current.versions,
      customNodeTypes: patch.customNodeTypes ?? current.customNodeTypes,
      customEdgeTypes: patch.customEdgeTypes ?? current.customEdgeTypes,
      healthRules: patch.healthRules ?? current.healthRules,
      votingSession:
        patch.votingSession !== undefined ? patch.votingSession : current.votingSession,
    };
    this.db
      .prepare(
        'UPDATE boards SET name = ?, description = ?, stories = ?, comments = ?, meta = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        patch.name ?? current.name,
        patch.description ?? current.description,
        JSON.stringify(patch.stories ?? current.stories),
        JSON.stringify(patch.comments ?? current.comments),
        JSON.stringify(meta),
        nowIso(),
        boardId,
      );
    return this.getBoard(boardId);
  }

  addComment(boardId: string, input: CreateCommentInput, actor: string): BoardComment {
    const current = this.getBoard(boardId);
    const comment: BoardComment = {
      id: randomUUID(),
      targetType: input.targetType ?? 'board',
      targetId: input.targetId ?? null,
      author: input.author.trim() || actor || 'Reviewer',
      text: input.text.trim(),
      resolved: false,
      createdAt: nowIso(),
    };
    const nextComments = [...current.comments, comment];
    this.db
      .prepare('UPDATE boards SET comments = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(nextComments), nowIso(), boardId);
    return comment;
  }

  updateComment(boardId: string, commentId: string, patch: UpdateCommentInput): BoardComment {
    const current = this.getBoard(boardId);
    const existing = current.comments.find((c) => c.id === commentId);
    if (!existing) {
      throw notFound('Comment', commentId);
    }
    const updated: BoardComment = { ...existing, ...patch };
    const nextComments = current.comments.map((c) => (c.id === commentId ? updated : c));
    this.db
      .prepare('UPDATE boards SET comments = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(nextComments), nowIso(), boardId);
    return updated;
  }

  deleteComment(boardId: string, commentId: string): void {
    const current = this.getBoard(boardId);
    const nextComments = current.comments.filter((c) => c.id !== commentId);
    if (nextComments.length === current.comments.length) {
      throw notFound('Comment', commentId);
    }
    this.db
      .prepare('UPDATE boards SET comments = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(nextComments), nowIso(), boardId);
  }

  deleteBoard(boardId: string): void {
    const result = this.db.prepare('DELETE FROM boards WHERE id = ?').run(boardId);
    if (result.changes === 0) {
      throw notFound('Board', boardId);
    }
  }

  private touchBoard(boardId: string): void {
    this.db.prepare('UPDATE boards SET updated_at = ? WHERE id = ?').run(nowIso(), boardId);
  }

  private assertBoardExists(boardId: string): void {
    const row = this.db.prepare('SELECT id FROM boards WHERE id = ?').get(boardId);
    if (!row) {
      throw notFound('Board', boardId);
    }
  }

  /* ---------- Nodes ---------- */

  getNode(nodeId: string): RoleNode {
    const row = this.db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as
      NodeRow | undefined;
    if (!row) {
      throw notFound('Node', nodeId);
    }
    return toNode(row);
  }

  createNode(boardId: string, input: CreateNodeInput, actor: string): RoleNode {
    this.assertBoardExists(boardId);
    if (input.id && this.db.prepare('SELECT id FROM nodes WHERE id = ?').get(input.id)) {
      throw new HttpError(409, `A node with id "${input.id}" already exists.`);
    }
    const node = buildNode(boardId, input, actor);
    this.db.prepare(INSERT_NODE_SQL).run(nodeToRow(node));
    this.touchBoard(boardId);
    return node;
  }

  updateNode(nodeId: string, patch: UpdateNodeInput): RoleNode {
    const current = this.getNode(nodeId);
    const updated: RoleNode = { ...current, ...patch, updatedAt: nowIso() };
    this.db.prepare(UPDATE_NODE_SQL).run(nodeToRow(updated));
    this.touchBoard(updated.boardId);
    return updated;
  }

  /** Deletes the node (connected edges are removed by ON DELETE CASCADE). Returns its board id. */
  deleteNode(nodeId: string): string {
    const node = this.getNode(nodeId);
    this.db.prepare('DELETE FROM nodes WHERE id = ?').run(nodeId);
    this.touchBoard(node.boardId);
    return node.boardId;
  }

  /* ---------- Edges ---------- */

  getEdge(edgeId: string): ConnectionEdge {
    const row = this.db.prepare('SELECT * FROM edges WHERE id = ?').get(edgeId) as
      EdgeRow | undefined;
    if (!row) {
      throw notFound('Edge', edgeId);
    }
    return toEdge(row);
  }

  createEdge(boardId: string, input: CreateEdgeInput, actor: string): ConnectionEdge {
    this.assertBoardExists(boardId);
    if (input.id && this.db.prepare('SELECT id FROM edges WHERE id = ?').get(input.id)) {
      throw new HttpError(409, `An edge with id "${input.id}" already exists.`);
    }
    this.assertNodeInBoard(input.source, boardId);
    this.assertNodeInBoard(input.target, boardId);
    const edge = buildEdge(boardId, input, actor);
    this.db.prepare(INSERT_EDGE_SQL).run(edgeToRow(edge));
    this.touchBoard(boardId);
    return edge;
  }

  updateEdge(edgeId: string, patch: UpdateEdgeInput): ConnectionEdge {
    const current = this.getEdge(edgeId);
    const updated: ConnectionEdge = { ...current, ...patch, updatedAt: nowIso() };
    this.assertNodeInBoard(updated.source, updated.boardId);
    this.assertNodeInBoard(updated.target, updated.boardId);
    this.db.prepare(UPDATE_EDGE_SQL).run(edgeToRow(updated));
    this.touchBoard(updated.boardId);
    return updated;
  }

  deleteEdge(edgeId: string): string {
    const edge = this.getEdge(edgeId);
    this.db.prepare('DELETE FROM edges WHERE id = ?').run(edgeId);
    this.touchBoard(edge.boardId);
    return edge.boardId;
  }

  private assertNodeInBoard(nodeId: string, boardId: string): void {
    const row = this.db
      .prepare('SELECT id FROM nodes WHERE id = ? AND board_id = ?')
      .get(nodeId, boardId);
    if (!row) {
      throw new HttpError(400, `Node "${nodeId}" does not exist on this board.`);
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
