import { POSITIONAL_REF } from '../constants.js';
import { ExprNode } from './node.js';

export class PositionalRefNode extends ExprNode {
  /**
   * The 1-based column position. A position too large for a number
   * to hold exactly may be a bigint.
   */
  readonly index: number | bigint;

  /**
   * Instantiate a positional column reference (#n) node. Within ORDER BY
   * clauses, positional references refer to select clause columns.
   * Elsewhere, they refer to columns of the FROM clause relation.
   * @param index The 1-based column position.
   */
  constructor(index: number | bigint) {
    super(POSITIONAL_REF);
    this.index = index;
  }
}
