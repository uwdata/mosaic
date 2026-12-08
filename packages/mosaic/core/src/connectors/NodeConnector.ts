import { DuckDB } from '@uwdata/mosaic-duckdb';
import type {
  ArrowQueryRequest,
  Connector,
  ConnectorRequest,
  ExecQueryRequest,
  PreaggRequest,
  PreaggResponse
} from './Connector.js';
import { materializeWithExec } from './Connector.js';

export interface NodeConnectorOptions {
  /** Schema in which to create pre-aggregated tables (default `'mosaic'`). */
  preaggSchema?: string;
}

/**
 * A Mosaic Connector backed by an in-process Node.js DuckDB instance.
 * Requires the optional peer dependency `@uwdata/mosaic-duckdb`.
 */
export class NodeConnector implements Connector {
  protected _db: DuckDB;
  protected _preaggSchema?: string;

  static async make(db?: DuckDB, options?: NodeConnectorOptions) {
    const connector = new NodeConnector(db, options);
    // make sure initialization is complete
    await connector._db._init;
    return connector;
  }

  constructor(db: DuckDB = new DuckDB(), { preaggSchema }: NodeConnectorOptions = {}) {
    this._db = db;
    this._preaggSchema = preaggSchema;
  }

  /**
   * Query an in-process DuckDB instance.
   * @param query Query object with type and SQL
   * @returns the query result
   */
  async query(query: ArrowQueryRequest): Promise<Uint8Array[]>;
  async query(query: ExecQueryRequest): Promise<void>;
  async query(query: PreaggRequest): Promise<PreaggResponse>;
  async query(query: ConnectorRequest): Promise<unknown> {
    const { type, sql } = query;
    if (type === 'preagg') return materializeWithExec(this, sql, this._preaggSchema);
    return type === 'exec' ? this._db.exec(sql) : this._db.arrowBuffer(sql);
  }
}
