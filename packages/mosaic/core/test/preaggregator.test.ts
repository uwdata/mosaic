import { describe, it, expect } from 'vitest';
import type { CreateQuery, ExprNode, FilterExpr, ScaleOptions, SelectExpr, SelectQuery } from '@uwdata/mosaic-sql';
import { Query, add, and, argmax, argmin, asTableRef, avg, corr, count, covarPop, covariance, cte, desc, eq, filterPushdown, geomean, gt, literal, loadObjects, max, min, mul, neq, product, regrAvgX, regrAvgY, regrCount, regrIntercept, regrR2, regrSXX, regrSXY, regrSYY, regrSlope, sql, stddev, stddevPop, sum, upper, varPop, columns, cpcEstimate, cpcSketch, hllEstimate, hllSketch, hllUnion, kllQuantile, kllSketch, median, quantile, variance, groupingSets, lt, lte, rank, row_number } from '@uwdata/mosaic-sql';
import { clauseComposite, clauseInterval, clauseIntervals, clausePoint, type CompositeMetadata, Coordinator, Param, Selection, SelectionClause } from '../src/index.js';
import type { PreAggregateInfo, PreAggregateOptions } from '../src/preagg/PreAggregator.js';
import { preaggColumns } from '../src/preagg/preagg-columns.js';
import { NodeConnector } from '../src/connectors/NodeConnector.js';
import { TestClient } from './util/test-client.js';

async function setup(loadQuery: CreateQuery | string, preagg?: PreAggregateOptions) {
  const mc = new Coordinator(await NodeConnector.make(), {
    logger: null,
    cache: false,
    consolidate: false,
    preagg
  });
  await mc.exec(loadQuery);
  return mc;
}

type Datum = { measure: number };
type RunMeasure = ExprNode | ((predicate?: FilterExpr) => Query);

const loadQuery = loadObjects('testData', [
  { dim: 'a', cat: 'c', order: 1, x: 1, y: 9 },
  { dim: 'a', cat: 'c', order: 2, x: 2, y: 8 },
  { dim: 'b', cat: 'd', order: 1, x: 3, y: 7 },
  { dim: 'b', cat: 'd', order: 2, x: 4, y: 6 },
  { dim: 'b', cat: 'd', order: 3, x: null, y: null }
]);

/**
 * Query the test dataset with the given measure, filtered by the clause.
 * @param measure The aggregate measure or query function for the client.
 * @param clause The selection clause to apply.
 * @param preagg Pre-aggregation options.
 * @param load Data loading query.
 * @returns The measure value, the pre-aggregation entry (if any),
 *  and the coordinator.
 */
async function runQuery(
  measure: RunMeasure,
  clause: SelectionClause,
  preagg?: PreAggregateOptions,
  load: CreateQuery | string = loadQuery
) {
  const mc = await setup(load, preagg);
  const sel = Selection.single({ cross: true });

  return new Promise<{ value: number, info?: PreAggregateInfo, mc: Coordinator }>((resolve, reject) => {
    let iter = 0;
    const client = new TestClient(null, sel, {
      query(filter = []) {
        return typeof measure === 'function'
          ? measure(filter)
          : Query.from('testData').select({ measure }).where(filter);
      },
      queryResult(data: unknown) {
        if (iter) {
          resolve({
            value: (Array.from(data as Iterable<Datum>))[0].measure,
            info: mc.preaggregator.entries.get(client) as PreAggregateInfo | undefined,
            mc
          });
        }
        ++iter;
        return this;
      },
      queryError(err: Error) {
        console.error('QUERY ERROR', err);
        reject(err);
      }
    });
    mc.connect(client);
    client.pending.then(() => sel.update(clause)).catch(err => {
      console.error(err);
    });
  });
}

/**
 * Query the test dataset with the given measure, filtered by a point
 * selection on dim = 'b'.
 * @param measure The aggregate measure or query function for the client.
 * @returns The measure value and whether pre-aggregation was applied.
 */
async function run(measure: RunMeasure): Promise<[number, boolean]> {
  const { value, info } = await runQuery(measure, clausePoint('dim', 'b', { source: {} }));
  return [value, !!info];
}

