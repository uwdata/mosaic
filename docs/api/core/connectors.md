# Connectors

Database connectors issue query requests to a backing data source.

A connector instance should expose a `query(query, options)` method that returns a Promise.
The _query_ argument is an object with the following properties:

- _sql_: The SQL query to evaluate.
- _type_: The query format type, either `"exec"` (no return value), `"arrow"`, or `"preagg"`. This property is required; servers reject a request without it.
- Any additional connector-specific options.

The optional _options_ argument is an object with a _signal_ property: an [`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) that aborts when the coordinator no longer needs the result, because the coordinator was [cleared](./coordinator#clear) or the query exceeded the coordinator [_timeout_](./coordinator#constructor). A connector can use the signal to stop work early. The coordinator rejects the request either way, so connectors that ignore the signal still work.

For the `"arrow"` type, a connector returns the raw Arrow IPC bytes as an `ArrowIPCBytes` value, which is an `ArrayBuffer`, a `Uint8Array`, or an array of `Uint8Array` chunks; the coordinator decodes them to an Arrow table.

A `"preagg"` request asks the connector to materialize the given SELECT query and resolves to `{ reference }`, where `reference` lists the table's name parts, outermost first (for example `["memory", "mosaic", "preagg_c92f"]` or `["analytics", "preagg_c92f"]`); servers may include additional properties. The coordinator queries `TableRefNode(reference)` and caches results by SQL text, so a connector must never return a reference to a table built from a different SELECT. `restConnector` forwards these requests to its data server. `wasmConnector` and `NodeConnector` create the table in the `mosaic` schema of the current database, and [`ClickHouseConnector`](#clickhouseconnector) creates it in a database on the server, `mosaic` by default. A persistent database keeps these tables across sessions.

Once instantiated, register a connector with the coordinator using the [`coordinator.databaseConnector()`](coordinator#databaseconnector) method.

## decodeIPC

`decodeIPC(data, options)`

Decode Arrow IPC bytes to an Arrow table. The _data_ argument is an `ArrowIPCBytes` value. The optional _options_ argument gives Arrow IPC extraction options; if unspecified, date and timestamp values are extracted as JavaScript `Date` objects. Use this to read query results directly from a connector, outside the coordinator.

## restConnector

`restConnector(options)`

Create a new HTTP rest connector to a DuckDB [data server](../duckdb/data-server) with the given _options_.

The supported options are:

- _uri_: The URI of the data server (default `"http://localhost:3000/"`).
- _headers_: Additional request headers, as a `Headers` object, a plain object, or an array of name-value pairs. Alternatively, a function that returns headers, possibly asynchronously, which is called before every request, for example to supply a refreshed access token. POST requests always send the `Content-Type: application/json` header.
- _fetch_: A [`fetch`](https://developer.mozilla.org/en-US/docs/Web/API/Window/fetch) implementation to use instead of the global `fetch`. Requests otherwise use `mode: "cors"` and `credentials: "omit"`; a custom implementation can change these, for example `(input, init) => fetch(input, { ...init, credentials: 'include' })`.
- _method_: The HTTP method for `"arrow"` queries, either `"POST"` (default) or `"GET"`. A GET request carries the query in `type` and `sql` URL parameters instead of a body, so browsers and proxies can cache the result if the data server accepts GET queries and marks its responses as cacheable. Requests that cannot be sent this way fall back to POST instead of failing: `"exec"` queries, which may change data, and queries with additional connector-specific options, which a GET request cannot carry. As with any HTTP cache, a cached result is not invalidated when the data changes, so it can be stale until it expires. A long query can exceed the URL length limit of a server or proxy, and because browsers cache CORS preflight results per URL, a cross-origin GET request with custom headers needs a preflight for every distinct query.
- _retries_: The number of times to retry an `"arrow"` query (default `0`) after a network error or an HTTP 502 or 503 response, including a connection lost while downloading the result, waiting between attempts with exponential backoff and jitter. A server may have run the query before the failure, so a retried query can run more than once: only enable retries when your `"arrow"` queries do not modify data. A `Retry-After` response header sets the minimum wait; if it asks for more than five seconds, the query fails instead. A server on a different origin must list `Retry-After` in `Access-Control-Expose-Headers` for the connector to read it. `"exec"` queries are never retried, and retries count toward the coordinator [_timeout_](./coordinator#constructor).

```js
const connector = restConnector({
  uri: 'https://example.com/mosaic/',
  headers: async () => ({ Authorization: `Bearer ${await getToken()}` })
});
```

A data server on a different origin must allow these requests in its CORS preflight response. `Access-Control-Allow-Headers: *` covers custom headers such as `X-Api-Key`, but never `Authorization`, which a server must list by name. Requests that include credentials also require the server to allow the specific origin, send `Access-Control-Allow-Credentials: true`, and list the request headers by name, including `Content-Type`, since wildcards do not apply to them; a custom _fetch_ cannot provide these.

When the coordinator aborts a request, the connector aborts its HTTP request, though the data server may still finish running the query.

Failed requests reject with a [`ConnectorError`](#connectorerror) carrying the HTTP `status`. A JSON error envelope from the server also supplies `code` and, for `table_not_found`, `reference`.

## wasmConnector

`wasmConnector(options)`

Create a new DuckDB-WASM connector with the given _options_.
This method will instantiate a new DuckDB instance in-browser using Web Assembly. If no existing DuckDB-WASM instance is provided as an option, a new instance is created lazily upon first access.

The `@duckdb/duckdb-wasm` JavaScript library is also loaded on demand, using a dynamic `import()`, only when a new instance is needed. Bundlers typically place it in a separate chunk, so single-file builds must inline dynamic imports. The DuckDB worker script and WebAssembly module are then downloaded from [jsDelivr](https://www.jsdelivr.com/). Applications with a content security policy must allow the chunk, the jsDelivr downloads, and `blob:` workers.

If the JavaScript library or worker script fails to load, the query rejects and the next query tries again. DuckDB-WASM does not report a failed WebAssembly module download, so queries remain pending in that case.

The supported options are:

- _duckdb_: An existing DuckDB-WASM instance to query. If unspecified, a new instance is created.
- _connection_: An existing connection to a DuckDB-WASM instance to use. If unspecified, a new connection is created.
- _log_: A Boolean flag (default `false`) that indicates if DuckDB-WASM logs should be written to the browser console. This option is ignored when an existing _duckdb_ instance option is provided.

## ClickHouseConnector

`new ClickHouseConnector(options)`

Create a new connector to a [ClickHouse](https://clickhouse.com/) server's [HTTP interface](https://clickhouse.com/docs/interfaces/http). Use it with the ClickHouse [code generator](../sql/code-generators): `new Coordinator(connector, { sqlCodegen: clickHouseCodeGenerator })`.

The supported options are:

- _uri_: The URI of the HTTP interface (default `"http://localhost:8123/"`).
- _database_: The database to query (default: the server's default database).
- _preaggDatabase_: The database in which to build pre-aggregated tables (default `"mosaic"`).
- _user_, _password_: Credentials, sent in the `X-ClickHouse-User` and `X-ClickHouse-Key` headers.
- _headers_: Additional request headers, or a function that returns them before each request.
- _settings_: [ClickHouse settings](https://clickhouse.com/docs/operations/settings/settings) to send with every query, such as `{ max_threads: 4 }`.
- _fetch_: A `fetch` implementation to use instead of the global `fetch`.

ClickHouse accepts one statement per HTTP request, so `exec` arrays are not supported. Queries set `output_format_arrow_compression_method=none`, which users with `readonly=1` cannot change; use `readonly=2` instead. `DateTime` columns arrive as integer seconds; use `DateTime64` for date-time values. Cross-origin requests with credentials or custom headers require configuring CORS preflight responses on the server.

For a `"preagg"` request, the connector creates a `MergeTree` table in the _preaggDatabase_ and returns `[preaggDatabase, table]`. The table name is a hash of the query and the current database, and an existing table is reused. The tables are shared between users and ignore row policies on the source tables, so grant access to the _preaggDatabase_ only to users who can read all rows. The user needs the `CREATE TABLE`, `DROP TABLE`, and `INSERT` privileges on that database, and `CREATE DATABASE` if it does not exist yet. Without them, builds fail and the coordinator uses standard queries. An `"arrow"` query that reads a pre-aggregated table that no longer exists rejects with a `table_not_found` [`ConnectorError`](#connectorerror). For a selection update, the coordinator then tries to rebuild the table.

## ConnectorError

`new ConnectorError(message, fields)`

The error `restConnector` raises when a request fails. Custom connectors raise it to report a `table_not_found` error the coordinator can recover from. The optional _fields_ object may provide `code`, `status`, `reference`, and `cause`, which are exposed as instance properties:

- _code_: The machine-readable code from the server's error response, if it sent one. The coordinator recognizes only `table_not_found`, exported as `ConnectorErrorCode.TableNotFound`, and treats every other code as a generic failure.
- _status_: The HTTP status code, for requests made over HTTP.
- _reference_: The name parts of a missing managed table, as returned by the `preagg` request that built it. Present only for `table_not_found`, where the coordinator uses it to rebuild the table.
- _cause_: The underlying error, when the failure wraps one.

The codes a server may report are `bad_request`, `unauthenticated`, `forbidden`, `table_not_found`, `unsupported_command`, `resource_exhausted`, `deadline_exceeded`, and `internal_error`. Failures the client raises itself carry a descriptive message and no code: a `preagg` response it cannot parse, a build that exceeds its timeout, or a build it declines to start because a recent failure for the same query is still cooling down.
