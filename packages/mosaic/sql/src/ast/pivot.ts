import type { ExprNode } from './node.js';
import type { Query } from './query.js';
import { PIVOT, PIVOT_COLUMN, UNPIVOT, UNPIVOT_COLUMN } from '../constants.js';
import { FromNode } from './from.js';
import { SQLNode } from './node.js';
import { SelectClauseNode } from './select.js';

/** An expression, or an expression given a name with `AS`. */
export type PivotEntry = ExprNode | SelectClauseNode;

/**
 * AST node for one set of columns a PIVOT makes, written
 * `expr IN (values)`: there is one column for each value of the pivoted
 * expression. With several expressions the values are tuples, as in
 * `(a, b) IN ((1, 2), (3, 4))`.
 */
export class PivotColumnNode extends SQLNode {
  /** The pivoted expressions, whose values name the columns. */
  readonly exprs: ExprNode[];
  /**
   * The values to make columns for. A value may be given a name with `AS`,
   * which is then the name of its column. A bare column reference here is
   * read as a string with that name, not as a column.
   */
  readonly values: PivotEntry[];
  /** The name of an ENUM type whose values to make columns for, in place of a list. */
  readonly enumType?: string;
  /**
   * A query whose rows are the values to make columns for, in place of a
   * list. Only a PIVOT statement (a `PivotQuery`) takes a query here; the
   * table form in a FROM clause does not.
   */
  readonly query?: Query;

  /**
   * Instantiate a pivot column node.
   * @param exprs The pivoted expressions.
   * @param values The values to make columns for.
   * @param enumType The name of an ENUM type whose values to use, in place
   *  of a list of values.
   * @param query A query whose rows are the values to use, in place of a
   *  list of values. Only for the `ON` clause of a `PivotQuery`.
   */
  constructor(exprs: ExprNode[], values: PivotEntry[], enumType?: string, query?: Query) {
    super(PIVOT_COLUMN);
    this.exprs = exprs;
    this.values = values;
    this.enumType = enumType;
    this.query = query;
  }
}

/**
 * AST node for a pivoted table in a FROM clause, written
 * `source PIVOT (aggregates FOR column IN (values) GROUP BY names)`. Its
 * rows are the groups of the source table, and it has a column for each
 * aggregate and each pivoted value.
 */
export class PivotNode extends FromNode {
  /** The table to pivot. */
  readonly source: FromNode;
  /** The aggregates that fill the new columns. */
  readonly aggregates: PivotEntry[];
  /** The sets of columns to make. */
  readonly columns: PivotColumnNode[];
  /**
   * The names of the columns to group rows by. If empty, the rows are
   * grouped by every column the pivot does not use.
   */
  readonly groupby: string[];

  /**
   * Instantiate a pivot node.
   * @param source The table to pivot.
   * @param aggregates The aggregates that fill the new columns.
   * @param columns The sets of columns to make.
   * @param groupby The names of the columns to group rows by.
   */
  constructor(
    source: FromNode,
    aggregates: PivotEntry[],
    columns: PivotColumnNode[],
    groupby: string[] = []
  ) {
    super(PIVOT);
    this.source = source;
    this.aggregates = aggregates;
    this.columns = columns;
    this.groupby = groupby;
  }
}

/**
 * AST node for the columns an UNPIVOT stacks, written `name IN (columns)`.
 * Each entry makes one row for each row of the source table, and the name
 * column holds the name of the entry.
 */
export class UnpivotColumnNode extends SQLNode {
  /** The names of the columns that hold the name of each entry. */
  readonly names: string[];
  /**
   * The entries to stack: a column, or a tuple of columns where there are
   * several value columns. An entry may be given a name with `AS`.
   */
  readonly entries: PivotEntry[];

  /**
   * Instantiate an unpivot column node.
   * @param names The names of the columns that hold the name of each entry.
   * @param entries The entries to stack.
   */
  constructor(names: string[], entries: PivotEntry[]) {
    super(UNPIVOT_COLUMN);
    this.names = names;
    this.entries = entries;
  }
}

/**
 * AST node for an unpivoted table in a FROM clause, written
 * `source UNPIVOT (value FOR name IN (columns))`. It stacks columns of the
 * source table as rows, with their values in the value columns.
 */
export class UnpivotNode extends FromNode {
  /** The table to unpivot. */
  readonly source: FromNode;
  /** The names of the columns that hold the stacked values. */
  readonly valueNames: string[];
  /** The columns to stack. */
  readonly columns: UnpivotColumnNode[];
  /** Flag to keep rows whose value is null. */
  readonly includeNulls: boolean;

  /**
   * Instantiate an unpivot node.
   * @param source The table to unpivot.
   * @param valueNames The names of the columns that hold the stacked values.
   * @param columns The columns to stack.
   * @param includeNulls Flag to keep rows whose value is null.
   */
  constructor(
    source: FromNode,
    valueNames: string[],
    columns: UnpivotColumnNode[],
    includeNulls: boolean = false
  ) {
    super(UNPIVOT);
    this.source = source;
    this.valueNames = valueNames;
    this.columns = columns;
    this.includeNulls = includeNulls;
  }
}
