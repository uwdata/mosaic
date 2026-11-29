// oxlint-disable no-unused-vars
/**
 * Mockup of `vgplot/vgplot` builders.
 *
 * - What do they need access to?
 * - How much can be hidden in a DOM-style string interface "*Map"?
 */

import { Selection } from '@uwdata/mosaic-core';
import type * as mc from '@uwdata/mosaic-core';

import type { From, TableSource } from '../data.js';
import type { Plot } from '../plot.js';
import type { MarkName, MarkType } from '../types.js';
import type { ParseContext } from './construction/parse-options.js';
import type { MarkBase } from './Mark3.js';
import type { MarkOptions } from './options.js';

// Real thing would need to do the same dance as `spec/marks/*.ts`
type BarXOptions = MarkOptions;
type AxisXOptions = MarkOptions;
type RuleXOptions = MarkOptions;

type DataOptional<O extends MarkOptions> = [data: From, options?: O] | [options?: O];
type MarkReturn = unknown;

type TableSourceAny = TableSource<string | mc.Param<string>>;

/** TODO dangotbanned: fill this in after splitting up `ParseContext` */
type ParseContextClass = new (...args: any) => ParseContext;

type MarkClass = new (...args: any) => MarkBase<any, any>;

/** 1 - fits `ruleX` after it shuffles positions. */
export type MarkFunctionStateInit = [name: MarkName, data: From | undefined, options: MarkOptions];

/**
 * 2 - `from()` -> `source()`.
 *
 * _`../data.ts#source` can already handle inline data, but it isn't modeled in `Mark*` yet._
 *
 * - `barX` always does this step
 * - `axisX` will skip
 * - `ruleX` only if defined
 */
export type MarkFunctionStateWrappedData = [
  name: MarkName,
  data: TableSourceAny | undefined,
  options: MarkOptions,
];

/**
 * 3.1 - decide if we need to parse both fields and values.
 *
 * **Blocked**: needs `ParseContext` to be split
 */
export type MarkFunctionDecision1 = (
  name: MarkName,
  data: TableSourceAny | undefined,
) => ParseContextClass;

/** 3.2 - locate the constructor too */
export type MarkFunctionDecision2 = (name: MarkName, data: TableSourceAny | undefined) => MarkClass;

/**
 * 4 - Init context, call {@link ParseContext.parse}.
 *
 * _Somewhere around here `MarkName` needs to be translated to `type: MarkType`_.
 *
 * - `Density*` does with within it's options currently
 * - The others have the remapping in either the mark subclass or in the builder function
 */
export type ParseIt = (parseClass: ParseContextClass, options: MarkOptions) => ParseContext;

/**
 * 5.1 - Collect refs from parse context's fields, passing them into the {@link MarkBase}
 * constructor.
 */
export type PartialInitMark = (
  type: MarkType,
  data: TableSourceAny | undefined,
  context: ParseContext,
  markClass: MarkClass,
) => MarkBase<any, any>;

/** 5.2 - Call {@link ParseContext.finish} with our {@link MarkBase}. */
export type FinishInitMark = (
  mark: MarkBase<any, any>,
  context: ParseContext,
) => MarkBase<any, any>;

/**
 * 6 - Roughly the closure that `vgplot/vgplot` ends with.
 *
 * That calls `Plot.addMark`
 *
 * - Passing `(plot, index)` as required arguments into the mark constructor is my main want
 * - Moving the `guideMarks` string stuff would be nice too
 */
export type IntoPlotDirective = (mark: MarkBase<any, any>) => (plot: Plot) => void;

/** Most marks require data and accept options. */
export function barX(data: From, options: BarXOptions = {}): MarkReturn {
  throw new Error('not yet implemented');
}

/** Data-less marks only allow options. */
export function axisX(options: AxisXOptions = {}): MarkReturn {
  throw new Error('not yet implemented');
}

/**
 * Optional data marks allow passing the `options` into the `data` position.
 *
 * ## Note
 *
 * Others in this group have examples using inline data.
 *
 * E.g. [text][1], [ruleY][2] but I seem to have missed that before. Those cases look too small to
 * benefit from forcing into a DB. So inline data support will need to come back later.
 *
 * [1]: https://github.com/uwdata/mosaic/blob/abf68d4c969e313206038973ef123c1cba37cff2/specs/esm/nyc-taxi-rides.js#L57-L68
 *
 * [2]: https://github.com/uwdata/mosaic/blob/abf68d4c969e313206038973ef123c1cba37cff2/specs/esm/airline-travelers.js#L9-L10
 */
export function ruleX(data: From, options?: RuleXOptions): MarkReturn;
export function ruleX(options?: RuleXOptions): MarkReturn;
export function ruleX(...args: DataOptional<RuleXOptions>): MarkReturn {
  let source: From | undefined = undefined;
  // oxlint-disable-next-line init-declarations
  let channels: RuleXOptions;
  if (!args.length) {
    channels = {};
  } else {
    const [dataOrOptions, options] = args;
    if ('table' in dataOrOptions) {
      source = dataOrOptions;
      channels = options ?? {};
    } else if (options) {
      throw new Error(
        `Invalid arguments expected a single options argument, got: ${dataOrOptions}, ${options}`,
      );
    } else {
      channels = dataOrOptions;
    }
  }

  throw new Error('not yet implemented');
}

/** Do we accept valid cases and reject the bad ones? */
function tryRuleX(): void {
  let complex = ruleX();

  const data = { table: 'table-name', options: {} } as const;
  const options = { dx: 10, dy: 10, fill: 'black' };

  complex = ruleX({ dx: 10, dy: 10, fill: 'black' });
  // Options is required here because the `from` builder handles that
  complex = ruleX({ table: 'table-name', options: {} });
  complex = ruleX(
    { table: 'another', options: { filterBy: Selection.single() } },
    { dx: 10, dy: 10, fill: 'black' },
  );

  //@ts-expect-error
  complex = ruleX(1);
  //@ts-expect-error
  complex = ruleX({}, {});
  //@ts-expect-error
  complex = ruleX(options, data);
  //@ts-expect-error
  complex = ruleX(data, options, options);
}
