import { expect, describe, it } from 'vitest';
import { Query, GroupingSetsNode, add, collectColumns, column, count, cube, deepClone, groupingSets, rollup, sum } from '../src/index.js';

describe('grouping sets', () => {
  it('group a query once for each set', async () => {
    const node = groupingSets(['txt1', 'num1'], 'txt1', []);
    expect(node).toBeInstanceOf(GroupingSetsNode);
    expect(node.sets.map(set => set.values.length)).toStrictEqual([2, 1, 0]);
    expect(String(node)).toBe('GROUPING SETS (("txt1", "num1"), ("txt1"), ())');

    await expect(
      Query.from('t1').select('txt1', 'num1', { total: sum('num2') }).groupby(node)
    ).toBeValidQuery(
      'SELECT "txt1", "num1", sum("num2") AS "total" FROM "t1" GROUP BY GROUPING SETS (("txt1", "num1"), ("txt1"), ())'
    );
  });

  it('accept expressions and combine with other grouping entries', async () => {
    const expr = add(column('num1'), 1);
    await expect(
      Query.from('t1').select({ n: count() }).groupby('txt1', groupingSets([expr], []))
    ).toBeValidQuery(
      'SELECT count(*) AS "n" FROM "t1" GROUP BY "txt1", GROUPING SETS ((("num1" + 1)), ())'
    );
  });

  it('group all rows together with a single empty set', async () => {
    await expect(
      Query.from('t1').select({ n: count() }).groupby(groupingSets([]))
    ).toBeValidQuery('SELECT count(*) AS "n" FROM "t1" GROUP BY GROUPING SETS (())');
  });

  it('expand a rollup', async () => {
    const node = rollup('txt1', 'num1');
    expect(String(node)).toBe('GROUPING SETS (("txt1", "num1"), ("txt1"), ())');
    await expect(
      Query.from('t1').select({ n: count() }).groupby(node)
    ).toBeValidQuery(`SELECT count(*) AS "n" FROM "t1" GROUP BY ${node}`);
  });

  it('expand a cube', async () => {
    const node = cube('txt1', 'num1');
    expect(String(node)).toBe('GROUPING SETS (("txt1", "num1"), ("txt1"), ("num1"), ())');
    await expect(
      Query.from('t1').select({ n: count() }).groupby(node)
    ).toBeValidQuery(`SELECT count(*) AS "n" FROM "t1" GROUP BY ${node}`);
    expect(cube('a', 'b', 'c').sets.length).toBe(8);
    expect(() => cube(...Array.from({ length: 13 }, (_, i) => `c${i}`))).toThrow();
  });

  it('are walkable and cloneable', () => {
    const node = groupingSets(['txt1', 'num1'], 'txt1', []);
    expect(collectColumns(node).map(c => c.column)).toStrictEqual(['txt1', 'num1']);
    const copy = deepClone(node);
    expect(copy).not.toBe(node);
    expect(copy.sets[0]).not.toBe(node.sets[0]);
    expect(String(copy)).toBe(String(node));
  });
});
