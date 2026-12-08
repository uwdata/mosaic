import { ExprNode, ScaleOptions, SelectQuery, Query, ExprValue, MaybeArray, FunctionNode, TableRefNode, createSchema, SelectClauseNode, OrderByNode, and, asNode, ceil, collectColumns, createTable, float64, floor, isBetween, isInDistinct, int32, literal, mul, round, scaleTransform, sub, rewrite, deepClone } from '@uwdata/mosaic-sql';
import type { BinMethod, ClauseDimension, ClauseSource, CompositeMetadata, IntervalDimension, IntervalMetadata, SelectionClause } from '../clause/index.js';
import type { Coordinator } from '../Coordinator.js';
import type { Connector } from '../connectors/Connector.js';
import type { MosaicClient } from '../MosaicClient.js';
import type { Selection } from '../Selection.js';
import { ConnectorError, ConnectorErrorCode, PreAggregateModeError } from '../connectors/errors.js';
import { fnv_hash } from '../util/hash.js';
import { resolvePositional } from '../util/positional.js';
import { QueryError } from '../util/query-error.js';
import { preaggColumns, PreAggColumnsResult } from './preagg-columns.js';
import { PreAggregateRegistry } from './PreAggregateRegistry.js';
import { subqueryPushdown } from './subquery-pushdown.js';
import type { SketchOptions } from './sufficient-statistics.js';

/**
 * Dummy preaggregate info object that indicates a view should be skipped
 * (not filtered) as it is a source of a cross-filtering operation.
 */
const Skip = Object.freeze({ skip: true });

export type PreAggregateMode = 'exec' | 'preagg';

export interface PreAggregateOptions {
  /** Database schema (namespace) in which to write pre-aggregated materialized views (default 'mosaic'). Ignored in 'preagg' mode. */
  schema?: string;
  /** Flag to enable or disable the pre-aggregation. This flag can be updated later via the `enabled` property. */
  enabled?: boolean;
  /**
   * Approximate distinct count and quantile aggregates using mergeable
   * sketches from the DuckDB `datasketches` extension (default false). The
   * extension must be installed; this manager only loads it. Use
   * `true` to enable both, or an object with `distinct` and `quantile` flags
   * to enable them individually (unspecified flags default to false). This
   * setting can be updated later via the `useSketches` property.
   */
  useSketches?: boolean | SketchOptions;
  /**
   * 'exec' (default) issues CREATE statements; 'preagg' sends preagg commands and the connector or its server assigns the table.
   * @deprecated 'exec' mode will be removed once 'preagg' becomes the default; new code should set 'preagg'.
   */
  mode?: PreAggregateMode;
}

type ActivePredicate = (clause?: SelectionClause) => MaybeArray<ExprNode>;

interface ActiveColumnsResult {
  source: ClauseSource;
  key: string;
  columns?: Record<string, ExprNode>;
  predicate?: ActivePredicate;
}

interface PreAggregateInfoOptions {
  table: TableRefNode | null;
  create: SelectQuery;
  active: ActiveColumnsResult;
  select: SelectQuery;
}

/**
 * Build and query optimized pre-aggregated materaialized views, for fast
 * computation of groupby aggregate queries over compatible client queries
 * and selections. The materialized views contains pre-aggregated data for a
 * Mosaic client, subdivided by possible query values from an active selection
 * clause. These materialized views are database tables that can be queried
 * for rapid updates.
 *
 * Compatible client queries must consist of only groupby dimensions and
 * supported aggregate functions. Compatible selections must contain an active
 * clause that exposes metadata for an interval, point, or composite
 * value predicate.
 *
 * Materialized views are written to a dedicated schema (namespace) that
 * can be set using the *schema* constructor option. This schema acts as a
 * persistent cache, and materialized view tables may be used across sessions.
 * The `dropSchema` method issues a query to remove *all* tables within this
 * schema. This may be needed if the original tables have updated data, but
 * should be used with care.
 */
