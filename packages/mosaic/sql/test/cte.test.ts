import { expect, describe, it } from 'vitest';
import { Query, SelectClauseNode, add, collectColumns, column, cte, deepClone, lt, max, recursive_cte, values } from '../src/index.js';
import { validateQuery } from './util/validate.js';

describe('cte', () => {
  it('creates a common table expression', async () => {
    const q = Query.select({ x: 42 });

    const x = cte('foo', q, false);
    expect(x.name).toBe('foo');
    expect(x.query).toBe(q);
    expect(x.materialized).toBe(false);
    expect(String(x)).toBe(`"foo" AS NOT MATERIALIZED (${q})`);
    await validateQuery(`WITH ${x} SELECT * FROM "foo"`);

    const y = cte('foo', q, true);
    expect(y.name).toBe('foo');
    expect(y.query).toBe(q);
    expect(y.materialized).toBe(true);
    expect(String(y)).toBe(`"foo" AS MATERIALIZED (${q})`);
    await validateQuery(`WITH ${y} SELECT * FROM "foo"`);

    const z = cte('foo', q);
    expect(z.name).toBe('foo');
    expect(z.query).toBe(q);
    expect(z.materialized).toBe(null);
    expect(String(z)).toBe(`"foo" AS (${q})`);
    await validateQuery(`WITH ${z} SELECT * FROM "foo"`);
  });

  it('supports column name aliases', async () => {
    const q = Query.select('*').from({ t: values([[42], [67]]) });
    const x = cte('nums', q, null, ['value']);
    expect(x.name).toBe('nums');
    expect(x.query).toBe(q);
    expect(x.materialized).toBe(null);
    expect(x.columnNames).toStrictEqual(['value']);
    expect(String(x)).toBe(`"nums"("value") AS (${q})`);
    await validateQuery(`WITH ${x} SELECT * FROM "nums"`);
  });

  it('creates a recursive common table expression', async () => {
    const q = Query.unionAll(
      Query.select({ n: 1 }),
      Query.select({ n: add('n', 1) }).from('count').where(lt('n', 5))
    );
    const x = recursive_cte('count', q);
    expect(x.name).toBe('count');
    expect(x.query).toBe(q);
    expect(x.recursive).toBe(true);
    expect(x.usingKey).toStrictEqual([]);
    expect(String(x)).toBe(`"count" AS (${q})`);

    await expect(
      Query.with(x).select({ total: max('n') }).from('count')
    ).toBeValidQuery(
      'WITH RECURSIVE "count" AS (SELECT 1 AS "n" UNION ALL SELECT ("n" + 1) AS "n" FROM "count" WHERE ("n" < 5)) SELECT max("n") AS "total" FROM "count"'
    );
  });

  it('writes RECURSIVE once for a list with a recursive entry', async () => {
    const q = Query.union(
      Query.select({ n: 1 }),
      Query.select({ n: add('n', 1) }).from('count').where(lt('n', 5))
    );
    const plain = cte('one', Query.select({ x: 1 }));
    const count = recursive_cte('count', q, { columnNames: ['n'], materialized: true });
    expect(String(count)).toBe(`"count"("n") AS MATERIALIZED (${q})`);

    await expect(
      Query.with(plain, count).select('*').from('count', 'one')
    ).toBeValidQuery(
      `WITH RECURSIVE "one" AS (SELECT 1 AS "x"), ${count} SELECT * FROM "count", "one"`
    );
    // a query with no recursive entry is unchanged
    await expect(
      Query.with(plain).select('*').from('one')
    ).toBeValidQuery('WITH "one" AS (SELECT 1 AS "x") SELECT * FROM "one"');
  });

  it('supports a recursive USING KEY clause', async () => {
    const q = Query.union(
      Query.select({ k: 1, v: 10 }),
      Query.select({ k: 'k', v: add('v', 1) }).from('t').where(lt('v', 13))
    );
    const x = recursive_cte('t', q, { columnNames: ['k', 'v'], usingKey: ['k'] });
    expect(x.usingKey.map(String)).toStrictEqual(['"k"']);
    expect(String(x)).toBe(`"t"("k", "v") USING KEY ("k") AS (${q})`);
    await validateQuery(`WITH RECURSIVE ${x} SELECT * FROM "t"`);

    // the key columns are part of the tree
    expect(collectColumns(x).map(c => c.column)).toContain('k');
    const copy = deepClone(x);
    expect(copy.recursive).toBe(true);
    expect(copy.usingKey[0]).not.toBe(x.usingKey[0]);
    expect(String(copy)).toBe(String(x));
  });

  it('supports aggregates in a USING KEY clause', async () => {
    const q = Query.union(
      Query.select({ k: 1, v: 5 }),
      Query.select({ k: 'k', v: add('v', 1) }).from('t').where(lt('v', 8))
    );
    const x = recursive_cte('t', q, { columnNames: ['k', 'v'], usingKey: ['k', max('v')] });
    expect(String(x)).toBe(`"t"("k", "v") USING KEY ("k", max("v")) AS (${q})`);
    await validateQuery(`WITH RECURSIVE ${x} SELECT * FROM "t"`);
  });

  it('supports named entries in a USING KEY clause', async () => {
    const q = Query.union(
      Query.select({ k: 1, v: 5 }),
      Query.select({ k: 'k', v: add('v', 1) }).from('t').where(lt('v', 8))
    );
    const x = recursive_cte('t', q, {
      columnNames: ['k', 'v'],
      usingKey: ['k', { v: max('v') }]
    });
    expect(x.usingKey[1]).toBeInstanceOf(SelectClauseNode);
    expect(String(x)).toBe(`"t"("k", "v") USING KEY ("k", max("v") AS "v") AS (${q})`);
    await validateQuery(`WITH RECURSIVE ${x} SELECT * FROM "t"`);

    // a name is written even if it is that of the column it names
    const y = recursive_cte('t', q, {
      columnNames: ['k', 'v'],
      usingKey: [new SelectClauseNode(column('k'), 'k'), { v: 'v' }]
    });
    expect(String(y)).toBe(`"t"("k", "v") USING KEY ("k" AS "k", "v" AS "v") AS (${q})`);

    // named entries are part of the tree
    expect(collectColumns(x).map(c => c.column)).toContain('v');
    const copy = deepClone(x);
    expect(copy.usingKey[1]).toBeInstanceOf(SelectClauseNode);
    expect(copy.usingKey[1]).not.toBe(x.usingKey[1]);
    expect(String(copy)).toBe(String(x));
  });
});
