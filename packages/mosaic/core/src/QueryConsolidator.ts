import type { Table } from '@uwdata/flechette';
import type { ExprNode, Query, SelectClauseNode, SelectQuery } from '@uwdata/mosaic-sql';
import { isAggregateExpression, isColumnRef, isDescribeQuery, isSelectQuery } from '@uwdata/mosaic-sql';
import type { Cache, QueryEntry, QueryRequest } from './types.js';
import { tableByteLength } from './util/decode-ipc.js';
import { resolvePositional } from './util/positional.js';

interface GroupEntry {
  entry: QueryEntry;
  sql: string;
  priority: number;
  index: number;
  removed?: boolean;
}

type ToSQL = (query: QueryRequest['query']) => string;

interface QueryGroup extends Array<GroupEntry> {
  query?: Query;
  result?: PromiseWithResolvers<unknown>;
  maps?: Array<Array<[string, string]>>;
}

function wait(callback: () => void): unknown {
  if (typeof requestAnimationFrame !== 'undefined') {
    return requestAnimationFrame(callback);
  } else if (typeof setImmediate !== 'undefined') {
    return setImmediate(callback);
  } else {
    return setTimeout(callback);
  }
}

/**
 * Create a consolidator to combine structurally compatible queries.
 * @param enqueue Query manager enqueue method
 * @param cache Accessor for the client-side query cache (sql -> data)
 * @param generation Cache generation accessor
 * @param toSQL Query manager SQL generation method
 * @returns A consolidator object
 */
export function consolidator(
  enqueue: (entry: QueryEntry, priority?: number) => void,
  cache: () => Cache,
  generation: () => number = () => 0,
  toSQL: ToSQL = String
) {
  let pending: GroupEntry[] = [];
  let id: unknown = 0;
  const awaiting = new Set<QueryGroup>();

  function run(): void {
    // group queries into bundles that can be consolidated
    const groups = entryGroups(pending, cache());
    pending = [];
    id = 0;

    // build and issue consolidated queries
    for (const group of groups) {
      consolidate(group, enqueue);
      if (group.maps) awaiting.add(group);
      processResults(group, cache, generation, awaiting);
    }
  }

  return {
    add(entry: QueryEntry, priority: number): void {
      if (entry.request.type === 'arrow') {
        // wait one frame, gather an ordered list of queries
        // only Apache Arrow is supported, so we can project efficiently
        let sql: string;
        try {
          sql = toSQL(entry.request.query);
        } catch (err) {
          entry.result.reject(err);
          return;
        }
        id ||= wait(() => run());
        pending.push({ entry, sql, priority, index: pending.length });
      } else {
        enqueue(entry, priority);
      }
    },

    /**
     * Remove entries that are waiting to be consolidated or for their share
     * of a consolidated result.
     * @param test A predicate function to test if an entry should be
     *  removed (true to drop, false to keep).
     */
    remove(test: (entry: QueryEntry) => boolean): void {
      pending = pending.filter(({ entry }) => !test(entry));
      for (const group of awaiting) {
        for (const item of group) {
          item.removed ||= test(item.entry);
        }
      }
    }
  };
}

/**
 * Segment query requests into consolidation-compatible groups.
 * @param entries Query request entries ({ request, result } objects)
 * @param cache Client-side query cache
 * @returns An array of grouped entry arrays
 */
function entryGroups(entries: GroupEntry[], cache: Cache): QueryGroup[] {
  const groups: QueryGroup[] = [];
  const groupMap = new Map<string, QueryGroup>();

  for (const query of entries) {
    const { entry: { request }, sql } = query;
    const key = consolidationKey(request.query, sql, cache);
    if (!groupMap.has(key)) {
      const list: QueryGroup = [];
      groups.push(list);
      groupMap.set(key, list);
    }
    groupMap.get(key)!.push(query);
  }

  return groups;
}

/**
 * Generate a key string for query consolidation.
 * Queries with matching keys are conosolidation-compatible.
 * If a query is found in the cache, it is exempted from consolidation,
 * which is indicated by returning the precise query SQL as the key.
 * @param query The input query.
 * @param sql The SQL sent for the query, which is also its cache key.
 * @param cache The query cache (sql -> data).
 * @returns a key string
 */
function consolidationKey(query: QueryRequest['query'], sql: string, cache: Cache): string {
  // attempt to consolidate non-cached select queries
  if (isSelectQuery(query) && !cache.get(sql)) {
    if (
      query._where.length || query._qualify.length || query._having.length ||
      query._orderby.length || query._distinct || query._distinctOn.length
    ) {
      // bail if query includes clauses that may refer to *derived* columns
      // that we can't resolve. also do not consolidate distinct queries
      return sql;
    }

    // create a derived query stripped of selections
    const q = query.clone().setSelect('*');

    // check group by criteria for compatibility
    // queries may refer to select clauses using a positional index,
    // which we resolve against the true grouping expressions
    const groupby = query._groupby;
    const select = query._select;
    if (groupby.length) {
      if (groupby.some(e => isAmbiguousGroupby(e, select))) return sql;

      // sorted group by expression list
      const exprs = groupby
        .map(e => {
          const expr = resolvePositional(e, select)?.expr ?? e;
          return { sql: `${expr}`, expr }
        })
        .sort((a, b) => a.sql < b.sql ? -1 : a.sql > b.sql ? 1 : 0);
      q.setGroupby(exprs.map(e => e.expr));
    }
    else if (select.some(e => isAggregateExpression(e.expr!))) {
      // if query is an ungrouped aggregate, add an explicit groupby to
      // prevent improper consolidation with non-aggregate queries
      q.setGroupby('ALL');
    }

    // the consolidation key is the transformed SQL query string
    return `${q}`;
  } else {
    // if we can't analyze the query, return the full SQL string
    return sql;
  }
}

