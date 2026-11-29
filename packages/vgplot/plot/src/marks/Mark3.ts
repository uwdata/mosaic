import type * as mc from '@uwdata/mosaic-core';
import { MosaicClient, queryFieldInfo } from '@uwdata/mosaic-core';
import type * as msql from '@uwdata/mosaic-sql';
import { isAggregateExpression, isColumnRef, Query, unnest } from '@uwdata/mosaic-sql';

import { mapGetOrInsertLazy, setUpdate } from '../collections.js';
import { fromArrow, InlineColumns, type Table, type TableSource } from '../data.js';
import { map } from '../itertools.js';
import type { Plot } from '../plot.js';
import { BinTransformNode } from '../transforms/bin.js';
import type { MarkType } from '../types.js';
import type { ChannelKey, Field, Value, ObjectValue } from './construction/index.js';
import type { Requirements } from './Mark2.js';
import type { MarkOptions, OptionName } from './options.js';

const CHANNEL_TO_SCALE: ReadonlyMap<ChannelKey, 'color' | 'opacity'> = new Map([
  ['stroke', 'color'],
  ['fill', 'color'],
  ['opacity', 'opacity'],
  ['fillOpacity', 'opacity'],
  ['strokeOpacity', 'opacity'],
] as const);

type AtLeast2<T> = [T, T, ...T[]];

export interface WithoutDataSpec<T extends MarkType> {
  type: T;
  options: Record<string, any>;
}

export interface WithDataSpec<T extends MarkType> extends WithoutDataSpec<T> {
  data: { length: number };
}

/** An Observable Plot mark specification. */
export type OberservableMarkSpec<T extends MarkType> = WithDataSpec<T> | WithoutDataSpec<T>;

/**
 * `Mark` behavior that doesn't depend on source/data.
 *
 * ## Notes
 *
 * - Still missing the connection from user call -> parse context -> mark
 * - Big idea 1: Constructor may only construct
 *
 *   - `ParseContext` is for building that state
 * - Big idea 2: Paying the design cost of avoiding optionality is preferable to dealing with it at
 *   every function boundary.
 *
 *   - Most marks require data, so it should be a compile time error if they don't have it
 *   - Mark that don't need it can have shorter implementations
 */
export abstract class MarkBase<
  T extends MarkType,
  Spec extends OberservableMarkSpec<T>,
> extends MosaicClient {
  // NOTE: Fixing these being "optional" requires rewriting `vgplot/vgplot` and `plot/src/plot`
  public plot?: Plot;
  public index?: number;
  constructor(
    public readonly type: T,
    public readonly params: Set<mc.Param<any>>,
    protected readonly fields: Map<ChannelKey, Field>,
    protected readonly values: Map<ChannelKey, Value | ObjectValue>,
  ) {
    super();
  }

  public channel(name: ChannelKey): Field | Value | ObjectValue | undefined {
    return this.fields.get(name) ?? this.values.get(name);
  }

  public channelField(name: ChannelKey): Field | undefined {
    return this.fields.get(name);
  }

  public channelFieldOneOf(names: AtLeast2<ChannelKey>): Field | undefined {
    const { get } = this.fields;
    for (const name of names) {
      const field = get(name);
      if (field) {
        return field;
      }
    }
  }

  public channelValue(name: ChannelKey): Value | ObjectValue | undefined {
    return this.values.get(name);
  }

  public setPlot(plot: Plot, index: number): void {
    this.plot = plot;
    this.index = index;
    //@ts-expect-error
    plot.addParams(this, this.params);
  }

  public queryPending(): this {
    //@ts-expect-error
    this.plot?.pending(this);
    return this;
  }

  public update(): Promise<void> {
    //@ts-expect-error
    return this.plot?.update(this);
  }

  public abstract plotSpecs(): Spec[];
  public abstract query(filter: msql.FilterExpr): msql.SelectQuery | undefined;
  public abstract prepare(): Promise<void>;
}

/**
 * A mark that doesn't support data.
 *
 * `'axisFx' | 'axisFy' | 'axisX' | 'axisY' | 'frame' | 'graticule' | 'gridFx' | 'gridFy' | 'gridX'
 * | 'gridY' | 'hexgrid' | 'sphere' `
 */
export class MarkWithoutData<T extends MarkType> extends MarkBase<T, WithoutDataSpec<T>> {
  public plotSpecs(): WithoutDataSpec<T>[] {
    const { type, fields, values } = this;
    const options: Record<string, any> = {};
    for (const [channel, { value }] of values) {
      options[channel] = value;
    }
    /**
     * TODO @dangotbanned: Enforced waaaay too late
     *
     * - Should be enforced immediately after parsing and before MarkWithoutData` is initialized.
     * - `MarkWithoutData.fields` should not exist
     * - All of the `*Field*` methods also shouldn't be on `MarkBase`
     */
    if (fields.size) {
      throw new TypeError(
        `A mark that has no data cannot refer to data using fields, got: ${fields}`,
      );
    }
    return [{ type, options }];
  }

  public query(_filter: msql.FilterExpr = []): undefined {
    return;
  }
  public prepare(): Promise<void> {
    return;
  }
}

/**
 * In theory, would cover `'ruleX' | 'ruleY' | 'text' | 'textX' | 'textY'`.
 *
 * But, since they just use `Mark` (and don't define `reqs`) - the `vgplot` constructors could just
 * branch between `MarkWithData` and `MarkWithoutData`?
 */
