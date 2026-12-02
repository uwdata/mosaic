import type * as mc from '@uwdata/mosaic-core';
import { ColumnNameRefNode } from '@uwdata/mosaic-sql';
import type * as msql from '@uwdata/mosaic-sql';

import type { Arrayish } from '../../array.js';
import type { Stats } from '../descriptions.js';

/** TODO: Narrow this */
export type ChannelKey = string;

export type FieldValues =
  | string
  | Arrayish<any>
  | { value: string | Arrayish<any>; scale: 'color' | 'opacity' };

export class Field {
  constructor(
    readonly field: msql.SQLNode,
    readonly as: string,
  ) {}

  /** TODO dangotbanned: review static `Field` */
  static fromNode(node: msql.SQLNode, as: string): Field {
    return new Field(node, node instanceof ColumnNameRefNode ? node.column : as);
  }

  /** TODO dangotbanned: review static `Field` */
  static fromString(name: string, as: string = name): Field {
    return new Field(new ColumnNameRefNode(name), as);
  }

  withField(field: msql.SQLNode): this {
    return Reflect.construct(this.constructor, [field, this.as]);
  }

  writeObservable(channel: ChannelKey, value: FieldValues, options: Record<string, any>): void {
    options[channel] = value;
  }

  intoRequest(table: string): mc.FieldInfoRequest {
    return { table, column: this.field };
  }
}

/**
 * A field channel that requests statistics from the backing database column.
 *
 * `BinTransform.stats` can be represented this way too.
 */
export class StatsField extends Field {
  constructor(
    field: msql.SQLNode,
    as: string,
    readonly stats: Stats,
  ) {
    super(field, as);
  }

  /** TODO dangotbanned: review if this still needs to support merging stats */
  intoRequest(table: string): mc.FieldInfoRequest {
    return { table, column: this.field, stats: this.stats };
  }
}

/** Deals with `MarkOptions.channels`. */
export class ExtensionField extends Field {
  writeObservable(channel: ChannelKey, value: FieldValues, options: Record<string, any>): void {
    const extra = options['channels'] ?? ((options['channels'] = {}), options['channels']);
    extra[channel] = value;
  }
}
/**
 * TODO dangotbanned: Remove the boxing?
 *
 * - Storing `fields` and `values` separately seems to avoid the need for nesting here
 * - `ObjectValue` turns out to work ([despite][1]) because `channelOption` would unbox before passing
 *   to observable
 *
 * [1]: https://github.com/uwdata/mosaic/commit/1f759515d8bca64b605a5d4d1f86af39ba192ab0
 */
export interface Value<T = any> {
  value: T;
}

export type ObjectValue = Value<Record<string, any>>;