export class PreAggregator {
  public entries: Map<MosaicClient, PreAggregateInfo | typeof Skip | null>;
  public readonly mode: PreAggregateMode;
  /** Server-managed materializations; null in exec mode. */
  public readonly registry: PreAggregateRegistry | null;
  public resetGeneration = 0;
  private active: ActiveColumnsResult | null;
  private mc: Coordinator;
  private _schema: string;
  private _enabled: boolean;
  private schemaReady: { db: Connector | null; done: Promise<unknown> } | null;
  private _useSketches: Required<SketchOptions>;

  /**
   * Create a new manager of materialized views of pre-aggregated data.
   * @param coordinator A Mosaic coordinator.
   * @param options Pre-aggregation options.
   */
  constructor(coordinator: Coordinator, {
    schema = 'mosaic',
    enabled = true,
    useSketches = false,
    mode = 'exec'
  }: PreAggregateOptions = {}) {
    this.entries = new Map();
    this.active = null;
    this.mc = coordinator;
    this._schema = schema;
    this._enabled = enabled;
    this.schemaReady = null;
    this._useSketches = sketchOptions(useSketches);
    this.mode = mode;
    this.registry = mode === 'preagg' ? new PreAggregateRegistry(coordinator.manager) : null;
  }

  /**
   * Set the enabled state of this manager. If false, any local state is
   * cleared and subsequent request calls will return null until re-enabled.
   * This method has no effect on any pre-aggregated tables already in the
   * database.
   * @param state The enabled state to set.
   */
  set enabled(state: boolean) {
    if (this._enabled !== state) {
      if (!state) this.clear();
      this._enabled = state;
    }
  }

  /**
   * Get the enabled state of this manager.
   * @returns The current enabled state.
   */
  get enabled(): boolean {
    return this._enabled;
  }

  /**
   * Set the sketch approximation state of this manager. Selected distinct
   * count and quantile aggregates are approximated using mergeable sketches
   * from the DuckDB `datasketches` extension, enabling pre-aggregation for
   * these otherwise unsupported aggregates. The extension must be installed;
   * this manager only loads it. Use `true`
   * or `false` to enable or disable both, or an object with `distinct` and
   * `quantile` flags (unspecified flags default to false). Upon changes, any
   * local state is cleared.
   * @param state The sketch approximation state to set.
   */
  set useSketches(state: boolean | SketchOptions) {
    const next = sketchOptions(state);
    const prev = this._useSketches;
    if (prev.distinct !== next.distinct || prev.quantile !== next.quantile) {
      this.clear();
      this._useSketches = next;
    }
  }

  /**
   * Get the sketch approximation state of this manager.
   * @returns The current sketch approximation state, with a flag for
   *  each sketchable aggregate type.
   */
  get useSketches(): Readonly<Required<SketchOptions>> {
    return this._useSketches;
  }

  /**
   * Set the database schema used for pre-aggregated materialized view tables.
   * Upon changes, any local state is cleared. This method does _not_ drop any
   * existing materialized views, use `dropSchema` before changing the schema
   * to also remove existing materalized views in the database.
   * @param schema The schema name to set.
   */
  set schema(schema: string) {
    if (this.mode === 'preagg') {
      this.mc.logger().warn('preagg.schema is ignored in preagg mode; the connector or its server assigns the schema.');
      return;
    }
    if (this._schema !== schema) {
      this.clear();
      this._schema = schema;
      this.schemaReady = null;
    }
  }

  /**
   * Get the database schema used for pre-aggregated materialized view tables.
   * @returns The current schema name.
   */
  get schema(): string {
    return this._schema;
  }

  /**
   * Issues a query through the coordinator to drop the current schema for
   * pre-aggregated materialized views. *All* materialized view tables in the
   * schema will be removed and local state is cleared. Call this method if
   * the underlying base tables have been updated, causing materialized view
   * to become stale and inaccurate. Use this method with care! Once dropped,
   * the schema will be repopulated by future pre-aggregation requests.
   * @returns A query result promise.
   */
  dropSchema(): Promise<unknown> {
    if (this.mode === 'preagg') {
      return Promise.reject(new PreAggregateModeError(
        'dropSchema() is unavailable in preagg mode; the connector or its server owns materialized tables.'
      ));
    }
    this.clear();
    this.schemaReady = null;
    return this.mc.exec(`DROP SCHEMA IF EXISTS "${this.schema}" CASCADE`);
  }

