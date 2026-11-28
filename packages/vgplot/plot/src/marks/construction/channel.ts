import { ColumnNameRefNode } from '@uwdata/mosaic-sql';
import type * as msql from '@uwdata/mosaic-sql';

import type { Arrayish } from '../../array.js';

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
  static fromNode(node: msql.SQLNode, as: string): Field {
    return new Field(node, node instanceof ColumnNameRefNode ? node.column : as);
  }

  static fromString(name: string, as: string = name): Field {
    return new Field(new ColumnNameRefNode(name), as);
  }

  withField(field: msql.SQLNode): this {
    return Reflect.construct(this.constructor, [field, this.as]);
  }

  writeObservable(channel: ChannelKey, value: FieldValues, options: Record<string, any>): void {
    options[channel] = value;
  }
}

/** Deals with `MarkOptions.channels`. */
export class ExtensionField extends Field {
  writeObservable(channel: ChannelKey, value: FieldValues, options: Record<string, any>): void {
    const extra = options['channels'] ?? ((options['channels'] = {}), options['channels']);
    extra[channel] = value;
  }
}

export interface Value<T = any> {
  value: T;
}

export type ObjectValue = Value<Record<string, any>>;
