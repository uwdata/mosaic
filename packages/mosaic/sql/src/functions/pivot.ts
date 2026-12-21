import type { FromNode } from '../ast/from.js';
import type { ExprNode } from '../ast/node.js';
import { isQuery, type Query } from '../ast/query.js';
import { PivotColumnNode, PivotNode, UnpivotColumnNode, UnpivotNode, type PivotEntry } from '../ast/pivot.js';
import { SelectClauseNode } from '../ast/select.js';
import { asFrom, asNode } from '../util/ast.js';
import { literal } from './literal.js';

type TableArg = string | string[] | FromNode;
type MaybeArray<T> = T | T[];

/** Named entries: an object from names to values, or a list of entries. */
type Entries = unknown[] | Record<string, unknown>;

function entries(value: Entries, map: (value: unknown) => ExprNode): PivotEntry[] {
  return Array.isArray(value)
    ? value.map(v => v instanceof SelectClauseNode ? v : map(v))
    : Object.entries(value).map(([name, v]) => new SelectClauseNode(map(v), name));
}

const asValue = (value: unknown) => value instanceof Object ? asNode(value) : literal(value);

/**
 * Create one set of pivot columns, for use with `pivot`: a column for each
 * of the given values of an expression.
 * @param expr The pivoted expression, or expressions. Strings are read as
 *  column names.
 * @param values The values to make columns for, or the name of an ENUM type
 *  whose values to use. Plain JavaScript values are read as literals. An
 *  object gives the names of the columns as its keys. A query gives the
 *  values as its rows, which only the `ON` clause of a `PivotQuery` takes.
 */
export function pivotColumn(
  expr: MaybeArray<string | ExprNode>,
  values: Entries | string | Query
) {
  const exprs = [expr].flat().map(asNode);
  return typeof values === 'string'
    ? new PivotColumnNode(exprs, [], values)
    : isQuery(values) ? new PivotColumnNode(exprs, [], undefined, values)
    : new PivotColumnNode(exprs, entries(values, asValue));
}

/**
 * Create a pivoted table for a FROM clause: a table with a column for each
 * aggregate and each value of the pivoted expressions.
 * @param source The table to pivot.
 * @param aggregates The aggregates that fill the new columns. An object
 *  gives a name to each aggregate as its key.
 * @param columns The sets of columns to make, from `pivotColumn`.
 * @param groupby The names of the columns to group rows by. If not given,
 *  rows are grouped by every column the pivot does not use.
 */
export function pivot(
  source: TableArg,
  aggregates: MaybeArray<ExprNode> | Record<string, ExprNode>,
  columns: MaybeArray<PivotColumnNode>,
  groupby: string[] = []
) {
  const aggs = aggregates instanceof Object && !Array.isArray(aggregates) && !('type' in aggregates)
    ? aggregates as Record<string, ExprNode>
    : [aggregates as MaybeArray<ExprNode>].flat();
  return new PivotNode(asFrom(source), entries(aggs, asNode), [columns].flat(), groupby);
}

/** Options for an unpivoted table. */
export interface UnpivotOptions {
  /** The name of the column that holds the stacked values. Default `'value'`. */
  value?: string | string[];
  /** The name of the column that holds the name of each entry. Default `'name'`. */
  name?: string;
  /** Flag to keep rows whose value is null. Default `false`. */
  includeNulls?: boolean;
}

/**
 * Create an unpivoted table for a FROM clause: a table that stacks columns
 * of the source table as rows.
 * @param source The table to unpivot.
 * @param columns The columns to stack. Strings are read as column names. An
 *  object gives a name to each entry as its key.
 * @param options The unpivot options.
 */
export function unpivot(
  source: TableArg,
  columns: Entries,
  options: UnpivotOptions = {}
) {
  const { value = 'value', name = 'name', includeNulls = false } = options;
  return new UnpivotNode(
    asFrom(source),
    [value].flat(),
    [new UnpivotColumnNode([name], entries(columns, asNode))],
    includeNulls
  );
}
