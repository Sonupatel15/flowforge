import type { BoardActivity, BoardActivityAction } from '@flowforge/shared';

import type { SqlDatabase } from './db/types.js';

type Detail = BoardActivity['detail'];

export interface ActivityActor {
  id: string | null;
  name: string;
}

interface ActivityRow {
  id: string;
  actor_name: string;
  action: BoardActivityAction;
  detail: string;
  created_at: string;
  updated_at: string;
}

/** Edits by the same person within this window are counted in one "edited" entry. */
const EDIT_COALESCE_MS = 10 * 60 * 1000;
/** Entries kept per sheet; older ones are dropped. */
const MAX_ENTRIES_PER_BOARD = 500;

function parseDetail(raw: string): Detail {
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Detail) : {};
  } catch {
    return {};
  }
}

/** Who changed or shared each sheet, and when. */
export class ActivityRepository {
  private readonly db: SqlDatabase;

  constructor(db: SqlDatabase) {
    this.db = db;
  }

  async record(
    boardId: string,
    actor: ActivityActor,
    action: BoardActivityAction,
    detail: Detail = {},
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db.batch([
      {
        sql: `INSERT INTO board_activity (id, board_id, actor_id, actor_name, action, detail, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [crypto.randomUUID(), boardId, actor.id, actor.name, action, JSON.stringify(detail), now, now],
      },
      {
        sql: `DELETE FROM board_activity WHERE board_id = ? AND id NOT IN (
                SELECT id FROM board_activity WHERE board_id = ? ORDER BY updated_at DESC LIMIT ?)`,
        params: [boardId, boardId, MAX_ENTRIES_PER_BOARD],
      },
    ]);
  }

  /** Adds to the actor's recent "edited" entry, or starts a new one. */
  async recordEdit(
    boardId: string,
    actor: ActivityActor,
    counts: { added: number; changed: number; removed: number },
  ): Promise<void> {
    if (counts.added + counts.changed + counts.removed === 0) {
      return;
    }
    const since = new Date(Date.now() - EDIT_COALESCE_MS).toISOString();
    const recent = await this.db.first<{ id: string; detail: string }>(
      `SELECT id, detail FROM board_activity
       WHERE board_id = ? AND action = 'edited' AND actor_name = ? AND COALESCE(actor_id, '') = ?
         AND updated_at > ?
       ORDER BY updated_at DESC LIMIT 1`,
      [boardId, actor.name, actor.id ?? '', since],
    );
    if (!recent) {
      await this.record(boardId, actor, 'edited', counts);
      return;
    }
    const previous = parseDetail(recent.detail);
    const total = (key: keyof typeof counts) => Number(previous[key] ?? 0) + counts[key];
    await this.db.run('UPDATE board_activity SET detail = ?, updated_at = ? WHERE id = ?', [
      JSON.stringify({ added: total('added'), changed: total('changed'), removed: total('removed') }),
      new Date().toISOString(),
      recent.id,
    ]);
  }

  async list(boardId: string, limit = 100): Promise<BoardActivity[]> {
    const rows = await this.db.all<ActivityRow>(
      `SELECT id, actor_name, action, detail, created_at, updated_at FROM board_activity
       WHERE board_id = ? ORDER BY updated_at DESC LIMIT ?`,
      [boardId, limit],
    );
    return rows.map((row) => ({
      id: row.id,
      actor: row.actor_name,
      action: row.action,
      detail: parseDetail(row.detail),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }
}