  /**
   * Clear the cache of pre-aggregation entries for the current active
   * selection clause. This method does _not_ drop any existing materialized
   * views or cancel in-progress builds. `dropSchema` (exec mode) drops the
   * tables; `reset` (preagg mode) only forgets their references.
   */
  clear(): void {
    this.entries.clear();
    this.active = null;
  }

  /**
   * Calls `clear()` and additionally, in preagg mode, abandons in-progress
   * builds, forgets all server-assigned table references, and clears the
   * query cache. Call before changing credentials or authorization scope
   * on the connector.
   */
  reset(): void {
    this.resetGeneration += 1;
    this.clear();
    this.registry?.reset();
  }

  /**
   * Return pre-aggregation information for the active state of a
   * client-selection pair, or null if the client has unstable filters.
   * This method has multiple possible side effects, including materialized
   * view creation and updating internal caches.
   * @param client A Mosaic client.
   * @param selection A Mosaic selection to filter the client by.
   * @param activeClause A representative active selection
   *  clause for which to generate materialized views of pre-aggregates.
   * @returns Information and query generator
   * for pre-aggregated tables, or null if the client has unstable filters.
   */
  request(client: MosaicClient, selection: Selection, activeClause: SelectionClause | null): PreAggregateInfo | typeof Skip | null {
    // if not enabled, do nothing
    if (!this.enabled || activeClause == null) return null;

    const { entries, mc, schema } = this;
    const { source } = activeClause;

    // if there is no clause source to track, do nothing
    if (!source) return null;

    const key = activeClause.predicate == null ? null : activeColumnsKey(activeClause);

    // if we have cached active columns, check for updates or exit
    if (this.active) {
      // if the active clause source or its active columns changed, clear the state
      // this cancels outstanding requests and clears the local cache
      // a clear also sets this.active to null
      if (
        this.active.source !== source ||
        (key != null && this.active.key !== key)
      ) this.clear();
      // if we've seen this source and it has unstable filters, do nothing
      if (this.active && !this.active.predicate) return null;
    }

    // the current active columns cache value
    let { active } = this;

    // if cached active columns are unset, analyze the active clause
    if (!active) {
      // if active clause predicate is null, we can't analyze it
      // return null to backoff to standard client query
      // non-null clauses may come later, so don't set active state
      if (key == null) return null;
      // generate active dimension columns to select over
      // will return an object without a predicate if it has unstable filters
      this.active = active = activeColumns(activeClause, key);
      // if the active clause has unstable filters, exit now
      if (!active.predicate) return null;
    }

    // if we have cached pre-aggregate info, return that
    if (entries.has(client)) {
      const cached = entries.get(client)!;
      if (cached instanceof PreAggregateInfo && this.registry && !this.isCurrent(cached)) {
        this.materialize(cached);
      }
      return cached;
    }

    // get non-active materialized view columns
    const preaggCols = preaggColumns(client, this.useSketches);

    let info: PreAggregateInfo | typeof Skip | null;
    if (!preaggCols) {
      // if client is not indexable, record null info
      info = null;
    } else if (selection.skip(client, activeClause)) {
      // skip client if untouched by cross-filtering
      info = Skip;
    } else {
      // generate materialized view table
      const filter = selection.remove(source).predicate(client);
      const _info = preaggregateInfo(
        client.query(filter) as SelectQuery,
        active, preaggCols, this.mode === 'exec' ? schema : null
      );
      if (!_info) {
        entries.set(client, null);
        return null;
      }
      if (this.mode === 'exec') {
        const schemaQuery = createSchema(schema);
        const tableQuery = createTable(_info.table!, _info.create, { temp: false });
        const createQuery = [schemaQuery, tableQuery];
        const db = mc.databaseConnector();
        if (this.schemaReady?.db !== db) {
          const done = mc.exec(schemaQuery).catch((e: Error) => {
            this.schemaReady = null;
            throw e;
          });
          this.schemaReady = { db, done };
        }
        _info.result = this.schemaReady.done.then(() => mc.exec(tableQuery));
        // if create query fails, log and mark as failed
        _info.result.catch((e: Error) => {
          mc.logger().error(new QueryError(e, createQuery.join(';\n')));
          _info.result = null; // indicate lack of preagg view
        });
      } else {
        this.materialize(_info);
      }
      info = _info;
    }

    entries.set(client, info);
    return info;
  }

