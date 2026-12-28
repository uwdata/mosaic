import { FIELD } from '../constants.js';
import { ExprNode } from './node.js';

/**
 * Access to a named field of a value, as in `(expr).field`: a field of
 * a struct, a key of a map or JSON value, or a member of a union.
 */
export class FieldNode extends ExprNode {
  /** The expression to read the field from. */
  readonly expr: ExprNode;
  /** The field name, held as-is, without quotes. */
  readonly field: string;

  /**
   * Instantiate a field access node.
   * @param expr The expression to read the field from.
   * @param field The field name.
   */
  constructor(expr: ExprNode, field: string) {
    super(FIELD);
    this.expr = expr;
    this.field = field;
  }
}
