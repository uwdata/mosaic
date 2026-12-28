import { RestConnector } from './connectors/rest.js';
import { type Connector } from './connectors/Connector.js';
import { PreAggregator, type PreAggregateOptions } from './preagg/PreAggregator.js';
import { voidLogger } from './util/void-logger.js';
import { QueryManager, Priority } from './QueryManager.js';
import { type Selection } from './Selection.js';
import { type Cache, type Logger, type QueryType } from './types.js';
import { type MosaicClient } from './MosaicClient.js';
import { type SelectionClause } from './clause/index.js';
import { type ExtractionOptions, Table } from '@uwdata/flechette';
import { MaybeArray, type SQLCodeGenerator } from '@uwdata/mosaic-sql';
import { QueryError } from './util/query-error.js';

interface FilterGroupEntry {
  selection: Selection;
  clients: Set<MosaicClient>;
  disconnect(): void;
}

/**
 * The singleton Coordinator instance.
 */
let _instance: Coordinator;

/**
 * Set or retrieve the coordinator instance.
 * @param instance The coordinator instance to set
 * @returns The coordinator instance
 */
export function coordinator(
  instance?: Coordinator
): Coordinator {
  if (instance) {
    _instance = instance;
  } else if (_instance == null) {
    _instance = new Coordinator();
  }
  return _instance;
}

/**
 * A Mosaic Coordinator manages all database communication for clients and
 * handles selection updates. The Coordinator also performs optimizations
 * including query caching, consolidation, and pre-aggregation.
 */
export class Coordinator {
  public manager: QueryManager;
  public preaggregator: PreAggregator;
  public clients = new Set<MosaicClient>;
  public filterGroups = new Map<Selection, FilterGroupEntry>;
  protected _logger: Logger = voidLogger();
  private lastUpdate = new WeakMap<MosaicClient, Promise<unknown>>();
  private connections = new WeakMap<MosaicClient, Set<Promise<unknown>>>();
  /** How many selection updates a client may have in flight. */
  public maxPendingUpdates: number;

  /**
   * @param db Database connector. Defaults to a REST connection.
   * @param options Coordinator options.
   * @param options.logger The logger to use, defaults to `console`.
   * @param options.manager The query manager to use.
   * @param options.cache Boolean flag to enable/disable query caching, or a
   *  custom cache object.
   * @param options.ipc Arrow IPC extraction options.
   * @param options.timeout Query timeout in milliseconds, measured from when
   *  a query is sent to the connector. Disabled by default.
   * @param options.consolidate Boolean flag to enable/disable query consolidation.
   * @param options.preagg Options for the Pre-aggregator.
   * @param options.maxPendingUpdates How many selection updates a client may
   *  have in flight. Defaults to 1.
   * @param options.sqlCodegen The SQL code generator for the database of the connector.
   */
  constructor(
    db: Connector = new RestConnector(),
    options: {
      logger?: Logger | null;
      manager?: QueryManager;
      cache?: boolean | Cache;
      ipc?: ExtractionOptions;
      timeout?: number;
      consolidate?: boolean;
      preagg?: PreAggregateOptions;
      maxPendingUpdates?: number;
      sqlCodegen?: SQLCodeGenerator;
    } = {}
  ) {
    const {
      logger = console,
      manager = new QueryManager(),
      cache = true,
      ipc,
      timeout,
      consolidate = true,
      preagg = {},
      maxPendingUpdates = 1,
      sqlCodegen
    } = options;
    this.maxPendingUpdates = maxPendingUpdates;
    this.manager = manager;
    this.manager.cache(cache);
    if (ipc) this.manager.ipc(ipc);
    if (timeout !== undefined) this.manager.timeout(timeout);
    this.manager.consolidate(consolidate);
    if (sqlCodegen) this.manager.sqlCodegen(sqlCodegen);
    this.preaggregator = new PreAggregator(this, preagg);
    this.databaseConnector(db);
    this.logger(logger);
    this.clear();
  }

