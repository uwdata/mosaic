import { describe, expect, it } from 'vitest';
import type { Table } from '@uwdata/flechette';
import { createSchema, createTable, loadObjects, Query, TableRefNode } from '@uwdata/mosaic-sql';
import { clausePoint } from '../src/index.js';
import { NodeConnector } from '../src/connectors/NodeConnector.js';
import { ConnectorError } from '../src/connectors/errors.js';
import type { PreAggregateInfo } from '../src/preagg/PreAggregator.js';
import { aggregateClient, flush, MockPreaggConnector, preaggCoordinator, preaggResponse, settled } from './util/preagg-connector.js';

function missingTable(table: TableRefNode, reference = table.table) {
  return new ConnectorError('Materialized table is unavailable', {
    code: 'table_not_found', reference
  });
}

async function setup(clientCount = 1) {
  const connector = new MockPreaggConnector();
  const mc = preaggCoordinator(connector);
  mc.manager.cache(true);
  const first = await aggregateClient(mc);
  const clients = [first];
  for (let i = 1; i < clientCount; ++i) clients.push(await aggregateClient(mc, first.sel));
  const source = {};
  first.sel.update(clausePoint('dim', 'a', { source }));
  await flush();
  connector.complete();
  await settled(...clients.map(c => c.client));
  const info = mc.preaggregator.entries.get(first.client) as PreAggregateInfo;
  return { connector, mc, ...first, clients, source, info, table: info.table! };
}

describe('PreAggregator recovery', () => {
  it('rebuilds a dropped DuckDB table and rebinds to the replacement reference', async () => {
    const db = await NodeConnector.make();
    let missing: TableRefNode | null = null;
    const connector = new MockPreaggConnector({
      handler: async request => {
        try {
          return request.type === 'exec' ? await db.query(request)
            : await db.query({ type: 'arrow', sql: request.sql });
        } catch (err) {
          if (missing && request.sql.includes(String(missing))) throw missingTable(missing);
          throw err;
        }
      }
    });
    const mc = preaggCoordinator(connector);
    mc.manager.cache(true);
    await mc.exec(loadObjects('testData', [{ dim: 'a' }, { dim: 'b' }, { dim: 'b' }]));
    await mc.exec(createSchema('mosaic_scope_test'));
    const { client, sel, results } = await aggregateClient(mc);
    const source = {};

    async function build(suffix = '') {
      const { sql } = connector.open[0].request;
      const response = preaggResponse(sql, suffix);
      const table = new TableRefNode(response.reference);
      await db.query({ type: 'exec', sql: String(createTable(table, sql, { temp: false })) });
      connector.complete(suffix);
      return table;
    }

    sel.update(clausePoint('dim', 'a', { source }));
    await flush();
    const table = await build();
    await settled(client);
    expect((results.at(-1) as Table).toArray()).toEqual([{ measure: 1 }]);

    await db.query({ type: 'exec', sql: `DROP TABLE ${table}` });
    missing = table;
    sel.update(clausePoint('dim', 'b', { source }));
    await expect.poll(() => connector.preaggRequests.length).toBe(2);
    const replacement = await build('_rebuilt');
    await settled(client);

    expect((mc.preaggregator.entries.get(client) as PreAggregateInfo).table!.table).toEqual(replacement.table);
    expect(connector.sql().at(-1)).toContain(`FROM ${replacement}`);
    expect((results.at(-1) as Table).toArray()).toEqual([{ measure: 2 }]);
    expect(connector.preaggRequests).toHaveLength(2);
  });

  it('keeps unrelated cached results when it rebuilds a table', async () => {
    const { connector, mc, client, sel, source, table } = await setup();
    await mc.query('SELECT 42');
    let misses = 0;
    connector.handler = request =>
      request.sql.includes(String(table)) && ++misses === 1 ? Promise.reject(missingTable(table)) : [];

    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    connector.complete();
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(2);

    await mc.query('SELECT 42');
    expect(connector.sql().filter(sql => sql === 'SELECT 42')).toHaveLength(1);
  });

  it.each([false, true])('shares recovery across clients, including late failures (%s)', async late => {
    const { connector, mc, sel, clients, source, table } = await setup(2);
    mc.manager.cache(false);
    let misses = 0;
    let reject!: (error: Error) => void;
    connector.handler = request => {
      if (request.sql.includes(String(table)) && ++misses <= 2) {
        return late && misses === 2 ? new Promise((_, fail) => { reject = fail; })
          : Promise.reject(missingTable(table));
      }
      return [];
    };

    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    expect(connector.preaggRequests).toHaveLength(2);
    connector.complete();
    await flush();
    if (late) reject(missingTable(table));
    await settled(...clients.map(c => c.client));
    expect(connector.preaggRequests).toHaveLength(2);
    for (const { results } of clients) expect(results).toHaveLength(3);
  });

  it.each(['build', 'query'])('falls back without another rebuild when the recovery %s fails', async failure => {
    const { connector, client, sel, source, table } = await setup();
    connector.handler = request => request.sql.includes(String(table))
      ? Promise.reject(missingTable(table)) : [];
    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    if (failure === 'build') connector.fail(new Error('build failed'));
    else connector.complete();
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(2);
    expect(connector.sql().at(-1)).toBe('SELECT count(*) AS "measure" FROM "testData" WHERE ("dim" IN (\'b\'))');
  });

  it.each([
    [{ code: 'forbidden' }, undefined],
    [{ reference: undefined }, undefined],
    [{}, ['memory', 'mosaic_scope_test', 'nested', 'x']],
    [{}, ['testData']]
  ] as [object, string[] | undefined][])('does not recover an unrelated or unclassified error: %j %j', async (fields, reference) => {
    const { connector, client, sel, source, table } = await setup();
    const error = Object.assign(missingTable(table, reference), fields);
    connector.handler = request => request.sql.includes(String(table)) ? Promise.reject(error) : [];
    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql().at(-1)).toContain('FROM "testData"');
  });

  it.each(['request', 'reset', 'activate'])('preserves client ownership when %s interrupts recovery', async action => {
    const { connector, mc, client, sel, source, table, results } = await setup();
    connector.handler = request => request.sql.includes(String(table)) ? Promise.reject(missingTable(table)) : [];
    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    expect(connector.preaggRequests).toHaveLength(2);

    if (action === 'request') await mc.requestQuery(client, Query.from('other').select('*'));
    else if (action === 'reset') mc.preaggregator.reset();
    else sel.activate(clausePoint('dim', 'x', { source: {} }));
    while (connector.open.length) connector.complete();
    await settled(client);
    expect(results).toHaveLength(3);
    if (action !== 'request') {
      expect(connector.sql().at(-1)).toBe('SELECT count(*) AS "measure" FROM "testData" WHERE ("dim" IN (\'b\'))');
    }
  });
});
