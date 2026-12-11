import { describe, expect, it, vi } from 'vitest';
import { clickHouseCodeGenerator, count, Query, sum, TableRefNode } from '@uwdata/mosaic-sql';
import { clausePoint, Coordinator, Selection } from '../src/index.js';
import { ConnectorError } from '../src/connectors/errors.js';
import { PreAggregateInfo } from '../src/preagg/PreAggregator.js';
import { voidLogger } from '../src/util/void-logger.js';
import { aggregateClient, flush, MockPreaggConnector, preaggCoordinator, settled } from './util/preagg-connector.js';
import { TestClient } from './util/test-client.js';

describe('PreAggregator preagg requests', () => {
  it('bounds builds by the coordinator timeout only when one is set', async () => {
    vi.useFakeTimers();
    try {
      for (const timeout of [0, Infinity, 2 ** 31]) {
        const mc = new Coordinator(new MockPreaggConnector(), { logger: null, timeout });
        const build = mc.preaggregator.registry.request('SELECT 1');
        let settled = false;
        build.then(() => settled = true, () => settled = true);
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(settled).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the server reference before issuing the update query', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel, results } = await aggregateClient(mc);
    const queryPending = vi.spyOn(client, 'queryPending');

    sel.update(clausePoint('dim', 'b', { source: {} }));
    await flush();
    const info = mc.preaggregator.entries.get(client) as PreAggregateInfo;
    expect(info).toBeInstanceOf(PreAggregateInfo);
    expect(info.table).toBeNull();
    expect(connector.preaggRequests[0].sql).toMatch(/^SELECT .* FROM "testData" GROUP BY/);
    expect(connector.sql()).toHaveLength(1);
    expect(queryPending).toHaveBeenCalledTimes(1);

    const response = connector.complete();
    await settled(client);
    expect(info.table!.table).toEqual(response.reference);
    expect(connector.sql()[1]).toContain(`FROM "memory"."mosaic_scope_test"."${response.reference.at(-1)}" WHERE ("active0" IN ('b'))`);
    expect(results).toHaveLength(2);
  });

  it('builds and reads with the SQL dialect of the coordinator', async () => {
    const connector = new MockPreaggConnector();
    const mc = new Coordinator(connector, {
      logger: null,
      cache: false,
      consolidate: false,
      sqlCodegen: clickHouseCodeGenerator
    });
    const sel = Selection.single({ cross: true });
    const client = new TestClient(Query.from('testData').select({ measure: sum('x') }), sel);
    mc.connect(client);
    await client.pending;

    sel.update(clausePoint('dim', 'b', { source: {} }));
    await flush();
    expect(connector.preaggRequests[0].sql).toContain('sumOrNull("x")');

    connector.complete();
    await settled(client);
    expect(connector.sql().at(-1)).toMatch(/^SELECT sumOrNull\(/);
  });

  it('falls back when the SQL dialect cannot write the build query', async () => {
    const connector = new MockPreaggConnector();
    const warn = vi.fn();
    const mc = new Coordinator(connector, {
      logger: { ...voidLogger(), warn },
      cache: false,
      consolidate: false,
      sqlCodegen: clickHouseCodeGenerator,
      preagg: { useSketches: true }
    });
    const sel = Selection.single({ cross: true });
    const client = new TestClient(Query.from('testData').select({ measure: count('x').distinct() }), sel);
    mc.connect(client);
    await client.pending;

    const source = {};
    for (const value of ['a', 'b']) {
      sel.update(clausePoint('dim', value, { source }));
      await settled(client);
      expect(connector.sql().at(-1)).toContain(`WHERE ("dim" IN ('${value}'))`);
    }
    expect(connector.preaggRequests).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('serves updates from the preagg table with default cache and consolidation', async () => {
    const connector = new MockPreaggConnector();
    const mc = new Coordinator(connector, { logger: null });
    const { client, sel, results } = await aggregateClient(mc);
    const source = {};

    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    const { reference } = connector.complete();
    await settled(client);
    sel.update(clausePoint('dim', 'c', { source }));
    await settled(client);
    const reads = connector.sql().length;
    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);

    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql().slice(1).every(sql => sql.includes(reference.at(-1)!))).toBe(true);
    expect(connector.sql()).toHaveLength(reads);
    expect(results).toHaveLength(4);
  });

  it('shares one build across clients and keeps it alive across clear()', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { sel } = await aggregateClient(mc);
    await aggregateClient(mc, sel);

    sel.update(clausePoint('dim', 'b', { source: {} }));
    await flush();
    expect(connector.preaggRequests).toHaveLength(1);

    mc.preaggregator.clear();
    expect(connector.open).toHaveLength(1);
    connector.complete();
    await flush();
    expect(mc.preaggregator.registry.lookup(connector.preaggRequests[0].sql)).toBeInstanceOf(TableRefNode);
  });

  it('delivers a committed value when another source activates during a build', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel, results } = await aggregateClient(mc);

    sel.update(clausePoint('dim', 'a', { source: {} }));
    await flush();
    sel.activate(clausePoint('dim', 'x', { source: {} }));
    await flush();
    while (connector.open.length) connector.complete();
    await settled(client);
    expect(results).toHaveLength(2);
    expect(connector.sql().at(-1)).toContain('WHERE ("active0" IN (\'a\'))');
  });

  it('issues the standard query when the build fails after its client became active', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const sel = Selection.crossfilter();
    const a = await aggregateClient(mc, sel);
    const b = await aggregateClient(mc, sel);
    const queries = () => connector.sql().filter(sql => sql.includes('WHERE ("dim" IN (\'a\'))'));

    sel.update(clausePoint('dim', 'a', { source: a.client }));
    await flush();
    sel.update(clausePoint('dim2', 'z', { source: b.client }));
    await flush();
    expect(queries()).toHaveLength(0);

    connector.fail(new Error('build failed'));
    connector.complete();
    await settled(a.client, b.client);
    expect(queries()).toEqual(['SELECT count(*) AS "measure" FROM "testData" WHERE ("dim" IN (\'a\'))']);
    expect(b.results).toHaveLength(2);
  });

  it('drops a suspended update superseded by requestQuery during the wait', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel } = await aggregateClient(mc);

    sel.update(clausePoint('dim', 'b', { source: {} }));
    await flush();
    await mc.requestQuery(client, Query.from('other').select({ measure: count() }));
    expect(connector.sql().at(-1)).toBe('SELECT count(*) AS "measure" FROM "other"');
    const before = connector.requests.length;

    connector.complete();
    await settled(client);
    await flush();
    expect(connector.requests).toHaveLength(before);
  });

  it('drops a suspended update when a full clear disconnects the client', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel, results } = await aggregateClient(mc);
    sel.update(clausePoint('dim', 'a', { source: {} }));
    await flush();
    expect(connector.open).toHaveLength(1);
    const issued = connector.requests.length;
    mc.clear();
    await settled(client);
    expect(results).toHaveLength(1);
    expect(connector.requests).toHaveLength(issued);
  });

  it('falls back after connector replacement invalidates a bound table', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel, results } = await aggregateClient(mc);
    const source = {};
    sel.update(clausePoint('dim', 'a', { source }));
    await flush();
    connector.complete();
    await settled(client);
    expect(connector.sql().at(-1)).toContain('FROM "memory"');

    sel.update(clausePoint('dim', 'b', { source }));
    sel.activate(clausePoint('dim', 'x', { source: {} }));
    const replacement = new MockPreaggConnector();
    mc.databaseConnector(replacement);
    await settled(client);
    expect(results).toHaveLength(3);
    expect(replacement.sql().at(-1)).toBe('SELECT count(*) AS "measure" FROM "testData" WHERE ("dim" IN (\'b\'))');
  });

  it('falls back and cools down when the connector cannot transport preagg', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel } = await aggregateClient(mc);

    const source = {};
    sel.update(clausePoint('dim', 'a', { source }));
    await flush();
    connector.fail(new ConnectorError('Unsupported command: preagg', { code: 'unsupported_command' }));
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql().at(-1)).toContain('FROM "testData" WHERE ("dim" IN (\'a\'))');

    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql().at(-1)).toContain('FROM "testData" WHERE ("dim" IN (\'b\'))');
  });

  it.each(['reset', 'cache', 'connector'])('preserves table bindings until %s', async action => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel } = await aggregateClient(mc);
    const registry = mc.preaggregator.registry;

    sel.update(clausePoint('dim', 'a', { source: {} }));
    await flush();
    connector.complete();
    await settled(client);
    const info = mc.preaggregator.entries.get(client) as PreAggregateInfo;
    expect(info).toBeInstanceOf(PreAggregateInfo);
    expect(info.table).toBeInstanceOf(TableRefNode);
    const sql = info.create.toString();
    expect(registry.lookup(sql)).toBe(info.table);

    mc.databaseConnector(connector);
    mc.clear({ cache: false });
    expect(mc.preaggregator.entries.has(client)).toBe(false);
    expect(registry.lookup(sql)).toBe(info.table);

    if (action === 'reset') mc.preaggregator.reset();
    else if (action === 'cache') mc.clear({ clients: false });
    else mc.databaseConnector(new MockPreaggConnector());
    expect(registry.lookup(sql)).toBeNull();
  });

  it('disabling clears client state but leaves cached tables and builds', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel } = await aggregateClient(mc);

    const source = {};
    sel.update(clausePoint('dim', 'a', { source }));
    await flush();
    mc.preaggregator.enabled = false;
    expect(mc.preaggregator.entries.size).toBe(0);
    expect(connector.open).toHaveLength(1);
    connector.complete();
    await settled(client);
    expect(mc.preaggregator.registry.lookup(connector.preaggRequests[0].sql)).toBeInstanceOf(TableRefNode);

    sel.update(clausePoint('dim', 'b', { source }));
    await settled(client);
    expect(connector.sql().at(-1)).toBe('SELECT count(*) AS "measure" FROM "testData" WHERE ("dim" IN (\'b\'))');

    mc.preaggregator.enabled = true;
    sel.update(clausePoint('dim', 'a', { source }));
    await settled(client);
    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql().at(-1)).toContain('WHERE ("active0" IN (\'a\'))');
  });

  it('serializes queued selection updates behind the pending build', async () => {
    const connector = new MockPreaggConnector();
    const mc = preaggCoordinator(connector);
    const { client, sel } = await aggregateClient(mc);

    const source = {};
    sel.update(clausePoint('dim', 'a', { source }));
    await flush();
    sel.update(clausePoint('dim', 'b', { source }));
    await flush();
    expect(connector.preaggRequests).toHaveLength(1);
    expect(connector.sql()).toHaveLength(1);

    connector.complete();
    await settled(client);
    const queries = connector.sql().slice(1);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain('WHERE ("active0" IN (\'a\'))');
    expect(queries[1]).toContain('WHERE ("active0" IN (\'b\'))');
  });
});
