import { describe, expect, it, vi } from 'vitest';
import { ClickHouseConnector } from '../src/connectors/clickhouse.js';

type FetchMock = ReturnType<typeof mockFetch>;

function mockFetch(response = () => new Response(new Uint8Array([1, 2, 3]))) {
  return vi.fn<typeof fetch>(async () => response());
}

function sentURL(fetchMock: FetchMock, call = 0) {
  return new URL(String(fetchMock.mock.calls[call][0]));
}

function sentHeaders(fetchMock: FetchMock, call = 0) {
  return new Headers(fetchMock.mock.calls[call][1]!.headers);
}

function sentSQL(fetchMock: FetchMock) {
  return fetchMock.mock.calls.map(call => call[1]!.body);
}

function preaggFetch(found: Record<string, unknown>) {
  return vi.fn<typeof fetch>(async (_, init) => {
    const sql = String(init!.body);
    return new Response(
      sql.includes('SHA256') ? '{"hash":"0123456789abcdef0123456789abcdef"}\n'
        : sql.includes('system.tables') ? JSON.stringify(found)
        : 'Ok.'
    );
  });
}

function missingFetch(body: string, tables: Record<string, number>) {
  return vi.fn<typeof fetch>(async (_, init) => {
    const name = /system\.tables .* name = '(\w+)'/.exec(String(init!.body))?.[1];
    return name ? new Response(JSON.stringify({ found: tables[name] })) : new Response(body, { status: 404 });
  });
}

const request = { type: 'arrow', sql: 'SELECT 1' } as const;

