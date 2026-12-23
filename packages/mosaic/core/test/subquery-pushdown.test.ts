import { describe, it, expect } from 'vitest';
import { Query, ScalarSubqueryNode, TableRefNode, abs, add, avg, cast, column, columns, cross_join, star, count, div, floor, FromClauseNode, gt, join, least, max, min, mul, sql, sub, sum } from '@uwdata/mosaic-sql';
import { subqueryPushdown } from '../src/preagg/subquery-pushdown.js';
import { NodeConnector } from '../src/connectors/NodeConnector.js';
import { decodeIPC } from '../src/index.js';

async function columnNames(sql: string): Promise<string[]> {
  const db = await NodeConnector.make();
  await db.query({ type: 'exec', sql: 'CREATE TABLE t AS SELECT 1 AS k, 2 AS a, 3 AS b' });
  const ipc = await db.query({ type: 'arrow', sql: `SELECT column_name FROM (DESCRIBE ${sql})` });
  return decodeIPC(ipc).toArray().map(d => d.column_name);
}

function pushdown(query: Query, source: string | string[], cols: string[]) {
  subqueryPushdown(query, new TableRefNode(source), cols);
  return `${query}`;
}

describe('subqueryPushdown', () => {
  it('pushes columns into an aggregate query over the source', () => {
    const q = Query
      .select('category', { sum: sum('value') })
      .from('data')
      .groupby('category');
    expect(pushdown(q, 'data', ['other'])).toBe(
      'SELECT "category", sum("value") AS "sum", "other" FROM "data" GROUP BY "category", "other"'
    );
  });

  it('matches existing columns case-insensitively', () => {
    const q = Query
      .select('Category', { sum: sum('value') })
      .from('data')
      .groupby('Category');
    expect(pushdown(q, 'data', ['category'])).toBe(
      'SELECT "Category", sum("value") AS "sum" FROM "data" GROUP BY "Category"'
    );
    const s = Query.select(star(null, { exclude: ['A'] })).from('data');
    expect(pushdown(s, 'data', ['a'])).toBe(
      'SELECT * EXCLUDE ("A"), "a" FROM "data"'
    );
  });

  it('does not duplicate existing columns', () => {
    const q = Query
      .select('category', 'other', { sum: sum('value') })
      .from('data')
      .groupby('category', 'other');
    expect(pushdown(q, 'data', ['other'])).toBe(
      'SELECT "category", "other", sum("value") AS "sum" FROM "data" GROUP BY "category", "other"'
    );
  });

  it('does not add a group by to non-aggregate queries', () => {
    const q = Query.select('x').from('data');
    expect(pushdown(q, 'data', ['a'])).toBe('SELECT "x", "a" FROM "data"');
  });

  it('does not add select columns to star queries', () => {
    const q = Query.select('*').from('data');
    expect(pushdown(q, 'data', ['a'])).toBe('SELECT * FROM "data"');
  });

  it('adds columns removed by star modifiers', () => {
    const q = Query
      .select(star(null, { exclude: ['a'], rename: { b: 'b2' }, replace: { c: sql`c + 1` } }))
      .from('data');
    expect(pushdown(q, 'data', ['a', 'b', 'c', 'd'])).toBe(
      'SELECT * EXCLUDE ("a") REPLACE (c + 1 AS "c") RENAME ("b" AS "b2"), "a", "b", "c" AS "__active_c" FROM "data"'
    );
  });

  it('does not add select columns to COLUMNS queries', () => {
    const q = Query.select(columns('^[ab]$')).from('data');
    expect(pushdown(q, 'data', ['a'])).toBe('SELECT COLUMNS(\'^[ab]$\') FROM "data"');
  });

  it('reports failure to push down into COLUMNS subqueries', () => {
    const q = (sub: Query) => subqueryPushdown(
      Query.select('x').from(sub), new TableRefNode('data'), ['a']
    );
    expect(q(Query.select(columns('^[xy]$')).from('data'))).toBeNull();
    expect(q(Query.select(columns('^[xy]$'), 'A').from('data'))).not.toBeNull();
    expect(q(Query.unionAll(
      Query.select(columns('^[xy]$')).from('data'),
      Query.select('x', 'y').from('data')
    ))).toBeNull();
    expect(subqueryPushdown(
      Query.select(columns('^[ab]$')).from('data'), new TableRefNode('data'), ['a']
    )).not.toBeNull();
  });

  it('leaves queries over other tables unchanged', () => {
    const q = Query.select('x').from('other');
    expect(pushdown(q, 'data', ['a'])).toBe('SELECT "x" FROM "other"');
  });

  it('matches schema-qualified source tables', () => {
    const q = Query.select('x').from(new TableRefNode(['main', 'data']));
    expect(pushdown(q, ['main', 'data'], ['a'])).toBe(
      'SELECT "x", "a" FROM "main"."data"'
    );
  });

  it('pushes columns through CTEs and set operations', () => {
    const q = Query
      .with({
        values: Query.unionAll(
          Query
            .select({ raw_value: cast('initial_tokens', 'DOUBLE'), round: sql`'Initial'` })
            .from('Eval_Runs')
            .where(gt('initial_tokens', 0)),
          Query
            .select({ raw_value: cast('total_tokens', 'DOUBLE'), round: sql`'Final'` })
            .from('Eval_Runs')
            .where(gt('total_tokens', 0))
        ),
        capped: Query
          .select('raw_value', 'round', { p95: sql`quantile_cont("raw_value", 0.95) OVER ()` })
          .from('values')
      })
      .select({ input_tokens: least('raw_value', 'p95') }, 'round')
      .from('capped');
    expect(pushdown(q, 'Eval_Runs', ['sweep', 'analytical'])).toBe(
      'WITH "values" AS (SELECT ("initial_tokens")::DOUBLE AS "raw_value", \'Initial\' AS "round", "sweep", "analytical" FROM "Eval_Runs" WHERE ("initial_tokens" > 0) UNION ALL SELECT ("total_tokens")::DOUBLE AS "raw_value", \'Final\' AS "round", "sweep", "analytical" FROM "Eval_Runs" WHERE ("total_tokens" > 0)), "capped" AS (SELECT "raw_value", "round", quantile_cont("raw_value", 0.95) OVER () AS "p95", "sweep", "analytical" FROM "values") SELECT least("raw_value", "p95") AS "input_tokens", "round", "sweep", "analytical" FROM "capped"'
    );
  });

  it('skips CTEs not on a lineage path to the source', () => {
    const q = Query
      .with({
        a: Query.select('x').from('data'),
        b: Query.select('y').from('other'),
        unused: Query.select('z').from('data')
      })
      .select('x', 'y')
      .from('a', 'b');
    expect(pushdown(q, 'data', ['c'])).toBe(
      'WITH "a" AS (SELECT "x", "c" FROM "data"), "b" AS (SELECT "y" FROM "other"), "unused" AS (SELECT "z" FROM "data") SELECT "x", "y", "a"."c" AS "c" FROM "a", "b"'
    );
  });

  it('respects CTE shadowing of the source table', () => {
    const q = Query
      .with({ data: Query.select('x').from('other') })
      .select('x')
      .from('data');
    expect(pushdown(q, 'data', ['c'])).toBe(
      'WITH "data" AS (SELECT "x" FROM "other") SELECT "x" FROM "data"'
    );
  });

  it('resolves nested CTEs by scope', () => {
    const inner = Query
      .with({ t: Query.select('x').from('data') })
      .select('x')
      .from('t');
    const q = Query
      .with({ t: Query.select('x').from('other') })
      .select('x')
      .from(inner, 't');
    expect(pushdown(q, 'data', ['c'])).toBe(
      'WITH "t" AS (SELECT "x" FROM "other") SELECT "x", "c" FROM (WITH "t" AS (SELECT "x", "c" FROM "data") SELECT "x", "c" FROM "t"), "t"'
    );
  });

  it('pushes columns through FROM subqueries', () => {
    const q = Query
      .select({ n: count() })
      .from(Query.select('x').from('data').where(gt('x', 0)));
    expect(pushdown(q, 'data', ['c'])).toBe(
      'SELECT count(*) AS "n", "c" FROM (SELECT "x", "c" FROM "data" WHERE ("x" > 0)) GROUP BY "c"'
    );
  });

  it('pushes columns through join inputs', () => {
    const q = Query
      .select('x', 'y')
      .from(join(
        new FromClauseNode(Query.select('x', 'k').from('data'), 'l'),
        new FromClauseNode(Query.select('y', 'k').from('other'), 'r'),
        { using: ['k'] }
      ));
    expect(pushdown(q, 'data', ['c'])).toBe(
      'SELECT "x", "y", "l"."c" AS "c" FROM (SELECT "x", "k", "c" FROM "data") AS "l" JOIN (SELECT "y", "k" FROM "other") AS "r" USING ("k")'
    );
  });

  it('applies table-qualified star modifiers only to their tables', () => {
    const q = (exclude: string) => Query
      .select(star(null, { exclude: [column('num1', exclude)] }))
      .from(cross_join('t1', 't2'));
    expect(pushdown(q('t2'), 't1', ['num1'])).toBe(
      'SELECT * EXCLUDE ("t2"."num1") FROM "t1" CROSS JOIN "t2"'
    );
    expect(pushdown(q('t1'), 't1', ['num1'])).toBe(
      'SELECT * EXCLUDE ("t1"."num1"), "t1"."num1" AS "num1" FROM "t1" CROSS JOIN "t2"'
    );
  });

  it('matches star modifier qualifiers by schema', () => {
    const q = (exclude: string[]) => Query
      .select(star(null, { exclude: [column('a', exclude)] }))
      .from(cross_join(['s1', 't'], ['s2', 't']));
    const from = 'FROM "s1"."t" CROSS JOIN "s2"."t"';
    expect(pushdown(q(['s2', 't']), ['s1', 't'], ['a'])).toBe(
      `SELECT * EXCLUDE ("s2"."t"."a") ${from}`
    );
    expect(pushdown(q(['s1', 't']), ['s1', 't'], ['a'])).toBe(
      `SELECT * EXCLUDE ("s1"."t"."a"), "s1"."t"."a" AS "a" ${from}`
    );
    expect(pushdown(q(['t']), ['s1', 't'], ['a'])).toBe(
      `SELECT * EXCLUDE ("t"."a"), "s1"."t"."a" AS "a" ${from}`
    );
  });

  it('matches star modifier qualifiers case-insensitively', () => {
    const q = Query
      .select(star(null, { exclude: [column('num1', 'T1')] }))
      .from(cross_join('t1', 't2'));
    expect(pushdown(q, 't1', ['num1'])).toBe(
      'SELECT * EXCLUDE ("T1"."num1"), "t1"."num1" AS "num1" FROM "t1" CROSS JOIN "t2"'
    );
  });

  it('treats an alias matching the table name case-insensitively as implicit', () => {
    const q = Query
      .select(star(null, { exclude: [column('a', ['s2', 't'])] }))
      .from(cross_join(new FromClauseNode(new TableRefNode(['s1', 't']), 'T'), ['s2', 't']));
    expect(pushdown(q, ['s1', 't'], ['a'])).toBe(
      'SELECT * EXCLUDE ("s2"."t"."a") FROM "s1"."t" AS "T" CROSS JOIN "s2"."t"'
    );
  });

  it('matches star modifier qualifiers against aliases', async () => {
    const q = (exclude: string[]) => Query
      .select(star(null, { exclude: exclude.map(t => column('a', t)) }))
      .from(join(new FromClauseNode(new TableRefNode('t'), 'x'), 't', { using: ['k'] }));
    const from = 'FROM "t" AS "x" JOIN "t" USING ("k")';
    const sql = pushdown(q(['t']), 't', ['a']);
    expect(sql).toBe(`SELECT * EXCLUDE ("t"."a") ${from}`);
    expect(await columnNames(sql)).toStrictEqual(['k', 'a', 'b', 'b']);
    expect(pushdown(q(['x']), 't', ['a'])).toBe(`SELECT * EXCLUDE ("x"."a") ${from}`);
  });

  it('reports failure to push down ambiguous self-join columns', async () => {
    const selfJoin = () => join(new FromClauseNode(new TableRefNode('t'), 'x'), 't', { using: ['k'] });
    const push = (q: Query) => subqueryPushdown(q, new TableRefNode('t'), ['a']);
    const excludeBoth = Query
      .select(star(null, { exclude: [column('a', 'x'), column('a', 't')] }))
      .from(selfJoin());
    expect(push(excludeBoth)).toBeNull();
    expect(push(Query.select({ n: count() }).from(selfJoin()))).toBeNull();
    expect(push(Query.select('*', { n: count() }).from(selfJoin()).groupby('k'))).toBeNull();

    const grouped = Query
      .select({ a: column('a', 'x'), n: count() })
      .from(selfJoin())
      .groupby(column('a', 'x'));
    expect(push(grouped)).not.toBeNull();
    expect(await columnNames(`${grouped}`)).toStrictEqual(['a', 'n']);
  });

  it('adds columns not output by table-qualified stars', () => {
    const q = Query.select(star('t2')).from(cross_join('t1', 't2'));
    expect(pushdown(q, 't1', ['num1'])).toBe(
      'SELECT "t2".*, "t1"."num1" AS "num1" FROM "t1" CROSS JOIN "t2"'
    );
  });

  it('qualifies columns pushed into aggregate joins', () => {
    const q = Query
      .select({ n: count() })
      .from(cross_join('t1', 't2'))
      .groupby(column('num1', 't2'));
    expect(pushdown(q, 't1', ['num1'])).toBe(
      'SELECT count(*) AS "n", "t1"."num1" AS "num1" FROM "t1" CROSS JOIN "t2" GROUP BY "t2"."num1", "t1"."num1"'
    );
  });

  it('pads set operation inputs not derived from the source', () => {
    const q = Query.unionAll(
      Query.select('x').from('data'),
      Query.select('x').from('other')
    );
    expect(pushdown(q, 'data', ['c'])).toBe(
      'SELECT "x", "c" FROM "data" UNION ALL SELECT "x", NULL AS "c" FROM "other"'
    );
  });

  it('does not pad set operation inputs that already output a column', () => {
    const q = Query.unionAll(
      Query.select(star('other')).from('other'),
      Query.select(star('data')).from('data')
    );
    expect(pushdown(q, 'data', ['a'])).toBe(
      'SELECT "other".* FROM "other" UNION ALL SELECT "data".* FROM "data"'
    );
  });

  it('reports failure to append to set operation inputs with stars', () => {
    const q = (a: Query, b: Query) => subqueryPushdown(
      Query.unionAll(a, b), new TableRefNode('data'), ['a']
    );
    expect(q(Query.select('x').from('data'), Query.select('*').from('data'))).toBeNull();
    expect(q(Query.select('x').from('data'), Query.select('*').from('other'))).toBeNull();
    expect(q(Query.select('x').from('other'), Query.select(star('data')).from('data'))).toBeNull();
    expect(q(Query.select('*').from('data'), Query.select('*').from('data'))).not.toBeNull();
    expect(q(Query.select('x').from('data'), Query.select('y').from('other'))).not.toBeNull();
  });

  it('aligns set operation inputs by position', () => {
    const q = Query.unionAll(
      Query.select({ s: 'a', v: 'x' }).from('data'),
      Query.select('b', 'y').from('data'),
      Query.select('c', 'z').from('other')
    );
    expect(pushdown(q, 'data', ['a', 'y'])).toBe(
      'SELECT "a" AS "s", "x" AS "v", "a", "y" FROM "data" UNION ALL SELECT "b", "y", "a", "y" FROM "data" UNION ALL SELECT "c", "z", NULL AS "a", NULL AS "y" FROM "other"'
    );
  });

  it('appends columns that only some set operation inputs output', () => {
    const push = (q: Query) => pushdown(q, 'data', ['a']);
    expect(push(Query.unionAll(
      Query.select('a', 'b').from('data'),
      Query.select('b', 'a').from('data')
    ))).toBe(
      'SELECT "a", "b", "a" AS "__active_a" FROM "data" UNION ALL SELECT "b", "a", "a" AS "__active_a" FROM "data"'
    );
    expect(push(Query.unionAll(
      Query.select('a').from('data'),
      Query.unionAll(Query.select('a').from('data'), Query.select('b').from('data'))
    )).match(/"a" AS "__active_a"/g)).toHaveLength(3);
  });

  it('matches BY NAME set operation inputs by name', () => {
    const push = (q: Query) => pushdown(q, 'data', ['a']);
    expect(push(Query.unionAllByName(
      Query.select('a', 'b').from('data'),
      Query.select('b', 'a').from('data')
    ))).toBe(
      'SELECT "a", "b" FROM "data" UNION ALL BY NAME SELECT "b", "a" FROM "data"'
    );
    expect(push(Query.unionAllByName(
      Query.select('b').from('data'),
      Query.select('a', { __active_a: 'c' }).from('data')
    ))).toBe(
      'SELECT "b", "a" AS "__active_a_1" FROM "data" UNION ALL BY NAME SELECT "a", "c" AS "__active_a", "a" AS "__active_a_1" FROM "data"'
    );
  });

  it('reports failure to align set operation inputs with differing stars', () => {
    const push = (a: Query, b: Query) => subqueryPushdown(
      Query.unionAll(a, b), new TableRefNode('data'), ['a']
    );
    expect(push(Query.select('*').from('data'), Query.select('b', 'a').from('data'))).toBeNull();
    expect(push(Query.select('*').from('data'), Query.select('b', '*').from('data'))).toBeNull();
    expect(push(
      Query.select('*').from('data'),
      Query.select('*').from(Query.select('b', 'a').from('data'))
    )).toBeNull();
  });

  it('pushes columns shadowed by output aliases under fresh aliases', () => {
    const sub = Query.select({ a: sql`a * 2` }).from('data');
    const q = Query.select({ n: count() }).from(sub);
    expect(subqueryPushdown(q, new TableRefNode('data'), ['a'])).toEqual(new Map([['a', '__active_a']]));
    expect(`${q}`).toBe(
      'SELECT count(*) AS "n", "__active_a" FROM (SELECT a * 2 AS "a", "a" AS "__active_a" FROM "data") GROUP BY "__active_a"'
    );
  });

  it('avoids collisions with existing output aliases', () => {
    const sub = Query.select({ a: sql`a * 2`, __active_a: 'b' }).from('data');
    expect(pushdown(Query.select('x').from(sub), 'data', ['a'])).toBe(
      'SELECT "x", "__active_a_1" FROM (SELECT a * 2 AS "a", "b" AS "__active_a", "a" AS "__active_a_1" FROM "data")'
    );
    const inner = Query.select({ a: sql`a * 2` }).from('data');
    const outer = Query.select({ __active_a: sql`0` }).from(inner);
    expect(pushdown(Query.select('x').from(outer), 'data', ['a'])).toBe(
      'SELECT "x", "__active_a_1" FROM (SELECT 0 AS "__active_a", "__active_a" AS "__active_a_1" FROM (SELECT a * 2 AS "a", "a" AS "__active_a" FROM "data"))'
    );
  });

  it('pushes columns shadowed in set operation inputs under fresh aliases', () => {
    const q = Query.unionAll(
      Query.select({ a: 'b' }).from('data'),
      Query.select('a').from('data')
    );
    expect(pushdown(q, 'data', ['a'])).toBe(
      'SELECT "b" AS "a", "a" AS "__active_a" FROM "data" UNION ALL SELECT "a", "a" AS "__active_a" FROM "data"'
    );
  });

  it('pushes columns into aggregate subqueries with merged aggregates', () => {
    const q = Query
      .select('k', { s: sum(mul(2, 'n')), lo: min('m'), hi: max('k') })
      .from(Query.select('k', { n: count(), m: min('x') }).from('data').groupby('k'))
      .groupby('k')
      .orderby('s');
    expect(subqueryPushdown(q, new TableRefNode('data'), ['a'])).not.toBeNull();
    expect(`${q}`).toBe(
      'SELECT "k", sum((2 * "n")) AS "s", min("m") AS "lo", max("k") AS "hi", "a" FROM (SELECT "k", count(*) AS "n", min("x") AS "m", "a" FROM "data" GROUP BY "k", "a") GROUP BY "k", "a" ORDER BY "s"'
    );

    const cte = Query
      .with({ counts: Query.select({ n: count() }).from('data') })
      .select({ total: add(1, sum(div('n', 10))) })
      .from('counts');
    expect(subqueryPushdown(cte, new TableRefNode('data'), ['a'])).not.toBeNull();

    const reversed = Query
      .select({ hi: max(sub(add('k', 20), 'm')), neg: max(mul(-2, 'm')), t: max(div(add('k', 'm'), -1)) })
      .from(Query.select('k', { m: min('x') }).from('data').groupby('k'));
    expect(subqueryPushdown(reversed, new TableRefNode('data'), ['a'])).not.toBeNull();
  });

  it('reports failure to regroup aggregate subqueries read by other expressions', () => {
    const grouped = () => Query.select('k', { n: count(), m: min('x') }).from('data').groupby('k');
    const push = (q: Query) => subqueryPushdown(q, new TableRefNode('data'), ['a']);
    const outer = (...select: Parameters<typeof Query.select>) => Query.select(...select).from(grouped());

    expect(push(outer({ b: floor(div('n', 10)), c: count() }).groupby('b'))).toBeNull();
    expect(push(outer({ c: count() }))).toBeNull();
    expect(push(outer({ s: sum('k') }))).toBeNull();
    expect(push(outer({ s: sum(add('n', 1)) }))).toBeNull();
    expect(push(outer({ s: avg('n') }))).toBeNull();
    expect(push(outer({ s: max('n') }))).toBeNull();
    expect(push(outer({ s: sum('m') }))).toBeNull();
    expect(push(outer({ s: max('m') }))).toBeNull();
    expect(push(outer({ s: min(sub(20, 'm')) }))).toBeNull();
    expect(push(outer({ s: min(mul(-1, 'm')) }))).toBeNull();
    expect(push(outer({ s: min(mul('k', 'm')) }))).toBeNull();
    expect(push(outer({ s: min(add('m', 'm')) }))).toBeNull();
    expect(push(outer({ s: min(abs('m')) }))).toBeNull();
    expect(push(outer({ s: sum('n') }).where(gt('n', 1)))).toBeNull();
    expect(push(outer({ s: sum(sql`"n"`) }))).toBeNull();
    expect(push(outer({ s: sum('n').where(gt('k', 1)) }))).toBeNull();
    expect(push(Query.select({ s: sum('n') }).from(grouped().having(gt(count(), 1))))).toBeNull();
    expect(push(Query.select({ s: sum('n') }).from(Query.select('k', 'n').from(grouped())))).toBeNull();
    expect(push(Query.select({ s: sum('n') }).from(Query.select({ n: sum('n') }).from(grouped())))).toBeNull();
    expect(push(Query.select('n').from(grouped()))).toBeNull();
  });

  it('reports failure to regroup single-row aggregate subqueries read as rows', () => {
    const sub = () => Query.select({ one: sql`1`, n: count(), m: min('x') }).from('data');
    const push = (q: Query) => subqueryPushdown(q, new TableRefNode('data'), ['a']);
    const outer = (...select: Parameters<typeof Query.select>) => Query.select(...select).from(sub());

    expect(push(outer({ s: sum('n'), lo: min('m') }))).not.toBeNull();
    expect(push(outer({ s: sum('n') }).groupby('one'))).toBeNull();
    expect(push(outer({ s: sum('n') }).where(gt('one', 0)))).toBeNull();
    expect(push(Query.select('one', { s: sum('n') }).from(sub()))).toBeNull();
    expect(push(outer({ s: max('one') }))).toBeNull();
    expect(push(outer({ s: max(add('one', 1)) }))).toBeNull();
  });

  it('pushes columns into aggregate subqueries that already group by them', () => {
    const q = Query
      .select({ b: floor(div('n', 10)), c: count() })
      .from(Query.select('a', { n: count() }).from('data').groupby('a'))
      .groupby('b');
    expect(subqueryPushdown(q, new TableRefNode('data'), ['a'])).not.toBeNull();
  });

  it('reports failure to regroup pivot subqueries', () => {
    const pivot = (groupby: string[]) => Query
      .select({ s: sum('x') })
      .from(Query.pivot('data').on('k').using(count()).groupby(groupby));
    expect(subqueryPushdown(pivot(['g']), new TableRefNode('data'), ['a'])).toBeNull();
    expect(subqueryPushdown(pivot(['g', 'a']), new TableRefNode('data'), ['a'])).not.toBeNull();
  });

  it('reports failure to push down into fixed-size samples', () => {
    const push = (size: number) => subqueryPushdown(
      Query.select({ n: count() }).from(Query.select('x').from('data').sample(size)),
      new TableRefNode('data'), ['a']
    );
    expect(push(100)).toBeNull();
    expect(push(0.5)).not.toBeNull();
  });

  it('ignores scalar subqueries', () => {
    const q = Query
      .select('x', { m: new ScalarSubqueryNode(Query.select({ m: sum('y') }).from('data')) })
      .from('other');
    expect(pushdown(q, 'data', ['c'])).toBe(
      'SELECT "x", (SELECT sum("y") AS "m" FROM "data") AS "m" FROM "other"'
    );
  });
});
