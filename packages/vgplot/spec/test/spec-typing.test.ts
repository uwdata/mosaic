/** Regression tests for (prior) edge cases in the typing that were not supported at runtime. */

import { describe, it, expectTypeOf } from 'vitest';

import type { AxisX, Line } from '../src/index.js';

// oxlint-disable-next-line typescript/no-explicit-any
type AnyObject = Partial<Record<string, any>>;

describe('TipOptions', () => {
  it('is not defined recursively', () => {
    const _markGood: AxisX = { mark: 'axisX', tip: { x: 'a', format: { x: '$Number' } } };

    const _markBad: AxisX = {
      mark: 'axisX',
      tip: {
        x: 'a',
        format: { x: '$Number' },
        // @ts-expect-error `tip.tip.tip.tip` is not allowed
        tip: { x: 'b', tip: { x: 'c', tip: { x: 'd', tip: { x: 'e', tip: { x: 'f' } } } } },
      },
    };

    expectTypeOf<Line>().toHaveProperty('tip');

    expectTypeOf<Line['tip']>().extract<AnyObject>().not.toHaveProperty('tip');
  });
});
