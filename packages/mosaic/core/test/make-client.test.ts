import { count, Query } from '@uwdata/mosaic-sql';
import { describe, expect, it } from 'vitest';
import { clausePoint, Coordinator, makeClient, Selection } from '../src/index.js';
import { NodeConnector } from '../src/connectors/NodeConnector.js';
import { flush, MockPreaggConnector, preaggCoordinator, settled } from './util/preagg-connector.js';

describe('makeClient', () => {
  it('should create a connected client and destroy it', async () => {
    const mc = new Coordinator(await NodeConnector.make(), {
      logger: null,
    });

    await mc.exec(
      `CREATE TABLE foo AS (
        SELECT 1
      )`
    );

    const client = makeClient({
      query: () => {
        return Query.from('foo').select('*');
      },
      coordinator: mc,
    });

    expect(mc.clients).toContain(client);

    // should be able to use the client as a clause source.
    Selection.single().update({
      source: client,
      clients: new Set([client]),
      predicate: null,
      fields: [],
      value: null
    });

    // await pending queries before destroying the client
    await client.pending;

    client.destroy();
    expect(mc.clients).not.toContain(client);
  });

  it('reads a filterStable function on each access', async () => {
    const mc = new Coordinator(await NodeConnector.make(), { logger: null });
    await mc.exec('CREATE TABLE IF NOT EXISTS foo AS (SELECT 1)');
    let stable = false;
    const client = makeClient({
      coordinator: mc,
      enabled: false,
      filterStable: () => stable,
      prepare: async () => { stable = true; },
      query: () => Query.from('foo').select('*')
    });
    expect(client.filterStable).toBe(false);
    client.enabled = true;
    await client.pending;
    expect(client.filterStable).toBe(true);
    client.destroy();
  });

  it('pre-aggregates only when filterStable returns true', async () => {
    for (const stable of [false, true]) {
      const connector = new MockPreaggConnector();
      const mc = preaggCoordinator(connector);
      const sel = Selection.single({ cross: true });
      const client = makeClient({
        coordinator: mc,
        selection: sel,
        filterStable: () => stable,
        query: (filter) => Query.from('testData')
          .select({ measure: count() })
          .where(filter)
      });
      await client.pending;

      sel.update(clausePoint('dim', 'b', { source: {} }));
      await flush();
      expect(connector.preaggRequests).toHaveLength(stable ? 1 : 0);
      if (stable) connector.complete();
      await settled(client);
      client.destroy();
    }
  });
});
