import { describe, expect, it } from 'vitest';
import { parseSpec } from '../src/index.js';

describe('Param parsing', () => {
  it.each([
    [{ select: 'bogus' }, 'Unrecognized param type: bogus'],
    [{ date: 'bogus' }, 'Invalid date format: bogus'],
    [{}, 'Unrecognized param type']
  ])('rejects %j', (param, message) => {
    // @ts-expect-error invalid param definitions
    expect(() => parseSpec({ params: { p: param }, hspace: 10 })).toThrow(message);
  });
});
