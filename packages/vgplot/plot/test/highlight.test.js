import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DuckDB } from '@uwdata/mosaic-duckdb';
import { Query, column, count, eq, literal } from '@uwdata/mosaic-sql';
import { predicateFunction } from '../src/interactors/Highlight.js';

describe('Highlight predicateFunction', () => {
  /**
   * @type {DuckDB}
   */
  let db;

  beforeAll(async () => {
    db = new DuckDB(':memory:', {}, '');
    await db.exec(`CREATE TABLE t AS SELECT * FROM
      (VALUES ('a', 1, 1), ('a', 2, 1), ('b', 5, 1), ('b', 6, 1), ('c', 8, NULL::INTEGER)) v(category, value, n)`);
  });

  afterAll(() => db.close());

  const coordinator = { query: (/** @type {unknown} */ q) => db.query(String(q)) };
  const selection = (/** @type {import("@uwdata/mosaic-sql").BinaryOpNode[]} */ pred) => ({ predicate: () => pred });
  const barMark = () => ({
    coordinator,
    query: () => Query.from({ source: 't' })
      .select({ x: count(), category: column('category') })
      .groupby('category')
      .orderby('category')
  });

  it('highlights groups containing a selected row for a non-grouping column', async () => {
    //@ts-expect-error
    const test = await predicateFunction(barMark(), selection([eq(column('value'), literal(5))]));
    expect([0, 1, 2].map(test)).toEqual([false, true, false]);
  });

  it('keeps highlighting by grouping keys in aggregate marks', async () => {
    //@ts-expect-error
    const test = await predicateFunction(barMark(), selection([eq(column('category'), literal('c'))]));
    expect([0, 1, 2].map(test)).toEqual([false, false, true]);
  });

  it('treats a NULL predicate for every row of a group as not highlighted', async () => {
    //@ts-expect-error
    const test = await predicateFunction(barMark(), selection([eq(column('n'), literal(1))]));
    expect([0, 1, 2].map(i => !!test(i))).toEqual([true, true, false]);
  });

  it('highlights a global aggregate if any row matches', async () => {
    const mark = { coordinator, query: () => Query.from({ source: 't' }).select({ x: count() }) };
    //@ts-expect-error
    const test = await predicateFunction(mark, selection([eq(column('value'), literal(5))]));
    expect(test(0)).toBe(true);
  });

  it('evaluates the predicate per row in non-aggregate marks', async () => {
    const mark = {
      coordinator,
      query: () => Query.from({ source: 't' })
        .select({ category: column('category'), value: column('value') })
        .orderby('value')
    };
    //@ts-expect-error
    const test = await predicateFunction(mark, selection([eq(column('value'), literal(5))]));
    expect([0, 1, 2, 3, 4].map(test)).toEqual([false, false, true, false, false]);
  });
});
