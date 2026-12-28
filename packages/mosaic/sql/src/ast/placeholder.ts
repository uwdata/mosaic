import { PLACEHOLDER } from '../constants.js';
import { ExprNode } from './node.js';

export class PlaceholderNode extends ExprNode {
  /**
   * The parameter: a 1-based position for a numbered parameter (`$1`),
   * or a name for a named parameter (`$name`).
   */
  readonly param: number | string;

  /**
   * Instantiate a placeholder node for a prepared statement parameter,
   * whose value is given when the query is run. Unlike a `ParamNode`,
   * no value is written into the query text.
   * @param param The 1-based position of a numbered parameter,
   *  or the name of a named parameter.
   */
  constructor(param: number | string) {
    super(PLACEHOLDER);
    this.param = param;
  }
}
