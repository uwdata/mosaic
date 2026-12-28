import { DuckDB } from '@uwdata/mosaic-duckdb';
import { expect, describe, it } from 'vitest';
import { FunctionNode, cast, collate, dataType, literal } from '../src/index.js';

// GROUPING(a) and the like are operators that stand for the function of that name
const OPERATORS = new Set(['coalesce', 'grouping', 'grouping_id', 'unpack']);

describe('keyword lists', () => {
  it('quote every name that DuckDB can not read unquoted', async () => {
    const db = new DuckDB();
    const parse = async (exprs: string[]) => {
      const list = exprs.map(sql => `'${sql.replaceAll('\'', '\'\'')}'`).join(', ');
      const rows = await db.query(
        `SELECT sql, json_serialize_sql('SELECT ' || sql) AS json FROM (SELECT unnest([${list}]) AS sql)`
      );
      return new Map(rows.map(({ sql, json }) => {
        const { error, statements } = JSON.parse(json as string);
        return [sql as string, error ? undefined : statements[0].node.select_list[0]];
      }));
    };
    const keywords = (await db.query('SELECT DISTINCT keyword_name AS name FROM duckdb_keywords()'))
      .map(row => row.name as string);
    expect(keywords.length).toBeGreaterThan(400);

    const calls = keywords.filter(name => !OPERATORS.has(name)).flatMap(name =>
      [0, 1, 2, 3].map(n => ({
        name,
        sql: `${new FunctionNode(name, Array.from({ length: n }, () => literal(1)))}`
      }))
    );
    const others = keywords.flatMap(name => [
      `${cast(literal(null), dataType(name))}`,
      `${cast(literal(null), dataType([name, 'a_type']))}`,
      `${collate(literal('a'), name)}`
    ]);

    const nodes = await parse([...calls.map(call => call.sql), ...others]);
    const misread = [
      ...calls.filter(({ name, sql }) => {
        const node = nodes.get(sql);
        return node?.class !== 'FUNCTION' || node.function_name !== name;
      }).map(call => call.sql),
      ...others.filter(sql => !nodes.get(sql))
    ];
    expect(misread).toStrictEqual([]);
  });
});
