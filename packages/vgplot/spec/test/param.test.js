import { describe, expect, it } from 'vitest';
import { astToESM, parseSpec } from '../src/index.js';

/**
 * @param {any} param A param definition.
 * @returns {any} A spec that defines the param.
 */
const spec = param => ({ params: { p: param }, hspace: 10 });

describe('Param parsing', () => {
  it.each(['intersect', 'union', 'single', 'crossfilter'])('parses a %s selection', select => {
    const ast = parseSpec(spec({ select }));
    expect(astToESM(ast)).toContain(`const $p = vg.Selection.${select}();`);
    expect(ast.toJSON().params).toEqual({ p: { select } });
  });

  it.each([
    [1, 'value(1)'],
    [{ value: 1 }, 'value(1)'],
    [{ select: 'value', value: 1 }, 'value(1)'],
    [{ select: 'value', date: '2020-01-01' }, 'value(new Date("2020-01-01"))'],
    [{ value: [1, 2] }, 'array([1, 2])']
  ])('parses %j as a param', (param, code) => {
    expect(astToESM(parseSpec(spec(param)))).toContain(`const $p = vg.Param.${code};`);
  });

  it('parses a selection that also has a value as a selection', () => {
    const esm = astToESM(parseSpec(spec({ select: 'intersect', value: 1 })));
    expect(esm).toContain('const $p = vg.Selection.intersect(');
  });

  it.each([
    { select: 'bogus' },
    { select: 'bogus', value: 1 },
    { select: 'bogus', date: '2020-01-01' }
  ])('rejects the unknown select type in %j', param => {
    expect(() => parseSpec(spec(param))).toThrow('Unrecognized param type: bogus');
  });
});
