import type * as mc from '@uwdata/mosaic-core';
import { Param } from '@uwdata/mosaic-core';
import type * as msql from '@uwdata/mosaic-sql';
import { SQLNode, walk } from '@uwdata/mosaic-sql';

import { Transform } from '../../symbols.js';
import type { BinReturn } from '../../transforms/bin.js';
import type { TransformScaleName } from '../../types.js';
import type { ChannelStats } from '../descriptions.js';
import type { FieldOrLiteralColor, MarkOptions, OptionName } from '../options.js';
import type { MarkFieldsDeps, MarkParamDeps, Defer } from '../types.js';
import { isColor } from '../util/is-color.js';
import { isConstantOption } from '../util/is-constant-option.js';
import { isSymbol } from '../util/is-symbol.js';
import type { ChannelKey, Value, ObjectValue } from './channel.js';
import { Field } from './channel.js';

const PARAM = 'PARAM';
const TRANSFORM_SCALE_NAME: ReadonlySet<string> = new Set([
  'x',
  'y',
  'color',
  'length',
  'symbol',
  'r',
  'opacity',
]);

const { isArray } = Array;

function isTransformScaleName(channel: string): channel is TransformScaleName {
  return TRANSFORM_SCALE_NAME.has(channel);
}

/** A function that isn't {@link BinReturn}, typed so the symbol can be checked. */
interface AnyOtherFunction {
  (...args: any[]): any;
  [Transform]?: false;
}

export interface EmitValues {
  params: Set<mc.Param<any>>;
  values: Map<string, Value<any> | ObjectValue>;
}

export interface EmitFieldsValues extends EmitValues {
  fields: Map<ChannelKey, Field>;
}

/** A stateful parser for {@link MarkOptions}. */
export abstract class ParseContext<Emit extends EmitValues, MarkDeps extends MarkParamDeps> {
  constructor(
    /** The subset of seen {@link mc.Param}s which will be stored on the Mark. */
    protected readonly params = new Set<mc.Param<any>>(),

    /** Constants and initial values for {@link mc.Param}s. */
    protected readonly values = new Map<ChannelKey, Value | ObjectValue>(),

    /** Callbacks to resolve once we have a Mark instance. */
    protected readonly deferred: Defer<MarkDeps>[] = [],
  ) {}

  protected abstract get emit(): Emit;

  /**
   * Convert user input into a more uniform representation.
   *
   * Traverses `options`, populating the context's `Map` and `Set` properties with resolved entries.
   *
   * {@link ParseContext.deferred} (if non-empty), will need to be resolved with a Mark (see
   * {@link ParseContext.finish}).
   *
   * ### Implementation Note
   *
   * This design allows testing construction logic that does not depend on handing out references to
   * a partially constructed `Mark` instance.\
   * `finish` depends on parts of `Mark` that depend on `Plot`, which depends on access to Web APIs.
   */
  public parse<O extends MarkOptions>(options: O): Emit {
    // oxlint-disable-next-line guard-for-in
    for (const name in options) {
      const value = options[name];
      if (value !== undefined) {
        this.parseEntry(name, value);
      }
    }
    return this.emit;
  }

  /** Resolve any deferred parsing that requires connecting `mark` to it's dependents. */
  public finish<Mark extends MarkDeps>(mark: Mark): Mark {
    for (const fn of this.deferred) {
      fn(mark);
    }
    this.deferred.length = 0;
    return mark;
  }

  // TODO @dangotbanned: Add back in some of the errors from `OptionsImpl`
  /**
   * Throw an error for invalid input.
   *
   * `channel` and `value` are made accessible here for subclasses to override in edge cases.
   */
  protected throwTypeError(channel: string, value: unknown, message?: string): never {
    const msg = message ?? `Unsupported '${channel}' value, got: ${value}`;
    throw new TypeError(msg);
  }

  private deferParam(channel: ChannelKey, param: mc.Param<any>): Defer<MarkDeps> {
    const store = { value: param.value };
    this.values.set(channel, store);
    return (mark: MarkParamDeps): void =>
      param.addEventListener('value', (updated): Promise<void> => {
        store.value = updated;
        return mark.update();
      });
  }

  protected parseArray(channel: ChannelKey, value: any[]): void {
    this.values.set(channel, { value });
  }
  protected parseParam(channel: ChannelKey, value: mc.Param<any>): void {
    this.deferred.push(this.deferParam(channel, value));
  }
  protected parseString(channel: ChannelKey, value: string): void {
    this.values.set(channel, { value });
  }
  protected parseValue(channel: ChannelKey, value: number | boolean | string | null): void {
    this.values.set(channel, { value });
  }
  protected parseObject(channel: ChannelKey, value: Record<string, any>): void {
    if (value instanceof Param) {
      this.parseParam(channel, value);
    } else if (value instanceof SQLNode) {
      this.parseSQLNode(channel, value);
    } else if (isArray(value)) {
      this.parseArray(channel, value);
    } else {
      this.parseObjectUnknown(channel, value);
    }
  }

  protected parseEntry(channel: ChannelKey, value: MarkOptions[OptionName<MarkOptions>]): void {
    if (value === null) {
      // TODO @dangotbanned: remove cast when strict typing is enabled
      return this.parseValue(channel, value as null);
    }
    switch (typeof value) {
      case 'string': {
        return this.parseString(channel, value);
      }
      case 'number':
      case 'boolean': {
        return this.parseValue(channel, value);
      }
      case 'function': {
        return this.parseFunction(channel, value);
      }
      case 'object': {
        return this.parseObject(channel, value);
      }
      default: {
        this.throwTypeError(channel, value);
      }
    }
  }