  /**
   * Rebuild a server-managed table that a read reported missing. Resolves
   * true once the rebuild succeeds, false when the error is anything else,
   * the client's entry has since been replaced, or the rebuild fails.
   */
  async recover(client: MosaicClient, info: PreAggregateInfo, table: TableRefNode | null, error: unknown): Promise<boolean> {
    if (!this.registry || !table) return false;
    if (this.entries.get(client) !== info) return false;
    if (!isMissingTableError(error, table)) return false;

    this.registry.invalidate(info.create.toString(), table);
    return this.materialize(info).then(() => true, () => false);
  }

  private isCurrent(info: PreAggregateInfo): boolean {
    return info.result !== null
      && (info.table === null || this.registry!.lookup(info.create.toString()) === info.table);
  }

  private materialize(info: PreAggregateInfo): Promise<void> {
    const result = this.registry!.request(info.create.toString()).then(table => info.bind(table));
    result.catch(() => {
      if (info.result === result) info.result = null;
    });
    info.result = result;
    return result;
  }
}

function isMissingTableError(error: unknown, table: TableRefNode): boolean {
  if (!(error instanceof ConnectorError)) return false;
  const missing = error.code === ConnectorErrorCode.TableNotFound ? error.reference : undefined;
  return !!missing && missing.length === table.table.length
    && missing.every((part, i) => part === table.table[i]);
}

/**
 * Normalize a sketch approximation setting to per-aggregate flags.
 * @param state A boolean flag for all aggregates, or per-aggregate flags.
 */
function sketchOptions(state: boolean | SketchOptions): Required<SketchOptions> {
  return Object.freeze(typeof state === 'boolean'
    ? { distinct: state, quantile: state }
    : { distinct: !!state?.distinct, quantile: !!state?.quantile });
}

/**
 * Determines the active dimension columns to select over. Returns an object
 * with the clause source, column definitions, and a predicate generator
 * function for the active dimensions of a pre-aggregated materialized view.
 * If the active clause is not indexable or is missing metadata, this method
 * returns an object without columns or a predicate.
 * @param clause The active selection clause to analyze.
 * @param key The active columns key for the clause.
 */
function activeColumns(clause: SelectionClause, key: string): ActiveColumnsResult {
  const { fields, meta } = clause;
  const source = clause.source!;
  if (!meta || !fields?.length) {
    // bail if no metadata or fields to work with
    return { source, key };
  }

  const columns: Record<string, ExprNode> = {};
  let predicate: ActivePredicate | undefined;

  if (meta.type === 'point') {
    fields.forEach((f, i) => { columns[`active${i}`] = f; });
    predicate = (clause?: SelectionClause) => {
      if (!clause?.predicate) return [];
      const map = new Map<ExprNode, ExprNode>(
        clause.fields.map((f, i) => [f, asNode(`active${i}`)])
      );
      return rewrite(clause.predicate, map)!;
    };
  } else if (meta.type === 'interval' || meta.type === 'composite') {
    const dims = meta.type === 'interval'
      ? intervalDimensions(meta as IntervalMetadata)
      : (meta as CompositeMetadata).dims;
    const bindings = dims?.length === fields.length
      ? dims.map((d, i) => bindDimension(d, `active${i}`))
      : undefined;
    if (bindings?.every(b => b != null)) {
      fields.forEach((f, i) => { columns[`active${i}`] = bindings[i].column(f); });
      predicate = (clause?: SelectionClause) => {
        if (!clause?.predicate) return [];
        // clauseInterval values are a single [lo, hi] extent, not a list
        const v = clause.value as unknown[];
        const values = meta.type === 'interval' && !Array.isArray(v[0]) ? [v] : v;
        const preds = bindings.flatMap((b, i) => values[i] == null ? [] : b.predicate(values[i]));
        return preds.length === 1 ? preds[0] : and(preds);
      };
    }
  }

  return predicate ? { source, key, columns, predicate } : { source, key };
}

