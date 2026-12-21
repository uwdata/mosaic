// @vitest-environment jsdom
import { expect, describe, it } from 'vitest';
import { Coordinator, Selection } from '@uwdata/mosaic-core';
import { NodeConnector } from '@uwdata/mosaic-core/node-connector';
import { createAPIContext } from '../src/index.js';
import { clientsReady } from './util/clients-ready.js';

describe('nearest', () => {
  it('selects the same value again after the pointer leaves the plot', async () => {
    const mc = new Coordinator(await NodeConnector.make(), { logger: null });
    const vg = createAPIContext({ coordinator: mc });
    await mc.exec('CREATE TABLE data AS SELECT v AS x, v AS y FROM range(3) AS t(v)');

    const point = Selection.single();
    const el = vg.plot(
      vg.dot(vg.from('data'), { x: 'x', y: 'y' }),
      vg.nearestX({ as: point })
    );
    await clientsReady(el);

    const svg = el.querySelector('svg')!;
    //@ts-expect-error Property 'scale' does not exist on type 'SVGSVGElement'.
    const clientX = svg.scale('x').apply(1);
    //@ts-expect-error Property 'scale' does not exist on type 'SVGSVGElement'.
    const clientY = svg.scale('y').apply(1);
    const pointer = (type: string) => svg.dispatchEvent(
      new MouseEvent(type, { clientX, clientY })
    );

    pointer('pointermove');
    expect(point.value).toBe(1);

    pointer('pointerleave');
    expect(point.value).toBeUndefined();

    pointer('pointermove');
    expect(point.value).toBe(1);
  });
});
