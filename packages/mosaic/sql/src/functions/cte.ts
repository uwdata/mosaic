import type { Query } from '../ast/query.js';
import { ExprNode } from '../ast/node.js';
import { SelectClauseNode } from '../ast/select.js';
import { WithClauseNode } from '../ast/with.js';
import { asNode } from '../util/ast.js';

/**
 * Create a common table expression (CTE) to include within a WITH clause.
 * @param name The common table expression (CTE) name.
 * @param query The common table expression (CTE) query.
 * @param materialized The common table expression (CTE)
 *  materialization flag. If `true`, forces materialization of the CTE.
 *  If `false`, materialization is not performed. Otherwise (for example, if
 *  `undefined` or `null`), materialization is decided by the database.
 * @param columnNames The column names aliases for the CTE query.
 */
export function cte(
  name: string,
  query: Query,
  materialized: boolean | null = null,
  columnNames?: string[]
) {
  return new WithClauseNode(name, query, materialized, columnNames);
}

/** Options for a recursive common table expression (CTE). */
interface RecursiveCTEOptions {
  /** The materialization flag, as for a non-recursive CTE. */
  materialized?: boolean | null;
  /** The column names aliases for the CTE query. */
  columnNames?: string[];
  /**
   * The entries of a USING KEY clause: the key columns, and optionally
   * aggregates that combine the rows that share a key. Strings are column
   * names. Without aggregates, a row produced by a later iteration replaces
   * the row with the same key values. An object gives a name to each of
   * its entries as its key, as in `{ v: max('v') }` for `max(v) AS v`.
   */
  usingKey?: (string | ExprNode | SelectClauseNode | Record<string, string | ExprNode>)[];
}

/**
 * Create a recursive common table expression (CTE) to include within a
 * WITH clause. A query with a recursive CTE is written with WITH RECURSIVE.
 * @param name The common table expression (CTE) name.
 * @param query The common table expression (CTE) query. This should be a
 *  UNION or UNION ALL set operation of an initial query and a recursive
 *  query that may refer to the CTE by name.
 * @param options The recursive CTE options.
 */
export function recursive_cte(
  name: string,
  query: Query,
  options: RecursiveCTEOptions = {}
) {
  const { materialized = null, columnNames, usingKey = [] } = options;
  return new WithClauseNode(
    name,
    query,
    materialized,
    columnNames,
    true,
    usingKey.flatMap(entry => {
      return entry instanceof SelectClauseNode ? [entry]
        : typeof entry === 'string' || entry instanceof ExprNode ? [asNode(entry)]
        : Object.entries(entry).map(([name, v]) => new SelectClauseNode(asNode(v), name));
    })
  );
}
