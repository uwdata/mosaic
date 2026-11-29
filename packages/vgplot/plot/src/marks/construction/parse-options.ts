import type * as mc from '@uwdata/mosaic-core';
import { Param } from '@uwdata/mosaic-core';
import type * as msql from '@uwdata/mosaic-sql';
import { isNode, walk } from '@uwdata/mosaic-sql';

import { Transform } from '../../symbols.js';
import type { BinReturn } from '../../transforms/bin.js';
import type { TransformScaleName } from '../../types.js';
import type { FieldOrLiteralColor, MarkOptions, OptionName } from '../options.js';
import type { MarkCircularDeps } from '../types.js';
import { isColor } from '../util/is-color.js';
import { isConstantOption } from '../util/is-constant-option.js';
import { isSymbol } from '../util/is-symbol.js';
import type { ChannelKey, Value, ObjectValue } from './channel.js';
import { Field } from './channel.js';

const PARAM = 'PARAM';
const PRIMTIVE: ReadonlySet<string> = new Set(['string', 'number', 'boolean']);
const TRANSFORM_SCALE_NAME: ReadonlySet<string> = new Set([
  'x',
  'y',
  'color',
  'length',
  'symbol',
  'r',
  'opacity',
]);

function isBinTransform(value: any): value is BinReturn {
  return typeof value === 'function' && value[Transform];
}
function isPrimitive(value: unknown): value is string | number | boolean | null {
  return PRIMTIVE.has(typeof value) || value === null;
}

function isTransformScaleName(channel: string): channel is TransformScaleName {
  return TRANSFORM_SCALE_NAME.has(channel);
}

type DeferredInit = (mark: MarkCircularDeps) => void;

// oxlint-disable guard-for-in
export class ParseContext {
  constructor(
    readonly params = new Set<mc.Param<any>>(),
    readonly fields = new Map<ChannelKey, Field>(),
    readonly values = new Map<ChannelKey, Value | ObjectValue>(),
    readonly deferred: DeferredInit[] = [],
  ) {}

  /**
   * Convert user input into a more uniform representation.
   *
   * Traverses `options`, populating {@link ParseContext.params}, {@link ParseContext.fields} and
   * {@link ParseContext.values} with resolved entries.
   *
   * {@link ParseContext.deferred} (if non-empty) will be filled with callbacks that depend on a
   * `Mark` instance to resolve, see {@link ParseContext.finish}
   *
   * ### Implementation Note
   *
   * This design allows testing construction logic that does not depend on handing out references to
   * a partially constructed `Mark` instance.\
   * `finish` depends on parts of `Mark` that depend on `Plot`, which depends on access to Web APIs.
   */
  public parse<O extends MarkOptions>(options: O): this {
    for (const name in options) {
      const value = options[name];
      if (value !== undefined) {
        this.parseEntry(name, value);
      }
    }
    return this;
  }

  /** Resolve any deferred parsing that requires connecting `mark` to it's dependents. */
  public finish(mark: MarkCircularDeps): this {
    for (const fn of this.deferred) {
      fn(mark);
    }
    this.deferred.length = 0;
    return this;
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

  private deferBinTransform(channel: ChannelKey, cb: BinReturn): DeferredInit {
    if (!isTransformScaleName(channel)) {
      const msg = `A bin transform cannot be applied to a channel without a scale '${channel}', got: ${cb}`;
      this.throwTypeError(channel, cb, msg);
    }
    const { parseSQLNode } = this;
    return (mark: MarkCircularDeps): void => {
      const result = cb(mark, channel);
      for (const key in result) {
        const name = key as keyof typeof result;
        parseSQLNode(name, result[name]);
      }
    };
  }

  private deferParam(channel: ChannelKey, param: mc.Param<any>): DeferredInit {
    const store = { value: param.value };
    this.values.set(channel, store);
    return (mark: MarkCircularDeps): void =>
      param.addEventListener('value', (updated): Promise<void> => {
        store.value = updated;
        return mark.update();
      });
  }

  protected parseSQLNode(channel: ChannelKey, node: msql.SQLNode): void {
    const { params } = this;
    walk(node, (child) => {
      if (child.type === PARAM) {
        params.add((child as msql.ParamNode).param as mc.Param<any>);
      }
    });
    this.fields.set(channel, Field.fromNode(node, channel));
  }

  protected parseString(channel: ChannelKey, value: FieldOrLiteralColor): void {
    if (
      isConstantOption(channel) ||
      ((channel === 'stroke' || channel === 'fill') && isColor(value)) ||
      (channel === 'symbol' && isSymbol(value))
    ) {
      this.parseValue(channel, value);
    } else {
      this.fields.set(channel, Field.fromString(value));
    }
  }
  protected parsePrimitive(
    channel: ChannelKey,
    value: number | boolean | FieldOrLiteralColor,
  ): void {
    return typeof value === 'string'
      ? this.parseString(channel, value)
      : this.parseValue(channel, value);
  }

  protected parseValue(
    channel: ChannelKey,
    value: number | boolean | FieldOrLiteralColor | any[],
  ): void {
    this.values.set(channel, { value });
  }

  protected parseObject(channel: ChannelKey, value: Record<string, any>): void {
    this.values.set(channel, { value });
  }

  /**
   * TODO dangotbanned: `fields` support should not be defined in the base `ParseContext`.
   *
   * - Marks that require data will continue using something like the current version
   * - Marks that never support data can be much simpler
   *
   *   - `fields` doesn't need to exist
   *   - Strings are always values
   *   - `Param` is the single (accepted) with special handling
   *   - `isNode` **should** be checked and error early
   *   - `BinTransform` _could_ be checked or just treat objects as objects?
   * - Marks that optionally support data can branch between those options based on if they got data
   *
   *   - They know about data and `Parse` doesn't need to
   */
  protected parseEntry(channel: ChannelKey, value: MarkOptions[OptionName<MarkOptions>]): void {
    if (isPrimitive(value)) {
      this.parsePrimitive(channel, value);
    } else if (value instanceof Param) {
      this.deferred.push(this.deferParam(channel, value));
    } else if (isNode(value)) {
      this.parseSQLNode(channel, value);
    } else if (Array.isArray(value)) {
      this.parseValue(channel, value);
    } else if (isBinTransform(value)) {
      this.deferred.push(this.deferBinTransform(channel, value));
    } else if (typeof value === 'object') {
      if (channel === 'channels') {
        const channels = value as Record<string, string>;
        for (const fieldName in channels) {
          this.fields.set(fieldName, Field.fromString(channels[fieldName], fieldName));
        }
      } else {
        this.parseObject(channel, value);
      }
    } else {
      this.throwTypeError(channel, value);
    }
  }
}
// oxlint-enable guard-for-in
