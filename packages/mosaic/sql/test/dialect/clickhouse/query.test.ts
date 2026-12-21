import { expect, describe, it } from 'vitest';
import {
  abs,
  all,
  argmax,
  asof_join,
  clickHouseCodeGenerator,
  column,
  count,
  desc,
  gt,
  join,
  placeholder,
  min,
  mul,
  positional_join,
  Query
} from '../../../src/index.js';

const gen = clickHouseCodeGenerator;

describe('ClickHouse set operation overrides', () => {
  it('rewrites bare UNION as UNION DISTINCT', () => {
    const query = [
      Query.select('foo', 'bar', 'baz').from('data1'),
      Query.select('foo', 'bar', 'baz').from('data2')
    ];
    expect(Query.union(...query).toString(gen))
      .toBe(query.map(q => `(${q.toString(gen)})`).join(' UNION DISTINCT '));
  });

  it('preserves UNION ALL', () => {
    const query = [
      Query.select('foo', 'bar', 'baz').from('data1'),
      Query.select('foo', 'bar', 'baz').from('data2')
    ];
    expect(Query.unionAll(...query).toString(gen))
      .toBe(query.map(q => `(${q.toString(gen)})`).join(' UNION ALL '));
  });

  it.each([
    ['union', 'UNION DISTINCT'], ['unionAll', 'UNION ALL'],
    ['intersect', 'INTERSECT'], ['intersectAll', 'INTERSECT ALL'],
    ['except', 'EXCEPT'], ['exceptAll', 'EXCEPT ALL']
  ] as const)('scopes global clauses around %s', (method, op) => {
    const query = Query[method](
      Query.select('*').from('a').orderby('x').limit(2),
      Query.select('*').from('b')
    ).orderby('x').limit(3).offset(1);
    const original = query.toString();
    expect(query.toString(gen)).toBe(
      'SELECT * FROM ((SELECT * FROM "a" ORDER BY "x" LIMIT 2) '
      + `${op} (SELECT * FROM "b")) ORDER BY "x" LIMIT 3 OFFSET 1`
    );
    expect(query.toString()).toBe(original);
  });

  it('wraps shared CTEs even without global clauses', () => {
    const query = Query.with({ t: Query.select('x').from('data') }).unionAll(
      Query.select('x').from('t'),
      Query.select('x').from('t')
    );
    expect(query.toString(gen)).toBe(
      'WITH "t" AS (SELECT "x" FROM "data") '
      + 'SELECT * FROM ((SELECT "x" FROM "t") UNION ALL (SELECT "x" FROM "t"))'
    );
  });

  it('rejects percentage limits on set operations', () => {
    expect(() => Query.unionAll(
      Query.select('x').from('a'),
      Query.select('x').from('b')
    ).limitPercent(10).toString(gen)).toThrow(/LIMIT PERCENT is not supported/);
  });

  it('rejects BY NAME set operations', () => {
    const query = [
      Query.select('foo').from('data1'),
      Query.select('foo').from('data2')
    ];
    expect(() => Query.unionByName(...query).toString(gen))
      .toThrow(/UNION BY NAME is not supported/);
    expect(() => Query.unionAllByName(...query).toString(gen))
      .toThrow(/UNION ALL BY NAME is not supported/);
  });
});

describe('ClickHouse select-alias collision overrides', () => {
  it('rewrites SELECT when an alias collides', () => {
    const q = Query
      .select({
        power: argmax(column('power'), column('time_stamp')),
        time_stamp: min(column('time_stamp'))
      })
      .from('t')
      .groupby(column('time_stamp'));
    expect(q.toString(gen)).toBe(
      'SELECT "__clickhouse_alias_0" AS "power", "__clickhouse_alias_1" AS "time_stamp" '
      + 'FROM (SELECT argMaxOrNull("power", "time_stamp") AS "__clickhouse_alias_0", '
      + 'minOrNull("time_stamp") AS "__clickhouse_alias_1" '
      + 'FROM "t" GROUP BY "time_stamp")'
    );
  });

  it('maps only bare ORDER BY aliases to placeholders', () => {
    const q = Query
      .select({ k: mul(-1, 'k'), n: count() })
      .from('t')
      .groupby('k')
      .orderby('k', desc('n'), column('k', 't'), abs('k'));
    expect(q.toString(gen)).toBe(
      'SELECT "__clickhouse_alias_0" AS "k", "__clickhouse_alias_1" AS "n" '
      + 'FROM (SELECT (-1 * "k") AS "__clickhouse_alias_0", count(*) AS "__clickhouse_alias_1" '
      + 'FROM "t" GROUP BY "k" '
      + 'ORDER BY "__clickhouse_alias_0", "__clickhouse_alias_1" DESC, "t"."k", abs("k"))'
    );
  });

  it('rejects star projections with shadowing aliases', () => {
    const q = Query.select('*', { y: mul('y', 10) }).from('t').orderby('y');
    expect(() => q.toString(gen)).toThrow(/Star projections cannot be combined/);
  });

  it('does not treat star projections as aliases', () => {
    const q = Query.select('*').from('t').groupby('a').having(gt(count('*'), 1));
    expect(q.toString(gen)).toBe('SELECT * FROM "t" GROUP BY "a" HAVING (count(*) > 1)');
  });
});

describe('ClickHouse ALL overrides', () => {
  it('renders GROUP BY ALL and ORDER BY ALL', () => {
    expect(Query.from('t').select('a', { n: count() }).groupby(all()).toString(gen))
      .toBe('SELECT "a", count(*) AS "n" FROM "t" GROUP BY ALL');
    expect(Query.from('t').select('a', 'b').orderby(desc(all())).toString(gen))
      .toBe('SELECT "a", "b" FROM "t" ORDER BY ALL DESC');
  });
});

describe('ClickHouse unsupported queries', () => {
  it('rejects pivot queries', () => {
    expect(() => Query.pivot('data').toString(gen))
      .toThrow(/PIVOT_QUERY is not supported/);
  });

  it('rejects sampling', () => {
    expect(() => Query.select('*').from('data').sample(10).toString(gen))
      .toThrow(/SAMPLE_CLAUSE is not supported/);
  });

  it('rejects percentage limits', () => {
    expect(() => Query.select('*').from('data').limitPercent(10).toString(gen))
      .toThrow(/LIMIT PERCENT is not supported/);
  });

  it('rejects placeholders', () => {
    expect(() => Query.select({ x: placeholder(1) }).toString(gen))
      .toThrow(/PLACEHOLDER is not supported/);
  });

  it('rejects unsupported joins', () => {
    expect(() => Query.select('*').from(positional_join('a', 'b')).toString(gen))
      .toThrow(/Positional joins are not supported/);
    expect(() => Query.select('*').from(asof_join('a', 'b', {
      type: 'RIGHT',
      using: ['x']
    })).toString(gen)).toThrow(/ASOF RIGHT joins are not supported/);
  });

  it('renders supported joins', () => {
    expect(Query.select('*').from(join('a', 'b', { using: ['x'] })).toString(gen))
      .toBe('SELECT * FROM "a" JOIN "b" USING ("x")');
    expect(Query.select('*').from(asof_join('a', 'b', {
      type: 'LEFT',
      using: ['x']
    })).toString(gen)).toBe('SELECT * FROM "a" ASOF LEFT JOIN "b" USING ("x")');
  });
});