  /**
   * Clear the coordinator state. Pending queries are rejected, and in-flight
   * queries other than exec queries are aborted. Clearing the cache also
   * resets the pre-aggregator, forgetting any server-assigned table references.
   * @param options Options object.
   * @param options.clients If true, disconnect all clients.
   * @param options.cache If true, clear the query cache.
   */
  clear(options: { clients?: boolean; cache?: boolean } = {}) {
    const { clients = true, cache = true } = options;
    this.manager.clear();
    if (clients) {
      this.filterGroups?.forEach(group => group.disconnect());
      this.filterGroups = new Map;
      this.clients?.forEach(client => this.disconnect(client));
      this.clients = new Set;
    }
    if (cache) {
      this.manager.invalidate();
      this.preaggregator.reset();
    }
  }

  /**
   * Get or set the database connector. Replacing the connector forgets
   * tables materialized through the previous connector.
   * @param db The database connector to use.
   * @returns The current database connector.
   */
  databaseConnector(): Connector | null;
  databaseConnector(db: Connector): Connector;
  databaseConnector(db?: Connector): Connector | null {
    if (!db) return this.manager.connector();
    if (this.manager.connector() !== db) this.preaggregator.reset();
    return this.manager.connector(db);
  }

  /**
   * Get or set the logger.
   * @param logger The logger to use.
   * @returns The current logger
   */
  logger(logger?: Logger | null): Logger {
    if (arguments.length) {
      this._logger = logger || voidLogger();
      this.manager.logger(this._logger);
    }
    return this._logger!;
  }

  // -- Query Management ----

  /**
   * Cancel previously submitted query requests, rejecting them. Queries
   * that are queued or awaiting consolidation are not issued; queries
   * already sent to the database still run, but their results are dropped.
   * @param requests An array of query result objects, such as those returned by the `query` method.
   */
  cancel(requests: Promise<unknown>[]) {
    this.manager.cancel(requests);
  }

  /**
   * Issue a query for which no result (return value) is needed.
   * @param query The query or an array of queries. Each query should be either a Query builder object or a SQL string.
   * @param options An options object.
   * @param options.priority The query priority, defaults to `Priority.Normal`.
   * @returns A promise that resolves when the query completes.
   */
  exec(
    query: MaybeArray<QueryType>,
    options: { priority?: number } = {}
  ): Promise<void> {
    const { priority = Priority.Normal } = options;
    return this.manager.request({ type: 'exec', query }, priority) as Promise<void>;
  }

  /**
   * Issue a query to the backing database. The submitted query may be
   * consolidate with other queries and its results may be cached.
   * @param query The query as either a Query builder object or a SQL string.
   * @param options An options object.
   * @param options.type The query result format type.
   * @param options.cache If true, cache the query result client-side within the QueryManager.
   * @param options.consolidate If false, exempt the query from query consolidation.
   * @param options.priority The query priority, defaults to `Priority.Normal`.
   * @returns A query result promise.
   */
  query(
    query: QueryType,
    options: {
      cache?: boolean;
      consolidate?: boolean;
      priority?: number;
      [key: string]: unknown;
    } = {}
  ): Promise<Table> {
    const {
      cache = true,
      consolidate = true,
      priority = Priority.Normal,
      ...otherOptions
    } = options;
    return this.manager.request(
      { type: 'arrow', query, cache, consolidate, options: otherOptions },
      priority
    ) as Promise<Table>;
  }

  /**
   * Issue a query to prefetch data for later use. The query result is cached
   * for efficient future access.
   * @param query The query as either a Query builder object or a SQL string.
   * @param options An options object.
   * @param options.type The query result format type.
   * @returns A query result promise.
   */
  prefetch(
    query: QueryType,
    options: { [key: string]: unknown } = {}
  ): Promise<Table> {
    return this.query(query, { ...options, cache: true, priority: Priority.Low });
  }

  // -- Client Management ----