describe('PreAggregator', () => {
  it('materializes into the mosaic schema', async () => {
    const { info } = await runQuery(sum('x'), clausePoint('dim', 'b', { source: {} }));
    expect(info!.table!.table).toEqual(['memory', 'mosaic', expect.stringMatching(/^preagg_[0-9a-f]{16}$/)]);
  });

  it('supports count aggregate', async () => {
    expect(await run(count())).toStrictEqual([3, true]);
    expect(await run(count('x'))).toStrictEqual([2, true]);
  });

  it('supports empty count aggregate', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: count() })
        .where(predicate, false);
    };
    expect(await run(query)).toStrictEqual([0, true]);
  });

  it('supports sum aggregate', async () => {
    expect(await run(sum('x'))).toStrictEqual([7, true]);
  });

  it('supports avg aggregate', async () => {
    expect(await run(avg('x'))).toStrictEqual([3.5, true]);
  });

  it('supports geomean aggregate', async () => {
    const [result, optimized] = await run(geomean('x'));

    expect(result).toBeCloseTo(Math.sqrt(12), 10);
    expect(optimized).toBe(true);
  });

  it('supports min aggregate', async () => {
    expect(await run(min('x'))).toStrictEqual([3, true]);
  });

  it('supports max aggregate', async () => {
    expect(await run(max('x'))).toStrictEqual([4, true]);
  });

  it('supports product aggregate', async () => {
    expect(await run(product('x'))).toStrictEqual([12, true]);
  });

  it('supports argmax aggregate', async () => {
    expect(await run(argmax('dim', 'x'))).toStrictEqual(['b', true]);
  });

  it('supports argmin aggregate', async () => {
    expect(await run(argmin('dim', 'x'))).toStrictEqual(['b', true]);
  });

  it('supports variance aggregate', async () => {
    expect(await run(variance('x'))).toStrictEqual([0.5, true]);
  });

  it('supports varPop aggregate', async () => {
    expect(await run(varPop('x'))).toStrictEqual([0.25, true]);
  });

  it('supports stddev aggregate', async () => {
    expect(await run(stddev('x'))).toStrictEqual([Math.sqrt(0.5), true]);
  });

  it('supports stddevPop aggregate', async () => {
    expect(await run(stddevPop('x'))).toStrictEqual([Math.sqrt(0.25), true]);
  });

  it('supports covariance aggregate', async () => {
    expect(await run(covariance('x', 'y'))).toStrictEqual([-0.5, true]);
    expect(await run(covariance('y', 'x'))).toStrictEqual([-0.5, true]);
  });

  it('supports covarPop aggregate', async () => {
    expect(await run(covarPop('x', 'y'))).toStrictEqual([-0.25, true]);
    expect(await run(covarPop('y', 'x'))).toStrictEqual([-0.25, true]);
  });

  it('supports corr aggregate', async () => {
    expect(await run(corr('x', 'y'))).toStrictEqual([-1, true]);
    expect(await run(corr('y', 'x'))).toStrictEqual([-1, true]);
  });

  it('supports regression aggregates', async () => {
    expect(await run(regrCount('y', 'x'))).toStrictEqual([2, true]);
    expect(await run(regrAvgX('y', 'x'))).toStrictEqual([3.5, true]);
    expect(await run(regrAvgY('y', 'x'))).toStrictEqual([6.5, true]);
    expect(await run(regrSXX('y', 'x'))).toStrictEqual([0.5, true]);
    expect(await run(regrSYY('y', 'x'))).toStrictEqual([0.5, true]);
    expect(await run(regrSXY('y', 'x'))).toStrictEqual([-0.5, true]);
    expect(await run(regrSlope('y', 'x'))).toStrictEqual([-1, true]);
    expect(await run(regrIntercept('y', 'x'))).toStrictEqual([10, true]);
    expect(await run(regrR2('y', 'x'))).toStrictEqual([1, true]);
  });

  it('supports multi-aggregate expressions', async () => {
    expect(await run(add(sum('x'), product('x')))).toStrictEqual([19, true]);
  });

  it('supports aggregate filter clause', async () => {
    expect(await run(sum('x').where(gt('x', 2)))).toStrictEqual([7, true]);
    expect(await run(sum('x').where(gt('x', 3)))).toStrictEqual([4, true]);
    expect(await run(sum('x').where(gt('x', 4)))).toStrictEqual([null, true]);
  });

  it('does not support distinct aggregates', async () => {
    // should handle query, but through non-optimized route
    expect(await run(count('x').distinct())).toStrictEqual([2, false]);
  });

  it('supports subqueries with aggregates', async () => {
    const query = (predicate: FilterExpr = []) => {
      const counts = Query.from('testData')
        .select({ item: 'x', freq: count() })
        .groupby('x')
        .where(predicate);
      return Query.with({ counts })
        .from('counts')
        .select({ measure: sum(mul(2, 'freq')) });
    };
    expect(await run(query)).toStrictEqual([6, true]);

    const queryNoGroup = (predicate: FilterExpr = []) => {
      const counts = Query.from('testData')
        .select({ freq: count() })
        .where(predicate);
      return Query.with({ counts })
        .from('counts')
        .select({ measure: add(1, sum('freq')) });
    };
    expect(await run(queryNoGroup)).toStrictEqual([4, true]);
  });

  it('does not support subqueries with aggregates read by other expressions', async () => {
    const query = (predicate: FilterExpr = []) => {
      const counts = Query.from('testData')
        .select({ cat: 'cat', n: count() })
        .groupby('cat')
        .where(predicate);
      return Query.from(counts).select({ measure: max('n') });
    };
    const clause = clauseInterval('x', [1, 4], {
      source: {},
      scale: { type: 'linear', domain: [0, 5], range: [0, 100] }
    });
    const { value, info } = await runQuery(query, clause);
    expect([value, !!info]).toStrictEqual([2, false]);
  });

  it('supports sums over counts of subqueries without group by', async () => {
    const query = (predicate: FilterExpr = []) => {
      const counts = Query.from('testData')
        .select({ n: count(), s: sum('y') })
        .where(predicate);
      return Query.from(counts).select({ measure: mul(2, sum('n')), total: sum('s') });
    };
    const clause = (lo: number, hi: number) => clauseInterval('x', [lo, hi], {
      source: {},
      scale: { type: 'linear', domain: [0, 5], range: [0, 100] }
    });
    const run = async (lo: number, hi: number) => {
      const { value, info } = await runQuery(query, clause(lo, hi));
      return [value, !!info];
    };
    expect(await run(1, 4)).toStrictEqual([8, true]);
    expect(await run(10, 20)).toStrictEqual([0, true]);
  });

  it('supports queries with column index references', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x'), dim: 'dim' })
        .groupby(literal(2))
        .where(predicate)
        .orderby(desc(literal(1)))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('supports queries with aggregate order by expressions', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x'), dim: 'dim' })
        .groupby('dim')
        .where(predicate)
        .orderby(sum('y'))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('supports queries with window functions with aggregate inputs', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: sum(sum('y')).orderby('order') })
        .groupby('dim', 'order')
        .where(predicate)
        .qualify(gt('measure', 7));
    };
    expect(await run(query)).toStrictEqual([13, true]);
  });

  it('supports queries with having clause', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: sum('y') })
        .groupby('dim')
        .where(predicate)
        .having(gt(avg('x'), 2));
    };
    expect(await run(query)).toStrictEqual([13, true]);
  });

  it('supports queries with qualify clause containing an aggregate', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: sum(sum('y')).orderby('order') })
        .groupby('dim', 'order')
        .where(predicate)
        .qualify(gt('measure', 7), gt(avg('x'), 0));
    };
    expect(await run(query)).toStrictEqual([13, true]);
  });

  it('does not support verbatim window functions over aggregates', async () => {
    const load = loadObjects('testData', [
      { dim: 'a', x: 1 },
      { dim: 'a', x: 1 },
      { dim: 'a', x: 1 },
      { dim: 'b', x: 1 },
      { dim: 'b', x: 2 }
    ]);
    const qualify = async (expr: ExprNode) => {
      const { value, info } = await runQuery(
        (predicate: FilterExpr = []) => Query.from('testData')
          .select({ measure: count() })
          .groupby('dim')
          .where(predicate)
          .qualify(expr),
        clauseInterval('x', [0, 8], {
          source: {},
          scale: { type: 'identity', domain: [0, 10], range: [0, 10] }
        }),
        undefined,
        load
      );
      return [value, !!info];
    };
    expect(await qualify(sql`row_number() OVER (ORDER BY count(*) DESC) = 1`)).toStrictEqual([3, false]);
    expect(await qualify(sql`max(count(*)) OVER () = count(*)`)).toStrictEqual([3, false]);
    expect(await qualify(sql`row_number() OVER (ORDER BY ${count()} DESC) = 1`)).toStrictEqual([3, true]);
    expect(await qualify(sql`max("measure") OVER () = "measure"`)).toStrictEqual([3, true]);
  });

  it('supports queries with filter pushdown applied', async () => {
    const query = (predicate: FilterExpr = []) => {
      // include a non-selective clause to ensure that we always have
      // a "pushed-down" query input to preaggregation.
      const filter = [neq('dim', literal('c')), predicate].flat();
      const q = Query.from('testData')
        .select({ measure: avg('x'), dim: 'dim' })
        .groupby('dim');
      return filterPushdown(q, 'testData', filter);
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  describe('with a subquery output that shadows a base column', () => {
    const derived = () => Query.from('testData').select({ x: mul('x', 2), y: 'y' });
    const outer = (q: Query, filter: FilterExpr) =>
      Query.from(q).select({ measure: count() }).where(filter);
    const compare = async (query: (filter?: FilterExpr) => Query) => {
      const clause = () => clauseInterval('x', [3, 8], {
        source: {},
        scale: { type: 'identity', domain: [0, 10], range: [0, 10] }
      });
      const direct = await runQuery(query, clause(), { enabled: false });
      const preagg = await runQuery(query, clause());
      expect(preagg.value).toBe(direct.value);
      return [preagg.value, !!preagg.info];
    };

    it('filters subquery output columns', async () => {
      expect(await compare((f = []) => outer(derived(), f))).toStrictEqual([3, true]);
    });

    it('filters base columns with filter pushdown', async () => {
      expect(await compare((f = []) => filterPushdown(outer(derived(), []), 'testData', f)))
        .toStrictEqual([2, true]);
    });

    it('filters base columns within the subquery', async () => {
      expect(await compare((f = []) => outer(derived().where(f), [])))
        .toStrictEqual([2, true]);
    });

    it('does not optimize filters of an intermediate subquery', async () => {
      expect(await compare((f = []) => outer(Query.from(derived()).select('y').where(f), [])))
        .toStrictEqual([3, false]);
    });

    it('leaves the client query as the last query generated', async () => {
      const queries: string[] = [];
      const { info } = await runQuery((f: FilterExpr = []) => {
        const q = outer(derived(), f);
        queries.push(`${q}`);
        return q;
      }, clausePoint('x', 4, { source: {} }));
      expect(info).toBeTruthy();
      expect(queries.some(q => q.includes('IS NOT NULL'))).toBe(true);
      expect(queries.at(-1)).not.toContain('IS NOT NULL');
    });

    it('does not optimize filters at multiple levels', async () => {
      expect(await compare((f = []) => outer(derived().where(f), f)))
        .toStrictEqual([2, false]);
    });
  });

  describe('with filter pushdown below a subquery', () => {
    const load = `CREATE TABLE big AS
      SELECT i AS id, i % 6 AS grp, 50 + (i * 7) % 40 AS weight FROM range(300) t(i)`;
    const big = (x: string) => Query.from('big').select({ x });
    const compare = async (
      derived: Query,
      query = (q: Query, f: FilterExpr) => filterPushdown(q, 'big', f)
    ) => {
      const measure = (f: FilterExpr = []) =>
        query(Query.from(derived).select({ measure: sum('x') }), f);
      const clause = () => clauseInterval('weight', [60, 75], {
        source: {},
        scale: { type: 'identity', domain: [0, 300], range: [0, 300] }
      });
      const direct = await runQuery(measure, clause(), { enabled: false }, load);
      const preagg = await runQuery(measure, clause(), {}, load);
      expect(preagg.value).toBe(direct.value);
      return !!preagg.info?.result;
    };

    it.each<[string, () => Query]>([
      ['LIMIT', () => big('id').orderby('id').limit(40)],
      ['OFFSET', () => big('id').orderby('id').offset(50)],
      ['DISTINCT', () => big('grp').distinct()],
      ['DISTINCT ON', () => big('id').distinctOn('grp').orderby('grp', 'id')],
      ['window functions', () => Query.from('big').select({ x: rank().orderby('id') })],
      ['verbatim window functions', () => Query.from('big').select({ x: sql`rank() OVER (ORDER BY id)` })],
      ['QUALIFY', () => big('id').qualify(lte(row_number().partitionby('grp').orderby('id'), 3))],
      ['UNION', () => Query.union(big('grp'), big('grp'))],
      ['EXCEPT', () => Query.except(big('grp'), big('grp').where(lt('id', 3)))],
      ['INTERSECT', () => Query.intersect(big('grp'), big('grp').where(lt('id', 20)))],
      ['UNION ALL with LIMIT', () => Query.unionAll(big('id'), big('grp')).orderby('x').limit(40)]
    ])('does not optimize %s subqueries', async (_, derived) => {
      expect(await compare(derived())).toBe(false);
    });

    it.each<[string, () => Query]>([
      ['UNION ALL', () => Query.unionAll(big('id'), big('grp'))],
      ['projection', () => Query.from('big').select({ x: mul('weight', 2) })],
      ['DISTINCT with active columns', () => big('grp').select('weight').distinct()]
    ])('optimizes %s subqueries', async (_, derived) => {
      expect(await compare(derived())).toBe(true);
    });

    describe('with set operation inputs that differ', () => {
      type Input = (...select: SelectExpr[]) => Query;
      const from: Input = (...select) => Query.from('big').select(...select);
      const double = { weight: mul('weight', 2) };
      const { unionAll, unionAllByName } = Query;

      it.each<[string, Query, string, boolean]>([
        ['the same column', unionAll(from('weight'), from('weight')), 'weight', true],
        ['another column', unionAll(from('weight'), from('grp')), 'weight', true],
        ['another first column', unionAll(from('grp'), from('weight')), 'grp', true],
        ['reordered columns', unionAll(from('weight', 'grp'), from('grp', 'weight')), 'weight', true],
        ['a shadowed column', unionAll(from('weight'), from(double)), 'weight', true],
        ['a shadowed first column', unionAll(from(double), from('weight')), 'weight', true],
        ['a nested shadowed column', unionAll(from('weight'), Query.from(from(double)).select('weight')), 'weight', true],
        ['a renamed column', unionAll(from('weight'), from({ w: 'weight' })), 'weight', true],
        ['a nested union', unionAll(from('weight'), unionAll(from('weight'), from('grp'))), 'weight', true],
        ['a nested first union', unionAll(unionAll(from('weight'), from('grp')), from('weight')), 'weight', true],
        ['stars', unionAll(from('*'), from('*')), 'weight', true],
        ['a star and columns', unionAll(from('*'), from('weight', 'grp', 'id')), 'weight', false],
        ['reordered names', unionAllByName(from('weight', 'grp'), from('grp', 'weight')), 'weight', true],
        ['a missing name', unionAllByName(from('weight'), from('grp')), 'weight', true],
        ['a missing first name', unionAllByName(from('grp'), from('weight')), 'weight', true],
        ['a shadowed name', unionAllByName(from('weight'), from({ weight: 'grp' })), 'weight', true],
        ['a shadowed later name', unionAllByName(from('grp'), from(double)), 'weight', true],
        ['positional input to names', unionAllByName(from('weight'), unionAll(from('weight'), from('grp'))), 'weight', true],
        ['named input to positions', unionAll(from('weight', 'grp'), unionAllByName(from('weight', 'grp'), from('grp', 'weight'))), 'grp', true]
      ])('matches %s', async (_, union, x, optimized) => {
        expect(await compare(Query.from(union).select({ x }))).toBe(optimized);
        expect(await compare(Query.from(union).select({ x: sql`1` }))).toBe(optimized);
      });
    });

    it('optimizes filters over the output of a LIMIT subquery', async () => {
      const derived = big('id').select('weight').orderby('id').limit(40);
      expect(await compare(derived, (q, f) => (q as SelectQuery).where(f))).toBe(true);
    });
  });

  it('supports queries with params', async () => {
    const p = Param.value(2);
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: sum(sql`"x" * ${p}`) })
        .where(predicate);
    };
    expect(await run(query)).toStrictEqual([14, true]);
  });

  it('supports queries with renamed groupby dimensions', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x'), Cat: 'cat' })
        .groupby('cat')
        .where(predicate)
        .orderby(desc('measure'))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('supports queries with expression-valued groupby dimensions', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x'), Cat: 'cat' })
        .groupby('Cat', upper('cat'))
        .where(predicate)
        .orderby(desc('measure'))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('supports expression-valued selection fields', async () => {
    const size = sql`CASE WHEN "x" > 2 THEN 'big' ELSE 'small' END`;
    const clause = clausePoint(size, 'big', { source: {} });
    const { value, info, mc } = await runQuery(sum('x'), clause);
    expect(value).toBe(7);

    // one preaggregate row per expression value ('big', 'small')
    const rows = await mc.query(Query.from(info!.table!).select({ n: count() }));
    expect(rows.get(0).n).toBe(2);
  });

  it('supports case-insensitive collisions among groupby dimensions', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x') })
        .groupby('cat', 'CAT')
        .where(predicate)
        .orderby(desc('measure'))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('supports duplicate groupby dimensions', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query.from('testData')
        .select({ measure: avg('x') })
        .groupby('cat', 'cat')
        .where(predicate)
        .orderby(desc('measure'))
    };
    expect(await run(query)).toStrictEqual([3.5, true]);
  });

  it('dedupes case-insensitive collisions among groupby dimensions', () => {
    const query = Query.from('testData')
      .select({ measure: avg('x') })
      .groupby('cat', 'CAT');
    const cols = preaggColumns(new TestClient(query));
    expect(cols?.groupby).toStrictEqual(['cat']);
  });

  it('dedupes duplicate groupby dimensions', () => {
    const query = Query.from('testData')
      .select({ measure: avg('x') })
      .groupby('cat', 'cat');
    const cols = preaggColumns(new TestClient(query));
    expect(cols?.groupby).toStrictEqual(['cat']);
  });

  it('contains schema-qualified source table', () => {
    const query = Query.from(asTableRef(['schema_name', 'table_name'])!)
      .select({ measure: variance('x') })
      .groupby('cat');
    const cols = preaggColumns(new TestClient(query));
    const exprs = Object.values(cols!.preagg).map(e => `${e}`).join('\n');
    expect(exprs).toContain('FROM "schema_name"."table_name"');
  });

  it('supports grouping column pushdown', async () => {
     const query = (predicate: FilterExpr = []) => {
      return Query.from(
          Query
            .with({
              level2: Query.unionAll([
                Query.from('testData').select({ v: 'x', u: 'cat' }).where(eq('cat', literal('c')), predicate),
                Query.from('testData').select({ v: 'x', u: 'cat' }).where(eq('cat', literal('d')), predicate)
              ]),
              level1: Query.from('level2').select('u', 'v')
            })
            .from('level1')
            .select({ value: add('v', 1), type: 'u' })
        )
        .select({
          measure: avg('value'), type: 'type'
        })
        .groupby('type');
    };
    expect(await run(query)).toStrictEqual([4.5, true]);

    const query2 = (predicate: FilterExpr = []) => {
      return Query.from(
          Query
            .with(
              cte('level2', Query.unionAll([
                Query.from('testData').select({ v: 'x', u: 'cat' }).where(eq('cat', literal('c')), predicate),
                Query.from('testData').select({ v: 'x', u: 'cat' }).where(eq('cat', literal('d')), predicate)
              ])),
              cte('level1', Query.from('level2').select('u', 'v'))
            )
            .from('level1')
            .select({ value: add('v', 1), type: 'u' })
        )
        .select({
          measure: avg('value'), type: 'type'
        })
        .groupby('type');
    };
    expect(await run(query2)).toStrictEqual([4.5, true]);
  });

  it('supports grouping column pushdown into positional set operation inputs', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query
        .with({
          r: Query.from('testData').select('dim', 'x', 'y').where(predicate),
          s: Query.unionAll([
            Query.from('r').select({ series: 'dim', v: 'x' }),
            Query.from('r').select('dim', 'y')
          ])
        })
        .from('s')
        .select({ measure: sum('v') });
    };
    expect(await run(query)).toStrictEqual([20, true]);
  });

  it('supports grouping column pushdown under shadowing aliases', async () => {
    const shadow = (predicate: FilterExpr = []) => Query
      .from(Query.from('testData').select({ dim: upper('dim'), x: 'x' }).where(predicate))
      .select({ measure: sum('x') });
    expect(await run(shadow)).toStrictEqual([7, true]);

    const aggregate = (predicate: FilterExpr = []) => Query
      .from(Query.from('testData').select({ dim: count(), x: sum('x') }).where(predicate).groupby('cat'))
      .select({ measure: sum('x') });
    expect(await run(aggregate)).toStrictEqual([7, true]);

    const nested = (predicate: FilterExpr = []) => Query
      .with({
        r: Query.from('testData').select({ dim: upper('dim') }, 'x').where(predicate),
        s: Query.unionAll([
          Query.from('r').select({ dim: literal('z'), v: 'x' }),
          Query.from('r').select('dim', 'x')
        ])
      })
      .from('s')
      .select({ measure: sum('v') });
    expect(await run(nested)).toStrictEqual([14, true]);
  });

  it('does not support grouping column pushdown into set operations with star inputs', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query
        .from(Query.unionAll([
          Query.from('testData').select({ d: 'cat' }, 'cat', 'order', 'x', 'y'),
          Query.from('testData').select('*').where(predicate)
        ]))
        .select({ measure: sum('x') });
    };
    expect(await run(query)).toStrictEqual([17, false]);
  });

  it('does not support grouping column pushdown into COLUMNS subqueries', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query
        .from(Query.from('testData').select(columns('^[xy]$')).where(predicate))
        .select({ measure: sum('x') });
    };
    expect(await run(query)).toStrictEqual([7, false]);
  });

  it('supports mean-centered aggregates over derived columns', async () => {
    const query = (predicate: FilterExpr = []) => {
      return Query
        .with({
          derived: Query.from('testData').select({ v: 'x' }).where(predicate)
        })
        .from('derived')
        .select({ measure: variance('v') });
    };
    expect(await run(query)).toStrictEqual([0.5, true]);
  });
});

