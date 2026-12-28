import type {
  ArrowQueryRequest,
  Connector,
  ConnectorRequest,
  ExecQueryRequest,
  PreaggRequest,
  PreaggResponse
} from './Connector.js';
import { materializeWithExec } from './Connector.js';
import type * as duckdb from '@duckdb/duckdb-wasm';

interface DuckDBWASMOptions {
  /** Flag to enable logging. */
  log?: boolean;
}

interface DuckDBWASMConnectorOptions extends DuckDBWASMOptions {
  /** Optional pre-existing DuckDB-WASM instance. */
  duckdb?: duckdb.AsyncDuckDB;
  /** Optional pre-existing DuckDB-WASM connection. */
  connection?: duckdb.AsyncDuckDBConnection;
  /** Optional database config. */
  config?: duckdb.DuckDBConfig;
}

/**
 * Connect to a DuckDB-WASM instance.
 * @param options Connector options.
 * @returns A connector instance.
 */
export function wasmConnector(options: DuckDBWASMConnectorOptions = {}): DuckDBWASMConnector {
  return new DuckDBWASMConnector(options);
}

/**
 * DuckDB-WASM connector.
 */
export class DuckDBWASMConnector implements Connector {
  public _options: DuckDBWASMOptions;
  public _db?: duckdb.AsyncDuckDB;
  public _con?: duckdb.AsyncDuckDBConnection;
  public _config?: duckdb.DuckDBConfig;
  public _loadPromise?: Promise<unknown>;

  /**
   * Create a new DuckDB-WASM connector instance.
   * @param options Connector options.
   */
  constructor(options: DuckDBWASMConnectorOptions = {}) {
    const { duckdb, connection, config, ...opts } = options;
    this._options = opts;
    this._db = duckdb;
    this._con = connection;
    this._config = config;
  }

  /**
   * Get the backing DuckDB-WASM instance.
   * Lazily initializes DuckDB-WASM if not already loaded.
   * @returns The DuckDB-WASM instance.
   */
  async getDuckDB(): Promise<duckdb.AsyncDuckDB> {
    if (!this._db) await connect(this);
    return this._db!;
  }

  /**
   * Get the backing DuckDB-WASM connection.
   * Lazily initializes DuckDB-WASM if not already loaded.
   * @returns The DuckDB-WASM connection.
   */
  async getConnection(): Promise<duckdb.AsyncDuckDBConnection> {
    if (!this._con) await connect(this);
    return this._con!;
  }

  async query(query: ArrowQueryRequest): Promise<Uint8Array>;
  async query(query: ExecQueryRequest): Promise<void>;
  async query(query: PreaggRequest): Promise<PreaggResponse>;
  async query(query: ConnectorRequest): Promise<unknown> {
    const { type, sql } = query;
    if (type === 'preagg') return materializeWithExec(this, sql);
    const con = await this.getConnection();
    const result = await getArrowIPC(con, sql);
    return type === 'exec' ? undefined : result;
  }
}

/**
 * Bypass duckdb-wasm query method to get Arrow IPC bytes directly.
 * https://github.com/duckdb/duckdb-wasm/issues/267#issuecomment-2252749509
 * @param con The DuckDB-WASM connection.
 * @param query The SQL query to run.
 */
function getArrowIPC(con: duckdb.AsyncDuckDBConnection, query: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    con.useUnsafe(async (bindings, conn) => {
      try {
        const buffer = await bindings.runQuery(conn, query);
        resolve(buffer);
      } catch (error) {
        reject(error);
      }
    });
  });
}

/**
 * Establish a new database connection for the given connector.
 * @param c The connector.
 * @returns Connection promise.
 */
function connect(c: DuckDBWASMConnector): Promise<unknown> {
  if (!c._loadPromise) {
    // use a loading promise to avoid race conditions
    // synchronizes multiple callees on the same load
    c._loadPromise = (
      c._db
        ? Promise.resolve(c._db)
        : initDatabase(c._options).then(result => c._db = result))
      .then(db => c._config != undefined ? db.open(c._config).then(() => db) : db)
      .then(db => db.connect())
      .then(result => c._con = result)
      .catch(error => {
        c._loadPromise = undefined;
        throw error;
      });
  }
  return c._loadPromise;
}

/**
 * Initialize a new DuckDB-WASM instance.
 * @param options Database initialization options.
 */
async function initDatabase({
  log = false
}: DuckDBWASMOptions = {}): Promise<duckdb.AsyncDuckDB> {
  const duckdb = await import('@duckdb/duckdb-wasm');
  const JSDELIVR_BUNDLES = duckdb.getJsDelivrBundles();

  // Select a bundle based on browser checks
  const bundle = await duckdb.selectBundle(JSDELIVR_BUNDLES);

  const worker_url = URL.createObjectURL(
    new Blob([`importScripts("${bundle.mainWorker}");`], {type: 'text/javascript'})
  );

  let worker: Worker | undefined;
  try {
    // Instantiate the asynchronous version of DuckDB-wasm
    worker = new Worker(worker_url);
    const logger = log ? new duckdb.ConsoleLogger() : new duckdb.VoidLogger();
    const db = new duckdb.AsyncDuckDB(logger, worker);
    await Promise.race([
      db.instantiate(bundle.mainModule, bundle.pthreadWorker),
      workerFailure(worker)
    ]);
    return db;
  } catch (error) {
    worker?.terminate();
    throw error;
  } finally {
    URL.revokeObjectURL(worker_url);
  }
}

/**
 * Reject if a DuckDB-WASM worker raises an error while loading.
 * DuckDB-WASM drops pending requests upon a worker error without settling
 * them, so `instantiate` would otherwise hang.
 * @param worker The DuckDB-WASM worker.
 */
function workerFailure(worker: Worker): Promise<never> {
  return new Promise((_, reject) => {
    worker.addEventListener('error', event => {
      reject(new Error(`DuckDB-WASM worker failed: ${event.message || 'unknown error'}`));
    });
  });
}
