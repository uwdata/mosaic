import { expect, describe, it } from 'vitest';
import { columns } from './util/columns.js';
import { cast, clickHouseCodeGenerator, column, deepClone, field, lambda, list, slice, subscript } from '../src/index.js';

describe('subscript', () => {
  it('indexes lists and strings', async () => {
    await expect(subscript('lst1', 1)).toBeValidExpr('"lst1"[1]');
    await expect(subscript('lst1', column('int1'))).toBeValidExpr('"lst1"["int1"]');
    await expect(subscript(subscript('lst1', 1), 2)).toBeValidExpr('"lst1"[1][2]');
    expect(columns(subscript('lst1', column('int1')))).toStrictEqual(['lst1', 'int1']);
  });

  it('parenthesizes non-trivial targets', async () => {
    await expect(subscript(cast('num1', 'VARCHAR'), 1))
      .toBeValidExpr('(("num1")::VARCHAR)[1]');
  });

  it('interprets string indices as keys', () => {
    expect(`${subscript('s', 'f')}`).toBe('"s"[\'f\']');
  });
});

describe('field', () => {
  it('reads a named field', async () => {
    await expect(field(cast('txt1', 'JSON'), 'a')).toBeValidExpr('(("txt1")::JSON)."a"');
    await expect(field(cast('txt1', 'STRUCT(a STRUCT("b c" INT[]))'), 'a'))
      .toBeValidExpr('(("txt1")::STRUCT(a STRUCT("b c" INT[])))."a"');
    expect(`${field('s', 'a')}`).toBe('("s")."a"');
    expect(`${field('s', 'a"b')}`).toBe('("s")."a""b"');
    expect(columns(field('s', 'a'))).toStrictEqual(['s']);
  });

  it('reads nested fields as a path', async () => {
    const expr = cast('txt1', 'STRUCT(a STRUCT("b c" INT[]))');
    await expect(field(field(expr, 'a'), 'b c'))
      .toBeValidExpr('(("txt1")::STRUCT(a STRUCT("b c" INT[])))."a"."b c"');
    await expect(subscript(field(field(expr, 'a'), 'b c'), 1))
      .toBeValidExpr('(("txt1")::STRUCT(a STRUCT("b c" INT[])))."a"."b c"[1]');
  });

  it('reads fields of lambda variables', () => {
    const fn = lambda('x', x => field(field(x, 'a'), 'b'));
    expect(`${fn}`).toBe('lambda "x": "x"."a"."b"');
  });

  it('can be cloned', () => {
    const expr = field(list([1, 2]), 'a');
    const copy = deepClone(expr);
    expect(`${copy}`).toBe(`${expr}`);
    expect(copy.expr).not.toBe(expr.expr);
  });

  it('supports ClickHouse', () => {
    expect(field('s', 'a').toString(clickHouseCodeGenerator)).toBe('tupleElement("s", \'a\')');
  });
});

describe('slice', () => {
  it('slices lists and strings', async () => {
    await expect(slice('lst1', 1, 2)).toBeValidExpr('"lst1"[1:2]');
    await expect(slice('lst1', 2)).toBeValidExpr('"lst1"[2:]');
    await expect(slice('lst1', null, 2)).toBeValidExpr('"lst1"[:2]');
    await expect(slice('lst1', 1, 4, 2)).toBeValidExpr('"lst1"[1:4:2]');
    await expect(slice('txt1', 1, 2)).toBeValidExpr('"txt1"[1:2]');
  });

  it('marks an omitted end when a step is given', async () => {
    await expect(slice('lst1', 1, null, 2)).toBeValidExpr('"lst1"[1:-:2]');
    await expect(slice('lst1', null, null, 2)).toBeValidExpr('"lst1"[:-:2]');
  });
});
