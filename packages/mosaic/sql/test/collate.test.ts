import { expect, describe, it } from 'vitest';
import { collate, column } from '../src/index.js';

describe('collate', () => {
  it('specifies string collation', async () => {
    await expect(collate('txt1', 'NOCASE')).toBeValidExpr('"txt1" COLLATE NOCASE');
    await expect(collate(column('txt1'), 'NFC')).toBeValidExpr('"txt1" COLLATE NFC');
    await expect(collate(column('txt1'), 'NOCASE.NOACCENT')).toBeValidExpr('"txt1" COLLATE NOCASE.NOACCENT');
  });

  it('quotes names that can not be read unquoted', async () => {
    await expect(collate('txt1', 'binary')).toBeValidExpr('"txt1" COLLATE "binary"');
    expect(`${collate('txt1', 'de.select')}`).toBe('"txt1" COLLATE de."select"');
    expect(`${collate('txt1', 'my collation')}`).toBe('"txt1" COLLATE "my collation"');
  });
});
