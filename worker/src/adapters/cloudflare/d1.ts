import type { Database, SqlResult, SqlRow, SqlStatement } from "../../ports";

/** The database interface on Cloudflare D1. */
export function d1Database(d1: D1Database): Database {
  const prepare = (statement: SqlStatement) => d1.prepare(statement.sql).bind(...(statement.params ?? []));

  const toResult = <Row>(result: D1Result<Row>): SqlResult<Row> => ({
    rows: result.results,
    changes: result.meta.changes,
  });

  return {
    async query<Row = SqlRow>(sql: string, params?: SqlStatement["params"]) {
      return toResult(await prepare({ sql, params }).all<Row>());
    },

    async batch(statements) {
      // D1 rejects an empty batch.
      if (statements.length === 0) return [];
      const results = await d1.batch<SqlRow>(statements.map(prepare));
      return results.map(toResult);
    },
  };
}