/**
 * Check if a group by column reference shares its name with a select alias
 * for a different expression. DuckDB binds group by names to input columns
 * before aliases, so without the input schema we can't tell which is meant.
 * Aggregate aliases are exempt: group by can't refer to them, so the name
 * must be an input column.
 */
function isAmbiguousGroupby(e: ExprNode, select: SelectClauseNode[]): boolean {
  if (!isColumnRef(e)) return false;
  const expr = select.find(s => s.alias === e.column)?.expr;
  return !!expr
    && !(isColumnRef(expr) && expr.column === e.column)
    && !isAggregateExpression(expr);
}

/**
 * Issue queries, consolidating where possible.
 * @param group Array of bundled query entries
 * @param enqueue Add entry to query queue
 */
function consolidate(
  group: QueryGroup,
  enqueue: (entry: QueryEntry, priority?: number) => void
): void {
  if (shouldConsolidate(group)) {
    // issue a single consolidated query
    enqueue({
      request: {
        type: 'arrow',
        cache: false,
        query: (group.query = consolidatedQuery(group))
      },
      result: (group.result = Promise.withResolvers())
    });
  } else {
    // issue queries directly
    for (const { entry, priority } of group) {
      enqueue(entry, priority);
    }
  }
}

/**
 * Check if a group contains multiple distinct queries.
 * @param group Array of bundled query entries
 * @returns false if group contains a single (possibly repeated) query,
 *  otherwise true
 */
function shouldConsolidate(group: QueryGroup): boolean {
  if (group.length > 1) {
    const { sql } = group[0];
    for (let i = 1; i < group.length; ++i) {
      if (sql !== group[i].sql) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Create a consolidated query for a group.
 * @param group Array of bundled query entries
 * @returns A consolidated Query instance
 */
function consolidatedQuery(group: QueryGroup): Query {
  const maps: Array<Array<[string, string]>> = group.maps = [];
  const fields = new Map<string, [string, ExprNode]>();

  // gather select fields
  for (const item of group) {
    const query = item.entry.request.query as SelectQuery;
    const fieldMap: Array<[string, string]> = [];
    maps.push(fieldMap);
    for (const { alias, expr } of query._select) {
      const e = `${expr}`;
      if (!fields.has(e)) {
        fields.set(e, [`col${fields.size}`, expr]);
      }
      const [name] = fields.get(e)!;
      fieldMap.push([name, alias]);
    }
  }

  // use a cloned query as a starting point
  const query = (group[0].entry.request.query as SelectQuery).clone();

  // positional group by references must be remapped to the
  // consolidated column names
  const groupby = query._groupby;
  if (groupby.length) {
    const map: Record<string, string> = {};
    group.maps[0].forEach(([name, as]) => map[as] = name);
    const select = query._select;
    query.setGroupby(
      groupby.map((e: ExprNode) => {
        const alias = resolvePositional(e, select)?.alias;
        return (alias && map[alias]) || e;
      })
    );
  }

  // update select statement and return
  return query.setSelect(Array.from(fields.values()));
}

/**
 * Process query results, dispatch results to original requests
 * @param group Array of query requests
 * @param cache Accessor for the client-side query cache (sql -> data)
 * @param generation Cache generation accessor; results issued under an
 *  older generation are delivered but not cached
 * @param awaiting Consolidated groups awaiting their results
 */
async function processResults(
  group: QueryGroup,
  cache: () => Cache,
  generation: () => number,
  awaiting: Set<QueryGroup>
): Promise<void> {
  const { maps, query, result } = group;

  // exit early if no consolidation performed
  // in this case results are passed directly
  if (!maps) return;

  const issued = generation();

  // await consolidated query result, pass errors if needed
  let data: Table;
  try {
    data = await result!.promise as Table;
  } catch (err) {
    // pass error to consolidated queries
    for (const { entry, removed } of group) {
      if (!removed) entry.result.reject(err);
    }
    return;
  } finally {
    awaiting.delete(group);
  }

  // extract result for each query in the consolidation group
  // update cache and pass extract to original issuer
  const describe = isDescribeQuery(query!);
  const bytes = tableByteLength(data) ?? 0;
  group.forEach(({ entry, removed, sql }, index) => {
    if (removed) return;
    const { request, result } = entry;
    const map = maps[index];
    const extract = describe && map ? filterResult(data, map)
      : map ? projectResult(data, map)
      : data;
    if (request.cache && issued === generation()) {
      cache().set(sql, extract, bytes);
    }
    result.resolve(extract);
  });
}

/**
 * Project a consolidated result to a client result
 * @param data Consolidated query result, as an Arrow Table
 * @param map Column name map as [source, target] pairs
 * @returns the projected Apache Arrow table
 */
function projectResult(data: Table, map: Array<[string, string]>): Table {
  return data.select(map.map(x => x[0]), map.map(x => x[1]));
}

/**
 * Filter a consolidated describe query result to a client result
 * @param data Consolidated query result, as an Arrow Table
 * @param map Column name map as [source, target] pairs
 * @returns the filtered table data
 */
function filterResult(data: Table, map: Array<[string, string]>): unknown[] {
  const lookup = new Map(map);
  const result: unknown[] = [];
  for (const d of data) {
    if (lookup.has(d.column_name)) {
      result.push({ ...d, column_name: lookup.get(d.column_name) })
    }
  }
  return result;
}
