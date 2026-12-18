import { DuckDB } from '@uwdata/mosaic-duckdb';
import { expect, describe, it } from 'vitest';
import { FunctionNode, cast, collate, dataType, literal } from '../src/index.js';

// GROUPING(a) and the like are operators that stand for the function of that name
const OPERATORS = new Set(['coalesce', 'grouping', 'grouping_id', 'unpack']);

describe('keyword lists', () => {
  it('quote every name that DuckDB can not read unquoted', async () => {
    const db = new DuckDB();
    const parse = async (sql: string) => {
      const [{ json }] = await db.query(
        `SELECT json_serialize_sql('SELECT ${sql.replaceAll('\'', '\'\'')}') AS json`
      );
      const { error, statements } = JSON.parse(json as string);
      return error ? undefined : statements[0].node.select_list[0];
    };
    const keywords = (await db.query('SELECT DISTINCT keyword_name AS name FROM duckdb_keywords()'))
      .map(row => row.name as string);
    expect(keywords.length).toBeGreaterThan(400);

    const misread: string[] = [];
    for (const name of keywords) {
      for (let n = 0; n <= 3; ++n) {
        const sql = `${new FunctionNode(name, Array.from({ length: n }, () => literal(1)))}`;
        const node = await parse(sql);
        const isCall = node?.class === 'FUNCTION' && node.function_name === name;
        if (!isCall && !OPERATORS.has(name)) misread.push(sql);
      }
      for (const expr of [
        cast(literal(null), dataType(name)),
        cast(literal(null), dataType([name, 'a_type'])),
        collate(literal('a'), name)
      ]) {
        if (!await parse(`${expr}`)) misread.push(`${expr}`);
      }
    }
    expect(misread).toStrictEqual([]);
  });
});