describe('ClickHouseConnector', () => {
  it('posts arrow queries as raw SQL in ArrowStream format', async () => {
    const fetchMock = mockFetch();
    const connector = new ClickHouseConnector({ uri: 'http://example.com/', fetch: fetchMock });

    const bytes = await connector.query(request);

    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', body: 'SELECT 1' });
    const url = sentURL(fetchMock);
    expect(url.origin + url.pathname).toBe('http://example.com/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      wait_end_of_query: '1',
      output_format_arrow_compression_method: 'none',
      default_format: 'ArrowStream'
    });
  });

  it('builds a pre-aggregated table in the mosaic database', async () => {
    const fetchMock = preaggFetch({ has_database: 0, has_table: 0 });
    const connector = new ClickHouseConnector({ database: 'demo', fetch: fetchMock });

    const response = await connector.query({ type: 'preagg', sql: "SELECT 'a\\b' AS x" });

    expect(response).toEqual({ reference: ['mosaic', 'preagg_0123456789abcdef'] });
    expect(sentSQL(fetchMock)).toEqual([
      "SELECT lower(hex(SHA256(concat(currentDatabase(), char(0), 'SELECT ''a\\\\b'' AS x')))) AS hash",
      "SELECT (SELECT count() FROM system.databases WHERE name = 'mosaic') AS has_database, "
        + "(SELECT count() FROM system.tables WHERE database = 'mosaic' AND name = 'preagg_0123456789abcdef') AS has_table",
      'CREATE DATABASE IF NOT EXISTS "mosaic"',
      'CREATE OR REPLACE TABLE "mosaic"."preagg_0123456789abcdef" ENGINE = MergeTree ORDER BY tuple() AS SELECT \'a\\b\' AS x'
    ]);
    expect(fetchMock.mock.calls.map((_, i) => sentURL(fetchMock, i).searchParams.get('default_format')))
      .toEqual(['JSONEachRow', 'JSONEachRow', null, null]);
    expect(sentURL(fetchMock, 3).searchParams.get('database')).toBe('demo');
  });

  it('builds a pre-aggregated table in the configured database', async () => {
    const fetchMock = preaggFetch({ has_database: 0, has_table: 0 });
    const connector = new ClickHouseConnector({ preaggDatabase: 'app-cache', fetch: fetchMock });

    const response = await connector.query({ type: 'preagg', sql: 'SELECT 1' });

    expect(response).toEqual({ reference: ['app-cache', 'preagg_0123456789abcdef'] });
    expect(sentSQL(fetchMock).slice(1)).toEqual([
      "SELECT (SELECT count() FROM system.databases WHERE name = 'app-cache') AS has_database, "
        + "(SELECT count() FROM system.tables WHERE database = 'app-cache' AND name = 'preagg_0123456789abcdef') AS has_table",
      'CREATE DATABASE IF NOT EXISTS "app-cache"',
      'CREATE OR REPLACE TABLE "app-cache"."preagg_0123456789abcdef" ENGINE = MergeTree ORDER BY tuple() AS SELECT 1'
    ]);
  });

  it('reuses a pre-aggregated table that exists', async () => {
    const fetchMock = preaggFetch({ has_database: '1', has_table: '1' });
    const response = await new ClickHouseConnector({ fetch: fetchMock }).query({ type: 'preagg', sql: 'SELECT 1' });

    expect(response).toEqual({ reference: ['mosaic', 'preagg_0123456789abcdef'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('creates only the table when the mosaic database exists', async () => {
    const fetchMock = preaggFetch({ has_database: 1, has_table: 0 });
    await new ClickHouseConnector({ fetch: fetchMock }).query({ type: 'preagg', sql: 'SELECT 1' });

    expect(sentSQL(fetchMock).slice(2)).toEqual([
      'CREATE OR REPLACE TABLE "mosaic"."preagg_0123456789abcdef" ENGINE = MergeTree ORDER BY tuple() AS SELECT 1'
    ]);
  });

  it.each([
    ['table', 'Code: 60. DB::Exception: Unknown table expression identifier.'],
    ['database', 'Code: 81. DB::Exception: Database mosaic does not exist. (UNKNOWN_DATABASE)']
  ])('reports a missing pre-aggregated %s as table_not_found', async (_, body) => {
    const fetchMock = missingFetch(body, { preagg_aaaaaaaaaaaaaaaa: 1, preagg_bbbbbbbbbbbbbbbb: 0 });
    const connector = new ClickHouseConnector({ fetch: fetchMock });

    const sql = 'SELECT * FROM "mosaic"."preagg_aaaaaaaaaaaaaaaa" JOIN "mosaic"."preagg_bbbbbbbbbbbbbbbb" USING ("x")';
    await expect(connector.query({ type: 'arrow', sql })).rejects.toMatchObject({
      code: 'table_not_found',
      status: 404,
      reference: ['mosaic', 'preagg_bbbbbbbbbbbbbbbb']
    });
  });

  it.each([
    ['its pre-aggregated table exists', 'Code: 60. DB::Exception: Unknown table.', '"mosaic"."preagg_aaaaaaaaaaaaaaaa"', 2],
    ['it reads no pre-aggregated table', 'Code: 60. DB::Exception: Unknown table.', '"other"."preagg_bbbbbbbbbbbbbbbb"', 1],
    ['the missing table is not the first error', 'Code: 395. DB::Exception: upstream: Code: 60.', '"mosaic"."preagg_bbbbbbbbbbbbbbbb"', 1]
  ])('keeps the plain error of a failed query when %s', async (_, body, table, requests) => {
    const fetchMock = missingFetch(body, { preagg_aaaaaaaaaaaaaaaa: 1, preagg_bbbbbbbbbbbbbbbb: 0 });
    const connector = new ClickHouseConnector({ fetch: fetchMock });

    const error = await connector.query({ type: 'arrow', sql: `SELECT "x" FROM ${table}` }).catch(error => error);
    expect(error.message).toContain(body);
    expect(error.code).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it('runs exec queries without an output format', async () => {
    const fetchMock = mockFetch(() => new Response('Ok.'));
    const result = await new ClickHouseConnector({ fetch: fetchMock })
      .query({ type: 'exec', sql: 'CREATE TABLE t (x Int32) ENGINE = Memory' });
    expect(result).toBeUndefined();
    expect(sentURL(fetchMock).searchParams.has('default_format')).toBe(false);
  });

  it('sends the database, settings, and credentials', async () => {
    const fetchMock = mockFetch();
    const connector = new ClickHouseConnector({
      uri: 'http://example.com/?extremes=0',
      database: 'demo',
      user: 'reader',
      password: 'secret',
      headers: { 'X-Trace': 'abc' },
      settings: { max_threads: 4, output_format_arrow_compression_method: 'lz4_frame' },
      fetch: fetchMock
    });

    await connector.query(request);

    const params = sentURL(fetchMock).searchParams;
    expect(params.get('extremes')).toBe('0');
    expect(params.get('database')).toBe('demo');
    expect(params.get('max_threads')).toBe('4');
    expect(params.get('output_format_arrow_compression_method')).toBe('lz4_frame');
    const headers = sentHeaders(fetchMock);
    expect(headers.get('X-ClickHouse-User')).toBe('reader');
    expect(headers.get('X-ClickHouse-Key')).toBe('secret');
    expect(headers.get('X-Trace')).toBe('abc');
  });

  it('keeps relative URIs relative', async () => {
    const fetchMock = mockFetch();
    await new ClickHouseConnector({ uri: '/clickhouse/', database: 'demo', fetch: fetchMock }).query(request);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^\/clickhouse\/\?.*database=demo/);
  });

  it('passes the abort signal to fetch', async () => {
    const fetchMock = mockFetch();
    const { signal } = new AbortController();
    await new ClickHouseConnector({ fetch: fetchMock }).query(request, { signal });
    expect(fetchMock.mock.calls[0][1]!.signal).toBe(signal);
  });

  it('reports ClickHouse errors', async () => {
    const fetchMock = mockFetch(() => new Response('Code: 62. DB::Exception: Syntax error', { status: 400 }));
    await expect(new ClickHouseConnector({ fetch: fetchMock }).query(request))
      .rejects.toThrow('ClickHouse query failed with HTTP status 400: Code: 62. DB::Exception: Syntax error');
  });
});
