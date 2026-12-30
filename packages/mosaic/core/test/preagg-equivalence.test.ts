import { describe, expect, it } from 'vitest';
import type { ExprNode, FilterExpr, Query as QueryType } from '@uwdata/mosaic-sql';
import { Query, ScalarSubqueryNode, and, avg, column, corr, count, div, eq, filterPushdown, gt, literal, mul, or, row_number, sql, star, stddev, sum } from '@uwdata/mosaic-sql';
import { Selection, clauseInterval, clausePoint, type MosaicClient, type SelectionClause } from '../src/index.js';
import { comparePreagg, comparePreaggSteps } from './util/compare-preagg.js';

type FilteredQuery = (filter?: FilterExpr) => QueryType;

const load = `CREATE TABLE events AS SELECT * FROM (VALUES
  (1, 'desktop', 10, 1), (1, 'desktop', 10, 2), (1, 'desktop', 10, 3), (1, 'mobile', 10, 4),
  (2, 'desktop', 10, 5), (2, 'desktop', 11, 6), (2, 'mobile', 12, 7),
  (3, 'desktop', 11, 9)
) t(id, device, day, price)`;

const A = {};
const B = {};
const device = (value = 'desktop') => clausePoint('device', value, { source: A });
const id = (value: number) => clausePoint('id', value, { source: B });

const events = () => Query.from('events');
const byId = () => events().select({ id: 'id', n: count() }).groupby('id').orderby('id');
const total = (f: FilterExpr) => new ScalarSubqueryNode(events().select({ n: count() }).where(f));
const mean = (f: FilterExpr) => new ScalarSubqueryNode(events().select({ p: avg('price') }).where(f));

describe('Pre-aggregation of filters', () => {
  it.each<[string, FilteredQuery]>([
    ['WHERE', (f = []) => byId().where(f)],
    ['WHERE within AND', (f = []) => byId().where(and(gt('price', 1), f))],
    ['WHERE alongside HAVING', (f = []) => byId().where(f).having(gt(count(), 0))],
    ['WHERE alongside an unfiltered total', (f = []) => events()
      .select({ id: 'id', p: div(count(), total([])) }).where(f).groupby('id').orderby('id')],
    ['WHERE of a CTE', (f = []) => Query
      .with({ b: events().select('id', 'device').where(f) })
      .from('b').select({ n: count() })],
    ['filter pushdown', (f = []) => filterPushdown(byId(), 'events', f)]
  ])('optimizes filters in %s', async (_, query) => {
    expect(await comparePreagg(load, query, id(1), device())).toBe('optimized');
  });

  it.each<[string, FilteredQuery]>([
    ['HAVING', (f = []) => events()
      .select({ id: 'id', device: 'device', n: count() })
      .groupby('id', 'device').having(f).orderby('id')],
    ['QUALIFY', (f = []) => events()
      .select({ id: 'id', device: 'device', n: count() })
      .groupby('id', 'device').orderby('id')
      .qualify(eq(row_number().partitionby('id', 'device'), 1), f)],
    ['an aggregate FILTER', (f = []) => events()
      .select({ n: count().where(and(literal(true), f)) })],
    ['a CASE expression', (f = []) => events()
      .select({ n: sum(sql`CASE WHEN ${and(literal(true), f)} THEN 1 ELSE 0 END`) })],
    ['WHERE and a selected subquery', (f = []) => events()
      .select({ id: 'id', p: div(count(), total(f)) }).where(f).groupby('id').orderby('id')],
    ['WHERE and a WHERE subquery', (f = []) => events()
      .select({ n: count() }).where(f, gt('price', mean(f)))],
    ['a disjunction', (f = []) => events()
      .select({ n: count() }).where(or(and(literal(true), f), eq('device', literal('mobile'))))],
    ['HAVING of a CTE', (f = []) => Query
      .with({ b: events().select({ id: 'id', device: 'device', n: count() }).groupby('id', 'device').having(f) })
      .from('b').select({ n: sum('n') })],
    ['an aggregate FILTER of a CTE', (f = []) => Query
      .with({ b: events().select({ id: 'id', device: 'device', n: count().where(and(literal(true), f)) }).groupby('id', 'device') })
      .from('b').select({ n: sum('n') })],
    ['a disjunction of a CTE', (f = []) => Query
      .with({ b: events().select('id', 'device').where(or(and(literal(true), f), eq('device', literal('mobile')))) })
      .from('b').select({ n: count() })],
    ['a subquery of a CTE', (f = []) => Query
      .with({ b: events().select('id', 'device', { m: total(f) }).where(f) })
      .from('b').select({ n: count(), m: sum('m') })],
    ['some inputs of a set operation', (f = []) => Query
      .from(Query.unionAll(events().select('id').where(f), events().select('id')))
      .select({ n: count() })],
    ['one of two CTEs', (f = []) => Query
      .with({ a: events().select('id').where(f), b: events().select('id') })
      .from(Query.unionAll(Query.from('a').select('id'), Query.from('b').select('id')))
      .select({ n: count() })],
    ['no clause', () => events().select({ n: count() })]
  ])('does not optimize filters in %s', async (_, query) => {
    expect(await comparePreagg(load, query, id(1), device())).toBe('unsupported');
  });
});

