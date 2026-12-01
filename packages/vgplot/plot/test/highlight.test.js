import { beforeAll, describe, expect, it } from 'vitest';
import { Coordinator, Selection, clausePoint } from '@uwdata/mosaic-core';
import { count, upper } from '@uwdata/mosaic-sql';
import { NodeConnector } from '@uwdata/mosaic-core/node-connector';
import { Mark } from '../src/marks/Mark.js';
import { Highlight } from '../src/interactors/Highlight.js';
import { Toggle } from '../src/interactors/Toggle.js';

function node(index) {
  const attrs = { opacity: '1' };
  return {
    __data__: index,
    getAttribute: name => attrs[name],
    setAttribute: (name, value) => { attrs[name] = value; }
  };
}

async function highlighted(mark, selection, clause, size) {
  const highlight = new Highlight(mark, { selection });
  highlight.svg = {};
  highlight.nodes = Array.from({ length: size }, (_, i) => node(i));
  highlight.values = highlight.nodes.map(() => ['1']);
  selection.update(clause(mark));
  await highlight.update();
  return highlight.nodes.map(n => n.getAttribute('opacity') === '1');
}

describe('Highlight', () => {
  let mc;

  beforeAll(async () => {
    mc = new Coordinator(await NodeConnector.make(), { logger: null });
    await mc.exec(`CREATE TABLE t AS SELECT * FROM (VALUES
      (['a', 'b'], 'a'),
      (['a'], 'A'),
      (['c'], 'b')
    ) v(tags, y)`);
  });

  it('highlights an aggregated mark toggled on an unnested field', async () => {
    const mark = new Mark('barX', { table: 't', options: { unnest: 'tags' } }, { x: count(), y: 'tags' });
    mark.coordinator = mc;
    const selection = Selection.single();
    const clause = m => new Toggle(m, { selection, channels: ['y'], peers: false }).clause([['c']]);
    expect(await highlighted(mark, selection, clause, 3)).toEqual([false, false, true]);
  });

  it('highlights a computed dimension by a predicate on its source column', async () => {
    const mark = new Mark('barX', { table: 't' }, { x: count(), y: upper('y') });
    mark.coordinator = mc;
    const selection = Selection.single();
    const clause = () => clausePoint('y', 'b', { source: {} });
    expect(await highlighted(mark, selection, clause, 2)).toEqual([false, true]);
  });
});