  /**
   * Update client data by submitting the given query and returning the
   * data (or error) to the client. A client receives results in the order
   * its queries were issued, independent of other clients. If the client
   * disconnects first, its query is canceled and nothing is delivered, even
   * if the client reconnects.
   * @param client A Mosaic client.
   * @param query The data query.
   * @param priority The query priority.
   * @returns A Promise that resolves upon completion of the update.
   */
  updateClient(
    client: MosaicClient,
    query: QueryType,
    priority: number = Priority.Normal
  ): Promise<unknown> {
    client.queryPending();
    nextTicket(client);
    const prior = this.lastUpdate.get(client);
    const connection = this.connections.get(client);
    const current = () => this.connections.get(client) === connection;
    const request = this.query(query, { priority });
    connection?.add(request);
    // Ordering waits on the prior delivery, not on the prior update: a plot
    // mark's update resolves only once the plot renders, and the plot will not
    // render while that same mark has a later query pending.
    let updated: unknown;
    const delivery = request
      .finally(() => connection?.delete(request))
      .then(
        async data => {
          await prior;
          if (!current()) return;
          updated = client.queryResult(data).update();
        },
        async err => {
          await prior;
          if (!current()) return;
          let sql = query;
          try {
            sql = this.manager.sql(query);
          } catch {
            // the dialect can not express the query, so no SQL was sent
          }
          const e = new QueryError(err, sql);
          this._logger?.error(e);
          client.queryError(e);
          return e;
        }
      )
      .catch(err => this._logger?.error(err));
    const update = delivery
      .then(e => e ?? updated)
      .catch(err => this._logger?.error(err));
    this.lastUpdate.set(client, delivery);
    return client._pending = update;
  }

  /**
   * Issue a query request for a client. If the query is null or undefined,
   * the client is simply updated. Otherwise `updateClient` is called. As a
   * side effect, this method clears the client's pre-aggregation entry.
   * @param client The client to update.
   * @param query The query to issue.
   */
  requestQuery(client: MosaicClient, query?: QueryType | null): Promise<unknown> {
    this.preaggregator.entries.delete(client);
    return query
      ? this.updateClient(client, query)
      : Promise.resolve(client.update());
  }

  /**
   * Connect a client to the coordinator.
   * Throws an error if the client is already connected.
   * @param client The Mosaic client to connect.
   */
  connect(client: MosaicClient): void {
    const { clients } = this;

    if (clients?.has(client)) {
      throw new Error('Client already connected.');
    }

    // add client to client set
    clients?.add(client);
    this.connections.set(client, new Set);

    // register coordinator on client instance
    client.coordinator = this;

    // initialize client lifecycle
    client.initialize();

    // connect filter selection
    connectSelection(this, client.filterBy!, client);
  }

  /**
   * Disconnect a client from the coordinator.
   * This method has no effect if the client is already disconnected.
   * @param client The Mosaic client to disconnect.
   */
  disconnect(client: MosaicClient): void {
    const { clients, filterGroups } = this;
    if (!clients?.has(client)) return;
    clients.delete(client);
    const requests = this.connections.get(client)!;
    this.connections.delete(client);
    this.manager.cancel([...requests]);
    this.preaggregator.entries.delete(client);
    client.coordinator = null;

    const group = filterGroups?.get(client.filterBy!);
    if (group) {
      group.clients.delete(client);
    }
  }
}

/**
 * Connect a selection-client pair to the coordinator to process updates.
 * @param mc The Mosaic coordinator.
 * @param selection A selection.
 * @param client A Mosaic client that is filtered by the given selection.
 */
function connectSelection(
  mc: Coordinator,
  selection: Selection,
  client: MosaicClient
): void {
  if (!selection) return;
  let entry = mc.filterGroups?.get(selection);
  if (!entry) {
    const activate = (clause: SelectionClause) => activateSelection(mc, selection, clause);
    const value = () => updateSelection(mc, selection);

    // @ts-expect-error todo: update selection dispatch types
    selection.addEventListener('activate', activate);
    selection.addEventListener('value', value);

    entry = {
      selection,
      clients: new Set,
      disconnect() {
        // @ts-expect-error todo: update selection dispatch types
        selection.removeEventListener('activate', activate);
        selection.removeEventListener('value', value);
      }
    };
    mc.filterGroups?.set(selection, entry);
  }
  entry.clients.add(client);
}

/**
 * Activate a selection, providing a clause indicative of potential
 * next updates. Activation provides a preview of likely next events,
 * enabling potential precomputation to optimize updates.
 * @param mc The Mosaic coordinator.
 * @param selection A selection.
 * @param clause A selection clause for the activation.
 */
function activateSelection(
  mc: Coordinator,
  selection: Selection,
  clause: SelectionClause
): void {
  const { preaggregator, filterGroups } = mc;
  const { clients } = filterGroups.get(selection)!;
  for (const client of clients) {
    if (client.enabled) {
      preaggregator.request(client, selection, clause);
    }
  }
}

