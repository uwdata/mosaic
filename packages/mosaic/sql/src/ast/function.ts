import { FUNCTION } from '../constants.js';
import { ExprNode } from './node.js';

export class FunctionNode extends ExprNode {
  /** The function name. */
  readonly name: string;
  /** The function arguments. */
  readonly args: ExprNode[];
  /**
   * The catalog and schema that qualify the function name, outermost
   * first. Empty for a function called by name alone.
   */
  readonly qualifier: string[];

  /**
   * Instantiate a function node.
   * @param name The function name.
   * @param args The function arguments.
   * @param qualifier The catalog and schema that qualify the function
   *  name, outermost first.
   */
  constructor(name: string, args: ExprNode[] = [], qualifier: string[] = []) {
    super(FUNCTION);
    this.name = name;
    this.args = args;
    this.qualifier = qualifier;
  }
}