describe('Pre-aggregation of queries with side inputs', () => {
  const tables = `${load};
    CREATE TABLE dims AS SELECT * FROM (VALUES (1), (2)) t(id);
    UPDATE events SET price = 40 WHERE device = 'mobile'`;
  const clauses = () => [
    device(),
    clausePoint(sql`upper("device")`, 'DESKTOP', { source: A })
  ];
  const base = (f: FilterExpr) => events().select('id', 'device', 'price').where(f);
  const dims = () => Query.from('dims').select('id');
  const meanOf = (table: string) => new ScalarSubqueryNode(Query.from(table).select({ p: avg('price') }));

  it.each<[string, FilteredQuery]>([
    ['another table read by a subquery', (f = []) => Query.with({ e: base(f), d: dims() })
      .from('e').select({ n: count() }).where(sql`id IN (SELECT id FROM d)`)],
    ['an unused CTE of another table', (f = []) => Query.with({ e: base(f), d: dims() })
      .from('e').select({ n: count() })],
    ['an unused filtered CTE', (f = []) => Query.with({ e: base(f) })
      .from('events').select({ n: count() }).where(f)],
    ['an unfiltered subquery of the same table', (f = []) => Query.with({ e: base(f), all: base([]) })
      .from('e').select({ n: count() }).where(gt('price', meanOf('all')))]
  ])('optimizes %s', async (_, query) => {
    for (const clause of clauses()) {
      expect(await comparePreagg(tables, query, clause)).toBe('optimized');
    }
  });

  it.each<[string, FilteredQuery]>([
    ['a union with another table', (f = []) => Query
      .from(Query.unionAll(events().select('id').where(f), dims())).select({ n: count() })],
    ['a subquery of a filtered CTE', (f = []) => Query.with({ e: base(f) })
      .from('events').select({ n: count() }).where(f, gt('price', meanOf('e')))],
    ['a verbatim subquery of a filtered CTE', (f = []) => Query.with({ e: base(f) })
      .from('events').select({ n: count() }).where(f, sql`price > (SELECT avg(price) FROM "e")`)],
    ['a total of the same CTE', (f = []) => Query.with({ e: base(f) })
      .from('e').select({ id: 'id', p: div(sum('price'), meanOf('e')) }).groupby('id').orderby('id')],
    ['a subquery of a derived CTE', (f = []) => Query
      .with({ e: base(f), m: Query.from('e').select({ p: avg('price') }) })
      .from('e').select({ n: count() }).where(sql`price > (SELECT p FROM m)`)],
    ['a filter only in an unused CTE', (f = []) => Query.with({ e: base(f) })
      .from('events').select({ n: count() })],
    ['a filter only in a subquery', (f = []) => Query.with({ e: base(f) })
      .from('events').select({ n: count() }).where(sql`id IN (SELECT id FROM e)`)]
  ])('does not optimize %s', async (_, query) => {
    for (const clause of clauses()) {
      expect(await comparePreagg(tables, query, clause)).toBe('unsupported');
    }
  });
});

