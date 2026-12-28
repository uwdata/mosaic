import { CAST } from '../constants.js';
import { ExprNode } from './node.js';
import type { DataTypeNode } from './type.js';

export class CastNode extends ExprNode {
  /** The expression to type cast. */
  readonly expr: ExprNode;
  /**
   * The type to cast to: a type node, or a string that is written
   * to the query as-is.
   */
  readonly cast: string | DataTypeNode;
  /** Flag indicating a TRY_CAST that returns NULL on failure. */
  readonly isTry: boolean;

  /**
   * Instantiate a cast node.
   * @param expr The expression to type cast.
   * @param type The type to cast to.
   * @param isTry Flag indicating a TRY_CAST that returns NULL on failure.
   */
  constructor(expr: ExprNode, type: string | DataTypeNode, isTry: boolean = false) {
    super(CAST);
    this.expr = expr;
    this.cast = type;
    this.isTry = isTry;
  }
}
