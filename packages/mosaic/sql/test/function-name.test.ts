import { expect, describe, it } from 'vitest';
import { AggregateNode, FunctionNode, WindowFunctionNode, clickHouseCodeGenerator, coalesce, column, literal, nullif, sum } from '../src/index.js';

const call = (name: string, ...args: unknown[]) =>
  new FunctionNode(name, args.map(arg => typeof arg === 'string' ? column(arg) : literal(arg)));

describe('function names', () => {
  it('are written as they are when DuckDB reads them so', async () => {
    await expect(call('abs', 'num1')).toBeValidExpr('abs("num1")');
    expect(`${call('ST_AsGeoJSON', 'g')}`).toBe('ST_AsGeoJSON("g")');
    expect(`${sum('num1')}`).toBe('sum("num1")');
    // keywords that are also plain function calls
    await expect(call('left', 'txt1', 2)).toBeValidExpr('left("txt1", 2)');
    await expect(call('replace', 'txt1', 'txt1', 'txt2'))
      .toBeValidExpr('replace("txt1", "txt1", "txt2")');
    await expect(coalesce('num1', 0)).toBeValidExpr('coalesce("num1", 0)');
    expect(`${call('grouping', 'a')}`).toBe('grouping("a")');
    await expect(nullif('num1', 0)).toBeValidExpr('nullif("num1", 0)');
    await expect(call('substring', 'txt1', 1, 2)).toBeValidExpr('substring("txt1", 1, 2)');
    await expect(call('trim', 'txt1')).toBeValidExpr('trim("txt1")');
  });

  it('are quoted when not a plain identifier', async () => {
    await expect(call('+', 'num1', 'num2')).toBeValidExpr('"+"("num1", "num2")');
    await expect(call('~~', 'txt1', 'txt2')).toBeValidExpr('"~~"("txt1", "txt2")');
    expect(`${call('my macro', 'a')}`).toBe('"my macro"("a")');
    expect(`${call('say "hi"')}`).toBe('"say ""hi"""()');
    expect(`${call('1st', 'a')}`).toBe('"1st"("a")');
  });

  it('are quoted when a keyword that is not a function call', async () => {
    // POSITION(x IN y) is syntax, "position"(y, x) is the function
    await expect(call('position', 'txt1', 'txt2')).toBeValidExpr('"position"("txt1", "txt2")');
    expect(`${call('select', 'a')}`).toBe('"select"("a")');
    expect(`${call('NOT', 'a')}`).toBe('"NOT"("a")');
    expect(`${call('columns', 'a')}`).toBe('"columns"("a")');
    expect(`${call('decimal', 'a')}`).toBe('"decimal"("a")');
    // special syntax unless given arguments
    expect(`${call('substring')}`).toBe('"substring"()');
    expect(`${call('coalesce')}`).toBe('"coalesce"()');
    expect(`${call('nullif', 'a')}`).toBe('"nullif"("a")');
  });

  it('are read as qualified names when dotted', async () => {
    await expect(call('main.abs', 'num1')).toBeValidExpr('main.abs("num1")');
    await expect(call('system.main.abs', 'num1')).toBeValidExpr('system.main.abs("num1")');
    expect(`${call('my schema.my macro', 'a')}`).toBe('"my schema"."my macro"("a")');
    expect(`${call('left.position', 'a')}`).toBe('"left"."position"("a")');
    expect(`${call('..', 'a')}`).toBe('".."("a")');
  });

  it('are quoted for aggregate and window functions', () => {
    expect(`${new AggregateNode('my agg', [column('a')])}`).toBe('"my agg"("a")');
    expect(`${new AggregateNode('all', [column('a')])}`).toBe('"all"("a")');
    // @ts-expect-error not a built-in window function name
    expect(`${new WindowFunctionNode('my win', [column('a')])}`).toBe('"my win"("a")');
  });

  it('are written as given for ClickHouse', () => {
    expect(call('position', 'a', 'b').toString(clickHouseCodeGenerator)).toBe('position("a", "b")');
  });
});
