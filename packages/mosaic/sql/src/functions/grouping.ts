import { GroupingSetsNode } from '../ast/grouping-sets.js';
import type { ExprNode } from '../ast/node.js';
import { TupleNode } from '../ast/tuple.js';
import type { MaybeArray } from '../types.js';
import { nodeList } from '../util/function.js';

type GroupExpr = string | ExprNode;

function setsNode(sets: ExprNode[][]) {
  return new GroupingSetsNode(sets.map(set => new TupleNode(set)));
}

/**
 * Create a GROUPING SETS entry for a GROUP BY clause. The query is grouped
 * once for each set and the results are combined, with NULL for grouping
 * expressions that are not in a row's set.
 * @param sets The grouping sets. Each set is an array of grouping
 *  expressions, or a single expression. Strings are column names. An
 *  empty array groups all rows together.
 */
export function groupingSets(...sets: MaybeArray<GroupExpr>[]) {
  return setsNode(sets.map(set => nodeList([set])));
}

/**
 * Create the grouping sets for a ROLLUP of grouping expressions: one set
 * for each prefix of the list, from all of the expressions down to none.
 * @param exprs The grouping expressions. Strings are column names.
 */
export function rollup(...exprs: MaybeArray<GroupExpr>[]) {
  const list = nodeList(exprs);
  const sets: ExprNode[][] = [];
  for (let n = list.length; n >= 0; --n) {
    sets.push(list.slice(0, n));
  }
  return setsNode(sets);
}

/**
 * Create the grouping sets for a CUBE of grouping expressions: one set
 * for each subset of the list.
 * @param exprs The grouping expressions. Strings are column names.
 */
export function cube(...exprs: MaybeArray<GroupExpr>[]) {
  const list = nodeList(exprs);
  const n = list.length;
  if (n > 12) {
    throw new Error('CUBE supports at most 12 grouping expressions.');
  }
  const sets: ExprNode[][] = [];
  // count down so that sets run from all of the expressions to none
  for (let bits = (1 << n) - 1; bits >= 0; --bits) {
    sets.push(list.filter((_, i) => bits & (1 << (n - 1 - i))));
  }
  return setsNode(sets);
}
