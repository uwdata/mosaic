import { UNPACK } from '../constants.js';
import { ExprNode } from './node.js';

export class UnpackNode extends ExprNode {
  /** The expression to unpack, typically one over COLUMNS. */
  readonly expr: ExprNode;

  /**
   * Instantiate an UNPACK node, which spreads the entries of its
   * expression into the argument list or list literal that contains it.
   * @param expr The expression to unpack.
   */
  constructor(expr: ExprNode) {
    super(UNPACK);
    this.expr = expr;
  }
}
