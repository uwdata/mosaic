// @vitest-environment jsdom
import { afterAll, assert, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from 'node:net';
import { ClickHouseConnector, Coordinator, MosaicClient, Selection, clauseInterval, clausePoint, type ClauseSource, type Logger, type SelectionClause } from '@uwdata/mosaic-core';
import { Query, avg, clickHouseCodeGenerator, count, max, min, sum, type AggregateNode, type FilterExpr, type ScaleOptions, type SelectQuery } from '@uwdata/mosaic-sql';
import { createAPIContext } from '@uwdata/vgplot';
import { astToDOM, parseSpec } from '../src/index.js';
import { clientsReady } from '../../vgplot/test/util/clients-ready.js';
import { loadSpec } from './load-specs.js';
import { clickhouseDatabase, clickhouseRemoteExamples, clickhouseSupports, clickhouseUnsupported } from '../../../../dev/clickhouse/examples.mjs';
import { exampleNames, loadClickHouseExample, remoteTimeout } from '../../../../dev/clickhouse/fixtures.mjs';
import { startClickHouse } from '../../../../dev/clickhouse/server.mjs';

type Table = Awaited<ReturnType<Coordinator['query']>>;
type Rows = { [k: string]: number; }[];
type Updated = { rows: Rows; expected: Rows; };
type Connect = { coordinator: Coordinator; client: AggregateClient; sent: string[]; problems: unknown[]; update: (clause: SelectionClause) => Promise<Updated>; };

const enabled = process.env.CLICKHOUSE_EXAMPLES === '1';

describe.skipIf(!enabled)('gallery examples on ClickHouse', () => {
  let port: number | undefined;
  let server: Awaited<ReturnType<(typeof startClickHouse)>> | undefined;

  beforeAll(async () => {
    stubRendering();
    port = await freePort();
    server = await startClickHouse({ port });
  });

  afterAll(() => server?.stop());

  for (const name of exampleNames) {
    const test = clickhouseSupports(name) ? it : it.fails;
    const reason: string | undefined = clickhouseUnsupported[name];
    test(reason ? `${name} (unsupported: ${reason})` : name, async () => {
      await loadClickHouseExample(name, server.query);

      const errors: unknown[] = [];
      const coordinator = new Coordinator(
        new ClickHouseConnector({
          uri: `http://127.0.0.1:${port}/`,
          user: 'demo',
          database: clickhouseDatabase(name)
        }),
        {
          sqlCodegen: clickHouseCodeGenerator,
          logger: { ...silentLogger, error: (error: unknown) => errors.push(error) }
        }
      );

      const spec = await loadSpec(name);
      delete spec.data;
      const { element } = await astToDOM(parseSpec(spec), {
        api: createAPIContext({ coordinator })
      });
      // @ts-expect-error `clientReady` should accept the same types returned by `astToDOM`
      const results = await clientsReady(element);
      for (const result of results) {
        if (result.status === 'rejected') errors.push(result.reason);
      }
      expect(errors).toEqual([]);
    }, clickhouseRemoteExamples.includes(name) ? remoteTimeout : undefined);
  }

  describe('pre-aggregation', () => {
    const database = 'preagg_test';
    const scale: ScaleOptions = { type: 'linear', domain: [0, 10], range: [0, 100] };
    const measures = { n: count(), total: sum('y'), mean: avg('y'), low: min('y'), high: max('y') };

    beforeAll(async () => {
      await server.query(`CREATE DATABASE ${database}`);
      await server.query(
        'CREATE TABLE t ENGINE = Memory AS SELECT number % 10 AS x, number % 3 AS dim, toFloat64(number) AS y FROM numbers(1000)',
        database
      );
    });

    async function connect():Promise<Connect> {
      const sent: string[] = [];
      const problems: unknown[] = [];
      const coordinator = new Coordinator(
        new ClickHouseConnector({
          uri: `http://127.0.0.1:${port}/`,
          user: 'demo',
          database,
          fetch: (input: URL | RequestInfo, init?: RequestInit): Promise<Response> => {
            sent.push(String(init.body));
            return fetch(input, init);
          }
        }),
        {
          sqlCodegen: clickHouseCodeGenerator,
          cache: false,
          logger: {
            ...silentLogger,
            warn: (...args: unknown[]) => problems.push(args),
            error: (error:unknown) => problems.push(error)
          }
        }
      );
      const selection = Selection.single({ cross: true });
      const client = new AggregateClient(selection, measures);
      coordinator.connect(client);
      await client.pending;

      async function update(clause: SelectionClause): Promise<Updated> {
        selection.update(clause);
        let pending: Promise<unknown> | undefined;
        do {
          pending = client.pending;
          await pending;
          await new Promise(resolve => setTimeout(resolve, 0));
        } while (client.pending !== pending);
        const table = await coordinator.query(
          Query.from('t').select(measures).where(selection.predicate(client) ?? [])
        );
        return { rows: client.rows, expected: plain(table) };
      }

      return { coordinator, client, sent, problems, update };
    }

    it.each([
      ['a point', (source: ClauseSource): SelectionClause => clausePoint('dim', 1, { source })],
      ['an interval', (source: ClauseSource): SelectionClause => clauseInterval('x', [2, 6], { source, scale })]
    ])('answers %s selection from a table in the mosaic database', async (_, clause) => {
      const { coordinator, client, sent, problems, update } = await connect();

      const { rows, expected } = await update(clause({}));

      expect(problems).toEqual([]);
      expect(coordinator.preaggregator.entries.get(client)).toMatchObject({
        table: { table: ['mosaic', expect.stringMatching(/^preagg_[0-9a-f]{16}$/)] }
      });
      expect(sent.filter(sql => sql.startsWith('CREATE OR REPLACE TABLE'))).toHaveLength(1);
      expect(sent.at(-2)).toContain('FROM "mosaic"."preagg_');
      expect(rows).toEqual(expected);
    });

    it('reuses a table built by an earlier session', async () => {
      const { sent, problems, update } = await connect();

      const { rows, expected } = await update(clausePoint('dim', 1, { source: {} }));

      expect(problems).toEqual([]);
      expect(sent.filter(sql => sql.startsWith('CREATE'))).toEqual([]);
      expect(sent.at(-2)).toContain('FROM "mosaic"."preagg_');
      expect(rows).toEqual(expected);
    });

    it.each([
      ['table', (table: string): string => `DROP TABLE mosaic.${table}`],
      ['database', (): string => 'DROP DATABASE mosaic']
    ])('rebuilds a table after its %s is dropped', async (_, drop) => {
      const { coordinator, client, sent, update } = await connect();
      const source = {};
      await update(clausePoint('dim', 1, { source }));
      const info = (coordinator.preaggregator.entries.get(client));
      assert.isFalse(info.skip);
      await server.query(drop(info.table.table[1]));
      sent.length = 0;
      const { rows, expected } = await update(clausePoint('dim', 2, { source }));

      expect(sent.filter(sql => sql.startsWith('CREATE OR REPLACE TABLE'))).toHaveLength(1);
      expect(sent.at(-2)).toContain('FROM "mosaic"."preagg_');
      expect(rows).toEqual(expected);
    });
  });
});

class AggregateClient extends MosaicClient {
  rows: Rows | undefined = undefined;
  constructor(filterBy: Selection, public measures: Record<string, AggregateNode>) {
    super(filterBy);
  }

  query(filter: FilterExpr = []): SelectQuery {
    return Query.from('t').select(this.measures).where(filter);
  }

  queryResult(data: Table): this {
    this.rows = plain(data);
    return this;
  }
}

function plain(table: Table): Rows {
  return table.toArray().map(row => Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, Number(value)])
  ));
}

const silentLogger: Logger = {
  debug() {}, info() {}, log() {}, warn() {}, error() {},
  group() {}, groupCollapsed() {}, groupEnd() {}
};

// jsdom has no canvas, which raster marks and color legends draw to,
// and no SVG length properties, which region brushes read.
function stubRendering(): void {
  const context = new Proxy({}, {
    get: (target, key) => key in target ? target[key] : (x, y, w = 1, h = 1) => ({
      data: new Uint8ClampedArray(w * h * 4), width: w, height: h
    })
  });
  // @ts-expect-error monkeypatching
  HTMLCanvasElement.prototype.getContext = (() => context);
  HTMLCanvasElement.prototype.toDataURL = () => 'data:,';
  for (const dim of ['width', 'height']) {
    Object.defineProperty(SVGSVGElement.prototype, dim, {
      get() { return { baseVal: { value: Number(this.getAttribute(dim)) } }; }
    });
  }
}

function freePort(): Promise<number> {
  return new Promise((resolve: (value: number) => void, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        throw new Error(`Expected server.address() to return an AddressInfo, but got: '${address}'`)
      }
      const { port } =  address;
      server.close(() => resolve(port));
    });
  });
}
