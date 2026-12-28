import type { ExprNode } from '../ast/node.js';
import type { ExprValue } from '../types.js';
import { float64 } from '../functions/cast.js';
import { floor } from '../functions/numeric.js';
import { add, div, mul, sub } from '../functions/operators.js';
import { binSpec, binTolerance } from './util/bin-step.js';
import { Scale, scaleTransform } from './scales.js';

export interface BinHistogramOptions {
  /** An exact binning step to use. */
  step?: number;
  /**
   * The desired number of binning steps. This value is a hint,
   * it does not guarantee an exact number of steps.
   */
  steps?: number;
  /**
   * A minimum binning step value. No generated
   * step can be less than this value.
   */
  minstep?: number;
  /**
   * A boolean flag (default true) indicating if bin extents should be
   * snapped to "nice" numbers such as multiples of 5 or 10.
   */
  nice?: boolean;
  /**
   * The number of bin steps (default 0) by which to offset the result.
   */
  offset?: number;
}

/**
 * Return a SQL expression for histogram bins.
 * @param field The column or expression to bin.
 * @param extent The min/max extent over which to bin.
 * @param options Binning options.
 * @param transform Scale transforms to apply to create
 *  (potentially non-linear) binning intervals.
 * @returns The resulting SQL expression
 */
export function binHistogram(
  field: ExprValue,
  extent: [number, number],
  options: BinHistogramOptions = {},
  transform: Scale<number> = scaleTransform({ type: 'linear' })!
): ExprNode {
  const [min, max] = extent;
  const { offset = 0 } = options;

  // handle degenerate extent
  if (max === min) return offset ? add(offset, floor(field)) : floor(field);

  const { apply, sqlApply, sqlInvert } = transform.domain
    ? transform
    : scaleTransform<number>({ ...transform, domain: extent });
  const b = binSpec(apply(min), apply(max), options);
  const col = sqlApply(field);
  const alpha = b.step || 1;
  const exact = (transform.type === 'linear' || transform.type === 'identity')
    && Number.isInteger(alpha) && Number.isInteger(b.min);

  let expr = b.min === 0 ? col : sub(col, b.min);
  if (alpha !== 1) expr = div(expr, float64(alpha));
  // values on a bin edge can divide to just under an integer (0.3 / 0.1 < 3)
  if (!exact) expr = add(expr, binTolerance(b.min, b.max, alpha));
  // add offset *after* floor to dodge nasty floating point nuances
  expr = offset ? add(offset, floor(expr)) : floor(expr);
  if (alpha !== 1) expr = mul(alpha, expr);
  if (b.min !== 0) expr = add(b.min, expr);
  return sqlInvert(expr);
}
