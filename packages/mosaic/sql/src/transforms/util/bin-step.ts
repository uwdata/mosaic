/** Numerical binning options. */
export interface BinOptions {
  /**
   * An exact binning step to use.
   */
  step?: number;
  /**
   * The desired number of binning steps. This value is a hint,
   * it does not guarantee an exact number of steps.
   */
  steps?: number;
  /**
   * A minimum binning step value.
   * No generated step can be less than this value.
   */
  minstep?: number;
  /**
   * A boolean flag (default true) indicating if bin extents should be snapped
   * to "nice" numbers such as multiples of 5 or 10.
   */
  nice?: boolean;
  /**
   * A number indicating the the logarithm base to use for automatic step size
   * determination. Defaults to base 10.
   */
  base?: number;
}

/**
 * Return a tolerance, in units of bin steps, that absorbs the floating point
 * error of dividing values within an extent by a bin step.
 * @param min The minimum value of the extent to bin.
 * @param max The maximum value of the extent to bin.
 * @param step The bin step interval.
 */
export function binTolerance(min: number, max: number, step: number) {
  const ratio = Math.max(Math.abs(min), Math.abs(max)) / step;
  // 2^-22 covers FLOAT columns, but grows to whole bins when values are large
  // relative to the step, so cap it without dropping below DOUBLE error (2^-50)
  return Math.max(ratio * 2 ** -50, Math.min(ratio * 2 ** -22, 1e-3));
}

/**
 * Generate a numeric binning scheme suitable for a histogram.
 * @param min The minimum value of the extent to bin.
 * @param max The maximum value of the extent to bin.
 * @param options Binning scheme options.
 */
export function binSpec(min: number, max: number, options: BinOptions) {
  let {
    step,
    steps = 25,
  } = options;
  const {
    minstep = 0,
    nice = true,
    base
  } = options;

  if (nice !== false) {
    // use span to determine step size
    const span = max - min;
    const logb = base ? Math.log(base) : Math.LN10;
    step = step || binStep(span, steps, minstep, logb);

    // adjust min/max relative to step
    const tol = binTolerance(min, max, step);
    min = Math.floor(min / step + tol) * step;
    max = Math.ceil(max / step - tol) * step;
    steps = Math.round((max - min) / step);
  } else if (step) {
    steps = (max - min) / step;
  } else {
    step = (max - min) / steps;
  }

  return { min, max, step, steps };
}

/**
 * Determine a bin step interval.
 * @param span The span from maximum to minimum value.
 * @param steps The approximate number of desired bins.
 * @param minstep The minimum acceptable bin step size.
 * @param logb The log base for determining orders of magnitude for step
 *  sizes. Defaults to log base 10 (`Math.LN10`). For example to use log
 *  base 2, provide the argument `Math.LN2` instead.
 * @returns The bin step interval (bin size).
 */
export function binStep(
  span: number,
  steps: number,
  minstep: number = 0,
  logb: number = Math.LN10
) {
  let v;

  // the span is typically a difference of rounded values, such as 0.4 - 0.3
  const tol = 1e-9;
  const level = Math.ceil(Math.log(steps) / logb);
  let step = Math.max(
    minstep,
    Math.pow(10, Math.round(Math.log(span) / logb) - level)
  );

  // increase step size if too many bins
  while (Math.ceil(span / step - tol) > steps) { step *= 10; }

  // decrease step size if allowed
  const div = [5, 2];
  for (let i = 0, n = div.length; i < n; ++i) {
    v = step / div[i];
    if (v >= minstep && span / v <= steps + tol) step = v;
  }

  return step;
}
