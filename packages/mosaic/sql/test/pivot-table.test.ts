import { expect, describe, it } from 'vitest';
import { clickHouseCodeGenerator, collectColumns, column, count, deepClone, eq, from, FromClauseNode, join, max, pivot, pivotColumn, PivotColumnNode, PivotNode, Query, SelectClauseNode, sum, tuple, unpivot, UnpivotColumnNode, UnpivotNode } from '../src/index.js';
import './util/validate.js';

const select = (from: unknown) => Query.select('*').from(from as string);

describe('Pivoted tables', () => {
  it('pivot an expression to columns', async () => {
    await expect(
      select(pivot('t1', sum('num1'), pivotColumn('txt1', ['a', 'b'])))
    ).toBeValidQuery('SELECT * FROM "t1" PIVOT (sum("num1") FOR "txt1" IN (\'a\', \'b\'))');
  });

  it('name aggregates and values', async () => {
    await expect(
      select(pivot('t1', { total: sum('num1'), n: count() }, pivotColumn('int1', { one: 1, two: 2 })))
    ).toBeValidQuery(
      'SELECT * FROM "t1" PIVOT (sum("num1") AS "total", count(*) AS "n" FOR "int1" IN (1 AS "one", 2 AS "two"))'
    );
  });

  it('pivot several expressions, apart or together', async () => {
    await expect(
      select(pivot('t1', max('num1'), [pivotColumn('txt1', ['a']), pivotColumn('int1', [1, 2])], ['txt2']))
    ).toBeValidQuery(
      'SELECT * FROM "t1" PIVOT (max("num1") FOR "txt1" IN (\'a\') "int1" IN (1, 2) GROUP BY "txt2")'
    );
    await expect(
      select(pivot('t1', max('num1'), pivotColumn(['txt1', 'int1'], [tuple(['a', 1])])))
    ).toBeValidQuery(
      'SELECT * FROM "t1" PIVOT (max("num1") FOR ("txt1", "int1") IN ((\'a\', 1)))'
    );
  });

  it('take the values of an enum type', () => {
    expect(`${pivot('t1', sum('num1'), pivotColumn('txt1', 'kinds'))}`)
      .toBe('"t1" PIVOT (sum("num1") FOR "txt1" IN "kinds")');
  });

  it('take an alias, and parentheses where needed', async () => {
    const p = pivot('t1', sum('num1'), pivotColumn('txt1', ['a']), ['int1']);
    await expect(
      select(new FromClauseNode(p, 'p', undefined, ['k', 'v'])).select('k', 'v')
    ).toBeValidQuery(
      'SELECT *, "k", "v" FROM "t1" PIVOT (sum("num1") FOR "txt1" IN (\'a\') GROUP BY "int1") AS "p"("k", "v")'
    );
    // on the right of a join, a pivot would take the join condition
    await expect(
      select(join('t2', new FromClauseNode(p, 'p'), { on: eq(column('int1', 't2'), column('int1', 'p')) }))
    ).toBeValidQuery(
      'SELECT * FROM "t2" JOIN ("t1" PIVOT (sum("num1") FOR "txt1" IN (\'a\') GROUP BY "int1") AS "p") ON ("t2"."int1" = "p"."int1")'
    );
    // a pivot follows a join it is applied to
    expect(
      `${select(pivot(join('t1', 't2', { using: ['int1'] }), count(), pivotColumn('int1', [1])))}`
    ).toBe(
      'SELECT * FROM "t1" JOIN "t2" USING ("int1") PIVOT (count(*) FOR "int1" IN (1))'
    );
  });

  it('are part of the tree', () => {
    const p = pivot('t1', sum('num1'), pivotColumn('txt1', ['a']));
    expect(p).toBeInstanceOf(PivotNode);
    expect(p.columns[0]).toBeInstanceOf(PivotColumnNode);
    expect(collectColumns(p).map(c => `${c}`)).toStrictEqual(['"num1"', '"txt1"']);
    expect(`${deepClone(p)}`).toBe(`${p}`);
    expect(() => clickHouseCodeGenerator.toString(p)).toThrow(/PIVOT/);
  });
});

describe('Unpivoted tables', () => {
  it('stack columns as rows', async () => {
    await expect(
      select(unpivot('t1', ['num1', 'num2']))
    ).toBeValidQuery('SELECT * FROM "t1" UNPIVOT ("value" FOR "name" IN ("num1", "num2"))');
  });

  it('name the columns and entries, and keep nulls', async () => {
    await expect(
      select(unpivot('t1', { first: 'num1', second: 'num2' }, { value: 'v', name: 'k', includeNulls: true }))
    ).toBeValidQuery(
      'SELECT * FROM "t1" UNPIVOT INCLUDE NULLS ("v" FOR "k" IN ("num1" AS "first", "num2" AS "second"))'
    );
  });

  it('stack several columns at a time', async () => {
    await expect(
      select(unpivot('t1', [tuple([column('num1'), column('txt1')]), new SelectClauseNode(tuple([column('num2'), column('txt2')]), 'b')], { value: ['n', 's'] }))
    ).toBeValidQuery(
      'SELECT * FROM "t1" UNPIVOT (("n", "s") FOR "name" IN (("num1", "txt1"), ("num2", "txt2") AS "b"))'
    );
  });

  it('are part of the tree', () => {
    const u = unpivot(from('t1'), ['num1']);
    expect(u).toBeInstanceOf(UnpivotNode);
    expect(u.columns[0]).toBeInstanceOf(UnpivotColumnNode);
    expect(collectColumns(u).map(c => `${c}`)).toStrictEqual(['"num1"']);
    expect(`${deepClone(u)}`).toBe(`${u}`);
    expect(() => clickHouseCodeGenerator.toString(u)).toThrow(/UNPIVOT/);
  });
});