  protected abstract parseFunction(channel: ChannelKey, value: unknown): void;
  protected abstract parseObjectUnknown(channel: ChannelKey, value: Record<string, any>): void;
  protected abstract parseSQLNode(channel: ChannelKey, value: msql.SQLNode): void;
}

/**
 * Parses options for a mark that was not provided `data`.
 *
 * This covers marks that optionally accept data and those which never do too.
 */
export class ParseValues extends ParseContext<EmitValues, MarkParamDeps> {
  protected get emit(): EmitValues {
    return { params: this.params, values: this.values };
  }
  protected parseFunction(channel: ChannelKey, value: unknown): void {
    this.throwTypeError(channel, value);
  }
  protected parseObjectUnknown(channel: ChannelKey, value: Record<string, any>): void {
    this.values.set(channel, { value });
  }
  protected parseSQLNode(channel: ChannelKey, value: msql.SQLNode): void {
    this.throwTypeError(channel, value);
  }
}

/**
 * Parses options for a mark that has been provided `data`.
 *
 * With `data` to refer to, we should expect {@link SQLNode} and (by default) treat strings as
 * implicit field references.
 */
export class ParseFieldsValues<
  MarkDeps extends MarkFieldsDeps = MarkFieldsDeps,
> extends ParseContext<EmitFieldsValues, MarkDeps> {
  constructor(
    params = new Set<mc.Param<any>>(),
    values = new Map<ChannelKey, Value | ObjectValue>(),
    deferred: Defer<MarkDeps>[] = [],
    protected readonly fields = new Map<ChannelKey, Field>(),
  ) {
    super(params, values, deferred);
  }

  protected get emit(): EmitFieldsValues {
    return { params: this.params, values: this.values, fields: this.fields };
  }

  protected parseFunction(channel: ChannelKey, value: BinReturn | AnyOtherFunction): void {
    if (value[Transform]) {
      this.parseBinTransform(channel, value);
    } else {
      this.throwTypeError(channel, value);
    }
  }

  protected collectParams(node: msql.SQLNode): void {
    const { params } = this;
    walk(node, (child) => {
      if (child.type === PARAM) {
        params.add((child as msql.ParamNode).param as mc.Param<any>);
      }
    });
  }
  private parseBinTransform(channel: ChannelKey, cb: BinReturn): void {
    if (!isTransformScaleName(channel)) {
      const msg = `A bin transform cannot be applied to a channel without a scale '${channel}', got: ${cb}`;
      this.throwTypeError(channel, cb, msg);
    }
    const { collectParams, writeField } = this;
    this.deferred.push((mark: MarkFieldsDeps): void => {
      const result = cb(mark, channel);
      // oxlint-disable-next-line guard-for-in
      for (const key in result) {
        const name = key as keyof typeof result;
        const node = result[name];
        collectParams(node);
        writeField(channel, Field.fromNode(node, channel).withStats(['min', 'max']));
      }
    });
  }

  protected writeField(channel: ChannelKey, value: Field): void {
    this.fields.set(channel, value);
  }

  protected parseSQLNode(channel: ChannelKey, node: msql.SQLNode): void {
    this.collectParams(node);
    this.writeField(channel, Field.fromNode(node, channel));
  }

  protected parseString(channel: ChannelKey, value: FieldOrLiteralColor): void {
    if (
      isConstantOption(channel) ||
      ((channel === 'stroke' || channel === 'fill') && isColor(value)) ||
      (channel === 'symbol' && isSymbol(value))
    ) {
      this.parseValue(channel, value);
    } else {
      this.writeField(channel, Field.fromString(value));
    }
  }

  protected parseObjectUnknown(channel: ChannelKey, value: Record<string, any>): void {
    if (channel === 'channels') {
      const channels = value;
      // oxlint-disable-next-line guard-for-in
      for (const fieldName in channels) {
        this.writeField(fieldName, Field.fromString(channels[fieldName], fieldName));
      }
    } else {
      this.values.set(channel, { value });
    }
  }
}

/**
 * TODO dangotbanned: fiddle with `ParseFieldsValues` to make room for branching the `Field` based
 * on a matching channel.
 *
 * ## Notes
 *
 * - 13x `MarkName`s will be based on this variant
 * - At most 2 field channels per-mark will use request stats
 * - Might be simplest to start with a successful `MARK_STATS.get(MarkName)` being a constructor
 *   argument?
 */
export class ParseStatsFieldsValues<
  MarkDeps extends MarkFieldsDeps = MarkFieldsDeps,
> extends ParseFieldsValues<MarkDeps> {
  constructor(
    params = new Set<mc.Param<any>>(),
    values = new Map<ChannelKey, Value | ObjectValue>(),
    deferred: Defer<MarkDeps>[] = [],
    fields = new Map<ChannelKey, Field>(),
    protected readonly reqStats: ChannelStats = new Map(),
  ) {
    super(params, values, deferred, fields);
  }

  protected writeField(channel: ChannelKey, value: Field): void {
    const stats = this.reqStats.get(channel);
    super.writeField(channel, stats ? value.withStats(stats) : value);
  }
}
