import { beforeAll, describe, expect, it } from 'vitest';
import { Coordinator, Selection, clausePoint } from '@uwdata/mosaic-core';
import { NodeConnector } from '@uwdata/mosaic-core/node-connector';
import { count } from '@uwdata/mosaic-sql';
import { Mark } from '../src/marks/Mark.js';

const create = "CREATE TABLE t AS SELECT * FROM (VALUES (1, ['a', 'b'], 'a'), (2, ['a'], 'a'), (3, ['c'], 'b'), (4, ['c', 'd'], 'b')) v(id, tags, cat)";

class Probe extends Mark {
  queryResult(data) {
    super.queryResult(data);
    this.results.push(Array.from(data, r => [r.tags, Number(r.x)]));
    this.resolve?.();
    return this;
  }
}

describe('aggregated marks over unnested columns', () => {
  let mc;

  beforeAll(async () => {
    mc = new Coordinator(await NodeConnector.make(), { logger: null });
    await mc.exec(create);
  });

  it('counts each unnested value once', async () => {
    const mark = new Mark('barX', { table: 't', options: { unnest: 'tags' } }, { x: count(), y: 'tags', orderby: 'tags' });
    const data = await mc.query(mark.query());
    expect(Array.from(data, r => [r.tags, Number(r.x)])).toEqual([['a', 2], ['b', 1], ['c', 2], ['d', 1]]);
  });

  it('counts unnested values per additional dimension', async () => {
    const mark = new Mark('barX', { table: 't', options: { unnest: 'tags' } }, { x: count(), y: 'tags', fill: 'tags', z: 'cat' });
    const data = await mc.query(mark.query());
    const rows = Array.from(data, r => [r.tags, r.cat, Number(r.x)]);
    expect(rows.sort()).toEqual([['a', 'a', 2], ['b', 'a', 1], ['c', 'b', 2], ['d', 'b', 1]]);
  });

  it('groups pre-aggregated queries by unnested values', async () => {
    const db = new Coordinator(await NodeConnector.make(), { logger: null, preagg: true, cache: false });
    await db.exec(create);
    const selection = Selection.single({ cross: true });
    const mark = new Probe('barX', { table: 't', options: { unnest: 'tags', filterBy: selection } }, { x: count(), y: 'tags' });
    mark.results = [];
    mark.plot = { pending() {} };
    db.connect(mark);
    await mark.pending;
    const next = new Promise((resolve, reject) => {
      mark.resolve = resolve;
      setTimeout(() => reject(new Error('no query result')), 3000);
    });
    selection.update(clausePoint('cat', 'b', { source: {} }));
    await next;
    const info = db.preaggregator.entries.get(mark);
    expect(info).toBeTruthy();
    expect(mark.results.at(-1).sort()).toEqual([['c', 2], ['d', 1]]);
  });

  it('keeps grouping plain columns by name', () => {
    const mark = new Mark('barX', { table: 't' }, { x: count(), y: 'cat' });
    expect(String(mark.query())).toMatch(/GROUP BY "cat"$/);
  });
});
