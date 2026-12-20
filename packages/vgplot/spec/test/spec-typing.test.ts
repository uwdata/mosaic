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
        // An error should be here once fixed
        tip: { x: 'b', tip: { x: 'c', tip: { x: 'd', tip: { x: 'e', tip: { x: 'f' } } } } },
      },
    };

    expectTypeOf<Line>().toHaveProperty('tip');

    // @ts-expect-error Fix the bug and this will be unused
    expectTypeOf<Line['tip']>().extract<AnyObject>().not.toHaveProperty('tip');
  });
});
