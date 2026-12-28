import { GROUPING_SETS } from '../constants.js';
import { ExprNode } from './node.js';
import type { TupleNode } from './tuple.js';

/**
 * A GROUPING SETS entry of a GROUP BY clause. The query is grouped once
 * for each set, and the results are combined. Grouping expressions that
 * are not in a set are NULL in the rows of that set.
 */
export class GroupingSetsNode extends ExprNode {
  /**
   * The grouping sets, each a tuple of grouping expressions. An empty
   * tuple groups all rows together.
   */
  readonly sets: TupleNode[];

  /**
   * Instantiate a grouping sets node.
   * @param sets The grouping sets, each a tuple of grouping expressions.
   */
  constructor(sets: TupleNode[]) {
    super(GROUPING_SETS);
    this.sets = sets;
  }
}
