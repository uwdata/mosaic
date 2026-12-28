import { expect, describe, it } from 'vitest';
import { columns } from './util/columns.js';
import { queryFixture } from './util/validate.js';
import { add, cast, deepClone, eq, PlaceholderNode, placeholder, Query, subscript } from '../src/index.js';

describe('placeholder', () => {
  it('generates numbered parameters', () => {
    expect(`${placeholder(1)}`).toBe('$1');
    expect(`${add(placeholder(2), 1)}`).toBe('($2 + 1)');
    expect(`${cast(placeholder(1), 'INTEGER')}`).toBe('($1)::INTEGER');
    expect(`${subscript(placeholder(1), 1)}`).toBe('$1[1]');
  });

  it('generates named parameters', () => {
    expect(`${placeholder('limit')}`).toBe('$"limit"');
    expect(`${placeholder('a "b"')}`).toBe('$"a ""b"""');
    // a name made of digits is still a name
    expect(`${placeholder('1')}`).toBe('$"1"');
  });

  it('rejects positions that are not positive integers', () => {
    expect(() => placeholder(0)).toThrow(/positive integer/);
    expect(() => placeholder(-1)).toThrow(/positive integer/);
    expect(() => placeholder(1.5)).toThrow(/positive integer/);
  });

  it('generates queries that DuckDB can prepare and run', async () => {
    const numbered = Query.select({ x: add(placeholder(1), placeholder(2)) })
      .from('t1')
      .where(eq('num1', placeholder(1)))
      .limit(placeholder(3));
    expect(`${numbered}`).toBe(
      'SELECT ($1 + $2) AS "x" FROM "t1" WHERE ("num1" = $1) LIMIT $3'
    );
    await queryFixture(`PREPARE numbered AS ${numbered}`);
    await queryFixture('EXECUTE numbered(1, 2, 3)');

    const named = Query.select({ x: add(placeholder('a'), placeholder('B c')) });
    expect(`${named}`).toBe('SELECT ($"a" + $"B c") AS "x"');
    await queryFixture(`PREPARE named AS ${named}`);
    expect(await queryFixture('EXECUTE named(a := 1, "B c" := 2)'))
      .toStrictEqual([{ x: 3 }]);
  });

  it('references no columns', () => {
    expect(columns(add(placeholder(1), 'num1'))).toStrictEqual(['num1']);
  });

  it('supports cloning', () => {
    const clone = deepClone(placeholder('name'));
    expect(clone).toBeInstanceOf(PlaceholderNode);
    expect(clone.param).toBe('name');
    expect(`${clone}`).toBe('$"name"');
  });
});
