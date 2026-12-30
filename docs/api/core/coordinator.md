# Coordinator

The Mosaic coordinator manages queries for Mosaic clients.
Internally, the coordinator includes a query manager that maintains a queue of query requests that are issued through a database [connector](./connectors).
The coordinator also manages _filter groups_: collections of clients that share the same [`filterBy`](./client#filterby) selection. The coordinator responds to selection changes and provides coordinated updates to all linked clients.
Where possible, the coordinator also applies optimizations, such as caching and building optimized indices for filter groups involving supported aggregation queries.

## coordinator {#coordinator-global}

`coordinator()`

Get the default global coordinator instance.

## constructor

`new Coordinator(connector, options)`

Create a new Mosaic Coordinator to manage all database communication for clients and handle selection updates. Accepts a database _connector_ and an _options_ object:

* _logger_: The logger to use, defaults to `console`.
* _cache_: Boolean flag to enable/disable query caching (default `true`), or a cache object such as `lruCache({ maxBytes })` to use a custom budget. See [Query cache](#query-cache).
* _ipc_: Arrow IPC extraction options used when decoding `"arrow"` query results. If unspecified, date and timestamp values are extracted as JavaScript `Date` objects. Setting new options on the query manager clears the query cache.
* _timeout_: The query timeout in milliseconds (default none). A query that does not complete in time is rejected with a `TimeoutError`, and its connector request is aborted. The clock starts when the query is sent to the connector, not while it waits in the queue. The timeout applies to every query, including `exec` queries that load data and requests that build pre-aggregated tables, so choose a value above the slowest of these. A timed-out `exec` query can still take effect in the database, and later queries wait until the connector stops or completes it.
* _consolidate_: Boolean flag to enable/disable query consolidation (default `true`). Consolidation merges queries into a single query when they are issued in the same animation frame and differ only in their selected columns. Queries with `WHERE`, `HAVING`, `QUALIFY`, `ORDER BY`, or `DISTINCT` clauses, queries that `GROUP BY` a name that is also a select alias for a different non-aggregate expression, and queries whose results are already cached, are not consolidated.
* _maxPendingUpdates_: How many selection updates a client may have in flight (default `1`). Raise it when the server is idle while a result travels back, either because it runs queries concurrently or because the round trip is long compared to a query. Keep it at 1 when queries take longer than the round trip, since a queued update then only delays the newest one.
* _sqlCodegen_: The SQL [code generator](../sql/code-generators) used to turn queries into SQL (default DuckDB). Set it to match the database of the _connector_, for example `clickHouseCodeGenerator` for a [ClickHouse connector](./connectors#clickhouseconnector).
* _preagg_: Pre-aggregation options object. The _enabled_ flag (default `true`) determines if pre-aggregation optimizations should be used when possible. The _useSketches_ option (default `false`) enables pre-aggregation of distinct count and quantile aggregates by approximating them with mergeable sketches, as described below. Set it to `true` to approximate both, or to an object such as `{ quantile: true }` to choose with _distinct_ and _quantile_ flags (unspecified flags default to `false`). The _enabled_ and _useSketches_ settings can also be changed later via properties of `coordinator.preaggregator`.

  To build a pre-aggregated table, the coordinator sends a `preagg` request, and the [connector](./connectors) or its server creates and names the table. If a build fails, selection updates use standard queries, and the same query is not rebuilt for 60 seconds. If the server later reports the materialized table as missing, the coordinator rebuilds it and retries once before it falls back to the base query. While a build exceeds the coordinator _timeout_, selection updates use a standard query; the client does not cancel the build and uses the table once it finishes.

  Pre-aggregation applies only to clients that use the provided filter as a `WHERE` condition, on its own or combined with other conditions by `AND`. If a client query places the filter elsewhere, such as in a `HAVING`, `QUALIFY`, or aggregate `FILTER` clause, applies it to only some reads of a table, or uses a subquery that reads from a filtered common table expression (such as to compute a percent of total), selection updates use standard queries. Updates to a `union` selection also use standard queries while clauses from other sources apply to the client.

  A table is named by a hash of its query and reused while it exists, so it is not refreshed when the underlying base tables change. To rebuild after a data update, drop the tables (for example `DROP SCHEMA mosaic CASCADE` with the built-in DuckDB connectors and servers, or `DROP DATABASE mosaic` on ClickHouse) and call `coordinator.clear({ clients: false })`. The data servers, the Jupyter widget, and `ClickHouseConnector` each have a setting for where they build these tables.

### Sketch aggregates

Exact distinct counts and quantiles can not be computed by merging partial results, so by default queries containing `count(DISTINCT ...)`, `median`, or `quantile` aggregates are not pre-aggregated. When enabled via _useSketches_, Mosaic instead approximates these aggregates using mergeable sketches from the DuckDB [`datasketches` extension](https://query.farm/products/extensions/datasketches/). Pre-aggregated tables store one sketch per bin, and selection updates merge the sketches of the selected bins.

* Distinct counts (the _distinct_ flag): `count(DISTINCT x)` and `approx_count_distinct(x)` use a [Compressed Probabilistic Counting (CPC) sketch](https://datasketches.apache.org/docs/CPC/CpcSketches.html) (`lg_k = 11`, about 1.5% relative standard error), rounded to the nearest integer. Input values are hashed, so any column type is supported. CPC sketches have similar accuracy to HyperLogLog (HLL) sketches with `lg_k = 12`, but in benchmarks they were 2.5–20× smaller and merged 5–10× faster.
* Quantiles (the _quantile_ flag): `median(x)`, `quantile(x, p)`, `quantile_cont(x, p)`, `quantile_disc(x, p)` and `approx_quantile(x, p)` use a [KLL sketch](https://datasketches.apache.org/docs/KLL/KLLSketch.html) (`k = 200`, about 1.65% normalized rank error). The quantile probability _p_ must be a single number literal. Results are values from the input data (no interpolation), so for example the median of `[3, 4]` is `3` rather than `3.5`. Sketches ignore `NaN` values, so a group with only `NaN` values gives `NULL` rather than `NaN`. KLL sketches support numeric inputs only; for other types (such as dates) the pre-aggregated table can not be created, so Mosaic logs a warning and falls back to standard queries.

Mosaic does not install or load the extension. Before you enable _useSketches_, load the extension yourself, for example via `coordinator.exec()` or in your database setup. If the extension is not loaded, the pre-aggregated table can not be created, so Mosaic logs a warning and falls back to standard queries.

The extension is available from the Query.Farm repository. Adding a repository requires the [`allow_extension_repositories`](https://duckdb.org/docs/2.0/extensions/extension_repositories#enabling-custom-repositories) setting. With DuckDB-WASM, load the extension directly from the repository in each session:

```sql
SET allow_extension_repositories = 'allowed';
CREATE EXTENSION REPOSITORY IF NOT EXISTS query_farm WITH PREFIX 'https://duckdb-extensions.query.farm';
LOAD datasketches FROM query_farm;
```

With native DuckDB (including the Mosaic DuckDB servers), `LOAD` does not install the extension, so first install it with the same `SET` and `CREATE EXTENSION REPOSITORY` statements followed by `INSTALL datasketches FROM query_farm`. You only need to install the extension once per machine. Later sessions only need to run `LOAD datasketches`.

Sketches trade exactness for faster selection updates, which pays off only for larger data. Selection update cost for sketches grows with the number of sketches merged (selected bins × groups), whereas exact queries grow with the number of filtered rows. In our benchmarks, DuckDB's exact `count(DISTINCT)` stayed under 100 ms up to 50 million rows, so distinct count sketches help mainly beyond roughly 10 million rows (fewer with single-threaded DuckDB-WASM) and when a selection merges fewer than a few thousand sketches. Exact quantiles are much more expensive (around 100 ms per median at 10 million rows), so quantile sketches pay off from roughly 1 million rows. Use `{ quantile: true }` to enable only quantile sketches when exact distinct counts are fast enough. Building quantile sketches for many bins × groups can use a lot of memory (several GB for 20,000 groups on a 14-thread machine); increase the interactor _pixelSize_ to reduce the number of bins.

Queries that use sketch aggregates directly, such as [`cpcSketch`](../sql/aggregate-functions#cpcsketch), [`hllSketch`](../sql/aggregate-functions#hllsketch), or [`kllSketch`](../sql/aggregate-functions#kllsketch), are pre-aggregated regardless of the _useSketches_ setting.

## Query cache

`lruCache(options)`

Create the least-recently-used query cache the coordinator uses by default. The budget counts the Arrow IPC bytes returned by the connector, and a result larger than the budget is not cached. Supports the following _options_:

- _maxBytes_: The maximum number of bytes to retain (default 256 MiB).

A custom cache object must implement `get(key)`, `set(key, value, bytes)`, `clear()`, and `bytes()`, where `bytes()` returns the total bytes currently charged to the cache.

## databaseConnector

`coordinator.databaseConnector(connector)`

Get or set the [_connector_](./connectors) used by the coordinator to issue queries to a backing data source. Replacing the connector resets pre-aggregation state, since materialized tables belong to the previous data source.

## connect

`coordinator.connect(client)`

Connect a [_client_](./client) to this coordinator.
Upon connection, the [client lifecycle](/core/) will initiate.
If the client exposes a `filterBy` selection, the coordinator will handle updates to the client when the selection updates.

## disconnect

`coordinator.disconnect(client)`

Disconnect the [_client_](./client) from the coordinator and remove all update handling.
The client's pending queries are canceled: the client receives no [`queryResult`](./client#queryresult) or [`queryError`](./client#queryerror) call for a query it was told is [pending](./client#querypending).
If the client is later connected again, it is re-initialized: its `prepare` method is called again, followed by a new query request.

## logger

`coordinator.logger(logger)`

Get or set the coordinator's logger.
The logger defaults to the standard JavaScript `console`.
A logger instance must support `log`, `info`, `warn`, and `error` methods.
If set to `null`, logging will be suppressed.

## clear

`coordinator.clear(options)`

Resets the state of the coordinator. Pending queries are rejected, and in-flight queries other than `exec` queries are aborted. Supports the following _options_:

- _clients_: A Boolean flag (default `true`) indicating if all current clients should be disconnected.
- _cache_: A Boolean flag (default `true`) indicating if the query cache should be cleared. This also resets the pre-aggregator, forgetting any `preagg` table references.

## exec

`coordinator.exec(query, options)`

Request a _query_ and return a request Promise that resolves when the query is complete.
No query result will be returned.
The input _query_ should produce a SQL query upon string coercion.

The supported _options_ are:

- _priority_: A value indicating the query priority, one of: `Priority.High`, `Priority.Normal` (the default), or `Priority.Low`.

## query

`coordinator.query(query, options)`

Request a _query_ and return a request Promise that resolves when the query is complete.
An Arrow table will be returned.
The input _query_ should produce a SQL query upon string coercion.

The supported _options_ are:

- _cache_: A Boolean flag (default `true`) indicating if the query result should be cached.
- _consolidate_: A Boolean flag (default `true`) indicating if the query may be consolidated with other queries. If `false`, the query is exempt from query consolidation.
- _priority_: A value indicating the query priority, one of: `Priority.High`, `Priority.Normal` (the default), or `Priority.Low`.

Any additional options will be passed through to the backing database.

## prefetch

`coordinator.prefetch(query, options)`

Request a _query_ to prefetch the results for later use, and return a request Promise that resolves when the query is complete. This method accepts the same _options_ as [`query()`](#query), except that the _cache_ flag will always be true and the _priority_ flag will always be `Priority.Low`.

If prefetch requests are no longer needed, the [`cancel`](#cancel) method can be used to drop any queued but not yet issued queries.

## cancel

`coordinator.cancel(requests)`

Cancel the provided query _requests_, a list of one or more request Promise instances returned by earlier `exec`, `query`, or `prefetch` calls.
Canceled requests are rejected with `'Canceled'`. Requests that are queued or awaiting [consolidation](#constructor) are not issued; a request already sent to the database still runs, but its result is discarded.

## updateClient

`coordinator.updateClient(client, query, priority)`

Initiate a _client_ update for a given _query_ and _priority_ (default `Priority.Normal`), and return a Promise that resolves when the query is complete.
The [`client.queryPending()`](./client#querypending) method will be invoked, followed by [`client.queryResult()`](./client#queryresult) or [`client.queryError()`](./client#queryerror) upon completion.
If the client disconnects before the query completes, the query is canceled and no result or error is delivered, even if the client later reconnects.

::: warning
This method is used internally, application code should _not_ call this method directly.
:::

## requestQuery

`coordinator.requestQuery(client, query)`

Request a query update for the provided _client_.
If the _query_ argument is provided, [`updateClient()`](#updateclient) is invoked.
Otherwise, the client [`update()`](./client#update) method is called immediately.

::: warning
This method is used internally, application code should _not_ call this method directly.
:::
