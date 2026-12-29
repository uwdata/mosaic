import type { CreateQuery, FilterExpr, Query } from '@uwdata/mosaic-sql';
import { expect } from 'vitest';
import { Coordinator, Selection, type SelectionClause } from '../../src/index.js';
import { NodeConnector } from '../../src/connectors/NodeConnector.js';
import type { PreAggregateInfo } from '../../src/preagg/PreAggregator.js';
import { TestClient } from './test-client.js';

type Outcome = 'optimized' | 'failed' | 'unsupported';

async function queryRows(
  enabled: boolean,
  load: CreateQuery | string,
  query: (filter?: FilterExpr) => Query,
  clauses: SelectionClause[]
) {
  const mc = new Coordinator(await NodeConnector.make(), {
    logger: null, cache: false, consolidate: false, preagg: { enabled }
  });
  await mc.exec(load);
  const sel = Selection.crossfilter();
  let rows: object[] = [];
  const client = new TestClient(null, sel, {
    query,
    queryResult(data: Iterable<object>) {
      rows = Array.from(data, row => ({ ...row }));
      return this;
    },
    queryError(err: Error) { throw err; }
  });
  mc.connect(client);
  await client.pending;
  for (const clause of clauses) {
    sel.update(clause);
    await sel.pending('value');
    await client.pending;
  }
  const info = mc.preaggregator.entries.get(client) as PreAggregateInfo | null;
  const outcome: Outcome = !info ? 'unsupported' : info.table ? 'optimized' : 'failed';
  return { rows, outcome };
}

// pre-aggregation reorders floating point arithmetic
function approximate(row: object) {
  return Object.fromEntries(Object.entries(row).map(([key, value]) =>
    [key, Number.isFinite(value) ? expect.closeTo(value, 10) : value]));
}

/**
 * Apply selection clauses to a client with and without pre-aggregation, and
 * expect the same rows, up to floating point error. Query results must have a deterministic order.
 * @returns Whether the final update was pre-aggregated, unsupported, or
 *  fell back due to a failed build.
 */
export async function comparePreagg(
  load: CreateQuery | string,
  query: (filter?: FilterExpr) => Query,
  ...clauses: SelectionClause[]
): Promise<Outcome> {
  const direct = await queryRows(false, load, query, clauses);
  const preagg = await queryRows(true, load, query, clauses);
  expect(preagg.rows).toEqual(direct.rows.map(approximate));
  expect(direct.rows.length).toBeGreaterThan(0);
  return preagg.outcome;
}
