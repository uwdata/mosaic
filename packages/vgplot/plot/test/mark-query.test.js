import { beforeAll, describe, expect, it } from 'vitest';
import { Coordinator } from '@uwdata/mosaic-core';
import { count, upper } from '@uwdata/mosaic-sql';
import { NodeConnector } from '@uwdata/mosaic-core/node-connector';
import { Mark } from '../src/marks/Mark.js';

describe('markQuery', () => {
  let mc;

  beforeAll(async () => {
    mc = new Coordinator(await NodeConnector.make(), { logger: null });
    await mc.exec(`CREATE TABLE t AS SELECT * FROM (VALUES
      (1, ['a', 'b'], [10, 20]),
      (2, ['a'], [10])
    ) v(id, tags, nums)`);
    await mc.exec(`CREATE TABLE s AS SELECT * FROM (VALUES ('a'), ('A')) v(y)`);
  });

  async function rows(unnest, encodings) {
    const mark = new Mark('barX', { table: 't', options: { unnest } }, encodings);
    const data = await mc.query(mark.query(), { type: 'json' });
    return Array.from(data, d => ({ ...d }))
      .sort((a, b) => String(a.tags).localeCompare(String(b.tags)));
  }

  it('aggregates one row per unnested value', async () => {
    expect(await rows('tags', { x: count(), y: 'tags' })).toEqual([
      { tags: 'a', x: 2 },
      { tags: 'b', x: 1 }
    ]);
  });

  it('aggregates over several unnested fields and a plain field', async () => {
    const encodings = { x: count(), y: 'tags', fill: 'nums', z: 'id' };
    expect(await rows(['tags', 'nums'], encodings)).toEqual(expect.arrayContaining([
      { tags: 'a', nums: 10, id: 1, x: 1 },
      { tags: 'a', nums: 10, id: 2, x: 1 },
      { tags: 'b', nums: 20, id: 1, x: 1 }
    ]));
    expect(await rows(['tags', 'nums'], { x: count(), y: 'tags', fill: 'nums' })).toEqual([
      { tags: 'a', nums: 10, x: 2 },
      { tags: 'b', nums: 20, x: 1 }
    ]);
  });

  it('groups a computed dimension that shadows a source column', async () => {
    const mark = new Mark('barX', { table: 's' }, { x: count(), y: upper('y') });
    const data = await mc.query(mark.query(), { type: 'json' });
    expect(Array.from(data, d => ({ ...d }))).toEqual([{ y: 'A', x: 2 }]);
  });
});
