import { Table, tableFromArrays, tableToIPC } from '@uwdata/flechette';
import { describe, it, expect } from 'vitest';
import { Query, TableRefNode, clickHouseCodeGenerator, count, createTable, median, sum } from '@uwdata/mosaic-sql';
import { QueryManager } from '../src/QueryManager.js';
import { QueryRequest } from '../src/types.js';
import { heldConnector } from './util/held-connector.js';

async function wait() {
  return new Promise<void>(resolve => setTimeout(resolve, 0));
}

function managerWithMockConnector(maxConcurrentRequests?: number) {
  const { connector, requests } = heldConnector();
  const manager = new QueryManager(maxConcurrentRequests);
  manager.connector(connector);
  return { manager, submitted: requests };
}

const preaggTable = new TableRefNode(['mosaic', 'preagg_1']);

describe('QueryManager', () => {
  const cachedRequest: QueryRequest = {
    type: 'arrow',
    query: 'SELECT * FROM test',
    cache: true
  };

  it('should run a simple query', async () => {
    const queryManager = new QueryManager();

    // Mock the connector
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async ({ sql }) => {
        expect(sql).toBe('SELECT 1');
        return tableToIPC(tableFromArrays({ column: [1] }), {})!;
      }
    });

    const request: QueryRequest = {
      type: 'arrow',
      query: 'SELECT 1'
    };

    const result = queryManager.request(request);
    expect(result).toBeInstanceOf(Promise);

    const data = await result as Table;
    expect(data.toArray()).toEqual([{ column: 1 }]);
  });

  it('sends a read while an exec writes a different table', () => {
    const { manager, submitted } = managerWithMockConnector();

    manager.request({ type: 'exec', query: createTable(preaggTable, Query.select('a').from('base')) });
    manager.request({ type: 'arrow', query: Query.select('x').from('other') });

    expect(submitted).toHaveLength(2);
  });

  it('holds a read until the exec writing its table returns', async () => {
    const { manager, submitted } = managerWithMockConnector();

    manager.request({ type: 'exec', query: createTable(preaggTable, Query.select('a').from('base')) });
    const read = manager.request({ type: 'arrow', query: Query.select('a').from(preaggTable) });
    expect(submitted).toHaveLength(1);

    submitted[0].resolve();
    await wait();
    expect(submitted).toHaveLength(2);

    submitted[1].resolve(tableToIPC(tableFromArrays({ a: [1] }), {})!);
    expect((await read as Table).toArray()).toEqual([{ a: 1 }]);
  });

  it('serializes writes to the same table and parallelizes writes to different tables', async () => {
    const { manager, submitted } = managerWithMockConnector();
    const create = (name: string) => manager.request({
      type: 'exec',
      query: createTable(new TableRefNode(['mosaic', name]), Query.select('a').from('base'))
    });

    create('t1');
    create('t1');
    create('t2');
    expect(submitted).toHaveLength(2);

    submitted[0].resolve();
    await wait();
    expect(submitted).toHaveLength(3);
  });

  it('treats a raw SQL exec as a barrier', () => {
    const { manager, submitted } = managerWithMockConnector();

    manager.request({ type: 'exec', query: 'CREATE TABLE test (id INT)' });
    manager.request({ type: 'arrow', query: Query.select('x').from('other') });
    manager.request({ type: 'exec', query: createTable(preaggTable, Query.select('a').from('base')) });

    expect(submitted).toHaveLength(1);
  });

  it('holds a raw SQL read behind any exec, but not behind other reads', () => {
    const { manager, submitted } = managerWithMockConnector();

    manager.request({ type: 'arrow', query: Query.select('x').from('other') });
    manager.request({ type: 'arrow', query: 'SELECT 1 FROM t' });
    expect(submitted).toHaveLength(2);

    manager.request({ type: 'exec', query: createTable(preaggTable, Query.select('a').from('base')) });
    manager.request({ type: 'arrow', query: 'SELECT 2 FROM t' });
    expect(submitted).toHaveLength(3);
  });

  it('releases reads held behind a canceled write', async () => {
    const { manager, submitted } = managerWithMockConnector();
    const create = () => manager.request({
      type: 'exec',
      query: createTable(preaggTable, Query.select('a').from('base'))
    });

    create();
    const queued = create();
    queued.catch(() => {});
    manager.request({ type: 'arrow', query: Query.select('a').from(preaggTable) });
    expect(submitted).toHaveLength(1);

    manager.cancel([queued]);
    submitted[0].resolve();
    await wait();
    expect(submitted.map(s => s.sql.split(' ')[0])).toEqual(['CREATE', 'SELECT']);
  });

  it('cancels requests awaiting consolidation', async () => {
    const { manager, submitted } = managerWithMockConnector();
    manager.consolidate(true);
    const result = manager.request({ type: 'arrow', query: Query.from('t').select({ v: count() }) });
    const rejected = expect(result).rejects.toBe('Canceled');
    manager.cancel([result]);
    await rejected;
    await wait();
    expect(submitted).toHaveLength(0);
  });

  it('cancels one request of a consolidated group', async () => {
    const { manager, submitted } = managerWithMockConnector();
    manager.consolidate(true);
    const a = manager.request({ type: 'arrow', query: Query.from('t').select({ v: count() }) });
    const b = manager.request({ type: 'arrow', query: Query.from('t').select({ v: sum('x') }) });
    await wait();
    await wait();
    expect(submitted).toHaveLength(1);

    const rejected = expect(b).rejects.toBe('Canceled');
    manager.cancel([b]);
    await rejected;
    submitted[0].resolve(tableToIPC(tableFromArrays({ col0: [1], col1: [2] }), {})!);
    expect(((await a) as Table).get(0)!.v).toBe(1);
  });

  it('limits the number of concurrent requests', async () => {
    const { manager, submitted } = managerWithMockConnector(2);

    const results = [0, 1, 2].map(i =>
      manager.request({ type: 'arrow', query: `SELECT ${i}` })
    );
    expect(submitted).toHaveLength(2);

    submitted[0].resolve([]);
    await results[0];
    await wait();
    expect(submitted).toHaveLength(3);
  });

  it('resolves results as they complete', async () => {
    const { manager, submitted } = managerWithMockConnector();

    const first = manager.request({ type: 'arrow', query: 'SELECT 0' });
    const second = manager.request({ type: 'arrow', query: 'SELECT 1' });

    submitted[1].resolve(tableToIPC(tableFromArrays({ a: [1] }), {})!);
    expect((await second as Table).toArray()).toEqual([{ a: 1 }]);
    expect(await Promise.race([first, Promise.resolve('pending')])).toBe('pending');
  });

  it('caches a decoded arrow result with its IPC byte length', async () => {
    const bytes = tableToIPC(tableFromArrays({ a: [1, 2, 3] }), {})!;
    const store = new Map<string, unknown>();
    const sizes: (number | undefined)[] = [];
    const queryManager = new QueryManager();
    queryManager.cache({
      get: key => store.get(key),
      set: (key, value, size) => (store.set(key, value), sizes.push(size), value),
      clear: () => store.clear(),
      bytes: () => 0
    });

    let calls = 0;
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async () => {
        calls += 1;
        return bytes;
      }
    });

    const pending = queryManager.request(cachedRequest);
    const second = queryManager.request(cachedRequest);
    const first = await pending as Table;

    expect(first.numRows).toBe(3);
    expect(await second).toBe(first);
    expect(calls).toBe(1);
    expect(sizes).toEqual([bytes.length]);
  });

  it('does not cache a rejected query', async () => {
    const bytes = tableToIPC(tableFromArrays({ a: [1] }), {})!;
    const queryManager = new QueryManager();
    queryManager.cache(true);

    let calls = 0;
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async () => {
        calls += 1;
        if (calls === 1) throw new Error('transient');
        return bytes;
      }
    });

    await expect(queryManager.request(cachedRequest)).rejects.toThrow('transient');
    const data = await queryManager.request(cachedRequest) as Table;

    expect(calls).toBe(2);
    expect(data.numRows).toBe(1);
  });

  it('drops cached results when the extraction options change', async () => {
    const bytes = tableToIPC(tableFromArrays({ a: [1] }), {})!;
    const queryManager = new QueryManager();
    queryManager.cache(true);

    let calls = 0;
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async () => {
        calls += 1;
        return bytes;
      }
    });

    await queryManager.request(cachedRequest);
    await queryManager.request(cachedRequest);
    expect(calls).toBe(1);

    queryManager.ipc({ useDate: false });
    await queryManager.request(cachedRequest);

    expect(calls).toBe(2);
  });

  it('fences consolidated cache fills issued before invalidate()', async () => {
    const queryManager = new QueryManager();
    queryManager.cache(true);
    queryManager.consolidate(true);
    const cache = queryManager.cache();
    let resolve!: (value: unknown) => void;
    const sql: string[] = [];
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: (req) => { sql.push(req.sql); return new Promise(r => { resolve = r; }); }
    });

    const q1 = Query.from('t').select({ c: count() });
    const q2 = Query.from('t').select({ c: sum('x') });
    const r1 = queryManager.request({ type: 'arrow', query: q1, cache: true });
    const r2 = queryManager.request({ type: 'arrow', query: q2, cache: true });
    await new Promise(r => setImmediate(r));
    expect(sql).toHaveLength(1);

    queryManager.invalidate();
    resolve(tableToIPC(tableFromArrays({ col0: [1], col1: [2] }), {})!);
    expect((await r1 as Table).numRows).toBe(1);
    expect((await r2 as Table).numRows).toBe(1);
    expect(cache.get(String(q1))).toBeUndefined();
    expect(cache.get(String(q2))).toBeUndefined();
  });

  it('fences in-flight requests issued before invalidate()', async () => {
    const queryManager = new QueryManager();
    queryManager.cache(true);
    const cache = queryManager.cache();
    const resolvers: ((value: unknown) => void)[] = [];
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: () => new Promise(r => { resolvers.push(r); })
    });

    const stale = queryManager.request({ type: 'arrow', query: 'SELECT 1', cache: true });
    await new Promise(r => setTimeout(r, 0));

    cache.set('SELECT 2', 2, 0);
    queryManager.invalidate();
    expect(cache.get('SELECT 2')).toBeUndefined();

    const fresh = queryManager.request({ type: 'arrow', query: 'SELECT 1', cache: true });
    await new Promise(r => setTimeout(r, 0));
    expect(resolvers).toHaveLength(2);

    resolvers[0](tableToIPC(tableFromArrays({ column: [1] }), {})!);
    expect((await stale as Table).toArray()).toEqual([{ column: 1 }]);
    expect(cache.get('SELECT 1')).toBeUndefined();

    resolvers[1](tableToIPC(tableFromArrays({ column: [2] }), {})!);
    const data = await fresh as Table;
    expect(data.toArray()).toEqual([{ column: 2 }]);
    expect(cache.get('SELECT 1')).toBe(data);
  });

  it('skips consolidation for requests that opt out', async () => {
    const queryManager = new QueryManager();
    const sqls: string[] = [];
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async ({ sql }) => {
        sqls.push(sql);
        return tableToIPC(tableFromArrays({ col0: [1], col1: [2] }), {})!;
      }
    });
    queryManager.consolidate(true);

    const q1 = Query.from('table').select({ c: count() });
    const q2 = Query.from('table').select({ c: sum('foo') });
    await Promise.all([
      queryManager.request({ type: 'arrow', query: q1, consolidate: false }),
      queryManager.request({ type: 'arrow', query: q2, consolidate: false })
    ]);

    expect(sqls).toEqual([q1.toString(), q2.toString()]);
  });

  it('serves consolidated results from the cache for a non-default dialect', async () => {
    const queryManager = new QueryManager();
    const sqls: string[] = [];
    queryManager.connector({
      // @ts-expect-error assumes type value
      query: async ({ sql }) => {
        sqls.push(sql);
        return tableToIPC(tableFromArrays({ col0: [1], col1: [2] }), {})!;
      }
    });
    queryManager.sqlCodegen(clickHouseCodeGenerator);
    queryManager.cache(true);
    queryManager.consolidate(true);

    const q1 = Query.from('table').select({ c: median('foo') });
    const q2 = Query.from('table').select({ c: sum('foo') });
    expect(q1.toString(clickHouseCodeGenerator)).not.toBe(q1.toString());

    const [first] = await Promise.all([
      queryManager.request({ type: 'arrow', query: q1, cache: true }),
      queryManager.request({ type: 'arrow', query: q2, cache: true })
    ]) as Table[];
    expect(sqls).toHaveLength(1);

    const again = await queryManager.request({ type: 'arrow', query: q1, cache: true });
    expect(again).toBe(first);
    expect(sqls).toHaveLength(1);
  });

  it('rejects a consolidation candidate that the dialect can not express', async () => {
    const { manager } = managerWithMockConnector();
    manager.sqlCodegen(clickHouseCodeGenerator);
    manager.consolidate(true);

    const query = Query.from('table').select({ c: count() }).sample(10);
    await expect(manager.request({ type: 'arrow', query }))
      .rejects.toThrow('not supported');
  });
});