/**
 * Return a key for the clause properties that determine active columns,
 * such that a change of fields or scales for a clause source is detected.
 * @param clause The active selection clause.
 */
function activeColumnsKey({ fields, meta }: SelectionClause): string {
  const dims = meta?.type === 'interval'
    ? intervalDimensions(meta as IntervalMetadata)
    : meta?.type === 'composite'
      ? (meta as CompositeMetadata).dims
      : undefined;
  return JSON.stringify([
    meta?.type,
    fields?.map(String),
    dims?.map(d => d.type === 'interval' ? [d.pixelSize, d.bin, scaleKey(d.scale)] : d.type)
  ]);
}

function scaleKey(scale?: ScaleOptions) {
  if (!scale) return null;
  try {
    scaleTransform(scale);
  } catch {
    // unsupported (e.g., discrete) scales are never indexable, so skip
    // keying their domains, which may hold many category values
    return scale.type;
  }
  const { type, domain, range, base, constant, exponent } = scale;
  const dom = domain?.map(Number);
  return [
    type, dom && Math.min(...dom), dom && Math.max(...dom),
    range?.[0], range?.[1], base, constant, exponent
  ];
}

interface DimensionBinding {
  column: (field: ExprNode) => ExprNode;
  predicate: (value: unknown) => ExprNode;
}

/**
 * Expand interval clause metadata into per-field interval dimensions.
 * @param meta The interval clause metadata.
 */
function intervalDimensions(
  { scales, bin, pixelSize }: IntervalMetadata
): IntervalDimension[] | undefined {
  return scales?.map(scale => ({ type: 'interval', scale, bin, pixelSize }));
}

/**
 * Determine the active column and predicate generator for a single
 * selection dimension, or undefined if the dimension is not indexable.
 * @param dim The selection dimension metadata.
 * @param name The active column name.
 */
function bindDimension(
  dim: ClauseDimension,
  name: string
): DimensionBinding | undefined {
  if (dim.type === 'point') {
    return {
      column: field => field,
      predicate: value => isInDistinct(name, (value as unknown[]).map(v => literal(v)))
    };
  } else if (dim.type === 'interval' && dim.scale) {
    // apply pixel-level binning, bail if a scale type is unsupported
    const bin = binInterval(dim.scale, dim.pixelSize ?? 1, dim.bin);
    if (bin) {
      return {
        column: bin,
        predicate: value => isBetween(name, (value as ExprValue[]).map(bin))
      };
    }
  }
}

const BIN: Record<string, (expr: ExprValue) => FunctionNode> = { ceil, round };

/**
 * Returns a bin function generator to discretize a selection interval domain.
 * @param scale A scale that maps domain values to the output range
 *  (typically pixels).
 * @param pixelSize The interactive pixel size. This value indicates
 *  the bin step size and may be greater than an actual screen pixel.
 * @param bin The binning method to apply, one of `floor`, `ceil', or `round`.
 * @returns A bin function generator.
 */
function binInterval(
  scale: ScaleOptions,
  pixelSize: number,
  bin?: BinMethod
): ((value: ExprValue) => ExprNode) | undefined {
  let transform;
  try {
    transform = scaleTransform<number>(scale);
  } catch {
    return; // unsupported scale type
  }
  const { type, domain, range, apply, sqlApply } = transform;
  if (!apply || (type !== 'identity' && !(domain && range))) return;
  const binFn = BIN[`${bin}`.toLowerCase()] || floor;
  const dom = domain ? domain.map(x => Number(x)) : [0];
  const lo = apply(Math.min(...dom));
  const hi = apply(Math.max(...dom));
  const s = (type === 'identity'
    ? 1
    : Math.abs(range![1] - range![0]) / (hi - lo)) / pixelSize;
  const scalar = s === 1
    ? (x: ExprValue) => x
    : (x: ExprValue) => mul(float64(s), x);
  const diff = lo === 0
    ? (x: ExprValue) => x
    : (x: ExprValue) => sub(x, float64(lo));
  return value => int32(binFn(scalar(diff(sqlApply(value)))));
}