const selectionUpdates = new WeakMap<MosaicClient, { inflight: number; dirty: boolean }>();
const updateTickets = new WeakMap<MosaicClient, number>();

function nextTicket(client: MosaicClient): number {
  const ticket = (updateTickets.get(client) ?? 0) + 1;
  updateTickets.set(client, ticket);
  return ticket;
}

/**
 * Process an updated selection value by updating each associated client.
 * @param mc The Mosaic coordinator.
 * @param selection A selection.
 */
function updateSelection(mc: Coordinator, selection: Selection): void {
  const { clients } = mc.filterGroups!.get(selection)!;
  for (const client of clients) {
    requestSelectionUpdate(mc, selection, client);
  }
}

/**
 * Update a client for the current value of a selection, keeping at most
 * `maxPendingUpdates` updates in flight. At the limit the request is
 * deferred, and only the newest selection value is queried once a slot
 * frees up. A deferred update is not skipped for a cross-filter
 * source, as the value it missed came from another source.
 * @param mc The Mosaic coordinator.
 * @param selection A selection.
 * @param client A client filtered by the selection.
 * @param deferred Whether this update was deferred by the limit.
 */
function requestSelectionUpdate(mc: Coordinator, selection: Selection, client: MosaicClient, deferred = false): void {
  let state = selectionUpdates.get(client);
  if (!state) {
    state = { inflight: 0, dirty: false };
    selectionUpdates.set(client, state);
  }
  if (state.inflight >= mc.maxPendingUpdates) {
    const { active } = selection;
    if (!active || !selection.skip(client, active)) state.dirty = true;
    return;
  }
  state.inflight += 1;
  const update = updateClientSelection(mc, selection, client, deferred)
    .catch(err => mc.logger().error(err))
    .finally(() => {
      state.inflight -= 1;
      if (state.dirty) {
        state.dirty = false;
        if (mc.filterGroups.get(selection)?.clients.has(client)) {
          requestSelectionUpdate(mc, selection, client, true);
        }
      }
    });
  if (client.initialized) client._pending = update;
}

/**
 * Query filtered data for a client, using pre-aggregation when possible.
 * @param mc The Mosaic coordinator.
 * @param selection A selection.
 * @param client A client filtered by the selection.
 */
async function updateClientSelection(mc: Coordinator, selection: Selection, client: MosaicClient, deferred = false): Promise<void> {
  if (!client.enabled) {
    await client.requestQuery();
    return;
  }

  if (!client.initialized) await client.pending;
  if (!mc.clients.has(client)) return;

  const { preaggregator } = mc;
  const { active } = selection;
  const info = preaggregator.request(client, selection, active);
  const resetGeneration = preaggregator.resetGeneration;
  let waited = false;

  if (info?.skip) {
    if (!deferred) return;
  } else if (info?.result) {
    // after each await below, a newer update for this client or its
    // disconnection makes this one moot
    let ticket = nextTicket(client);
    const superseded = () => updateTickets.get(client) !== ticket || !mc.clients.has(client);
    const update = (query: QueryType) => {
      const pending = mc.updateClient(client, query);
      ticket = updateTickets.get(client)!;
      return pending;
    };

    // synchronized clients (plot marks) must hold their render for the build
    client.queryPending();
    const built = await info.result.then(() => true, () => false);
    waited = true;
    if (superseded()) return;

    // a reset() during the wait bumps the generation and invalidates info
    if (built && preaggregator.resetGeneration === resetGeneration) {
      const table = info.table;
      const result = await update(info.query(active));
      if (!(result instanceof QueryError)) return;
      if (superseded()) return;
      // the server may have dropped the table; recover() rebuilds it
      // when the error names that table, then we retry once
      const recovered = await preaggregator.recover(client, info, table, result.cause);
      if (superseded()) return;
      if (recovered && preaggregator.entries.get(client) === info) {
        const retried = await update(info.query(active));
        if (!(retried instanceof QueryError)) return;
        if (superseded()) return;
      }
    }
    // a failed build or select degrades to the standard query rather than an error
  }

  // a client that became the active source while it waited still owes a
  // result for the update it waited on, so it must not skip itself
  const filter = selection.predicate(client, deferred || waited);
  if (!filter) return;
  await mc.updateClient(client, client.query(filter)!);
}
