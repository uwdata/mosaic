import { literal, TableRefNode } from '@uwdata/mosaic-sql';
import type { ArrowIPCBytes } from '../types.js';
import { decodeIPC } from '../util/decode-ipc.js';

export interface ConnectorQueryRequest {
  /** The query type. */
  type: string;
  /** A SQL query string. */
  sql: string;
}

export interface ArrowQueryRequest extends ConnectorQueryRequest {
  /** The query type. */
  type: 'arrow';
}

export interface ExecQueryRequest extends ConnectorQueryRequest {
  /** The query type. */
  type: 'exec';
}

export interface PreaggRequest extends ConnectorQueryRequest {
  type: 'preagg';
}

export interface PreaggResponse {
  /** Table name parts, outermost first, such as `['memory', 'mosaic', 'preagg_c92f']`. */
  reference: string[];
  [key: string]: unknown;
}

export type ConnectorRequest =
  | ArrowQueryRequest
  | ExecQueryRequest
  | PreaggRequest;

export interface ConnectorQueryOptions {
  /** A signal that aborts when the result is no longer needed. */
  signal?: AbortSignal;
}

export interface Connector {
  /** Issue a query and return the result. */
  query(query: ArrowQueryRequest, options?: ConnectorQueryOptions): Promise<ArrowIPCBytes>;
  query(query: ExecQueryRequest, options?: ConnectorQueryOptions): Promise<void>;
  query(query: PreaggRequest, options?: ConnectorQueryOptions): Promise<PreaggResponse>;
}

/**
 * Serve a `preagg` request with the connector's own `exec`, for connectors
 * that run DuckDB in-process and have no server to delegate to. The table
 * is written to the given schema of the current database, so a persistent
 * database keeps it across sessions.
 */
export async function materializeWithExec(
  connector: Connector,
  sql: string,
  schemaName = 'mosaic',
  options?: ConnectorQueryOptions
): Promise<PreaggResponse> {
  const [{ catalog, hash }] = decodeIPC(await connector.query({
    type: 'arrow',
    sql: `SELECT current_database() AS catalog, left(sha256(${literal(sql)}), 16) AS hash`
  }, options)).toArray();
  // a bare `schema.name` is ambiguous when a database has the schema's name
  const schema = new TableRefNode([catalog, schemaName]);
  const ref = new TableRefNode([...schema.table, `preagg_${hash}`]);
  await connector.query({
    type: 'exec',
    sql: `CREATE SCHEMA IF NOT EXISTS ${schema}; CREATE TABLE IF NOT EXISTS ${ref} AS ${sql}`
  }, options);
  return { reference: ref.table };
}