// @ts-expect-error (class is probably going to be removed)
export class MarkOptionalData extends MarkBase {
  public plotSpecs(): unknown[] {
    throw new Error('Method not implemented.');
  }
  public query(_filter: msql.FilterExpr = []): msql.SelectQuery | undefined {
    throw new Error('Method not implemented.');
  }
  public prepare(): Promise<void> {
    throw new Error('Method not implemented.');
  }
}

function newSet<T>(): Set<T> {
  return new Set<T>();
}

function unnestTargets(targets: Iterable<string>): (e: Field) => Field {
  const names = new Set(targets);
  return (e: Field): Field =>
    isColumnRef(e.field) && names.has(e.field.column) ? e.withField(unnest(e.field)) : e;
}

function markQuery(channels: Iterable<Field>, table: string): msql.SelectQuery {
  // - `markQuery(..., skip)` is only used by `Density1DMark`
  //   - Not going to do that yet, pretending it doesn't exist
  // - `channel: 'orderby' (uwdata/mosaic#266) is handled here
  //   - `Highlight` adds that during `configureMark`
  const q = Query.from({ source: table });
  const dims = new Set<string>();
  let aggr = false;
  for (const { field, as } of channels) {
    if (isAggregateExpression(field)) {
      aggr = true;
    } else {
      if (dims.has(as)) {
        // oxlint-disable-next-line no-continue
        continue;
      }
      dims.add(as);
    }
    q.select({ [as]: field });
  }
  return aggr ? q.groupby([...dims]) : q;
}

/** The majority of marks require data. */
export class MarkWithData<T extends MarkType> extends MarkBase<T, WithDataSpec<T>> {
  // Required but arrives late
  public data: InlineColumns;

  constructor(
    public readonly type: T,
    params: Set<mc.Param<any>>,
    fields: Map<ChannelKey, Field>,
    values: Map<ChannelKey, Value | ObjectValue>,
    protected readonly source: TableSource<string | mc.Param<string>>,
    protected readonly reqs: Requirements<MarkOptions> = {},
  ) {
    if (typeof source.table !== 'string') {
      params.add(source.table);
    }
    super(type, params, fields, values);
    this._filterBy = source.filterBy;
    this.data = InlineColumns.UNINITIALIZED;
  }

  public query(filter: msql.FilterExpr = []): msql.SelectQuery {
    const { source } = this;
    const { unnest: targets } = source;
    const it = this.fields.values();
    const channels = targets.length ? map(it, unnestTargets(targets)) : it;
    return markQuery(channels, source.tableName()).where(filter);
  }
  private fieldInfoRequests(table: string): mc.FieldInfoRequest[] {
    const { fields, reqs } = this;
    // NOTE: 1st pass handles unique nodes in a `Map`, 2nd transforms into AoS w/ table name
    const nodesStats = new Map<msql.SQLNode, Set<mc.Stat>>();
    const empty = newSet<mc.Stat>;
    for (const [c, { field }] of fields.entries()) {
      const channel = c as OptionName<MarkOptions>;
      const requires = reqs[channel] ?? [];
      let column = field;
      if (field instanceof BinTransformNode) {
        ({ column } = field);
        requires.push(...field.stats.stats);
      }
      const stats = mapGetOrInsertLazy(nodesStats, column, empty);
      setUpdate(stats, requires);
    }
    return Array.from(nodesStats, ([column, stats]) => ({ table, column, stats: [...stats] }));
  }

  public async prepare(): Promise<void> {
    const { source } = this;
    // 1 - collect table name (may have been a param)
    // 2 - build the representation accepted by `queryFieldInfo`
    const requests = this.fieldInfoRequests(source.tableName());

    // 3 - await that, passing in coordinator too
    // oxlint-disable-next-line no-unused-vars
    const infos = await queryFieldInfo(this.coordinator, requests);

    // 4 (not sure) - create a "lookup" from the result
    // `infos` uses `Promise.all`, meaning that it'll have the same length and order of `requests` *unless* it did a `"*"` query
    if (requests.length !== infos.length) {
      throw new Error(
        `Mismatched field info lengths are not yet implemented, got (${requests.length} !== ${infos.length})`,
      );
    }

    // 5 (replace) - update `this.channels` in-place, assigning stats to top-level of each entry
    // Umm, that means `column: SQLNode` is *replaced by it's interpolation*?

    // 6 (remove) - assign to (uninitialized) `this._fieldInfo`, to indicate the state change
    throw new Error('FieldInfo result handling in prepare() is not yet implemented');
  }

  public setPlot(plot: Plot, index: number): void {
    super.setPlot(plot, index);
    this.queryPending();
  }

  public queryResult(data: Table): this {
    this.data = fromArrow(data);
    return this;
  }

  /** Covers `Mark.plotSpecs`, `markPlotSpec`, `channelOption` */
  public plotSpecs(): WithDataSpec<T>[] {
    const { type, data, fields, values } = this;
    const { numRows: length, columns } = data;
    const options: Record<string, any> = {};
    for (const [channel, { value }] of values) {
      options[channel] = value;
    }
    for (const [channel, field] of fields) {
      const { as } = field;
      const value = columns[as] ?? as;
      const scale = CHANNEL_TO_SCALE.get(channel);
      field.writeObservable(channel, scale ? { value, scale } : value, options);
    }
    return [{ type, data: { length }, options }];
  }
}
