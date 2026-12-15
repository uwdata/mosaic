import { describe, expect, it } from 'vitest';
import { Query, lineDensity, sql } from '../src/index.js';
import { queryFixture, validateQuery } from './util/validate.js';

describe('lineDensity', () => {
  it('selects series and groupby columns missing from the base query', async () => {
    const base = Query.from('t1');
    const query = lineDensity(base, 'num1', 'num2', ['txt1'], 500, 300, ['txt2']);
    expect(`${base}`).toBe(
      'SELECT (floor("num1"))::INTEGER AS "x", (floor("num2"))::INTEGER AS "y", "txt2", "txt1" FROM "t1"'
    );
    await validateQuery(query);
  });

  it('keeps series and groupby columns the base query already selects', async () => {
    const base = Query.from('t1').select({ z: 'txt1', fill: 'txt2' });
    const query = lineDensity(base, 'num1', 'num2', ['z'], 500, 300, ['fill']);
    expect(`${base}`).toBe(
      'SELECT "txt1" AS "z", "txt2" AS "fill", (floor("num1"))::INTEGER AS "x", (floor("num2"))::INTEGER AS "y" FROM "t1"'
    );
    await validateQuery(query);
  });

  it('rasterizes each series separately', async () => {
    const base = Query.from(
      sql`(VALUES (0, 0, 'a'), (3, 3, 'a'), (0, 2, 'b'), (3, 2, 'b')) AS src(u, v, s)`
    );
    const rows = await queryFixture(
      `${lineDensity(base, 'u', 'v', ['s'], 4, 4)} ORDER BY "index"`
    );
    expect(rows.map(r => [r.index, r.density])).toEqual([
      [0, 1], [5, 1], [8, 1], [9, 1], [10, 2], [11, 1], [15, 1]
    ]);
  });
});
