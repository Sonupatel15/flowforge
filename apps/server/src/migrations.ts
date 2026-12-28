import fs from 'node:fs';
import path from 'node:path';

import type { SqliteDatabase } from './sqliteDatabase.js';

/**
 * Applies the SQL files in db/migrations to the local SQLite file, in name order, each once.
 * Applied files are recorded in `d1_migrations`, the table `wrangler d1 migrations apply` uses for
 * Cloudflare D1, so both environments follow the same files the same way.
 */

const MIGRATION_FILE = /^\d{4}_[\w-]+\.sql$/;

/** Columns that databases created by FlowForge before db/migrations existed may lack. */
const LEGACY_COLUMNS: Array<[table: string, column: string, definition: string]> = [
  ['boards', 'comments', "TEXT NOT NULL DEFAULT '[]'"],
  ['boards', 'meta', "TEXT NOT NULL DEFAULT '{}'"],
  ['boards', 'owner_id', 'TEXT'],
  ['nodes', 'metrics', "TEXT NOT NULL DEFAULT '[]'"],
  ['nodes', 'props', "TEXT NOT NULL DEFAULT '{}'"],
  ['edges', 'color', 'TEXT'],
  ['edges', 'control_x', 'REAL'],
  ['edges', 'control_y', 'REAL'],
  ['edges', 'props', "TEXT NOT NULL DEFAULT '{}'"],
];

function tableExists(db: SqliteDatabase, table: string): boolean {
  return Boolean(
    db.raw.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table),
  );
}

/** Brings a pre-migrations database up to what 0001_initial_schema.sql expects. */
function upgradeLegacyDatabase(db: SqliteDatabase): void {
  for (const [table, column, definition] of LEGACY_COLUMNS) {
    if (!tableExists(db, table)) {
      continue;
    }
    const columns = db.raw.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!columns.some((col) => col.name === column)) {
      db.raw.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
}

export function listMigrationFiles(migrationsDir: string): string[] {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations folder not found: ${migrationsDir}`);
  }
  return fs
    .readdirSync(migrationsDir)
    .filter((name) => MIGRATION_FILE.test(name))
    .sort();
}

/** Runs pending migrations; returns the names of the files it applied. */
export function applyMigrations(db: SqliteDatabase, migrationsDir: string): string[] {
  const isFresh = !tableExists(db, 'd1_migrations');
  db.raw.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT UNIQUE,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  if (isFresh) {
    upgradeLegacyDatabase(db);
  }

  const applied = new Set(
    (db.raw.prepare('SELECT name FROM d1_migrations').all() as Array<{ name: string }>).map(
      (row) => row.name,
    ),
  );
  const record = db.raw.prepare('INSERT INTO d1_migrations (name) VALUES (?)');
  const ran: string[] = [];
  for (const name of listMigrationFiles(migrationsDir)) {
    if (applied.has(name)) {
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
    db.raw.transaction(() => {
      db.raw.exec(sql);
      record.run(name);
    })();
    ran.push(name);
  }
  return ran;
}
