import { once } from 'node:events';
import { Worker as NodeWorker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AsyncDuckDB, AsyncDuckDBConnection } from '@duckdb/duckdb-wasm';
import { DuckDBWASMConnector } from '../src/index.js';

const mock = vi.hoisted(() => ({
  loads: 0,
  selectBundle: vi.fn(),
  instantiate: vi.fn(),
  connect: vi.fn()
}));

vi.mock('@duckdb/duckdb-wasm', () => {
  mock.loads += 1;
  return {
    getJsDelivrBundles: () => ({}),
    selectBundle: mock.selectBundle,
    VoidLogger: class {},
    AsyncDuckDB: class {
      instantiate = mock.instantiate;
      connect = mock.connect;
    }
  };
});

class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  terminate = vi.fn();
  constructor() {
    super();
    FakeWorker.instances.push(this);
  }
}

const bytes = new Uint8Array([1, 2, 3]);
const connection = {
  useUnsafe: (fn: (bindings: unknown, conn: number) => unknown) =>
    fn({ runQuery: async () => bytes }, 0)
} as unknown as AsyncDuckDBConnection;
const duckdb = { connect: async () => connection } as unknown as AsyncDuckDB;
const request = { type: 'arrow', sql: 'SELECT 1' } as const;

async function expectQueryWithoutLoad(options: ConstructorParameters<typeof DuckDBWASMConnector>[0]) {
  expect(await new DuckDBWASMConnector(options).query(request)).toBe(bytes);
  expect(mock.loads).toBe(0);
}

describe('DuckDBWASMConnector', () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
    mock.selectBundle.mockReset().mockResolvedValue({ mainWorker: 'worker.js', mainModule: 'duckdb.wasm' });
    mock.instantiate.mockReset().mockResolvedValue(null);
    mock.connect.mockReset().mockResolvedValue(connection);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is importable in a worker thread without workerData', async () => {
    // a plain Node worker cannot resolve TypeScript sources, so this tests the build
    const url = new URL('../dist/src/index.js', import.meta.url).href;
    const worker = new NodeWorker(
      `import(${JSON.stringify(url)}).then(m => require('node:worker_threads').parentPort.postMessage(typeof m.wasmConnector))`,
      { eval: true, execArgv: [] }
    );
    const [type] = await once(worker, 'message');
    await worker.terminate();
    expect(type).toBe('function');
  });

  it('does not load DuckDB-WASM given an existing connection', async () => {
    await expectQueryWithoutLoad({ connection });
  });

  it('does not load DuckDB-WASM given an existing instance', async () => {
    await expectQueryWithoutLoad({ duckdb });
  });

  it('does not load DuckDB-WASM given an existing instance and connection', async () => {
    await expectQueryWithoutLoad({ duckdb, connection });
  });

  it('shares one load across concurrent queries', async () => {
    const connector = new DuckDBWASMConnector();
    await Promise.all([connector.query(request), connector.query(request)]);
    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0].terminate).not.toHaveBeenCalled();
  });

  it('retries after a failed load', async () => {
    mock.selectBundle.mockRejectedValueOnce(new Error('offline'));
    const connector = new DuckDBWASMConnector();
    await expect(connector.query(request)).rejects.toThrow('offline');
    expect(await connector.query(request)).toBe(bytes);
  });

  it('rejects, cleans up, and retries after a worker error', async () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    mock.instantiate.mockReturnValueOnce(new Promise(() => {}));
    const connector = new DuckDBWASMConnector();
    const result = expect(connector.query(request)).rejects.toThrow('DuckDB-WASM worker failed');
    await vi.waitFor(() => expect(mock.instantiate).toHaveBeenCalled());
    FakeWorker.instances[0].dispatchEvent(new Event('error'));
    await result;
    expect(FakeWorker.instances[0].terminate).toHaveBeenCalledOnce();
    expect(revoke).toHaveBeenCalledOnce();

    expect(await connector.query(request)).toBe(bytes);
    expect(FakeWorker.instances).toHaveLength(2);
  });
});
