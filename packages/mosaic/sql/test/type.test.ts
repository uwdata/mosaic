import { expect, describe, it } from 'vitest';
import { columns } from './util/columns.js';
import { ArrayTypeNode, TypeFieldNode, TypeNode, arrayType, cast, clickHouseCodeGenerator, column, dataType, deepClone, literal, structType, tryCast, walk } from '../src/index.js';

describe('dataType', () => {
  it('names a type', async () => {
    await expect(cast('num1', dataType('INTEGER'))).toBeValidExpr('("num1")::INTEGER');
    await expect(tryCast('txt1', dataType('INTEGER')))
      .toBeValidExpr('TRY_CAST("txt1" AS INTEGER)');
    await expect(cast('ts1', dataType('TIMESTAMP WITH TIME ZONE')))
      .toBeValidExpr('("ts1")::TIMESTAMP WITH TIME ZONE');
  });

  it('takes arguments', async () => {
    await expect(cast('num1', dataType('DECIMAL', 10, 2)))
      .toBeValidExpr('("num1")::DECIMAL(10, 2)');
    await expect(cast('txt1', dataType('ENUM', 'a', 'b')))
      .toBeValidExpr('("txt1")::ENUM(\'a\', \'b\')');
    await expect(cast(literal(null), dataType('MAP', dataType('VARCHAR'), dataType('INTEGER'))))
      .toBeValidExpr('(NULL)::MAP(VARCHAR, INTEGER)');
  });

  it('quotes names that can not be read unquoted', () => {
    expect(`${cast('a', dataType('my type'))}`).toBe('("a")::"my type"');
    expect(`${cast('a', dataType('select'))}`).toBe('("a")::"select"');
    expect(`${cast('a', dataType('a"b'))}`).toBe('("a")::"a""b"');
    expect(`${cast('a', dataType('extract'))}`).toBe('("a")::"extract"');
    expect(`${cast('a', dataType(['left', 'select']))}`).toBe('("a")::"left"."select"');
    expect(`${cast('a', dataType('union'))}`).toBe('("a")::"union"');
    expect(`${cast('a', dataType(['my schema', 'mood']))}`).toBe('("a")::"my schema".mood');
    expect(`${cast('a', dataType(['memory', 'main', 'mood']))}`).toBe('("a")::memory.main.mood');
  });

  it('describes lists and arrays', async () => {
    await expect(cast('lst1', arrayType('VARCHAR'))).toBeValidExpr('("lst1")::VARCHAR[]');
    await expect(cast(literal(null), arrayType('INTEGER', 3)))
      .toBeValidExpr('(NULL)::INTEGER[3]');
    await expect(cast(literal(null), arrayType(arrayType(dataType('DECIMAL', 4, 1), 3))))
      .toBeValidExpr('(NULL)::DECIMAL(4, 1)[3][]');
  });

  it('describes structs', async () => {
    await expect(cast(literal(null), structType({ a: 'INTEGER', 'b c': arrayType('VARCHAR') })))
      .toBeValidExpr('(NULL)::STRUCT("a" INTEGER, "b c" VARCHAR[])');
    expect(`${cast('a', dataType('STRUCT'))}`).toBe('("a")::STRUCT');
    await expect(cast(literal(null), dataType('TUPLE', dataType('INTEGER'), arrayType('VARCHAR'))))
      .toBeValidExpr('(NULL)::TUPLE(INTEGER, VARCHAR[])');
    await expect(cast(literal(null), new TypeNode('UNION', [
      new TypeFieldNode('num', dataType('INTEGER')),
      new TypeFieldNode('str', dataType('VARCHAR'))
    ]))).toBeValidExpr('(NULL)::UNION("num" INTEGER, "str" VARCHAR)');
  });

  it('can be analyzed', () => {
    const type = structType({ a: dataType('DECIMAL', 10, 2), b: arrayType('INTEGER', 3) });
    const expr = cast(column('x'), type);
    const seen: string[] = [];
    walk(expr, node => { seen.push(node.type); });
    expect(seen).toStrictEqual([
      'CAST', 'COLUMN_REF', 'TYPE',
      'TYPE_FIELD', 'TYPE', 'LITERAL', 'LITERAL',
      'TYPE_FIELD', 'ARRAY_TYPE', 'TYPE', 'LITERAL'
    ]);
    expect(columns(expr)).toStrictEqual(['x']);
    expect(type.args[0]).toBeInstanceOf(TypeFieldNode);
    expect((type.args[1] as TypeFieldNode).dataType).toBeInstanceOf(ArrayTypeNode);
  });

  it('can be cloned', () => {
    const expr = cast(column('x'), arrayType(dataType('DECIMAL', 10, 2)));
    const copy = deepClone(expr);
    expect(`${copy}`).toBe('("x")::DECIMAL(10, 2)[]');
    expect(copy.cast).not.toBe(expr.cast);
    expect(copy.cast).toBeInstanceOf(ArrayTypeNode);
    expect((copy.cast as ArrayTypeNode).element).toBeInstanceOf(TypeNode);
    // a type given as a string is kept as it is
    expect(deepClone(cast('x', 'DOUBLE')).cast).toBe('DOUBLE');
  });

  it('supports ClickHouse', () => {
    const gen = clickHouseCodeGenerator;
    expect(cast('x', dataType('Float64')).toString(gen)).toBe('CAST("x" AS Float64)');
    expect(cast('x', dataType('Int32')).toString(gen)).toBe('CAST(round("x") AS Int32)');
    expect(cast('x', arrayType(dataType('Decimal', 10, 2))).toString(gen))
      .toBe('CAST("x" AS Array(Decimal(10, 2)))');
    expect(() => cast('x', arrayType('Int32', 3)).toString(gen)).toThrow();
  });
});
