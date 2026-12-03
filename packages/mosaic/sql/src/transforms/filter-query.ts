import { SCALAR_SUBQUERY } from '../constants.js';
import type { FilterExpr } from '../types.js';
import { ColumnRefNode } from '../ast/column-ref.js';
import { FromClauseNode } from '../ast/from.js';
import { Query } from '../ast/query.js';
import { isTableRef, type TableRefNode } from '../ast/table-ref.js';
import { asTableRef } from '../util/ast.js';
import { deepClone } from '../visit/clone.js';
import { walk } from '../visit/walk.js';
import { WithClauseNode } from '../ast/with.js';

/**
 * Perform filter pushdown on a query: clone a query and push a filter into
 * the given base table via a CTE, so every reference to the table sees the
 * filtered rows. Skips scalar subqueries. Tables are matched by their full
 * name path as written: `t1` and `main.t1` are not the same table. Throws if
 * the query has no match but references a table whose path is a shorter or
 * longer spelling of the given one, as pushing down would otherwise drop the
 * filter without notice.
 * @param query The query to clone and extend.
 * @param table The base table as a table name or table reference node.
 * @param filter The filter predicate expression to add. May only reference
 *  columns of the table, not aliases assigned elsewhere in the query.
 */
export function filterPushdown(
  query: Query,
  table: string | TableRefNode,
  filter: FilterExpr
) {
  const clone = deepClone(query);
  const tableRef = asTableRef(table);

  // early exit if no filter or no table to apply it to
  if (!tableRef || (Array.isArray(filter) && filter.length === 0)) {
    return clone;
  }

  // determine unique name for filtered CTE
  const names = new Set<string>();
  const conflicts = new Set<string>();
  walk(clone, (node, parent) => {
    if (!isTableRef(node)) return;
    names.add(node.name);
    if (parent instanceof ColumnRefNode) {
      return; // a qualifier names a source, it does not introduce one
    }
    if (node.table.length !== tableRef.table.length && (
      endsWith(node.table, tableRef.table) || endsWith(tableRef.table, node.table)
    )) {
      conflicts.add(`${node}`);
    }
  });
  let filteredName = `_${tableRef.name}`;
  while (names.has(filteredName)) {
    filteredName = `_${filteredName}`;
  }

  // rename table refs to the filtered CTE, keeping each source visible
  // under its original name so that column qualifiers still bind
  const visibleName = tableRef.name;
  let rewritten = false;
  walk(clone, (node, parent) => {
    if (node.type === SCALAR_SUBQUERY) {
      return 1; // don't recurse
    }
    if (!isTableRef(node) || !arrayEquals(node.table, tableRef.table)) {
      return; // not a reference to the filtered table
    }
    if (parent instanceof ColumnRefNode) {
      // a CTE alias can not carry a schema, so qualifiers that spell out the
      // catalog path collapse to the visible name
      // @ts-expect-error set read-only property
      node.table = [visibleName];
      return;
    }
    // @ts-expect-error set read-only property
    node.table = [filteredName];
    rewritten = true;
    if (parent instanceof FromClauseNode && !parent.alias) {
      // @ts-expect-error set read-only property
      parent.alias = visibleName;
    }
  });
  if (!rewritten) {
    if (conflicts.size) {
      throw new Error(
        `Filter pushdown table ${tableRef} does not match `
        + `${[...conflicts].join(', ')} in the query.`
      );
    }
    // filtered table not present in query, nothing to do
    return clone;
  }

  // add filtered table as CTE node; if the table is itself a CTE, add it
  // after that definition, as a CTE can not reference one defined later
  const cte = new WithClauseNode(
    filteredName,
    Query.select('*').from(tableRef).where(filter)
  );
  const index = 1 + clone._with.findIndex(w => w.name === tableRef.name);
  clone._with = clone._with.toSpliced(index, 0, cte);
  return clone;
}

/**
 * Returns a generator function that clones the given query and adds
 * a WHERE clause for the specified base table.
 * @param query The query to clone and extend.
 * @param table The base table as a table name or table reference node.
 * @returns The generator function.
 */
export function filterQuery(query: Query, table: string | TableRefNode) {
  return (filter: FilterExpr) => filterPushdown(query, table, filter);
}

function arrayEquals(a: unknown[], b: unknown[]) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (a.length !== b.length) return false;

  for (let i = 0; i < a.length; ++i) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function endsWith(path: string[], suffix: string[]) {
  const offset = path.length - suffix.length;
  return offset >= 0 && suffix.every((s, i) => s === path[offset + i]);
}
