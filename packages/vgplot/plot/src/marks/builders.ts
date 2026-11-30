// oxlint-disable no-unused-vars
/**
 * Mockup of `vgplot/vgplot` builders.
 *
 * - What do they need access to?
 * - How much can be hidden in a DOM-style string interface "*Map"?
 */

import { Selection } from '@uwdata/mosaic-core';
import type * as mc from '@uwdata/mosaic-core';

import { source, type From, type TableSource } from '../data.js';
import type { Plot } from '../plot.js';
import type { MarkName, MarkType } from '../types.js';
import { ParseValues, ParseFieldsValues } from './construction/parse-options.js';
import { type MarkBase, MarkWithoutData, MarkWithData } from './Mark3.js';
import type { MarkOptions } from './options.js';

// Real thing would need to do the same dance as `spec/marks/*.ts`
type BarXOptions = MarkOptions;
type AxisXOptions = MarkOptions;
type RuleXOptions = MarkOptions;

type DataOptional<O extends MarkOptions> = [data: From, options?: O] | [options?: O];
type MarkReturn = unknown;

type TableSourceAny = TableSource<string | mc.Param<string>>;

type CondParse<Data extends TableSourceAny | undefined> = Data extends TableSourceAny
  ? ParseFieldsValues
  : ParseValues;

type CondMark<Data extends TableSourceAny | undefined> = Data extends TableSourceAny
  ? MarkWithData<any>
  : MarkWithoutData<any>;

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

/** 3.1 - decide if we need to parse both fields and values. */
export type MarkFunctionDecision1<Data extends TableSourceAny | undefined> = (
  name: MarkName,
  data: Data,
) => new (...args: any) => CondParse<Data>;

/** 3.2 - locate the constructor too */
export type MarkFunctionDecision2<Data extends TableSourceAny | undefined> = (
  name: MarkName,
  data: Data,
) => new (...args: any) => CondMark<Data>;

/**
 * 4 - Init context, call {@link ParseFieldsValues.parse}.
 *
 * _Somewhere around here `MarkName` needs to be translated to `type: MarkType`_.
 *
 * - `Density*` does with within it's options currently
 * - The others have the remapping in either the mark subclass or in the builder function
 */
export type ParseIt<
  Parse extends ParseValues | ParseFieldsValues,
  Ctor extends new (...args: any) => Parse,
> = (parseClass: Ctor, options: MarkOptions) => Parse;

/**
 * 5.1 - Collect refs from parse context's fields, passing them into the {@link MarkBase}
 * constructor.
 */
export type PartialInitMark<
  Data extends TableSourceAny | undefined,
  ParseContext extends CondParse<Data>,
  Mark extends CondMark<Data>,
  MarkConstructor extends new (...args: any) => Mark,
> = (type: MarkType, data: Data, context: ParseContext, markClass: MarkConstructor) => Mark;

/** 5.2 - Call {@link ParseFieldsValues.finish} with our {@link MarkBase}. */
export type FinishInitMark<Mark extends MarkWithData<any> | MarkWithoutData<any>> = (
  mark: Mark,
  context: Mark extends MarkWithData<any> ? ParseFieldsValues : ParseValues,
) => Mark;

/**
 * 6 - Roughly the closure that `vgplot/vgplot` ends with.
 *
 * That calls `Plot.addMark`
 *
 * - Passing `(plot, index)` as required arguments into the mark constructor is my main want
 * - Moving the `guideMarks` string stuff would be nice too
 */
export type IntoPlotDirective<M extends MarkBase<any, any>> = (mark: M) => (plot: Plot) => void;

/** Most marks require data and accept options. */
export function barX(data: From, options: BarXOptions = {}): MarkReturn {
  // TODO @dangotbanned: reshape these APIs for a nicer flow
  // 1. `parse` should return what we need for mark (not `this`)
  // 2. `finish` should return `mark` (not `this`)
  const parser = new ParseFieldsValues().parse(options);
  const { params, fields, values } = parser;
  const mark = new MarkWithData('barX', params, fields, values, source(data));
  parser.finish(mark);
  throw new Error('not yet implemented');
}

/** Data-less marks only allow options. */
export function axisX(options: AxisXOptions = {}): MarkReturn {
  const parser = new ParseValues().parse(options);
  const { params, values } = parser;
  const TODO_MOVE_FIELDS_TO_SUBCLASS = new Map();
  const mark = new MarkWithoutData('axisX', params, TODO_MOVE_FIELDS_TO_SUBCLASS, values);
  parser.finish(mark);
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
  let data: From | undefined = undefined;
  // oxlint-disable-next-line init-declarations
  let channels: RuleXOptions;
  if (!args.length) {
    channels = {};
  } else {
    const [dataOrOptions, options] = args;
    if ('table' in dataOrOptions) {
      data = dataOrOptions;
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
