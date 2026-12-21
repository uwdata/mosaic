import type { ExprNode } from './node.js';
import type { SelectClauseNode } from './select.js';
import type { Query } from './query.js';
import { WITH_CLAUSE } from '../constants.js';
import { SQLNode } from './node.js';

export class WithClauseNode extends SQLNode {
  /** The common table expression (CTE) name. */
  readonly name: string;
  /** The common table expression (CTE) query. */
  readonly query: Query;
  /** The common table expression (CTE) materialization flag. */
  readonly materialized: boolean | null;
  /** The column names aliases for the CTE query. */
  readonly columnNames: string[];
  /**
   * Flag indicating a recursive CTE, whose query may refer to the CTE itself.
   * The query should be a UNION or UNION ALL set operation of an initial query
   * and a recursive query.
   */
  readonly recursive: boolean;
  /**
   * The entries of a recursive CTE's USING KEY clause: the key columns,
   * and optionally aggregates that combine the rows that share a key.
   * An entry with a name of its own is a select clause node.
   */
  readonly usingKey: (ExprNode | SelectClauseNode)[];

  /**
   * Instantiate a with clause node for a common table expression (CTE).
   * @param name The common table expression (CTE) name.
   * @param query The common table expression (CTE) query.
   * @param materialized The common table expression (CTE)
   *  materialization flag. If `true`, forces materialization of the CTE.
   *  If `false`, materialization is not performed. Otherwise (for example, if
   *  `undefined` or `null`), materialization is decided by the database.
   * @param columnNames The column names aliases for the CTE query.
   * @param recursive Flag indicating a recursive CTE, whose query may
   *  refer to the CTE itself.
   * @param usingKey The entries of a recursive CTE's USING KEY clause: the
   *  key columns, and optionally aggregates that combine the rows that share
   *  a key. Without aggregates, a row of a later iteration replaces the row
   *  with the same key. An entry with a name of its own, as in
   *  `max(v) AS v`, is a select clause node.
   */
  constructor(
    name: string,
    query: Query,
    materialized: boolean | null = null,
    columnNames: string[] = [],
    recursive: boolean = false,
    usingKey: (ExprNode | SelectClauseNode)[] = []
  ) {
    super(WITH_CLAUSE);
    this.name = name;
    this.query = query;
    this.materialized = materialized;
    this.columnNames = columnNames;
    this.recursive = recursive;
    this.usingKey = usingKey;
  }
}
