import {
  type SqlDatabase,
  sqliteInsertMany,
  sqliteUpsertMany,
  type SqlStatement,
  type SqlValue,
} from '@flowforge/backend';

/** Cloudflare D1 behind the database-neutral SqlDatabase interface. */
export class D1SqlDatabase implements SqlDatabase {
  private readonly d1: D1Database;

  constructor(d1: D1Database) {
    this.d1 = d1;
  }

  private prepare(sql: string, params: SqlValue[] = []): D1PreparedStatement {
    return this.d1.prepare(sql).bind(...params);
  }

  async all<T>(sql: string, params?: SqlValue[]): Promise<T[]> {
    const result = await this.prepare(sql, params).all<T>();
    return result.results;
  }

  async first<T>(sql: string, params?: SqlValue[]): Promise<T | null> {
    return (await this.prepare(sql, params).first<T>()) ?? null;
  }

  async run(sql: string, params?: SqlValue[]): Promise<{ changes: number }> {
    const result = await this.prepare(sql, params).run();
    return { changes: result.meta.changes ?? 0 };
  }

  /** D1 runs a batch as one transaction. */
  async batch(statements: SqlStatement[]): Promise<void> {
    if (statements.length === 0) {
      return;
    }
    await this.d1.batch(statements.map((statement) => this.prepare(statement.sql, statement.params)));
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

}
