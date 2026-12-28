/**
 * The only contract the API has with a database.
 *
 * Every query in the backend goes through this interface, so moving to another database (Postgres,
 * MySQL, a managed AWS/GCP service…) means writing one adapter that implements it — routes and the
 * repository stay untouched. Statements use positional `?` placeholders; an adapter for a database
 * with another placeholder style (Postgres uses `$1, $2…`) rewrites them before running.
 *
 * Current adapters:
 *  - apps/server/src/sqliteDatabase.ts — local SQLite file via better-sqlite3 (Node)
 *  - apps/worker/src/d1Database.ts     — Cloudflare D1 (serverless SQLite)
 */

export type SqlValue = string | number | null;

export interface SqlStatement {
  sql: string;
  params?: SqlValue[];
}

export interface SqlRunResult {
  /** Rows inserted, updated or deleted. */
  changes: number;
}

export interface SqlDatabase {
  /** Rows of a SELECT. */
  all<T>(sql: string, params?: SqlValue[]): Promise<T[]>;
  /** First row of a SELECT, or null. */
  first<T>(sql: string, params?: SqlValue[]): Promise<T | null>;
  /** INSERT / UPDATE / DELETE / DDL. */
  run(sql: string, params?: SqlValue[]): Promise<SqlRunResult>;
  /** Runs the statements in order, atomically: all of them apply or none does. */
  batch(statements: SqlStatement[]): Promise<void>;
  /**
   * One statement that inserts any number of rows (for imports). Adapters pick the fastest form
   * their database supports, keeping the number of queries per request low (D1 limits it).
   */
  insertMany(table: string, columns: readonly string[], rows: SqlValue[][]): SqlStatement;
  /**
   * Like insertMany, but a row whose `key` column already exists replaces that row's other
   * columns except `keep` (Postgres/SQLite: INSERT … ON CONFLICT DO UPDATE).
   */
  upsertMany(
    table: string,
    columns: readonly string[],
    rows: SqlValue[][],
    key: string,
    keep?: readonly string[],
  ): SqlStatement;
}

/**
 * `insertMany` for SQLite-family databases (better-sqlite3, D1): every row travels in a single JSON
 * parameter and is expanded with `json_each`, so the row count never hits a bound-parameter limit.
 */
export function sqliteInsertMany(
  table: string,
  columns: readonly string[],
  rows: SqlValue[][],
): SqlStatement {
  const picks = columns.map((_, index) => `json_extract(value, '$[${index}]')`).join(', ');
  return {
    sql: `INSERT INTO ${table} (${columns.join(', ')}) SELECT ${picks} FROM json_each(?)`,
    params: [JSON.stringify(rows)],
  };
}

/** `upsertMany` for SQLite-family databases, built on the same single-JSON-parameter insert. */
export function sqliteUpsertMany(
  table: string,
  columns: readonly string[],
  rows: SqlValue[][],
  key: string,
  keep: readonly string[] = [],
): SqlStatement {
  const insert = sqliteInsertMany(table, columns, rows);
  const assignments = columns
    .filter((column) => column !== key && !keep.includes(column))
    .map((column) => `${column} = excluded.${column}`)
    .join(', ');
  // "WHERE true" keeps SQLite from reading ON CONFLICT as part of the SELECT's join syntax.
  return { ...insert, sql: `${insert.sql} WHERE true ON CONFLICT (${key}) DO UPDATE SET ${assignments}` };
}
