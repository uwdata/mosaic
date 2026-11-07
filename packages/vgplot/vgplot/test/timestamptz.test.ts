// @vitest-environment jsdom
import { expect, describe, it } from 'vitest';
import { Coordinator } from '@uwdata/mosaic-core';
import { createAPIContext, xScale } from '../src/index.js';
import { clientsReady } from './util/clients-ready.js';
import { NodeConnector } from '@uwdata/mosaic-core/node-connector';
import type { Callback } from '../src/plot/types.js';
//TODO @dangotbanned: whole file
async function xScaleType(columnType: 'TIMESTAMP' | 'TIMESTAMPTZ', ...attributes: Callback[]): Promise<any> {
  const mc = new Coordinator(await NodeConnector.make(), { logger: null });
  const vg = createAPIContext({ coordinator: mc });
  await mc.exec(`CREATE TABLE data AS SELECT
    (TIMESTAMPTZ '2029-01-01 00:00:00' + INTERVAL (6 * v) HOUR)::${columnType} AS datetime,
    v AS value
  FROM generate_series(0, 3) AS t(v)`);
  const el = vg.plot(
    vg.lineY(vg.from('data'), { x: 'datetime', y: 'value' }),
    ...attributes
  );
  await clientsReady(el);
  // @ts-expect-error Property 'scale' does not exist on type 'ChildNode'.
  return el.firstChild.scale('x').type;
}

describe('timestamptz scales', () => {
  it('renders TIMESTAMPTZ columns on a local time scale', async () => {
    expect(await xScaleType('TIMESTAMPTZ')).toBe('time');
  });

  it('renders TIMESTAMPTZ_NS columns on a local time scale', async () => {
    expect(await xScaleType('TIMESTAMPTZ_NS')).toBe('time');
  });

  it('renders naive TIMESTAMP columns on a UTC scale', async () => {
    expect(await xScaleType('TIMESTAMP')).toBe('utc');
  });

  it('respects an explicit scale type', async () => {
    expect(await xScaleType('TIMESTAMPTZ', xScale('utc'))).toBe('utc');
  });
});
