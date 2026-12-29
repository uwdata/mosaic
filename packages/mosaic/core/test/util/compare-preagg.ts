import type { CreateQuery, FilterExpr, Query } from '@uwdata/mosaic-sql';
import { expect, vi } from 'vitest';
import { Coordinator, type MosaicClient, Selection, type SelectionClause } from '../../src/index.js';
import { NodeConnector } from '../../src/connectors/NodeConnector.js';
import type { PreAggregateInfo } from '../../src/preagg/PreAggregator.js';
import { settled } from './preagg-connector.js';
import { TestClient } from './test-client.js';

type Outcome = 'optimized' | 'failed' | 'unsupported';

/** How a step was answered, where 'skipped' means that it issued no query. */
type StepOutcome = 'optimized' | 'standard' | 'skipped';

export interface SelectionScenario {
  selection: Selection;
  steps: ((client: MosaicClient) => void)[];
}

async function runScenario(
  enabled: boolean,
  load: CreateQuery | string,
  query: (filter?: FilterExpr) => Query,
  { selection, steps }: SelectionScenario
) {
  const mc = new Coordinator(await NodeConnector.make(), {
    logger: null, cache: false, consolidate: false, preagg: { enabled }
  });
  await mc.exec(load);
  let rows: object[] = [];
  const client = new TestClient(null, selection, {
    query,
    queryResult(data: Iterable<object>) {
      rows = Array.from(data, row => ({ ...row }));
      return this;
    },
    queryError(err: Error) { throw err; }
  });
  mc.connect(client);
  await client.pending;
  const updates = vi.spyOn(mc, 'updateClient');
  const results: { rows: object[]; outcome: StepOutcome }[] = [];
  for (const step of steps) {
    updates.mockClear();
    step(client);
    await selection.pending('value');
    await settled(client);
    const sql = updates.mock.lastCall?.[1];
    const outcome = !sql ? 'skipped' : `${sql}`.includes('"preagg_') ? 'optimized' : 'standard';
    results.push({ rows, outcome });
  }
  const info = mc.preaggregator.entries.get(client) as PreAggregateInfo | null;
  return { rows, results, info };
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
  const scenario = () => {
    const selection = Selection.crossfilter();
    return { selection, steps: clauses.map(clause => () => { selection.update(clause); }) };
  };
  const direct = await runScenario(false, load, query, scenario());
  const { rows, info } = await runScenario(true, load, query, scenario());
  expect(rows).toEqual(direct.rows.map(approximate));
  expect(direct.rows.length).toBeGreaterThan(0);
  return !info ? 'unsupported' : info.table ? 'optimized' : 'failed';
}

/**
 * Run a selection scenario with and without pre-aggregation, and expect the
 * same rows after every step.
 * @returns How each step was answered when pre-aggregation is enabled.
 */
export async function comparePreaggSteps(
  load: CreateQuery | string,
  query: (filter?: FilterExpr) => Query,
  scenario: () => SelectionScenario
): Promise<StepOutcome[]> {
  const direct = await runScenario(false, load, query, scenario());
  const preagg = await runScenario(true, load, query, scenario());
  expect(preagg.results.map(r => r.rows)).toEqual(direct.results.map(r => r.rows));
  return preagg.results.map(r => r.outcome);
}
