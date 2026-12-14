import type {
  ArrowQueryRequest,
  Connector,
  ConnectorQueryOptions,
  ConnectorQueryRequest,
  ExecQueryRequest,
  PreaggRequest,
  PreaggResponse
} from './Connector.js';
import { clickHouseCodeGenerator, TableRefNode } from '@uwdata/mosaic-sql';
import { ConnectorError, ConnectorErrorCode } from './errors.js';
import { type HeadersOption, resolveHeaders, withParams } from '../util/http.js';

interface ClickHouseOptions {
  uri?: string;
  database?: string;
  /**
   * The database in which to build pre-aggregated tables. The tables are
   * shared between users and ignore row policies on the source tables, so
   * grant access to this database only to users who can read all rows.
   */
  preaggDatabase?: string;
  user?: string;
  password?: string;
  headers?: HeadersOption;
  settings?: Record<string, string | number | boolean>;
  fetch?: typeof fetch;
}

export class ClickHouseConnector implements Connector {
  private _uri: string;
  private _database?: string;
  private _preaggDatabase: string;
  private _user?: string;
  private _password?: string;
  private _headers: ClickHouseOptions['headers'];
  private _settings: NonNullable<ClickHouseOptions['settings']>;
  private _fetch: ClickHouseOptions['fetch'];

  constructor({
    uri = 'http://localhost:8123/',
    database,
    preaggDatabase = 'mosaic',
    user,
    password,
    headers,
    settings = {},
    fetch
  }: ClickHouseOptions = {}) {
    this._uri = uri;
    this._database = database;
    this._preaggDatabase = preaggDatabase;
    this._user = user;
    this._password = password;
    this._headers = headers;
    this._settings = settings;
    this._fetch = fetch;
  }

  async query(query: ArrowQueryRequest, options?: ConnectorQueryOptions): Promise<ArrayBuffer>;
  async query(query: ExecQueryRequest, options?: ConnectorQueryOptions): Promise<void>;
  async query(query: PreaggRequest, options?: ConnectorQueryOptions): Promise<PreaggResponse>;
  async query({ type, sql }: ConnectorQueryRequest, { signal }: ConnectorQueryOptions = {}): Promise<unknown> {
    if (type === 'preagg') return this.preagg(sql, signal);
    const res = await this.post(sql, signal, type === 'arrow' ? 'ArrowStream' : undefined, type === 'arrow');
    if (type === 'exec') {
      await res.text();
      return;
    }
    return res.arrayBuffer();
  }

  private async post(sql: string, signal?: AbortSignal, format?: string, managed = false): Promise<Response> {
    const headers = await resolveHeaders(this._headers, signal);
    if (this._user != null) headers.set('X-ClickHouse-User', this._user);
    if (this._password != null) headers.set('X-ClickHouse-Key', this._password);

    const params = new URLSearchParams({
      // without this, an error raised mid-stream follows a 200 status
      wait_end_of_query: '1',
      output_format_arrow_compression_method: 'none'
    });
    if (format) params.set('default_format', format);
    for (const [key, value] of Object.entries(this._settings)) {
      params.set(key, String(value));
    }
    if (this._database) params.set('database', this._database);

    const res = await (this._fetch ?? fetch)(withParams(this._uri, params), {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers,
      body: sql,
      signal
    });
    if (!res.ok) {
      const body = await res.text();
      const message = `ClickHouse query failed with HTTP status ${res.status}: ${body}`;
      // UNKNOWN_TABLE and UNKNOWN_DATABASE
      const reference = managed && /^Code: (60|81)\./.test(body)
        ? await this.missingTable(sql, signal).catch(() => undefined)
        : undefined;
      throw reference
        ? new ConnectorError(message, { code: ConnectorErrorCode.TableNotFound, status: res.status, reference })
        : new Error(message);
    }
    return res;
  }

  // The error text varies by version and may not name the table, and the
  // query may read other tables, so ask the server which table is gone.
  private async missingTable(sql: string, signal?: AbortSignal): Promise<string[] | undefined> {
    const database = this._preaggDatabase;
    const names = new Set(Array.from(sql.matchAll(/preagg_[0-9a-f]{16}/g), match => match[0]));
    for (const name of names) {
      if (!sql.includes(quoted([database, name]))) continue;
      const { found } = await this.row<{ found: unknown }>(
        `SELECT count() AS found FROM system.tables WHERE database = ${clickHouseCodeGenerator.literalToSQL(database)} AND name = '${name}'`,
        signal
      );
      if (!Number(found)) return [database, name];
    }
  }

  private async row<T>(sql: string, signal?: AbortSignal): Promise<T> {
    return JSON.parse(await (await this.post(sql, signal, 'JSONEachRow')).text());
  }

  private async preagg(sql: string, signal?: AbortSignal): Promise<PreaggResponse> {
    // the same SELECT reads other tables under another default database
    const { hash } = await this.row<{ hash: string }>(
      `SELECT lower(hex(SHA256(concat(currentDatabase(), char(0), ${clickHouseCodeGenerator.literalToSQL(sql)})))) AS hash`,
      signal
    );
    const database = this._preaggDatabase;
    const table = `preagg_${hash.slice(0, 16)}`;
    const name = clickHouseCodeGenerator.literalToSQL(database);
    const found = await this.row<{ has_database: unknown, has_table: unknown }>(
      `SELECT (SELECT count() FROM system.databases WHERE name = ${name}) AS has_database, `
        + `(SELECT count() FROM system.tables WHERE database = ${name} AND name = '${table}') AS has_table`,
      signal
    );
    if (!Number(found.has_table)) {
      if (!Number(found.has_database)) {
        await this.post(`CREATE DATABASE IF NOT EXISTS ${quoted([database])}`, signal);
      }
      // CREATE TABLE ... AS SELECT exposes the table while it is filled and
      // keeps a partial one on failure; OR REPLACE swaps in the filled table
      await this.post(
        `CREATE OR REPLACE TABLE ${quoted([database, table])} ENGINE = MergeTree ORDER BY tuple() AS ${sql}`,
        signal
      );
    }
    return { reference: [database, table] };
  }
}

function quoted(name: string[]): string {
  return new TableRefNode(name).toString(clickHouseCodeGenerator);
}