describe('PreAggregator selection clauses', () => {
  const linear = (domain: [number, number]): ScaleOptions => (
    { type: 'linear', domain, range: [0, 100] }
  );

  it('supports interval clauses', async () => {
    const clause = clauseIntervals(['x', 'y'], [[1, 3], [7, 9]], {
      source: {},
      scales: [linear([0, 10]), linear([0, 10])]
    });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, true]);
  });

  it('supports single interval clauses', async () => {
    const clause = clauseInterval('x', [1, 3], { source: {}, scale: linear([0, 10]) });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, true]);
  });

  it('supports single-field composite interval clauses', async () => {
    const clause = clauseComposite([
      { type: 'interval', field: 'x', value: [1, 3], scale: linear([0, 10]) }
    ], { source: {} });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, true]);
  });

  it('supports interval clauses with identity scales', async () => {
    const clause = clauseInterval('x', [1, 3], { source: {}, scale: { type: 'identity' } });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, true]);
  });

  it('supports interval clauses with identity scales and a domain', async () => {
    const scale: ScaleOptions = { type: 'identity', domain: [0, 10] };
    const clause = clauseInterval('x', [1, 3], { source: {}, scale });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, true]);
  });

  it('does not support interval clauses with missing domain or range', async () => {
    const clause = clauseInterval('x', [1, 3], { source: {}, scale: { type: 'linear' } });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([6, false]);
  });

  it('supports composite interval and point clauses', async () => {
    const clause = clauseComposite([
      { type: 'interval', field: 'x', value: [1, 3], scale: linear([0, 10]) },
      { type: 'point', field: 'dim', value: ['b'] }
    ], { source: {} });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([3, true]);
  });

  it('supports composite clauses with null dimensions', async () => {
    const clause = clauseComposite([
      { type: 'interval', field: 'x', value: null, scale: linear([0, 10]) },
      { type: 'point', field: 'dim', value: ['b'] }
    ], { source: {} });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([7, true]);
  });

  it('supports composite clauses with null point values', async () => {
    const clause = clauseComposite([
      { type: 'point', field: 'dim', value: ['b'] },
      { type: 'point', field: 'x', value: [null, 4] }
    ], { source: {} });
    const { value, info } = await runQuery(count(), clause);
    expect([Number(value), !!info]).toStrictEqual([2, true]);
  });

  it('supports composite clauses with empty point values', async () => {
    const clause = clauseComposite([
      { type: 'interval', field: 'x', value: [1, 3], scale: linear([0, 10]) },
      { type: 'point', field: 'dim', value: [] }
    ], { source: {} });
    const { value, info } = await runQuery(count(), clause);
    expect([Number(value), !!info]).toStrictEqual([0, true]);
  });

  it('does not support composite clauses with unsupported scales', async () => {
    const band = { type: 'band', domain: [1, 3] } as unknown as ScaleOptions;
    const clause = clauseComposite([
      { type: 'interval', field: 'order', value: [1, 2], scale: band },
      { type: 'point', field: 'x', value: [3, 4] }
    ], { source: {} });
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([7, false]);
  });

  it('does not support composite clauses with mismatched dimensions', async () => {
    const clause = clauseComposite([
      { type: 'point', field: 'dim', value: ['b'] },
      { type: 'point', field: 'x', value: [3, 4] }
    ], { source: {} });
    clause.meta = { type: 'composite', dims: [{ type: 'point' }] } as CompositeMetadata;
    const { value, info } = await runQuery(sum('x'), clause);
    expect([value, !!info]).toStrictEqual([7, false]);
  });
});

