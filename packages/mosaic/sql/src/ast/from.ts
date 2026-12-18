import type { SampleClauseNode } from './sample.js';
import { FROM_CLAUSE } from '../constants.js';
import { SQLNode } from './node.js';

/**
 * AST node corresponding to a table source which can appear
 * within a SQL `FROM` clause.
 */
export class FromNode extends SQLNode {
}

export class FromClauseNode extends FromNode {
  /** The from expression. */
  readonly expr: SQLNode;
  /** The output name. */
  readonly alias?: string;
  /** The column names aliases. */
  readonly columnNames?: string[];
  /** The table sample. */
  readonly sample?: SampleClauseNode;
  /**
   * Flag to add a column that numbers the rows of a table function from 1,
   * written `WITH ORDINALITY`.
   */
  readonly withOrdinality: boolean;

  /**
   * Instantiate a from clause node.
   * @param expr The from expression.
   * @param alias The output name.
   * @param sample The table sample.
   * @param columnNames The column names aliases (if any).
   * @param withOrdinality Flag to add a column that numbers the rows of a
   *  table function.
   */
  constructor(
    expr: SQLNode,
    alias?: string,
    sample?: SampleClauseNode,
    columnNames: string[] = [],
    withOrdinality: boolean = false
  ) {
    super(FROM_CLAUSE);
    this.expr = expr;
    this.alias = alias;
    this.columnNames = columnNames;
    this.sample = sample;
    this.withOrdinality = withOrdinality;
  }

  /**
   * Create a new from clause node that uses the given alias.
   * @param string alias
   */
  as(alias: string) {
    return new FromClauseNode(this.expr, alias, this.sample, this.columnNames, this.withOrdinality);
  }
}
