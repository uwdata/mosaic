import { expect, describe, it } from 'vitest';
import { Decimal, add, bitNot, clickHouseCodeGenerator, decimal, deepClone, literal } from '../src/index.js';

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
  });

  it('handles big integers for ClickHouse', () => {
    const gen = clickHouseCodeGenerator;
    expect(literal(2n ** 63n).toString(gen)).toBe('9223372036854775808');
    expect(literal(-(2n ** 63n)).toString(gen)).toBe('-9223372036854775808');
    expect(literal(2n ** 64n).toString(gen)).toBe('toInt128(\'18446744073709551616\')');
    expect(literal(-(2n ** 63n) - 1n).toString(gen)).toBe('toInt128(\'-9223372036854775809\')');
    expect(literal(2n ** 127n).toString(gen))
      .toBe('toInt256(\'170141183460469231731687303715884105728\')');
    expect(literal(2n ** 256n - 1n).toString(gen)).toBe(`toUInt256('${2n ** 256n - 1n}')`);
    expect(() => literal(2n ** 256n).toString(gen)).toThrow();
    expect(() => literal(-(2n ** 255n) - 1n).toString(gen)).toThrow();
    expect(bitNot(literal(5n)).toString(gen)).toBe('bitNot(5)');
  });

  it('handles decimals', async () => {
    await expect(decimal('1.50')).toBeValidExpr('1.50');
    await expect(literal(new Decimal('-0.0'))).toBeValidExpr('-0.0');
    await expect(add(decimal('.5'), decimal('123456789012345678901234567.89')))
      .toBeValidExpr('(.5 + 123456789012345678901234567.89)');
    expect(decimal('1.50').value).toBeInstanceOf(Decimal);
    expect(+(decimal('1.50').value as Decimal)).toBe(1.5);
    expect(`${deepClone(decimal('1.50'))}`).toBe('1.50');
  });

  it('handles decimals for ClickHouse', () => {
    const gen = clickHouseCodeGenerator;
    expect(decimal('1.50').toString(gen)).toBe('CAST(\'1.50\' AS Decimal(3, 2))');
    expect(decimal('-.5').toString(gen)).toBe('CAST(\'-0.5\' AS Decimal(1, 1))');
    expect(decimal('+1.').toString(gen)).toBe('CAST(\'1\' AS Decimal(1, 0))');
    expect(decimal('007.100').toString(gen)).toBe('CAST(\'7.100\' AS Decimal(4, 3))');
    expect(decimal('0').toString(gen)).toBe('CAST(\'0\' AS Decimal(1, 0))');
    expect(decimal('0.00').toString(gen)).toBe('CAST(\'0.00\' AS Decimal(2, 2))');
    expect(() => decimal('1'.repeat(77)).toString(gen)).toThrow();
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

  it('handles arrays and plain objects', () => {
    expect(`${literal([1, [true], null])}`).toBe('[1, [TRUE], NULL]');
    expect(`${literal({ a: 1, "b'c": {} })}`).toBe("{'a': 1, 'b''c': {}}");
  });
});
