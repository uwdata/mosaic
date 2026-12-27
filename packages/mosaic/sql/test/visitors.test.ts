import { expect, describe, it } from 'vitest';
import { abs, add, asVerbatim, collectAggregates, collectColumns, collectParams, column, count, div, eq, isAggregateExpression, isWindowExpression, join, Query, row_number, ScalarSubqueryNode, sql, sum, WindowDefNode } from '../src/index.js';
import type { ExprNode } from '../src/index.js';
import { stubParam } from './util/stub-param.js';
import { validateQuery } from './util/validate.js';

// mirrors vgplot markQuery: fields not detected as aggregates become
// GROUP BY dimensions
function markStyleQuery(fields: Record<string, ExprNode>) {
  const q = Query.from('t1').select(fields);
  const entries = Object.entries(fields);
  const dims = entries
    .filter(([, f]) => !isAggregateExpression(f))
    .map(([as]) => as);
  if (dims.length < entries.length) q.groupby(dims);
  return q;
}

describe('Visitor functions', () => {
  it('include column collection', () => {
    const a = column('a');
    const b = column('b');

    const expr1 = sql`(${a} + ${b}) / ${a}`;
    expect(collectColumns(expr1)).toStrictEqual([a, b]);

    const expr2 = sql`(${'a'} + ${'b'}) ${'a'}`;
    expect(collectColumns(expr2)).toStrictEqual([]);
  });

  it('include param collection', () => {
    const a = stubParam(1);
    const b = stubParam(2);

    const expr1 = sql`(${a} + ${b}) / ${a}`;
    expect(collectParams(expr1)).toStrictEqual([a, b]);

    const expr2 = sql`(${'a'} + ${'b'}) ${'a'}`;
    expect(collectParams(expr2)).toStrictEqual([]);
  });

  it('include columns inside a join condition', () => {
    const q = Query.select('*').from(
      join('t1', 't2', { on: eq(column('a', 't1'), column('b', 't2')) })
    );
    const cols = collectColumns(q).map(c => c.column);
    expect(cols).toContain('a');
    expect(cols).toContain('b');
  });

  it('include params inside a join condition', () => {
    const p = stubParam(1);
    const q = Query.select('*').from(
      join('t1', 't2', { on: eq(column('a', 't1'), p) })
    );
    expect(collectParams(q)).toStrictEqual([p]);
  });

  it('include aggregate collection', async () => {
    const aggQuery = Query.select({
      count: count(),
      sum: sum('num1'),
      mix: add(sum('num1'), sum('num2'))
    }).from('t1');
    expect(collectAggregates(aggQuery)).toHaveLength(4);
    await validateQuery(aggQuery);

    const normQuery = Query.select({
      norm: div(1, new ScalarSubqueryNode(Query.select({ count: count() }).from('t1')))
    }).from('t1');
    expect(collectAggregates(normQuery)).toHaveLength(0);
    await validateQuery(normQuery);
  });

  it('include aggregate function detection', () => {
    expect(isAggregateExpression(column('a'))).toBe(0);
    expect(isAggregateExpression(add(1, 2))).toBe(0);
    expect(isAggregateExpression(abs(-1))).toBe(0);

    expect(isAggregateExpression(count())).toBe(1);
    expect(isAggregateExpression(sum(sum('foo')).orderby('a'))).toBe(1);

    expect(isAggregateExpression(asVerbatim('count(*)'))).toBe(2);
    expect(isAggregateExpression(sql`count(*)`)).toBe(2);
    expect(isAggregateExpression(sql`count(${column('a')})`)).toBe(2);

    expect(isAggregateExpression(count().orderby('a'))).toBe(0);
    expect(isAggregateExpression(asVerbatim('count(*) OVER (ORDER BY a)'))).toBe(0);
    expect(isAggregateExpression(sql`count(*) OVER (ORDER BY a)`)).toBe(0);
    expect(isAggregateExpression(sql`count(${column('a')}) OVER (ORDER BY a)`)).toBe(0);
  });

  it('include window expression detection', () => {
    expect(isWindowExpression(row_number())).toBe(true);
    expect(isWindowExpression(add(1, sum('a').orderby('b')))).toBe(true);
    expect(isWindowExpression(asVerbatim('rank() OVER (ORDER BY a)'))).toBe(true);
    expect(isWindowExpression(sql`sum(${column('a')})\nover win`)).toBe(true);
    expect(isWindowExpression(sql`${row_number()} + 1`)).toBe(true);
    expect(isWindowExpression(sql`(SELECT max(a) FROM t) - lag(a) OVER (ORDER BY a)`)).toBe(true);

    expect(isWindowExpression(sql`count(*) FILTER (WHERE a > 1) OVER ()`)).toBe(true);

    expect(isWindowExpression(sql`(SELECT rank() OVER (ORDER BY a) FROM t LIMIT 1)`)).toBe(false);
    expect(isWindowExpression(sql`') over ('`)).toBe(false);
    expect(isWindowExpression(column('over'))).toBe(false);
    expect(isWindowExpression(sum('a'))).toBe(false);
    expect(isWindowExpression(sql`sum(a) + overage`)).toBe(false);
    expect(isWindowExpression(new ScalarSubqueryNode(
      Query.from('t').select({ r: row_number() })
    ))).toBe(false);
  });

  it('include whitespace-tolerant verbatim window detection', async () => {
    const variants: [string, ExprNode][] = [
      ['avg(num1) OVER(PARTITION BY txt1)', sql`avg(num1) OVER(PARTITION BY txt1)`],
      ['avg(num1)\nOVER (PARTITION BY txt1)', sql`avg(num1)\nOVER (PARTITION BY txt1)`],
      ['avg(num1)  over (partition by txt1)', sql`avg(num1)  over (partition by txt1)`],
      ['avg(num1) OVER (PARTITION BY txt1)', sql`avg(num1) OVER (PARTITION BY txt1)`]
    ];
    for (const [text, expr] of variants) {
      expect(isAggregateExpression(expr)).toBe(0);
      await expect(markStyleQuery({ y: expr, d: sql`txt2` })).toBeValidQuery(
        `SELECT ${text} AS "y", txt2 AS "d" FROM "t1"`
      );
    }
  });

  it('include named-window verbatim window detection', async () => {
    const expr = sql`avg(num1) OVER win`;
    expect(isAggregateExpression(expr)).toBe(0);
    const q = markStyleQuery({ y: expr, d: sql`txt2` })
      .window({ win: new WindowDefNode().partitionby('txt1') });
    await expect(q).toBeValidQuery(
      'SELECT avg(num1) OVER win AS "y", txt2 AS "d" FROM "t1" '
      + 'WINDOW "win" AS (PARTITION BY "txt1")'
    );
  });
});