describe('Pre-aggregation of verbatim SQL', () => {
  const day = clausePoint('day', 10, { source: A });
  const filtered = (f: FilterExpr) => byId().where(f);

  it.each<[string, FilteredQuery]>([
    ['HAVING', (f = []) => filtered(f).having(sql`count (*) > 1`)],
    ['HAVING after a subquery', (f = []) => filtered(f).having(sql`(select 1) < count(*)`)],
    ['a QUALIFY window', (f = []) => filtered(f)
      .qualify(sql`row_number() OVER (ORDER BY count(*) DESC) = 1`)],
    ['an ORDER BY window', (f = []) => events().select({ id: 'id', n: count() })
      .groupby('id').where(f).orderby(sql`rank() OVER (ORDER BY count(*) DESC)`, 'id')]
  ])('does not optimize aggregates in %s', async (_, query) => {
    expect(await comparePreagg(load, query, day)).toBe('unsupported');
  });

  it('optimizes interpolated aggregates', async () => {
    const ranked: FilteredQuery = (f = []) => filtered(f)
      .qualify(sql`row_number() OVER (ORDER BY ${count()} DESC) = 1`);
    expect(await comparePreagg(load, ranked, day)).toBe('optimized');
    const ratio: FilteredQuery = (f = []) => events()
      .select({ m: sql`${sum('price')} / ${count()}` }).where(f);
    expect(await comparePreagg(load, ratio, day)).toBe('optimized');
  });
});

describe('Pre-aggregation of window functions', () => {
  const ranked = (rank: ExprNode): FilteredQuery => (f = []) => events()
    .select({ id: 'id', p: avg('price'), rank }).groupby('id').where(f).orderby('id');

  it.each<[string, FilteredQuery]>([
    ['a window function', ranked(row_number().orderby('id'))],
    ['a verbatim window function', ranked(sql`row_number() OVER (ORDER BY id)`)],
    ['an interpolated window aggregate', (f = []) => events()
      .select({ m: sql`${sum('price')} OVER ()` }).where(f)]
  ])('does not optimize %s without aggregate inputs', async (_, query) => {
    expect(await comparePreagg(load, query, device())).toBe('unsupported');
  });

  it.each<[string, FilteredQuery]>([
    ['with aggregate inputs', ranked(row_number().orderby(count(), 'id'))],
    ['within a scalar subquery', ranked(new ScalarSubqueryNode(
      events().select({ r: row_number().orderby('id') }).limit(1)))],
    ['within a verbatim subquery', ranked(sql`(SELECT row_number() OVER (ORDER BY id) FROM events LIMIT 1)`)]
  ])('optimizes window functions %s', async (_, query) => {
    expect(await comparePreagg(load, query, device())).toBe('optimized');
  });
});

describe('Pre-aggregation of set operations over stars', () => {
  it.each([
    ['renamed', star(null, { rename: { device: 'd' } })],
    ['replaced', star(null, { replace: { device: literal('desktop') } })],
    ['excluded', star(null, { exclude: ['device'] })]
  ])('optimizes %s columns', async (_, select) => {
    const input = (f: FilterExpr) => events().select(select).where(f);
    const query: FilteredQuery = (f = []) => Query
      .from(Query.unionAll(input(f), input(f))).select({ s: sum('id') });
    expect(await comparePreagg(load, query, device())).toBe('optimized');
  });
});