/**
 * Generate pre-aggregate query information.
 * @param query The original client query.
 * @param active Active (selected) columns.
 * @param preaggCols Pre-aggregation columns.
 * @param schema Database schema name, or null if the server assigns the
 *  table reference asynchronously.
 * @returns Pre-aggregation information, or null if the active columns
 *  can not be pushed down to the source table.
 */
function preaggregateInfo(
  query: SelectQuery,
  active: ActiveColumnsResult,
  preaggCols: PreAggColumnsResult,
  schema: string | null
): PreAggregateInfo | null {
  query = deepClone(query);
  const { groupby, having, orderby, output, preagg, qualify, source } = preaggCols;
  const { columns = {} } = active;
  const selectClauses = query._select;

  // top-level select and group by changes are overwritten below
  const pushed = subqueryPushdown(
    query,
    source,
    Object.values(columns).flatMap(c => collectColumns(c).map(c => c.column))
  );
  if (!pushed) return null;

  // build materialized view construction query
  const create = Query
    .from(query._from)
    .with(query._with)
    .sample(query._sample)
    .where(query._where)
    .select({ ...preagg, ...columns })
    .groupby(groupby, Object.keys(columns));

  // generate preagg table name using creation query hash
  let table: TableRefNode | null = null;
  if (schema !== null) {
    const id = (fnv_hash(create.toString()) >>> 0).toString(16);
    table = new TableRefNode([schema, `preagg_${id}`]);
  }

  // generate preaggregate select query from original query
  // replace select, from, groupby; sanitize orderby; remove CTEs, where
  const select = query
    .setSelect(output)
    .setFrom(...(table ? [table] : []))
    .setGroupby(groupby)
    .setHaving(having)
    .setQualify(qualify)
    .setOrderby(replaceIndices(orderby, selectClauses))
    .sample(null);
  select._with = [];
  select.setWhere();

  return new PreAggregateInfo({ table, create, active, select });
}

/**
 * Replace column index references with named column expressions.
 * @param exprs A list of expressions to check and potentially replace.
 * @param select Select clauses from the query.
 */
function replaceIndices(exprs: ExprNode[], select: SelectClauseNode[]) {
  return exprs.flatMap(expr => {
    if (expr.type === 'ORDER_BY') {
      const e = (expr as OrderByNode).expr;
      const ref = resolvePositional(e, select);
      if (ref) {
        const cloned = expr.clone();
        // @ts-expect-error assign to cloned order by node
        cloned.expr = asNode(ref.alias);
        return cloned;
      }
    } else {
      const ref = resolvePositional(expr, select);
      if (ref) return asNode(ref.alias);
    }
    return expr;
  });
}

/**
 * Metadata and query generator for materialized views of pre-aggregated data.
 * This object provides the information needed to generate and query the
 * materialized views for a client-selection pair relative to a specific
 * active clause and selection state.
 */
export class PreAggregateInfo {
  /** Null in preagg mode until `result` resolves. */
  table: TableRefNode | null;
  /** The SQL query used to generate the materialized view. */
  create: SelectQuery;
  /**
   * A result promise returned for the materialized view creation query.
   * Null values indicate that a creation query failed and there is no view.
   */
  result: Promise<unknown> | null;
  /**
   * Definitions and predicate function for the active columns,
   * which are dynamically filtered by the active clause.
   */
  active: ActiveColumnsResult;
  /** Select query (sans where clause) for materialized views. */
  select: SelectQuery;
  /**
   * Boolean flag indicating a client that should be skipped.
   * This value is always false for a created materialized view.
   */
  skip: boolean;

  /**
   * Create a new pre-aggregation information instance.
   * @param options Options object.
   */
  constructor({ table, create, active, select }: PreAggregateInfoOptions) {
    this.table = table;
    this.create = create;
    this.result = null; // set subsequently in request method
    this.active = active;
    this.select = select;
    this.skip = false;
  }

  bind(table: TableRefNode): void {
    this.table = table;
    this.select.setFrom(table);
  }

  /**
   * Generate a materialized view query for the given predicate.
   * @param clause The current selection clause.
   * @returns A materialized view query.
   */
  query(clause: SelectionClause): SelectQuery {
    const filter = this.active.predicate?.(clause) ?? [];
    return this.select.clone().where(filter);
  }
}