describe('PreAggregator clause bindings', () => {
  const linear = (domain: [number, number]): ScaleOptions => (
    { type: 'linear', domain, range: [0, 100] }
  );

  async function connect() {
    const mc = await setup(loadQuery);
    const sel = Selection.single({ cross: true });
    let value: number | undefined;
    const client = new TestClient(
      Query.from('testData').select({ measure: sum('x') }), sel, {
        queryResult(data: Iterable<Datum>) {
          value = Array.from(data)[0].measure;
          return this;
        }
      }
    );
    mc.connect(client);
    await client.pending;
    const update = async (clause: SelectionClause) => {
      sel.update(clause);
      await client.pending;
      return value;
    };
    const entry = () => mc.preaggregator.entries.get(client) as PreAggregateInfo | undefined;
    return { update, entry, preagg: mc.preaggregator };
  }

  it('rebinds a source whose scale changes', async () => {
    const source = {};
    const { update, entry } = await connect();
    expect(await update(clauseInterval('x', [1, 3], { source, scale: linear([0, 1000]) }))).toBe(10);
    const coarse = entry();
    expect(await update(clauseInterval('x', [1, 3], { source, scale: linear([0, 10]) }))).toBe(6);
    expect(String(entry()?.table)).not.toBe(String(coarse?.table));
  });

  it('rebinds a source whose field changes', async () => {
    const source = {};
    const { update, entry } = await connect();
    expect(await update(clauseInterval('x', [1, 3], { source, scale: linear([0, 10]) }))).toBe(6);
    expect(await update(clauseInterval('y', [7, 8], { source, scale: linear([0, 10]) }))).toBe(5);
    expect(entry()).toBeDefined();
  });

  it('keeps bindings for a source with unchanged or null clauses', async () => {
    const source = {};
    const { update, entry } = await connect();
    expect(await update(clauseInterval('x', [1, 3], { source, scale: linear([0, 10]) }))).toBe(6);
    const first = entry();
    expect(first?.result).toBeTruthy();
    expect(await update(clauseInterval('x', [1, 2], { source, scale: linear([0, 10]) }))).toBe(3);
    expect(entry()).toBe(first);
    await update(clauseInterval('x', null, { source, scale: linear([0, 1000]) }));
    expect(entry()).toBe(first);
    expect(await update(clauseInterval('x', [2, 4], { source, scale: linear([0, 10]) }))).toBe(9);
    expect(entry()).toBe(first);
  });

  it('caches a non-indexable source without keying its discrete domain', async () => {
    const source = {};
    const { update, entry, preagg } = await connect();
    const band = {
      type: 'band',
      domain: Array.from({ length: 10000 }, (_, i) => `c${i}`),
      range: [0, 100]
    } as unknown as ScaleOptions;
    expect(await update(clauseInterval('x', [1, 3], { source, scale: band }))).toBe(6);
    const active = preagg['active'];
    expect(active?.predicate).toBeUndefined();
    expect(active?.key.length).toBeLessThan(100);
    expect(entry()).toBeUndefined();
    expect(await update(clauseInterval('x', [2, 4], { source, scale: band }))).toBe(9);
    expect(preagg['active']).toBe(active);
    expect(await update(clauseInterval('x', [1, 3], { source, scale: linear([0, 10]) }))).toBe(6);
    expect(entry()?.result).toBeTruthy();
  });
});

