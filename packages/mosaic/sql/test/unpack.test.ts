import { expect, describe, it } from 'vitest';
import { columns as collect } from './util/columns.js';
import { queryFixture } from './util/validate.js';
import { add, cast, clickHouseCodeGenerator, columns, deepClone, greatest, list, Query, star, unpack, UnpackNode } from '../src/index.js';

describe('unpack', () => {
  const sel = columns(['num1', 'num2']);

  it('unpacks expressions over COLUMNS', async () => {
    await expect(greatest(unpack(add(sel, 1))))
      .toBeValidExpr('greatest(UNPACK((COLUMNS([\'num1\', \'num2\']) + 1)))');
    await expect(list([unpack(cast(columns(star()), 'VARCHAR')), 'x']))
      .toBeValidExpr('[UNPACK((COLUMNS(*))::VARCHAR), \'x\']');
  });

  it('prints any expression, though DuckDB only binds one over COLUMNS', () => {
    expect(`${unpack('lst2')}`).toBe('UNPACK("lst2")');
    expect(`${list([unpack(list([1, 2])), 3])}`).toBe('[UNPACK([1, 2]), 3]');
    expect(`${unpack(list([unpack(sel), 0]))}`)
      .toBe('UNPACK([UNPACK(COLUMNS([\'num1\', \'num2\'])), 0])');
  });

  it('spreads its columns into a list', async () => {
    const q = Query
      .select({ x: list([unpack(add(columns(['a', 'b']), 1)), 0]) })
      .from(Query.select({ a: 1, b: 2 }));
    expect(await queryFixture(`${q}`)).toStrictEqual([{ x: [2, 3, 0] }]);
  });

  it('holds its expression in the tree', () => {
    const expr = unpack(add(sel, 'flag1'));
    expect(collect(expr)).toStrictEqual(['num1', 'num2', 'flag1']);
    const clone = deepClone(expr);
    expect(clone).toBeInstanceOf(UnpackNode);
    expect(clone.expr).not.toBe(expr.expr);
    expect(`${clone}`).toBe(`${expr}`);
  });

  it('is not supported for ClickHouse', () => {
    expect(() => clickHouseCodeGenerator.toString(unpack('a')))
      .toThrow(/UNPACK is not supported/);
  });
});
