import { DuckDB } from '@uwdata/mosaic-duckdb';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FunctionNode, cast, collate, dataType, literal } from '../src/index.js';
import { CALLABLE_ARGUMENT_COUNTS } from '../src/util/keywords.js';

// GROUPING(a) and the like are operators that stand for the function of that name
const OPERATORS = new Set(['coalesce', 'grouping', 'grouping_id', 'unpack']);

// The keyword lists are handwritten from DuckDB's grammar. Testing every keyword
// finds those that are missing from a list or that a new DuckDB version adds.
describe('DuckDB keywords', () => {
  const db = new DuckDB();
  let keywords: string[];

  beforeAll(async () => {
    const rows = await db.query('SELECT DISTINCT keyword_name AS name FROM duckdb_keywords()');
    keywords = rows.map(row => row.name as string);
    expect(keywords.length).toBeGreaterThan(400);
  });

  afterAll(() => db.close());

  async function parse(exprs: string[]) {
    const list = exprs.map(sql => `${literal(sql)}`).join(', ');
    return db.query(`
      SELECT sql, node->>'class' AS class, node->>'function_name' AS name
      FROM (
        SELECT sql, json_serialize_sql('SELECT ' || sql)->'$.statements[0].node.select_list[0]' AS node
        FROM (SELECT unnest([${list}]) AS sql)
      )`);
  }

  async function misreadCalls(names: Iterable<string>, argCounts: number[]) {
    const calls = new Map([...names]
      .filter(name => !OPERATORS.has(name))
      .flatMap(name => argCounts.map(n => {
        const call = new FunctionNode(name, Array.from({ length: n }, () => literal(1)));
        return [`${call}`, name];
      })));
    const rows = await parse([...calls.keys()]);
    return rows
      .filter(row => row.class !== 'FUNCTION' || row.name !== calls.get(row.sql as string))
      .map(row => row.sql);
  }

  async function misreadAs(nodeClass: string, exprs: string[]) {
    const rows = await parse(exprs);
    return rows.filter(row => row.class !== nodeClass).map(row => row.sql);
  }

  it('can name functions', async () => {
    expect(await misreadCalls(keywords, [0, 1])).toStrictEqual([]);
  });

  it('can name functions whose quoting depends on the argument count', async () => {
    expect(await misreadCalls(CALLABLE_ARGUMENT_COUNTS.keys(), [0, 1, 2, 3])).toStrictEqual([]);
  });

  it('can name types', async () => {
    const casts = keywords.map(name => `${cast(literal(null), dataType(name))}`);
    expect(await misreadAs('CAST', casts)).toStrictEqual([]);
  });

  it('can name the schema of a type', async () => {
    const casts = ['select', 'left', 'extract', 'main']
      .map(name => `${cast(literal(null), dataType([name, 'a_type']))}`);
    expect(await misreadAs('CAST', casts)).toStrictEqual([]);
  });

  it('can name collations', async () => {
    const collations = keywords.map(name => `${collate(literal('a'), name)}`);
    expect(await misreadAs('COLLATE', collations)).toStrictEqual([]);
  });
});