describe('PreAggregator invalidation', () => {
  const scale: ScaleOptions = { type: 'linear', domain: [0, 10], range: [0, 100] };

  async function setupClients() {
    const mc = await setup(loadQuery);
    const sel = Selection.single({ cross: true });
    const values = new Map<TestClient, number>();
    const client = (measure: () => ExprNode) => {
      const c: TestClient = new TestClient(null, sel, {
        query: (filter: FilterExpr = []) => Query.from('testData').select({ measure: measure() }).where(filter),
        queryResult(data: Iterable<Datum>) {
          values.set(c, Array.from(data)[0].measure);
          return this;
        }
      });
      mc.connect(c);
      return c;
    };
    const update = async (clause: SelectionClause, ...clients: TestClient[]) => {
      sel.update(clause);
      await Promise.all(clients.map(c => c.pending));
      return clients.map(c => values.get(c));
    };
    const entry = (c: TestClient) => mc.preaggregator.entries.get(c) as PreAggregateInfo | undefined;
    return { mc, client, update, entry };
  }

  it('clears only the entry of a client that requests a query', async () => {
    const source = {};
    const { client, update, entry } = await setupClients();
    const a = client(() => sum('x'));
    const b = client(() => count());
    await Promise.all([a.pending, b.pending]);
    expect(await update(clauseInterval('x', [1, 3], { source, scale }), a, b)).toStrictEqual([6, 3]);
    const [ea, eb] = [entry(a), entry(b)];
    expect(ea?.result && eb?.result).toBeTruthy();

    await a.requestQuery();
    expect(entry(a)).toBeUndefined();
    expect(entry(b)).toBe(eb);

    expect(await update(clauseInterval('x', [2, 4], { source, scale }), a, b)).toStrictEqual([9, 3]);
    expect(entry(a)).toBeDefined();
    expect(entry(a)).not.toBe(ea);
    expect(entry(b)).toBe(eb);
  });

  it('uses the updated query of a client that requests a query', async () => {
    const source = {};
    const { client, update } = await setupClients();
    let field = 'x';
    const a = client(() => sum(field));
    await a.pending;
    expect(await update(clauseInterval('x', [1, 3], { source, scale }), a)).toStrictEqual([6]);
    field = 'y';
    await a.requestQuery();
    expect(await update(clauseInterval('x', [1, 3], { source, scale }), a)).toStrictEqual([24]);
  });

  it('rebinds a source client that requests a query and changes its scale', async () => {
    const { client, update } = await setupClients();
    const source = client(() => count());
    const a = client(() => sum('x'));
    await Promise.all([source.pending, a.pending]);
    const coarse: ScaleOptions = { type: 'linear', domain: [0, 1000], range: [0, 100] };
    expect(await update(clauseInterval('x', [1, 3], { source, scale: coarse }), a)).toStrictEqual([10]);
    await source.requestQuery();
    expect(await update(clauseInterval('x', [1, 3], { source, scale }), a)).toStrictEqual([6]);
  });

  it('removes the entry of a disconnected client', async () => {
    const { mc, client, update, entry } = await setupClients();
    const a = client(() => sum('x'));
    await a.pending;
    await update(clauseInterval('x', [1, 3], { source: {}, scale }), a);
    expect(entry(a)).toBeDefined();
    mc.disconnect(a);
    expect(mc.preaggregator.entries.has(a)).toBe(false);
  });
});

