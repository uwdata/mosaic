import type { ExprVarArgs, OrderByExpr } from '../types.js';
import type { WindowFrameNode } from './window-frame.js';
import { AGGREGATE } from '../constants.js';
import { asVerbatim } from '../util/ast.js';
import { nodeList } from '../util/function.js';
import { isString } from '../util/type-check.js';
import { ExprNode } from './node.js';
import { WindowNode } from './window.js';

export class AggregateNode extends ExprNode {
  /** The aggregate function name. */
  readonly name: string;
  /** The aggregate function arguments. */
  readonly args: ExprNode[];
  /** The distinct flag. */
  readonly isDistinct: boolean;
  /** Filter criteria. */
  readonly filter: ExprNode | null;
  /** Order by expression for order-sensitive aggregates. */
  readonly order: ExprNode[];
  /**
   * The catalog and schema that qualify the function name, outermost
   * first. Empty for a function called by name alone.
   */
  readonly qualifier: string[];
  /**
   * Flag to return the intermediate state of the aggregate, not its final
   * value, written `EXPORT_STATE`. The states of the same aggregate can
   * later be combined and finalized.
   */
  readonly exportState: boolean;

  /**
   * Instantiate an aggregate function node.
   * @param name The aggregate function name.
   * @param args The aggregate function arguments.
   * @param distinct The distinct flag.
   * @param filter Filter expression.
   * @param argOrder Order by expression.
   * @param qualifier The catalog and schema that qualify the function
   *  name, outermost first.
   * @param exportState Flag to return the intermediate aggregate state.
   */
  constructor(
    name: string,
    args: ExprNode[],
    distinct: boolean = false,
    filter: ExprNode | null = null,
    argOrder: OrderByExpr = [],
    qualifier: string[] = [],
    exportState: boolean = false
  ) {
    super(AGGREGATE);
    if (distinct && args.length === 0) {
      throw new Error(`A DISTINCT ${name} aggregate requires an argument; use count() without distinct to count all rows.`);
    }
    this.name = name;
    this.args = args;
    this.isDistinct = distinct;
    this.filter = filter;
    this.order = nodeList([argOrder]);
    this.qualifier = qualifier;
    this.exportState = exportState;
  }

  /**
   * Return a new derived aggregate over distinct values.
   * @param isDistinct The distinct flag.
   * @returns A new aggregate node.
   */
  distinct(isDistinct: boolean = true) {
    return new AggregateNode(this.name, this.args, isDistinct, this.filter, this.order, this.qualifier, this.exportState);
  }

  /**
   * Return a new derived aggregate function that filters values.
   * @param The filter expression.
   * @returns A new aggregate node.
   */
  where(filter: ExprNode | string) {
    if (isString(filter)) filter = asVerbatim(filter);
    return new AggregateNode(this.name, this.args, this.isDistinct, filter, this.order, this.qualifier, this.exportState);
  }

  /**
   * Return a new derived aggregate function that sorts values prior to aggregation.
   * @param order The order by expression.
   * @returns A new aggregate node.
   */
  argOrder(order: OrderByExpr) {
    return new AggregateNode(this.name, this.args, this.isDistinct, this.filter, order, this.qualifier, this.exportState);
  }

  /**
   * Return a new window function over this aggregate.
   * @returns A new window node.
   */
  window() {
    return new WindowNode(this);
  }

  /**
   * Return a new window function over this aggregate with the given partitions.
   * @param expr The partition by criteria.
   * @returns A new window node.
   */
  partitionby(...expr: readonly ExprVarArgs[]) {
    return this.window().partitionby(...expr);
  }

  /**
   * Return a new window function over this aggregate with the given ordering.
   * @param expr The order by criteria.
   * @returns A new window node.
   */
  orderby(...expr: readonly ExprVarArgs[]) {
    return this.window().orderby(...expr);
  }

  /**
   * Return a new window function over this aggregate with the given frame.
   * @param framedef The window frame definition.
   * @returns A new window node.
   */
  frame(framedef: WindowFrameNode) {
    return this.window().frame(framedef);
  }
}

/**
 * Check if a function name corresponds to an aggregate function.
 * @param name The function name to check
 * @returns True if a known aggregate function, false otherwise.
 */
export function isAggregateFunction(name: string) {
  return aggregateNames.includes(name.toLowerCase());
}

/**
 * An array of known aggregate function names.
 * From https://duckdb.org/docs/sql/functions/aggregates.html, plus
 * aggregates of the `datasketches` extension.
 */
export const aggregateNames = [
  'any_value',
  'approx_count_distinct',
  'approx_quantile',
  'approx_top_k',
  'arbitrary',
  'arg_max',
  'arg_max_null',
  'arg_max_nulls_last',
  'arg_min',
  'arg_min_null',
  'arg_min_nulls_last',
  'argmax',
  'argmin',
  'array_agg',
  'avg',
  'bit_and',
  'bit_or',
  'bit_xor',
  'bitstring_agg',
  'bool_and',
  'bool_or',
  'corr',
  'count',
  'countif',
  'count_if',
  'count_star',
  'covar_pop',
  'covar_samp',
  'datasketch_cpc',
  'datasketch_cpc_union',
  'datasketch_frequent_items',
  'datasketch_hll',
  'datasketch_hll_union',
  'datasketch_kll',
  'datasketch_quantiles',
  'datasketch_req',
  'datasketch_tdigest',
  'datasketch_theta',
  'entropy',
  'favg',
  'first',
  'fsum',
  'geomean',
  'geometric_mean',
  'group_concat',
  'histogram',
  'histogram_exact',
  'histogram_values',
  'kahan_sum',
  'kurtosis_pop',
  'kurtosis',
  'last',
  'list',
  'listagg',
  'lttb',
  'mad',
  'max',
  'max_by',
  'mean',
  'median',
  'min',
  'min_by',
  'mode',
  'product',
  'quantile',
  'quantile_cont',
  'quantile_disc',
  'regr_avgx',
  'regr_avgy',
  'regr_count',
  'regr_intercept',
  'regr_r2',
  'regr_sxx',
  'regr_sxy',
  'regr_syy',
  'regr_slope',
  'reservoir_quantile',
  'sem',
  'skewness',
  'stddev',
  'stddev_pop',
  'stddev_samp',
  'string_agg',
  'sum',
  'sumkahan',
  'variance',
  'variant_group_object',
  'var_pop',
  'var_samp',
  'weighted_avg'
];