describe('Pre-aggregation of verbatim selection fields', () => {
  const field = sql`CASE WHEN "price" > 3 THEN 'high' ELSE 'low' END`;
  const high = () => clausePoint(field, 'high', { source: A });
  const interval = () => clauseInterval(sql`"price" * 2`, [4, 13], {
    source: A,
    scale: { type: 'identity', domain: [0, 20], range: [0, 20] }
  });
  const sumOf = (cte: QueryType, col: string) =>
    Query.with({ b: cte }).from('b').select({ s: sum(col) });

  it.each<[string, FilteredQuery]>([
    ['omits the column', (f = []) => sumOf(events().select('id').where(f), 'id')],
    ['redefines the column', (f = []) => sumOf(
      events().select({ price: sql`price / 10`, id: 'id' }).where(f), 'id')],
    ['selects all columns', (f = []) => sumOf(events().select('*').where(f), 'id')],
    ['uses the pushed column name', (f = []) => sumOf(
      events().select({ __active0: 'id' }).where(f), '__active0')],
    ['aggregates', (f = []) => sumOf(
      events().select({ id: 'id', n: count() }).groupby('id').where(f), 'n')],
    ['reads another CTE', (f = []) => Query
      .with({ a: events().select('id', 'day').where(f), b: Query.from('a').select('id') })
      .from('b').select({ s: sum('id') })],
    ['is a set operation', (f = []) => sumOf(Query.unionAll(
      events().select('id').where(f), events().select({ id: 'day' }).where(f)), 'id')],
    ['is a set operation over stars', (f = []) => sumOf(Query.unionAll(
      events().select('*').where(f), events().select('*').where(f)), 'id')],
    ['is unfiltered', (f = []) => Query
      .with({ b: events().select({ price: sql`price / 2`, id: 'id' }) })
      .from('b').select({ s: sum('id') }).where(f)]
  ])('optimizes a CTE that %s', async (_, query) => {
    expect(await comparePreagg(load, query, high())).toBe('optimized');
    expect(await comparePreagg(load, query, interval())).toBe('optimized');
  });

  it('does not optimize a filter between subqueries', async () => {
    const query: FilteredQuery = (f = []) => Query
      .with({ a: events().select({ price: sql`price / 2`, id: 'id' }), b: Query.from('a').select('id').where(f) })
      .from('b').select({ s: sum('id') });
    expect(await comparePreagg(load, query, high())).toBe('unsupported');
  });
});

describe('Pre-aggregation of mean-centered aggregates', () => {
  const price = column('price', 'e');
  const day = column('day', 'e');

  it.each<[string, FilteredQuery]>([
    ['an aliased table', (f = []) => Query
      .from({ e: 'events' }).select({ s: stddev(price), c: corr(price, day) }).where(f)],
    ['an aliased table within an expression', (f = []) => Query
      .from({ e: 'events' }).select({ s: stddev(mul(price, 2)) }).where(f)],
    ['an aliased table of a CTE', (f = []) => Query
      .with({ b: Query.from({ e: 'events' }).select({ p: price }).where(f) })
      .from('b').select({ s: stddev('p') })],
    ['a table qualified by its own name', (f = []) => events()
      .select({ s: stddev(column('price', 'events')) }).where(f)]
  ])('optimizes %s', async (_, query) => {
    expect(await comparePreagg(load, query, device())).toBe('optimized');
  });

  it('does not optimize comma joins', async () => {
    const query: FilteredQuery = (f = []) => Query
      .from({ e: 'events', o: 'events' })
      .select({ s: stddev(column('price', 'o')) })
      .where(eq(column('id', 'e'), column('id', 'o')), f);
    expect(await comparePreagg(load, query, clausePoint(column('device', 'e'), 'desktop', { source: A })))
      .toBe('unsupported');
  });
});

