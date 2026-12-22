import { describe, expect, it } from 'vitest';
import { astToESM, parseSpec } from '../src/index.js';

/**
 * @param {any} param A param definition.
 * @returns {any} A spec that defines the param.
 */
const spec = param => ({ params: { p: param }, hspace: 10 });

describe('Param parsing', () => {
  it('rejects an unknown select type', () => {
    expect(() => parseSpec(spec({ select: 'bogus' }))).toThrow('Unrecognized param type: bogus');
  });

  it('parses a selection that also has a value as a selection', () => {
    const esm = astToESM(parseSpec(spec({ select: 'intersect', value: 1 })));
    expect(esm).toContain('const $p = vg.Selection.intersect(');
  });
});
