import { expect, describe, it } from 'vitest';
import { Decimal, add, clickHouseCodeGenerator, decimal, deepClone, literal } from '../src/index.js';

describe('literal', () => {
  it('handles nulls', () => {
    expect(`${literal(null)}`).toBe('NULL');
    expect(`${literal(undefined)}`).toBe('NULL');
  });

  it('handles strings', () => {
    expect(`${literal('foo')}`).toBe('\'foo\'');
  });

  it('handles big integers', async () => {
    expect(`${literal(12345678901n)}`).toBe('12345678901');
    expect(`${literal(-(2n ** 127n))}`).toBe('-170141183460469231731687303715884105728');
    await expect(literal(2n ** 63n)).toBeValidExpr('9223372036854775808');
    expect(literal(2n ** 63n).toString(clickHouseCodeGenerator)).toBe('9223372036854775808');
  });

  it('handles decimals', async () => {
    await expect(decimal('1.50')).toBeValidExpr('1.50');
    await expect(literal(new Decimal('-0.0'))).toBeValidExpr('-0.0');
    await expect(add(decimal('.5'), decimal('123456789012345678901234567.89')))
      .toBeValidExpr('(.5 + 123456789012345678901234567.89)');
    expect(decimal('1.50').toString(clickHouseCodeGenerator)).toBe('1.50');
    expect(decimal('1.50').value).toBeInstanceOf(Decimal);
    expect(+(decimal('1.50').value as Decimal)).toBe(1.5);
    expect(`${deepClone(decimal('1.50'))}`).toBe('1.50');
  });

  it('accepts only digits as a decimal', () => {
    for (const text of ['', '.', '1e3', '1.2.3', '1; DROP TABLE t', '1 + 1', 'NaN', ' 1', '0x1f', '1_000']) {
      expect(() => new Decimal(text), text).toThrow();
    }
    // @ts-expect-error a decimal is given as a string
    expect(() => new Decimal(1.5)).toThrow();
    for (const text of ['0', '-1', '+1.', '.5', '007.100']) {
      expect(new Decimal(text).text).toBe(text);
    }
  });

  it('handles numbers', () => {
    expect(`${literal(-0)}`).toBe('0');
    expect(`${literal(1.2)}`).toBe('1.2');
    expect(`${literal(1e-5)}`).toBe('0.00001');
    expect(`${literal(1e-9)}`).toBe('1e-9');
    expect(`${literal(NaN)}`).toBe('NULL');
  });

  it('handles bigints', () => {
    expect(`${literal(1n)}`).toBe('1');
    expect(`${literal(12345678901234567890n)}`).toBe('12345678901234567890');
  });

  it('handles booleans', () => {
    expect(`${literal(true)}`).toBe('TRUE');
    expect(`${literal(false)}`).toBe('FALSE');
  });

  it('handles dates and timestamps', () => {
    const d = new Date(2010, 2, 3, 4, 5, 6);
    expect(`${literal(d)}`).toBe(`epoch_ms(${+d})`);
    expect(`${literal(new Date(Date.UTC(2000, 0, 1)))}`).toBe('DATE \'2000-01-01\'');
    expect(`${literal(new Date(NaN))}`).toBe('NULL');
  });

  it('handles regular expressions', () => {
    expect(`${literal(/\w+/)}`).toBe('\'\\w+\'');
  });
});
