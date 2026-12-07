/**
 * Interface 1 of 6: the database.
 *
 * SQL is written in SQLite's dialect with `?` placeholders only. There are no
 * interactive transactions (BEGIN ... COMMIT across several awaits), because
 * D1 does not have them; `batch` is the one way to make several statements
 * atomic. A plain SQLite file can implement both methods, which is what makes
 * the backend movable to a single server later.
 */

export type SqlValue = string | number | null | ArrayBuffer;

export interface SqlStatement {
  sql: string;
  params?: readonly SqlValue[];
}

export interface SqlResult<Row> {
  /** Rows returned by a SELECT or a RETURNING clause; empty otherwise. */
  rows: Row[];
  /** Rows inserted, updated or deleted. */
  changes: number;
}

export type SqlRow = Record<string, SqlValue>;

export interface Database {
  /** Runs one statement. */
  query<Row = SqlRow>(sql: string, params?: readonly SqlValue[]): Promise<SqlResult<Row>>;

  /**
   * Runs the statements in order inside one transaction. If any of them
   * fails, none of them takes effect.
   */
  batch(statements: readonly SqlStatement[]): Promise<SqlResult<SqlRow>[]>;
}
