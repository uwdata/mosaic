import { describe, expect, it } from 'vitest';
import type { Table } from '@uwdata/flechette';
import { loadObjects, TableRefNode } from '@uwdata/mosaic-sql';
import { clausePoint, decodeIPC } from '../src/index.js';
import { NodeConnector } from '../src/connectors/NodeConnector.js';
import type { PreAggregateInfo } from '../src/preagg/PreAggregator.js';
import { aggregateClient, preaggCoordinator, settled } from './util/preagg-connector.js';

describe('NodeConnector preagg', () => {
  it('serves a coordinator from one mosaic table per distinct SQL', async () => {
    const connector = await NodeConnector.make();
    const mc = preaggCoordinator(connector);
    await mc.exec(loadObjects('testData', [{ dim: 'a' }, { dim: 'b' }, { dim: 'b' }]));
    const { client, sel, results } = await aggregateClient(mc);
    sel.update(clausePoint('dim', 'b', { source: {} }));
    await settled(client);
    expect((results.at(-1) as Table).toArray()).toEqual([{ measure: 2 }]);
    const { create, table } = mc.preaggregator.entries.get(client) as PreAggregateInfo;
    expect(table!.table).toEqual(['memory', 'mosaic', expect.stringMatching(/^preagg_[0-9a-f]{16}$/)]);

    const { reference } = await connector.query({ type: 'preagg', sql: create.toString() });
    expect(reference).toEqual(table!.table);
    const tables = decodeIPC(await connector.query({ type: 'arrow', sql: "SELECT table_name FROM duckdb_tables() WHERE schema_name = 'mosaic'" }));
    expect(tables.toArray()).toEqual([{ table_name: table!.table.at(-1) }]);
  });

  it('rebuilds tables once the schema is dropped and the coordinator cleared', async () => {
    const connector = await NodeConnector.make();
    const mc = preaggCoordinator(connector);
    await mc.exec(loadObjects('testData', [{ dim: 'a' }, { dim: 'b' }]));
    const { client, sel, results } = await aggregateClient(mc);
    const source = {};
    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);
    expect((results.at(-1) as Table).toArray()).toEqual([{ measure: 1 }]);

    await mc.exec(loadObjects('testData', [{ dim: 'b' }, { dim: 'b' }], { replace: true }));
    await mc.exec('DROP SCHEMA mosaic CASCADE');
    mc.clear({ clients: false });
    sel.update(clausePoint('dim', 'a', { source }));
    await settled(client);
    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);
    expect((results.at(-1) as Table).toArray()).toEqual([{ measure: 2 }]);
  });

  it('builds in the configured schema', async () => {
    const connector = await NodeConnector.make(undefined, { preaggSchema: 'my "aggs"' });
    const { reference } = await connector.query({ type: 'preagg', sql: 'SELECT 42 AS answer' });
    expect(reference.slice(0, 2)).toEqual(['memory', 'my "aggs"']);
    const rows = decodeIPC(await connector.query({ type: 'arrow', sql: `SELECT answer FROM ${new TableRefNode(reference)}` }));
    expect(rows.toArray()).toEqual([{ answer: 42 }]);
  });

  it('builds in a database that is itself named mosaic', async () => {
    const connector = await NodeConnector.make();
    await connector.query({ type: 'exec', sql: "ATTACH ':memory:' AS mosaic" });
    const { reference } = await connector.query({ type: 'preagg', sql: 'SELECT 42 AS answer' });
    const rows = decodeIPC(await connector.query({ type: 'arrow', sql: `SELECT answer FROM ${new TableRefNode(reference)}` }));
    expect(rows.toArray()).toEqual([{ answer: 42 }]);
  });
});