describe('Pre-aggregation of selection strategies', () => {
  const athletes = `CREATE TABLE athletes AS SELECT * FROM (VALUES
    ('Ada', 'swim'), ('Bo', 'swim'), ('Cy', 'swim'), ('Di', 'swim'), ('Ed', 'run'), ('Fi', 'run')
  ) t(name, sport)`;
  const total: FilteredQuery = (f = []) => Query.from('athletes').select({ n: count() }).where(f);

  type Step = (sel: Selection, client: MosaicClient) => void;
  const run = (select: () => Selection, ...steps: Step[]) => comparePreaggSteps(athletes, total, () => {
    const selection = select();
    return { selection, steps: steps.map(step => client => step(selection, client)) };
  });

  const name = (value?: string, clients?: Set<MosaicClient>) =>
    clausePoint('name', value, { source: A, clients });
  const sport = (value?: string) => clausePoint('sport', value, { source: B });
  const update = (clause: SelectionClause): Step => sel => { sel.update(clause); };
  const updateOwn = (value?: string): Step => (sel, client) => { sel.update(name(value, new Set([client]))); };
  const reset: Step = sel => { sel.reset(); };

  const switching = [update(name('Ada')), update(sport('run')), update(sport('swim'))];

  it.each<[string, () => Selection]>([
    ['intersect', () => Selection.intersect()],
    ['crossfilter', () => Selection.crossfilter()],
    ['single', () => Selection.single()],
    ['empty intersect', () => Selection.intersect({ empty: true })],
    ['empty crossfilter', () => Selection.crossfilter({ empty: true })],
    ['empty single', () => Selection.single({ empty: true })]
  ])('optimizes %s selections', async (_, select) => {
    expect(await run(select, ...switching)).toEqual(['optimized', 'optimized', 'optimized']);
  });

  it.each<[string, () => Selection]>([
    ['union', () => Selection.union()],
    ['crossfiltered union', () => Selection.union({ cross: true })],
    ['empty union', () => Selection.union({ empty: true })]
  ])('optimizes %s selections of one clause only', async (_, select) => {
    expect(await run(select, ...switching)).toEqual(['optimized', 'standard', 'standard']);
  });

  it('optimizes unions with clauses that do not apply to the client', async () => {
    expect(await run(
      () => Selection.union({ cross: true }),
      update(sport('run')), updateOwn('Ada'), update(sport('swim')), update(sport())
    )).toEqual(['optimized', 'skipped', 'optimized', 'optimized']);
  });

  it('optimizes unions again once other clauses are removed', async () => {
    expect(await run(
      () => Selection.union(),
      update(name('Ada')), update(sport('run')), update(name('Bo')), update(sport()),
      update(name('Cy')), update(name())
    )).toEqual(['optimized', 'standard', 'standard', 'standard', 'optimized', 'optimized']);
  });

  it('matches cleared clauses', async () => {
    const steps = [update(name('Ada')), update(name()), update(name('Bo')), update(sport('run')), update(name()), update(sport())];
    expect(await run(() => Selection.intersect(), ...steps))
      .toEqual(['optimized', 'optimized', 'optimized', 'optimized', 'standard', 'standard']);
    expect(await run(() => Selection.intersect({ empty: true }), ...steps))
      .toEqual(['optimized', 'standard', 'optimized', 'optimized', 'standard', 'standard']);
  });

  it('matches an emptied crossfilter for the client that cleared it', async () => {
    const running = sport('run');
    expect(await run(
      () => Selection.crossfilter({ empty: true }),
      update(running), updateOwn('Ada'), sel => { sel.reset([running]); }, updateOwn()
    )).toEqual(['optimized', 'skipped', 'standard', 'standard']);
  });

  it.each<[string, () => Selection]>([
    ['intersect', () => Selection.intersect({ empty: true })],
    ['union', () => Selection.union({ empty: true })]
  ])('matches %s selections after a reset', async (_, select) => {
    expect(await run(select, update(name('Ada')), reset, update(name('Bo'))))
      .toEqual(['optimized', 'standard', 'optimized']);
  });

  it.each<[string, () => Selection]>([
    ['intersect', () => Selection.intersect({ empty: true })],
    ['union', () => Selection.union()]
  ])('matches %s selections activated before an update', async (_, select) => {
    await run(
      select,
      sel => { sel.activate(name('Ada')); }, update(name('Ada')),
      sel => { sel.activate(sport('run')); }, update(sport('run'))
    );
  });

  it('matches derived selections', async () => {
    await comparePreaggSteps(athletes, total, () => {
      const names = Selection.single();
      const sports = Selection.intersect();
      return {
        selection: Selection.union({ empty: true, include: [names, sports] }),
        steps: [
          () => { names.update(name('Ada')); }, () => { sports.update(sport('run')); },
          () => { names.update(name()); }, () => { sports.reset(); }
        ]
      };
    });
  });
});