describe('PreAggregator with changes to other clauses', () => {
  const A = {};
  const B = {};
  const a = (y?: number) => clausePoint('y', y, { source: A });
  const b = (x?: number) => clausePoint('x', x, { source: B });

  async function connect(sel: Selection) {
    const mc = await setup(loadQuery);
    let value: number | null | undefined;
    const client = new TestClient(
      Query.from('testData').select({ measure: sum('x') }), sel, {
        queryResult(data: Iterable<Datum>) {
          value = Array.from(data)[0].measure;
          return this;
        }
      }
    );
    mc.connect(client);
    await client.pending;
    sel.update(a(9));
    await expect.poll(() => value).toBe(1);
    return { mc, client, value: () => value };
  }

  const selections: [string, () => Selection][] = [
    ['crossfilter', () => Selection.crossfilter()],
    ['intersect', () => Selection.intersect()]
  ];

  for (const [name, create] of selections) {
    it(`drops cleared clauses of skipped updates (${name})`, async () => {
      const sel = create();
      const { value } = await connect(sel);
      sel.update(b(1));
      sel.update(a());
      sel.update(b());
      await expect.poll(value).toBe(10);
    });

    it(`applies changed clauses of skipped updates (${name})`, async () => {
      const sel = create();
      const { value } = await connect(sel);
      sel.update(b(1));
      sel.update(a(8));
      sel.update(b(2));
      await expect.poll(value).toBe(2);
    });
  }

  const grouped = () => Query.from('testData').select({ measure: sum('y') }).groupby('dim', 'order');
  const outputs: [string, (filter?: FilterExpr) => Query][] = [
    ['having', (f = []) => grouped().having(f).orderby('dim')],
    ['qualify', (f = []) => grouped()
      .qualify(eq(row_number().partitionby('dim', 'order'), 1), f).orderby('dim')],
    ['aggregate filter', (f = []) => Query.from('testData')
      .select({ measure: sum('y').where(and(literal(true), f)) })]
  ];

  for (const [name, query] of outputs) {
    it(`applies other clauses to query outputs (${name})`, async () => {
      const sel = Selection.crossfilter();
      sel.update(clausePoint('dim', 'b', { source: B }));
      const mc = await setup(loadQuery);
      let value: number | undefined;
      const client = new TestClient(null, sel, {
        query,
        queryResult(data: Iterable<Datum>) {
          value = Array.from(data)[0].measure;
          return this;
        }
      });
      mc.connect(client);
      await client.pending;
      value = undefined;
      sel.update(clausePoint('order', 2, { source: A }));
      await expect.poll(() => value).toBeDefined();
      expect(value).toBe(6);
      expect(mc.preaggregator.entries.get(client)).toBeNull();
    });
  }

  it('drops clauses removed by a selection reset', async () => {
    const sel = Selection.crossfilter();
    const { value, client } = await connect(sel);
    sel.update(b(1));
    await client.pending;
    sel.reset(sel.clauses.filter(c => c.source === A));
    await client.pending;
    sel.update(b(2));
    await expect.poll(value).toBe(2);
  });

  it('keeps entries while other clauses are unchanged', async () => {
    const sel = Selection.crossfilter();
    const { mc, client, value } = await connect(sel);
    sel.update(b(2));
    await expect.poll(value).toBeNull();
    const entry = mc.preaggregator.entries.get(client);
    expect(entry).toBeDefined();
    sel.update(b(1));
    await expect.poll(value).toBe(1);
    expect(mc.preaggregator.entries.get(client)).toBe(entry);
  });
});

