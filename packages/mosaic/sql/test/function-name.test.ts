import { expect, describe, it } from 'vitest';
import { type ExprNode, type LiteralValue, AggregateNode, FunctionNode, WindowFunctionNode, clickHouseCodeGenerator, coalesce, column, literal, nullif, sum } from '../src/index.js';

const call = (name: string, ...args: LiteralValue[]) =>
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

  it('are written after a catalog and schema qualifier', async () => {
    const q = (qualifier: string[], name = 'abs') =>
      new FunctionNode(name, [column('num1')], qualifier);
    await expect(q(['main'])).toBeValidExpr('main.abs("num1")');
    await expect(q(['system', 'main'])).toBeValidExpr('system.main.abs("num1")');
    expect(`${q(['my schema'], 'my macro')}`).toBe('"my schema"."my macro"("num1")');
    expect(`${q(['left'], 'position')}`).toBe('"left"."position"("num1")');
    // with a qualifier, the name is a single part
    expect(`${q(['s'], 'a.b')}`).toBe('s."a.b"("num1")');
    expect(q([]).qualifier).toStrictEqual([]);
    expect(`${q([])}`).toBe('abs("num1")');

    const agg = new AggregateNode('sum', [column('num1')], false, null, [], ['main']);
    await expect(agg).toBeValidExpr('main.sum("num1")');
    // derived aggregates keep the qualifier
    expect(`${agg.distinct()}`).toBe('main.sum(DISTINCT "num1")');
    expect(agg.where(column('num2')).qualifier).toStrictEqual(['main']);
    expect(agg.argOrder('num2').qualifier).toStrictEqual(['main']);

    const win = new WindowFunctionNode('row_number', [], false, [], ['main']);
    expect(`${win}`).toBe('main.row_number()');

    expect(() => clickHouseCodeGenerator.toString(q(['main']))).toThrow(/Qualified function names/);
    expect(() => clickHouseCodeGenerator.toString(agg)).toThrow(/Qualified function names/);
  });

  it('are followed by EXPORT_STATE for an aggregate state', async () => {
    const state = (filter: ExprNode | null = null) =>
      new AggregateNode('sum', [column('num1')], false, filter, [], [], true);
    await expect(state()).toBeValidExpr('sum("num1") EXPORT_STATE');
    await expect(state(column('flag1')))
      .toBeValidExpr('sum("num1") FILTER (WHERE "flag1") EXPORT_STATE');
    // derived aggregates keep the flag
    expect(`${state().distinct()}`).toBe('sum(DISTINCT "num1") EXPORT_STATE');
    expect(sum('num1').exportState).toBe(false);
    expect(() => clickHouseCodeGenerator.toString(state())).toThrow(/EXPORT_STATE/);
  });

  it('are one name, whatever dots they contain', () => {
    // a qualified name takes a qualifier
    expect(`${call('main.abs', 'num1')}`).toBe('"main.abs"("num1")');
    expect(`${call('..', 'a')}`).toBe('".."("a")');
    expect(`${new AggregateNode('main.sum', [column('a')])}`).toBe('"main.sum"("a")');
    expect(`${new FunctionNode('my macro', [column('a')], ['my schema'])}`)
      .toBe('"my schema"."my macro"("a")');
    expect(`${new FunctionNode('position', [column('a')], ['left'])}`)
      .toBe('"left"."position"("a")');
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