describe('Verbatim aggregate detection', () => {
  const exprs = [
    'arg_max_nulls_last(txt1, num1)',
    'arg_min_nulls_last(txt1, num1)',
    'argmax(txt1, num1)',
    'argmin(txt1, num1)',
    'count_if(flag1)',
    "group_concat(txt1, ', ')",
    "listagg(txt1, ', ')",
    'sem(num1)'
  ];

  for (const expr of exprs) {
    const name = expr.slice(0, expr.indexOf('('));
    it(`covers ${name}`, async () => {
      await expect(markStyleQuery({ y: asVerbatim(expr), x: count() }))
        .toBeValidQuery(`SELECT ${expr} AS "y", count(*) AS "x" FROM "t1"`);
    });
  }

  it.each([
    'max (num1)',
    'MAX\n(num1)',
    '(select max(num2) from t2) + sum(num1)',
    'sum(num1) + (select max(num2) from t2)',
    "(select max(num2) from t2 where txt1 <> ')') + sum(num1)",
    'count(*) filter (where num1 > 1)',
    'quantile_cont(0.5) within group (order by num1)',
    'sum(sum(num1)) over ()',
    'sum(num1) / sum(sum(num1)) over ()',
    'row_number() over (order by count(*))',
    'row_number() over (order by count (*))',
    'max /* c */ (num1)',
    "'--' || max(num1)",
    '-- note\nmax(num1)'
  ])('finds aggregates in %j', text => {
    expect(isAggregateExpression(asVerbatim(text))).toBe(2);
  });

  it.each([
    'num1 / (\n  SELECT max(num1) FROM t1\n)',
    'num1 / (select (max(num1)) from t1)',
    'num1 / (with t as (select 1 as x) select max(x) from t)',
    'exists(select max(num1) from t1)',
    'num1 = any (select max(num1) from t1)',
    'count_total * (num1 + 1)',
    "'count (' || txt1",
    '"count (x)"',
    'avg (num1) over (partition by txt1)',
    'count(*) filter (where num1 > 1) over ()',
    'num1 /* count(*) */',
    'num1 -- count(*)',
    'sum(num1) /* c */ over ()'
  ])('finds no aggregates in %j', text => {
    expect(isAggregateExpression(asVerbatim(text))).toBe(0);
  });

  it('distinguishes interpolated aggregates from text', () => {
    expect(isAggregateExpression(sql`row_number() OVER (ORDER BY ${count()})`)).toBe(1);
    expect(isAggregateExpression(sql`${sum('num1')} / ${add(sql`count(*)`, 1)}`)).toBe(3);
    expect(isAggregateExpression(sql`${sum('num1')} OVER ()`)).toBe(0);
    expect(isAggregateExpression(sql`1 / ${new ScalarSubqueryNode(
      Query.from('t1').select({ n: count() })
    )}`)).toBe(0);
  });

  it('groups by dimensions alongside verbatim aggregates', async () => {
    const exprs = [
      'max (num1)',
      '(select max(num2) from t2) + sum(num1)',
      'row_number() over (order by count(*))'
    ];
    for (const expr of exprs) {
      await expect(markStyleQuery({ y: asVerbatim(expr), d: sql`txt2` }))
        .toBeValidQuery(`SELECT ${expr} AS "y", txt2 AS "d" FROM "t1" GROUP BY "d"`);
    }
    const scalar = 'num1 / (\n  SELECT max(num1) FROM t1\n)';
    await expect(markStyleQuery({ y: asVerbatim(scalar), d: sql`txt2` }))
      .toBeValidQuery(`SELECT ${scalar} AS "y", txt2 AS "d" FROM "t1"`);
  });

  it('scans long text in linear time', () => {
    const start = performance.now();
    for (const s of ['x'.repeat(3e5), '('.repeat(3e5), ' '.repeat(3e5), 'sum(x) '.repeat(5e4), '/*'.repeat(1e5)]) {
      isAggregateExpression(asVerbatim(s));
    }
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