describe('PreAggregator sketches', () => {
  const sketchLoadQuery = `
    SET allow_extension_repositories = 'allowed';
    CREATE EXTENSION REPOSITORY IF NOT EXISTS query_farm WITH PREFIX 'https://duckdb-extensions.query.farm';
    INSTALL datasketches FROM query_farm;
    LOAD datasketches FROM query_farm;
    ${loadQuery}`;
  const point = () => clausePoint('dim', 'b', { source: {} });

  /**
   * Query the test dataset with the given measure, filtered by a point
   * selection on dim = 'b'. Also queries the pre-aggregated table directly,
   * as standard queries are used as a fallback if pre-aggregation fails.
   * @param measure The aggregate measure or query function for the client.
   * @param useSketches The sketch approximation setting.
   * @returns The client measure value and the pre-aggregated measure value.
   */
  async function runSketch(measure: RunMeasure, useSketches: PreAggregateOptions['useSketches'] = false) {
    const clause = point();
    const { value, info, mc } = await runQuery(measure, clause, { useSketches }, sketchLoadQuery);
    const preagg = info
      ? (await mc.query(info.query(clause))).toArray()[0].measure
      : undefined;
    return [value, preagg];
  }

  it('merges hll sketch aggregates', async () => {
    const [value, preagg] = await runSketch(hllEstimate(hllSketch('x')));
    expect(value).toBeCloseTo(2, 5);
    expect(preagg).toBeCloseTo(2, 5);
  });

  it('merges hll union aggregates', async () => {
    const query = (predicate: FilterExpr = []) => {
      const sketches = Query.from('testData')
        .select({ dim: 'dim', s: hllSketch('x') })
        .groupby('dim');
      return Query.from(sketches)
        .select({ measure: hllEstimate(hllUnion('s')) })
        .where(predicate);
    };
    const [value, preagg] = await runSketch(query);
    expect(value).toBeCloseTo(2, 5);
    expect(preagg).toBeCloseTo(2, 5);
  });

  it('merges cpc sketch aggregates', async () => {
    const [value, preagg] = await runSketch(cpcEstimate(cpcSketch('x')));
    expect(value).toBeCloseTo(2, 3);
    expect(preagg).toBeCloseTo(2, 3);
  });

  it('merges kll sketch aggregates', async () => {
    expect(await runSketch(kllQuantile(kllSketch('x'), 0.5))).toStrictEqual([3, 3]);
    expect(await runSketch(kllQuantile(kllSketch('x'), 1))).toStrictEqual([4, 4]);
  });

  it('merges filtered sketch aggregates', async () => {
    const measure = kllQuantile(kllSketch('x').where(gt('x', 3)), 0);
    expect(await runSketch(measure)).toStrictEqual([4, 4]);
  });

  it('approximates distinct counts with sketches', async () => {
    expect(await runSketch(count('x').distinct(), true)).toStrictEqual([2, 2]);
    expect(await runSketch(count('y').distinct().where(gt('y', 6)), true)).toStrictEqual([1, 1]);
    expect(await runSketch(count('x').distinct().where(gt('x', 4)), true)).toStrictEqual([0, 0]);
  });

  it('approximates quantiles with sketches', async () => {
    expect(await runSketch(median('x'), true)).toStrictEqual([3, 3]);
    expect(await runSketch(quantile('x', 0), true)).toStrictEqual([3, 3]);
    expect(await runSketch(quantile('x', 1), true)).toStrictEqual([4, 4]);
    expect(await runSketch(add(quantile('x', 0), median('y')), true)).toStrictEqual([9, 9]);
  });

  it('does not approximate distinct counts or quantiles by default', async () => {
    expect(await runSketch(count('x').distinct())).toStrictEqual([2, undefined]);
    expect(await runSketch(median('x'))).toStrictEqual([3.5, undefined]);
  });

  it('approximates only selected aggregate types', async () => {
    const distinct = { distinct: true };
    expect(await runSketch(count('x').distinct(), distinct)).toStrictEqual([2, 2]);
    expect(await runSketch(median('x'), distinct)).toStrictEqual([3.5, undefined]);
    const quantiles = { quantile: true };
    expect(await runSketch(count('x').distinct(), quantiles)).toStrictEqual([2, undefined]);
    expect(await runSketch(median('x'), quantiles)).toStrictEqual([3, 3]);
    const both = { distinct: true, quantile: true };
    expect(await runSketch(add(count('x').distinct(), median('x')), both)).toStrictEqual([5, 5]);
    expect(await runSketch(add(count('x').distinct(), median('x')), distinct)).toStrictEqual([5.5, undefined]);
  });

  it('normalizes the useSketches setting', async () => {
    const mc = await setup(loadQuery, { useSketches: true });
    const pre = mc.preaggregator;
    expect(pre.useSketches).toStrictEqual({ distinct: true, quantile: true });
    pre.useSketches = { quantile: true };
    expect(pre.useSketches).toStrictEqual({ distinct: false, quantile: true });
    pre.useSketches = false;
    expect(pre.useSketches).toStrictEqual({ distinct: false, quantile: false });
    expect(Object.isFrozen(pre.useSketches)).toBe(true);
  });

  it('clears state when the useSketches setting changes', async () => {
    const mc = await setup(loadQuery);
    const pre = mc.preaggregator;
    const client = new TestClient(null);
    pre.entries.set(client, null);
    pre.useSketches = { distinct: false };
    expect(pre.entries.size).toBe(1);
    pre.useSketches = { distinct: true };
    expect(pre.entries.size).toBe(0);
  });

  it('does not approximate quantiles with non-literal probabilities', async () => {
    expect(await runSketch(quantile('x', sql`0.5`), true)).toStrictEqual([3, undefined]);
    expect(await runSketch(median('x').distinct(), true)).toStrictEqual([3.5, undefined]);
  });

  it('ignores NaN values in quantile sketches', async () => {
    const nan = sql`CASE WHEN "x" = 4 THEN 'NaN'::DOUBLE END`;
    expect(await runSketch(median(nan), { quantile: true })).toStrictEqual([null, null]);
  });

  it('merges sketches across interval bins', async () => {
    const scale: ScaleOptions = { type: 'linear', domain: [0, 10], range: [0, 100] };
    const clause = clauseInterval('x', [1, 3], { source: {}, scale });
    const { value, info, mc } = await runQuery(count('y').distinct(), clause, { useSketches: true }, sketchLoadQuery);
    const preagg = (await mc.query(info!.query(clause))).toArray()[0].measure;
    expect([value, preagg]).toStrictEqual([3, 3]);
  });

  it('does not apply to grouping sets', () => {
    const client = new TestClient(Query
      .from('testData')
      .select({ dim: 'dim', n: count() })
      .groupby(groupingSets('dim', [])));
    expect(preaggColumns(client)).toBeNull();
  });

  it('includes sketch columns only when needed', () => {
    const client = new TestClient(Query
      .from('testData')
      .select({ dim: 'dim', a: count('x').distinct(), b: median('x') })
      .groupby('dim'));
    expect(preaggColumns(client)).toBeNull();
    expect(preaggColumns(client, { distinct: true })).toBeNull();
    const cols = preaggColumns(client, { distinct: true, quantile: true })!;
    expect(cols.sketches).toBe(true);
    expect(Object.values(cols.preagg).map(String)).toStrictEqual([
      '"dim"',
      'datasketch_cpc(11, hash("x")) FILTER (WHERE ("x" IS NOT NULL))',
      'datasketch_kll(200, "x") FILTER (WHERE (NOT isnan("x")))'
    ]);
    expect(String(cols.output.a)).toMatch(/^coalesce\(round\(datasketch_cpc_estimate\(datasketch_cpc_union\(11, "pre_[0-9a-f]+"\)\)\), 0\)$/);
    expect(String(cols.output.b)).toMatch(/^datasketch_kll_quantile\(datasketch_kll\(200, "pre_[0-9a-f]+"\), 0.5, TRUE\)$/);
  });
});
