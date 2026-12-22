import { describe, expect, it } from 'vitest';
import { astToESM, parseSpec } from '../src/index.js';

/**
 * @param {import('../src/index.js').ParamDefinition} param A param definition.
 * @returns {any} A spec that defines the param.
 */
const spec = param => ({ params: { p: param }, hspace: 10 });

describe('Param parsing', () => {
  it('rejects an unknown select type', () => {
    // @ts-expect-error invalid spec
    expect(() => parseSpec(spec({ select: 'bogus' }))).toThrow('Unrecognized param type: bogus');
  });

  it('parses a selection that also has a value as a selection', () => {
    const esm = astToESM(parseSpec(spec({ select: 'intersect', value: 1 })));
    expect(esm).toContain('const $p = vg.Selection.intersect(');
  });
});
