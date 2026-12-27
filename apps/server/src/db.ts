import fs from 'node:fs';
import path from 'node:path';

import Database from 'better-sqlite3';

export type SqliteDatabase = Database.Database;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS boards (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  stories     TEXT NOT NULL DEFAULT '[]',
  comments    TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
  id          TEXT PRIMARY KEY,
  board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title       TEXT NOT NULL,
  one_liner   TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  inputs      TEXT NOT NULL DEFAULT '[]',
  outputs     TEXT NOT NULL DEFAULT '[]',
  metrics     TEXT NOT NULL DEFAULT '[]',
  outcome     TEXT NOT NULL DEFAULT '',
  category    TEXT NOT NULL DEFAULT 'custom',
  color       TEXT,
  icon        TEXT NOT NULL DEFAULT 'Circle',
  pos_x       REAL NOT NULL DEFAULT 0,
  pos_y       REAL NOT NULL DEFAULT 0,
  tags        TEXT NOT NULL DEFAULT '[]',
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS edges (
  id          TEXT PRIMARY KEY,
  board_id    TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  source      TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  target      TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  label       TEXT NOT NULL DEFAULT '',
  what_flows  TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  outcome     TEXT NOT NULL DEFAULT '',
  type        TEXT NOT NULL DEFAULT 'custom',
  direction   TEXT NOT NULL DEFAULT 'one-way',
  style       TEXT NOT NULL DEFAULT 'solid',
  color       TEXT,
  control_x   REAL,
  control_y   REAL,
  created_by  TEXT NOT NULL DEFAULT '',
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nodes_board ON nodes(board_id);
CREATE INDEX IF NOT EXISTS idx_edges_board ON edges(board_id);
`;

function ensureColumn(db: SqliteDatabase, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((col) => col.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function openDatabase(dbPath: string): SqliteDatabase {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath);
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  ensureColumn(db, 'boards', 'comments', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'nodes', 'metrics', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn(db, 'edges', 'color', 'TEXT');
  ensureColumn(db, 'edges', 'control_x', 'REAL');
  ensureColumn(db, 'edges', 'control_y', 'REAL');
  // JSON blobs for every field without its own column (shape, styling, capacity, anchors,
  // sheet settings…), so server mode keeps exactly what browser mode keeps.
  ensureColumn(db, 'boards', 'meta', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'nodes', 'props', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, 'edges', 'props', "TEXT NOT NULL DEFAULT '{}'");
  return db;
}
