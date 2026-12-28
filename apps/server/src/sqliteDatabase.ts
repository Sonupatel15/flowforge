import fs from 'node:fs';
import path from 'node:path';

import {
  type SqlDatabase,
  sqliteInsertMany,
  sqliteUpsertMany,
  type SqlStatement,
  type SqlValue,
} from '@flowforge/backend';
import Database from 'better-sqlite3';

/** A local SQLite file (or :memory:) behind the database-neutral SqlDatabase interface. */
export class SqliteDatabase implements SqlDatabase {
  readonly raw: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.raw = new Database(dbPath);
    if (dbPath !== ':memory:') {
      this.raw.pragma('journal_mode = WAL');
    }
    this.raw.pragma('foreign_keys = ON');
  }

  async all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return this.raw.prepare(sql).all(...params) as T[];
  }

  async first<T>(sql: string, params: SqlValue[] = []): Promise<T | null> {
    return (this.raw.prepare(sql).get(...params) as T | undefined) ?? null;
  }

  async run(sql: string, params: SqlValue[] = []): Promise<{ changes: number }> {
    const statement = this.raw.prepare(sql);
    // PRAGMA and similar statements return rows; better-sqlite3 refuses run() for those.
    if (statement.reader) {
      statement.all(...params);
      return { changes: 0 };
    }
    return { changes: statement.run(...params).changes };
  }

  async batch(statements: SqlStatement[]): Promise<void> {
    const runAll = this.raw.transaction(() => {
      for (const statement of statements) {
        this.raw.prepare(statement.sql).run(...(statement.params ?? []));
      }
    });
    runAll();
  }

  insertMany(table: string, columns: readonly string[], rows: SqlValue[][]): SqlStatement {
    return sqliteInsertMany(table, columns, rows);
  }
  upsertMany(
    table: string,
    columns: readonly string[],
    rows: SqlValue[][],
    key: string,
    keep?: readonly string[],
  ): SqlStatement {
    return sqliteUpsertMany(table, columns, rows, key, keep);
  }


  close(): void {
    this.raw.close();
  }
}
