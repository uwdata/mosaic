import { expect, describe, it } from 'vitest';
import { bin1d, binDate, binHistogram, scaleTransform } from '../src/index.js';
import { binSpec } from '../src/transforms/util/bin-step.js';
import { queryFixture } from './util/validate.js';

describe('Binning transforms', () => {
  describe('bin1d', () => {
    it('scales values to bin units', async () => {
      await expect(bin1d('num1', 0, 50, 100))
        .toBeValidExpr('((("num1")::DOUBLE - 0) * (2)::DOUBLE)');

      await expect(bin1d('num1', 0, 50, 100, true))
        .toBeValidExpr('((50 - ("num1")::DOUBLE) * (2)::DOUBLE)');
    });

    it('maps an empty range to a constant bin', async () => {
      const expr = bin1d('v', 5, 5, 100);
      await expect(bin1d('num1', 5, 5, 100))
        .toBeValidExpr('((("num1")::DOUBLE - 5) * (0)::DOUBLE)');

      const rows = await queryFixture(
        `SELECT floor(${expr})::INTEGER AS b FROM (VALUES (5), (-1e12), (1e12), (NULL)) AS t(v)`
      );
      expect(rows.map(r => r.b)).toEqual([0, 0, 0, null]);
    });
  });

  describe('binHistogram', () => {
    it('creates linear bins', async () => {
      await expect(binHistogram('num1', [0, 100], { steps: 10 }))
        .toBeValidExpr('(10 * floor(("num1" / (10)::DOUBLE)))');

      await expect(binHistogram('num1', [0, 100], { step: 10 }))
        .toBeValidExpr('(10 * floor(("num1" / (10)::DOUBLE)))');

      await expect(binHistogram('num1', [0, 95], { step: 10 }))
        .toBeValidExpr('(10 * floor(("num1" / (10)::DOUBLE)))');

      await expect(binHistogram('num1', [50, 100], { step: 5 }))
        .toBeValidExpr('(50 + (5 * floor((("num1" - 50) / (5)::DOUBLE))))');

      await expect(binHistogram('num1', [0, 5], { steps: 10, minstep: 1 }))
        .toBeValidExpr('floor("num1")');
    });

    it('assigns values on bin edges to the bin they start', async () => {
      // [lo, hi, inv]: extent in integer step counts, with step = 1 / inv
      const cases = [
        [0, 100, 10], [3, 10, 10], [50, 100, 10], [-20, 17, 10],
        [0, 25, 5], [6, 12, 5], [0, 2000, 20], [7, 107, 100],
        [3800, 4200, 100], [-1001, -601, 1000], [0, 20, 4]
      ];
      for (const type of ['DOUBLE', 'FLOAT', 'DECIMAL(18,6)']) {
        for (const [lo, hi, inv] of cases) {
          const step = 1 / inv;
          const extent: [number, number] = [lo / inv, hi / inv];
          const x1 = binHistogram('v', extent, { step });
          const x2 = binHistogram('v', extent, { step, offset: 1 });
          const rows = await queryFixture(
            `SELECT k::INTEGER AS k, (${x1})::DOUBLE AS x1, (${x2})::DOUBLE AS x2
            FROM (SELECT k, (k::DOUBLE / ${inv})::${type} AS v FROM range(${lo}, ${hi + 1}) AS r(k))
            ORDER BY k`
          );
          const k = rows.map(r => Number(r.k));
          expect(rows.map(r => Math.round(Number(r.x1) * inv) - Number(r.k))).toEqual(k.map(() => 0));
          expect(rows.map(r => Math.round(Number(r.x2) * inv) - Number(r.k))).toEqual(k.map(() => 1));
        }
      }
    });

    it('keeps values below a bin edge in the lower bin', async () => {
      const expr = binHistogram('v', [0, 1], { step: 0.1 });
      const rows = await queryFixture(
        `SELECT ${expr} AS b FROM (VALUES (0.29999::DOUBLE), (0.69999::DOUBLE)) AS t(v)`
      );
      expect(rows.map(r => +Number(r.b).toPrecision(12))).toEqual([0.2, 0.6]);
    });

    it('bins values that are large relative to the step', async () => {
      for (const [lo, inv] of [[10000000, 10], [-1224200, 10000], [100000, 100]]) {
        const expr = binHistogram('v', [lo / inv, (lo + 100) / inv], { step: 1 / inv });
        for (const offset of [0, 0.5, 0.99]) {
          const rows = await queryFixture(
            `SELECT k::INTEGER AS k, ${expr} AS b
            FROM (SELECT k, (k + ${offset})::DOUBLE / ${inv} AS v FROM range(${lo}, ${lo + 101}) AS r(k))`
          );
          expect(rows.map(r => Math.round(Number(r.b) * inv) - Number(r.k)))
            .toEqual(rows.map(() => 0));
        }
      }
    });

    it('uses an exact step without nice extents', async () => {
      await expect(binHistogram('num1', [5, 26], { step: 10, nice: false }))
        .toBeValidExpr('(5 + (10 * floor((("num1" - 5) / (10)::DOUBLE))))');
    });

    it('assigns exact powers to log bins', async () => {
      for (const base of [2, 3, 5, 7, 10]) {
        const log = scaleTransform<number>({ type: 'log', base })!;
        const powers = Array.from({ length: 13 }, (_, i) => base ** i);
        const expr = binHistogram('v', [1, base ** 12], { step: 1 }, log);
        const rows = await queryFixture(
          `SELECT ${expr} AS b FROM (VALUES ${powers.map(v => `(${v}::DOUBLE)`).join(', ')}) AS t(v)`
        );
        expect(rows.map(r => Math.round(Number(r.b)))).toEqual(powers);
      }
    });

    it('creates non-linear bins', async () => {
      const log10 = scaleTransform<number>({ type: 'log', base: 10 })!;
      await expect(binHistogram('num1', [1, 1000], { steps: 5 }, log10))
        .toBeValidExpr('(10 ** floor(((sign("num1") * log(abs(nullif("num1", 0)))) + 7.152557373046875e-7)))');

      const log2 = scaleTransform<number>({ type: 'log', base: 2 })!;
      await expect(binHistogram('num1', [1, 64], { steps: 10 }, log2))
        .toBeValidExpr('(2 ** floor(((sign("num1") * (ln(abs(nullif("num1", 0))) / ln(2))) + 0.000001430511474609375)))');
    });

    it('creates log bins for values below one', async () => {
      const log10 = scaleTransform<number>({ type: 'log', base: 10 })!;
      const cases: [[number, number], number[], number[]][] = [
        [
          [0.001, 100],
          [0.004, 0.05, 0.3, 0.9, 1, 2, 7.5, 40, 99],
          [0.001, 0.01, 0.1, 0.1, 1, 1, 1, 10, 10]
        ],
        [
          [-100, -0.001],
          [-0.004, -0.05, -0.3, -0.9, -1, -2, -7.5, -40, -99],
          [-0.01, -0.1, -1, -1, -1, -10, -10, -100, -100]
        ]
      ];
      for (const [extent, values, bins] of cases) {
        const expr = binHistogram('v', extent, { steps: 5 }, log10);
        const rows = await queryFixture(
          `SELECT ${expr} AS b FROM (VALUES ${values.map(v => `(${v}::DOUBLE)`).join(', ')}) AS t(v)`
        );
        expect(rows.map(r => +Number(r.b).toPrecision(12))).toEqual(bins);
      }
    });

    it('handles degenerate span', async () => {
      await expect(binHistogram('num1', [1, 1])).toBeValidExpr('floor("num1")');
      await expect(binHistogram('num1', [1, 1], { offset: 1 })).toBeValidExpr('(1 + floor("num1"))');
    });
  });

  describe('binSpec', () => {
    it('does not add bins when the extent lies on bin edges', () => {
      for (const inv of [5, 10, 20, 100, 1000]) {
        const step = 1 / inv;
        for (let k = 1; k <= 400; ++k) {
          expect(binSpec(0, k / inv, { step }).steps).toBe(k);
          const { min, steps } = binSpec(k / inv, (k + 50) / inv, { step });
          expect([Math.round(min * inv), steps]).toEqual([k, 50]);
        }
      }
    });

    it('does not add bins for single precision extents', () => {
      for (let k = 1; k <= 400; ++k) {
        expect(binSpec(0, Math.fround(k / 10), { step: 0.1 }).steps).toBe(k);
        const { min } = binSpec(Math.fround(k / 10), k / 10 + 5, { step: 0.1 });
        expect(Math.round(min * 10)).toBe(k);
      }
    });

    it('covers extents that lie off bin edges', () => {
      const { min, max, steps } = binSpec(0.29995, 1.00005, { step: 0.1 });
      expect(min).toBeCloseTo(0.2);
      expect(max).toBeCloseTo(1.1);
      expect(steps).toBe(9);
    });

    it('selects steps independent of span rounding error', () => {
      expect(binSpec(0.3, 0.4, { steps: 10 }).step).toBeCloseTo(0.01);
      expect(binSpec(0.6, 1.1, { steps: 10 }).step).toBeCloseTo(0.05);
    });
  });

  describe('binDate', () => {
    const years: [Date, Date] = [new Date(2010, 0, 1), new Date(2020, 0, 1)];
    const months: [Date, Date] = [new Date(2010, 0, 1), new Date(2012, 0, 1)];
    const days: [Date, Date] = [new Date(2010, 0, 1), new Date(2010, 0, 10)];

    it('supports explicit time intervals', async () => {
      await expect(binDate('ts1', years, { interval: 'year', step: 2 }))
        .toBeValidExpr('time_bucket(INTERVAL \'2 year\', "ts1")');

      await expect(binDate('ts1', years, { interval: 'month', step: 6 }))
        .toBeValidExpr('time_bucket(INTERVAL \'6 month\', "ts1")');

      await expect(binDate('ts1', months, { interval: 'month', step: 1 }))
        .toBeValidExpr('time_bucket(INTERVAL \'1 month\', "ts1")');

      await expect(binDate('ts1', months, { interval: 'month', step: 3 }))
        .toBeValidExpr('time_bucket(INTERVAL \'3 month\', "ts1")');

      await expect(binDate('ts1', days, { interval: 'day', step: 2 }))
        .toBeValidExpr('time_bucket(INTERVAL \'2 day\', "ts1")');

      await expect(binDate('ts1', days, { interval: 'hour', step: 12 }))
        .toBeValidExpr('time_bucket(INTERVAL \'12 hour\', "ts1")');

      await expect(binDate('ts1', [10, 20], { interval: 'millisecond', step: 10 }))
        .toBeValidExpr('time_bucket(INTERVAL \'10 millisecond\', "ts1")');

      await expect(binDate('ts1', [0.1, 0.2], { interval: 'microsecond', step: 10 }))
        .toBeValidExpr('time_bucket(INTERVAL \'10 microsecond\', "ts1")');
    });

    it('infers time intervals with steps', async () => {
      await expect(binDate('ts1', years, { steps: 11 }))
        .toBeValidExpr('time_bucket(INTERVAL \'1 year\', "ts1")');

      await expect(binDate('ts1', years, { steps: 30 }))
        .toBeValidExpr('time_bucket(INTERVAL \'3 month\', "ts1")');

      await expect(binDate('ts1', months, { steps: 25 }))
        .toBeValidExpr('time_bucket(INTERVAL \'1 month\', "ts1")');

      await expect(binDate('ts1', months, { steps: 100 }))
        .toBeValidExpr('time_bucket(INTERVAL \'7 day\', "ts1")');

      await expect(binDate('ts1', days, { steps: 10 }))
        .toBeValidExpr('time_bucket(INTERVAL \'1 day\', "ts1")');

      await expect(binDate('ts1', days, { steps: 20 }))
        .toBeValidExpr('time_bucket(INTERVAL \'12 hour\', "ts1")');

      await expect(binDate('ts1', [10, 20], { steps: 10 }))
        .toBeValidExpr('time_bucket(INTERVAL \'1 millisecond\', "ts1")');

      await expect(binDate('ts1', [0.1, 0.2], { steps: 10 }))
        .toBeValidExpr('time_bucket(INTERVAL \'10 microsecond\', "ts1")');
    });

    it('infers time intervals', async () => {
      await expect(binDate('ts1', years))
        .toBeValidExpr('time_bucket(INTERVAL \'3 month\', "ts1")');

      await expect(binDate('ts1', months))
        .toBeValidExpr('time_bucket(INTERVAL \'1 month\', "ts1")');

      await expect(binDate('ts1', days))
        .toBeValidExpr('time_bucket(INTERVAL \'6 hour\', "ts1")');

      await expect(binDate('ts1', [1e7, 2e7]))
        .toBeValidExpr('time_bucket(INTERVAL \'5 minute\', "ts1")');

      await expect(binDate('ts1', [1e5, 2e5]))
        .toBeValidExpr('time_bucket(INTERVAL \'5 second\', "ts1")');

      await expect(binDate('ts1', [0, 100]))
        .toBeValidExpr('time_bucket(INTERVAL \'5 millisecond\', "ts1")');

      await expect(binDate('ts1', [0, 0.1]))
        .toBeValidExpr('time_bucket(INTERVAL \'5 microsecond\', "ts1")');
    });

    it('handles degenerate span', async () => {
      await expect(binDate('ts1', [1, 1]))
        .toBeValidExpr('time_bucket(INTERVAL \'1 day\', "ts1")');
      await expect(binDate('ts1', [1, 1], { offset: 1 }))
        .toBeValidExpr('(time_bucket(INTERVAL \'1 day\', "ts1") + INTERVAL \'1 day\')');
    });

    it('supports negative offsets', async () => {
      await expect(binDate('ts1', days, { interval: 'day', offset: -1 }))
        .toBeValidExpr('(time_bucket(INTERVAL \'1 day\', "ts1") + INTERVAL \'-1 day\')');
    });
  });
});
