import { AggregateExpression, SQLExpression } from '../Expression.js';
import { ParamRef } from '../Param.js';
import { PlotMarkData } from '../PlotFrom.js';
import { ChannelName, CurveName, FrameAnchor, Interval, Reducer, ScaleName } from '../PlotTypes.js';
import { Transform } from '../Transform.js';

type ChannelScale = ScaleName | 'auto' | boolean | null;

/**
 * A channel’s values may be expressed as:
 *
 * - A field name, to extract the corresponding value for each datum
 * - An iterable of values, typically of the same length as the data
 * - A channel transform or SQL expression
 * - A constant number or boolean
 * - Null to represent no value
 */
export type ChannelValue =
  | any[] // column of values
  | (string & Record<never, never>) // field or literal color; see also https://github.com/microsoft/TypeScript/issues/29729
  | number // constant
  | boolean // constant
  | null // constant
  | Transform
  | SQLExpression
  | AggregateExpression;

/**
 * When specifying a mark channel’s value, you can provide a {value, scale} object to override the
 * scale that would normally be associated with the channel.
 */
export type ChannelValueSpec =
  | ChannelValue
  | { value: ChannelValue; label?: string; scale?: ScaleName | 'auto' | boolean | null };

/**
 * In some contexts, when specifying a mark channel’s value, you can provide a {value, interval}
 * object to specify an associated interval.
 */
export type ChannelValueIntervalSpec =
  | ChannelValueSpec
  | { value: ChannelValue; interval: Interval };

/** A channel name, or an implied one for domain sorting. */
type ChannelDomainName = ChannelName | 'data' | 'width' | 'height';

/**
 * The available inputs for imputing scale domains. In addition to a named channel, an input may be
 * specified as:
 *
 * - _data_ - impute from mark data
 * - _width_ - impute from |_x2_ - _x1_|
 * - _height_ - impute from |_y2_ - _y1_|
 * - Null - impute from input order
 *
 * If the _x_ channel is not defined, the _x2_ channel will be used instead if available, and
 * similarly for _y_ and _y2_; this is useful for marks that implicitly stack. The _data_ input is
 * typically used in conjunction with a custom **reduce** function, as when the built-in
 * single-channel reducers are insufficient.
 */
export type ChannelDomainValue = ChannelDomainName | `-${ChannelDomainName}` | null;

/** Options for imputing scale domains from channel values. */
export interface ChannelDomainOptions {
  /**
   * How to produce a singular value (for subsequent sorting) from aggregated channel values; one
   * of:
   *
   * - True (default) - alias for _max_
   * - False or null - disabled; don’t impute the scale domain
   * - A named reducer implementation such as _count_ or _sum_
   * - A function that takes an array of values and returns the reduced value
   * - An object that implements the _reduceIndex_ method
   */
  reduce?: Reducer | boolean | null;

  /** How to order reduced values. */
  order?: 'ascending' | 'descending' | null;

  /** If true, reverse the order after sorting. */
  reverse?: boolean;

  /**
   * If a positive number, limit the domain to the first _n_ sorted values. If a negative number,
   * limit the domain to the last _-n_ sorted values. Hence, a positive **limit** with **reverse**
   * true will return the top _n_ values in descending order.
   *
   * If an array [_lo_, _hi_], slices the sorted domain from _lo_ (inclusive) to _hi_ (exclusive).
   * As with [_array_.slice][1], if either _lo_ or _hi_ are negative, it indicates an offset from
   * the end of the array; if _lo_ is undefined it defaults to 0, and if _hi_ is undefined it
   * defaults to Infinity.
   *
   * Note: limiting the imputed domain of one scale, say _x_, does not affect the imputed domain of
   * another scale, say _y_; each scale domain is imputed independently.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/slice
   */
  limit?: number | [lo?: number, hi?: number];
}

/** How to derive a scale’s domain from a channel’s values. */
export type ChannelDomainValueSpec =
  | ChannelDomainValue
  | ({ value: ChannelDomainValue } & ChannelDomainOptions);

/** How to impute scale domains from channel values. */
export type ChannelDomainSort = {
  [key in ScaleName]?: ChannelDomainValueSpec;
} & ChannelDomainOptions;

/**
 * Output channels for aggregating transforms, such as bin and group. Each declared output channel
 * has an associated reducer, and typically a corresponding input channel in _options_. Non-grouping
 * channels declared in _options_ but not _outputs_ are computed on reduced data after grouping,
 * which defaults to the array of data for the current group.
 *
 * If **title** is in _options_ but not _outputs_, the reducer defaults to summarizing the most
 * common values. If **href** is in _options_ but not _outputs_, the reducer defaults to _first_.
 * When **x1** or **x2** is in _outputs_, reads the input channel **x** if **x1** or **x2** is not
 * in _options_; likewise for **y1** or **y2**, reads the input channel **y** if **y1** or **y2** is
 * not in _options_.
 */
export type ChannelReducers<T = Reducer> = {
  [key in ChannelName]?: T | { reduce: T; scale?: ChannelScale } | null;
};

/** Abstract (unscaled) values, and associated scale, per channel. */
export type ChannelStates = {
  [key in ChannelName]?: { value: any[]; scale: ScaleName | null };
};

/** Possibly-scaled values for each channel. */
export type ChannelValues = {
  [key in ChannelName]?: any[];
} & { channels: ChannelStates };

/**
 * How to order values; one of:
 *
 * - A function for comparing data, returning a signed number
 * - A channel value definition for sorting given values in ascending order
 * - A {value, order} object for sorting given values
 * - A {channel, order} object for sorting the named channel’s values
 */
export type SortOrder =
  | ChannelValue
  | { value?: ChannelValue; order?: 'ascending' | 'descending' }
  | { channel?: ChannelName | `-${ChannelName}`; order?: 'ascending' | 'descending' };

/** The pointer mode for the tip; corresponds to pointerX, pointerY, and pointer. */
export type TipPointer = 'x' | 'y' | 'xy';

/** Selection filters to apply internally to mark data. */
export type SelectFilter =
  | 'first'
  | 'last'
  | 'maxX'
  | 'maxY'
  | 'minX'
  | 'minY'
  | 'nearest'
  | 'nearestX'
  | 'nearestY';

export interface MarkData {
  /** The data source for the mark. */
  data: PlotMarkData;
}

export interface MarkDataOptional {
  /** The data source for the mark. */
  data?: PlotMarkData;
}

/** Shared options for all marks. */
export interface MarkOptions {
  /**
   * Applies a transform to filter the mark’s index according to the given channel values; only
   * truthy values are retained.
   *
   * Note that filtering only affects the rendered mark index, not the associated channel values,
   * and has no effect on imputed scale domains.
   */
  filter?: ChannelValue;

  /**
   * Applies a filter transform after data is loaded to highlight selected values only. For example,
   * `first` and `last` select the first or last values of series only (using the _z_ channel to
   * separate series). Meanwhile, `nearestX` and `nearestY` select the point nearest to the pointer
   * along the _x_ or _y_ channel dimension. Unlike Mosaic selections, a mark level _select_ is
   * internal to the mark only, and does not populate a param or selection value to be shared across
   * clients.
   *
   * Note that filtering only affects the rendered mark index, not the associated channel values,
   * and has no effect on imputed scale domains.
   */
  select?: SelectFilter;

  /** Applies a transform to reverse the order of the mark’s index, say for reverse input order. */
  reverse?: boolean | ParamRef;

  /**
   * Either applies a transform to sort the mark’s index by the specified channel values, or imputes
   * ordinal scale domains from this mark’s channels.
   *
   * When imputing ordinal scale domains from channel values, the **sort** option is an object whose
   * keys are ordinal scale names such as _x_ or _fx_, and whose values are channel names such as
   * _y_, _y1_, or _y2_. For example, to impute the _y_ scale’s domain from the associated _x_
   * channel values in ascending order:
   *
   * ```js
   * sort: {
   *   y: 'x';
   * }
   * ```
   *
   * For different sort options for different scales, replace the channel name with a _value_ object
   * and per-scale options:
   *
   * ```js
   * sort: {
   *   y: {
   *     value: '-x';
   *   }
   * }
   * ```
   *
   * When sorting the mark’s index, the **sort** option is instead one of:
   *
   * - A channel value definition for sorting given values in ascending order
   * - A {value, order} object for sorting given values
   * - A {channel, order} object for sorting the named channel’s values
   */
  sort?: SortOrder | ChannelDomainSort;

  /** The horizontal facet position channel, for mark-level faceting, bound to the _fx_ scale. */
  fx?: ChannelValue;

  /** The vertical facet position channel, for mark-level faceting, bound to the _fy_ scale. */
  fy?: ChannelValue;

  /**
   * Whether to enable or disable faceting; one of:
   *
   * - _auto_ (default) - automatically determine if this mark should be faceted
   * - _include_ (or true) - draw the subset of the mark’s data in the current facet
   * - _exclude_ - draw the subset of the mark’s data _not_ in the current facet
   * - _super_ - draw this mark in a single frame that covers all facets
   * - Null (or false) - repeat this mark’s data across all facets (_i.e._, no faceting)
   *
   * When a mark uses _super_ faceting, it is not allowed to use position scales (_x_, _y_, _fx_, or
   * _fy_); _super_ faceting is intended for decorations, such as labels and legends.
   *
   * When top-level faceting is used, the default _auto_ setting is equivalent to _include_ when the
   * mark data is strictly equal to the top-level facet data; otherwise it is equivalent to null.
   * When the _include_ or _exclude_ facet mode is chosen, the mark data must be parallel to the
   * top-level facet data: the data must have the same length and order. If the data are not
   * parallel, then the wrong data may be shown in each facet. The default _auto_ therefore requires
   * strict equality (`===`) for safety, and using the facet data as mark data is recommended when
   * using the _exclude_ facet mode. (To construct parallel data safely, consider using
   * [_array_.map][1] on the facet data.)
   *
   * When mark-level faceting is used, the default _auto_ setting is equivalent to _include_: the
   * mark will be faceted if either the **fx** or **fy** channel option (or both) is specified. The
   * null or false option will disable faceting, while _exclude_ draws the subset of the mark’s data
   * _not_ in the current facet.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map
   */
  facet?: 'auto' | 'include' | 'exclude' | 'super' | boolean | null | ParamRef;

  /**
   * How to place the mark with respect to facets; one of:
   *
   * - Null (default for most marks) - display the mark in each non-empty facet
   * - _top_, _right_, _bottom_, or _left_ - display the mark only in facets on the given side
   * - _top-empty_, _right-empty_, _bottom-empty_, or _left-empty_ (default for axis marks) - display
   *   the mark only in facets that have empty space on the given side: either the margin, or an
   *   empty facet
   * - _empty_ - display the mark in empty facets only
   */
  facetAnchor?:
    | 'top'
    | 'right'
    | 'bottom'
    | 'left'
    | 'top-left'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-right'
    | 'top-empty'
    | 'right-empty'
    | 'bottom-empty'
    | 'left-empty'
    | 'empty'
    | null
    | ParamRef;

  /**
   * Shorthand to set the same default for all four mark margins: **marginTop**, **marginRight**,
   * **marginBottom**, and **marginLeft**; typically defaults to 0, except for axis marks.
   */
  margin?: number | ParamRef;

  /**
   * The mark’s top margin; the minimum distance in pixels between the top edges of the inner and
   * outer plot area.
   */
  marginTop?: number | ParamRef;

  /**
   * The mark’s right margin; the minimum distance in pixels between the right edges of the mark’s
   * inner and outer plot area.
   */
  marginRight?: number | ParamRef;

  /**
   * The mark’s bottom margin; the minimum distance in pixels between the bottom edges of the inner
   * and outer plot area.
   */
  marginBottom?: number | ParamRef;

  /**
   * The mark’s left margin; the minimum distance in pixels between the left edges of the inner and
   * outer plot area.
   */
  marginLeft?: number | ParamRef;

  /**
   * The [aria-description][1]; a constant textual description.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-description
   */
  ariaDescription?: string | ParamRef;

  /**
   * The [aria-hidden][1] state; a constant indicating whether the element is exposed to an
   * accessibility API.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-hidden
   */
  ariaHidden?: string | ParamRef;

  /**
   * The [aria-label][1]; a channel specifying short textual labels representing the value in the
   * accessibility tree.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes/aria-label
   */
  ariaLabel?: ChannelValue;

  /**
   * The [pointer-events][1] property; a constant string such as _none_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/pointer-events
   */
  pointerEvents?: string | ParamRef;

  /**
   * The title; a channel specifying accessible, short textual descriptions as strings (possibly
   * with newlines). If the tip option is specified, the title will be displayed with an interactive
   * tooltip instead of using the SVG [title element][1].
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Element/title
   */
  title?: ChannelValue;

  /** Whether to generate a tooltip for this mark, and any tip options. */
  tip?: boolean | TipPointer | (TipOptions & { pointer?: TipPointer }) | ParamRef;

  /**
   * Additional named channels, for example to include in a tooltip. Consists of (channel name, data
   * field name) key-value pairs.
   */
  channels?: Record<string, string>;

  /**
   * How to clip the mark; one of:
   *
   * - _frame_ or true - clip to the plot’s frame (inner area)
   * - _sphere_ - clip to the projected sphere (_e.g._, front hemisphere)
   * - Null or false - do not clip
   *
   * The _sphere_ clip option requires a geographic projection.
   */
  clip?: 'frame' | 'sphere' | boolean | null | ParamRef;

  /**
   * The horizontal offset in pixels; a constant option. On low-density screens, an additional 0.5px
   * offset may be applied for crisp edges.
   */
  dx?: number | ParamRef;

  /**
   * The vertical offset in pixels; a constant option. On low-density screens, an additional 0.5px
   * offset may be applied for crisp edges.
   */
  dy?: number | ParamRef;

  /**
   * The [fill][1]; a constant CSS color string, or a channel typically bound to the _color_ scale.
   * If all channel values are valid CSS colors, by default the channel will not be bound to the
   * _color_ scale, interpreting the colors literally.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/fill
   */
  fill?: ChannelValueSpec | ParamRef;

  /**
   * The [fill-opacity][1]; a constant number between 0 and 1, or a channel typically bound to the
   * _opacity_ scale. If all channel values are numbers in [0, 1], by default the channel will not
   * be bound to the _opacity_ scale, interpreting the opacities literally.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/fill-opacity
   */
  fillOpacity?: ChannelValueSpec | ParamRef;

  /**
   * The [stroke][1]; a constant CSS color string, or a channel typically bound to the _color_
   * scale. If all channel values are valid CSS colors, by default the channel will not be bound to
   * the _color_ scale, interpreting the colors literally.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke
   */
  stroke?: ChannelValueSpec | ParamRef;

  /**
   * The [stroke-dasharray][1]; a constant number indicating the length in pixels of alternating
   * dashes and gaps, or a constant string of numbers separated by spaces or commas (_e.g._, _10 2_
   * for dashes of 10 pixels separated by gaps of 2 pixels), or _none_ (the default) for no dashing
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dasharray
   */
  strokeDasharray?: string | number | ParamRef;

  /**
   * The [stroke-dashoffset][1]; a constant indicating the offset in pixels of the first dash along
   * the stroke; defaults to zero.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-dashoffset
   */
  strokeDashoffset?: string | number | ParamRef;

  /**
   * The [stroke-linecap][1]; a constant specifying how to cap stroked paths, such as _butt_,
   * _round_, or _square_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-linecap
   */
  strokeLinecap?: string | ParamRef;

  /**
   * The [stroke-linejoin][1]; a constant specifying how to join stroked paths, such as _bevel_,
   * _miter_, _miter-clip_, or _round_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-linejoin
   */
  strokeLinejoin?: string | ParamRef;

  /**
   * The [stroke-miterlimit][1]; a constant number specifying how to limit the length of _miter_
   * joins on stroked paths.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-miterlimit
   */
  strokeMiterlimit?: number | ParamRef;

  /**
   * The [stroke-opacity][1]; a constant between 0 and 1, or a channel typically bound to the
   * _opacity_ scale. If all channel values are numbers in [0, 1], by default the channel will not
   * be bound to the _opacity_ scale, interpreting the opacities literally.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-opacity
   */
  strokeOpacity?: ChannelValueSpec;

  /**
   * The [stroke-width][1]; a constant number in pixels, or a channel.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/stroke-width
   */
  strokeWidth?: ChannelValueSpec;

  /**
   * The [opacity][1]; a constant between 0 and 1, or a channel typically bound to the _opacity_
   * scale. If all channel values are numbers in [0, 1], by default the channel will not be bound to
   * the _opacity_ scale, interpreting the opacities literally. For faster rendering, prefer the
   * **strokeOpacity** or **fillOpacity** option.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/opacity
   */
  opacity?: ChannelValueSpec;

  /**
   * The [mix-blend-mode][1]; a constant string specifying how to blend content such as _multiply_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/mix-blend-mode
   */
  mixBlendMode?: string | ParamRef;

  /**
   * A CSS [filter][1]; a constant string used to adjust the rendering of images, such as
   * _blur(5px)_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/filter
   */
  imageFilter?: string | ParamRef;

  /**
   * The [paint-order][1]; a constant string specifying the order in which the **fill**, **stroke**,
   * and any markers are drawn; defaults to _normal_, which draws the fill, then stroke, then
   * markers; defaults to _stroke_ for the text mark to create a “halo” around text to improve
   * legibility.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/paint-order
   */
  paintOrder?: string | ParamRef;

  /**
   * The [shape-rendering][1]; a constant string such as _crispEdges_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/shape-rendering
   */
  shapeRendering?: string | ParamRef;

  /**
   * The [href][1]; a channel specifying URLs for clickable links. May be used in conjunction with
   * the **target** option to open links in another window.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/href
   */
  href?: ChannelValue;

  /**
   * The [target][1]; a constant string specifying the target window (_e.g._, __blank_) for
   * clickable links; used in conjunction with the **href** option.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/target
   */
  target?: string | ParamRef;
}

/** Options for insetting rectangular shapes. */
export interface InsetOptions {
  /**
   * Shorthand to set the same default for all four insets: **insetTop**, **insetRight**,
   * **insetBottom**, and **insetLeft**. All insets typically default to zero, though not always
   * (say when using bin transform). A positive inset reduces effective area, while a negative inset
   * increases it.
   */
  inset?: number | ParamRef;

  /**
   * Insets the top edge by the specified number of pixels. A positive value insets towards the
   * bottom edge (reducing effective area), while a negative value insets away from the bottom edge
   * (increasing it).
   */
  insetTop?: number | ParamRef;

  /**
   * Insets the right edge by the specified number of pixels. A positive value insets towards the
   * left edge (reducing effective area), while a negative value insets away from the left edge
   * (increasing it).
   */
  insetRight?: number | ParamRef;

  /**
   * Insets the bottom edge by the specified number of pixels. A positive value insets towards the
   * top edge (reducing effective area), while a negative value insets away from the top edge
   * (increasing it).
   */
  insetBottom?: number | ParamRef;

  /**
   * Insets the left edge by the specified number of pixels. A positive value insets towards the
   * right edge (reducing effective area), while a negative value insets away from the right edge
   * (increasing it).
   */
  insetLeft?: number | ParamRef;
}

/** Options for styling text (independent of anchor position). */
export interface TextStyles {
  /**
   * The [text anchor][1] controls how text is aligned (typically horizontally) relative to its
   * anchor point; it is one of _start_, _end_, or _middle_. If the frame anchor is _left_,
   * _top-left_, or _bottom-left_, the default text anchor is _start_; if the frame anchor is
   * _right_, _top-right_, or _bottom-right_, the default is _end_; otherwise it is _middle_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/text-anchor
   */
  textAnchor?: 'start' | 'middle' | 'end' | ParamRef;

  /**
   * The line height in ems; defaults to 1. The line height affects the (typically vertical)
   * separation between adjacent baselines of text, as well as the separation between the text and
   * its anchor point.
   */
  lineHeight?: number | ParamRef;

  /**
   * The line width in ems (e.g., 10 for about 20 characters); defaults to infinity, disabling
   * wrapping and clipping.
   *
   * If **textOverflow** is null, lines will be wrapped at the specified length. If a line is split
   * at a soft hyphen (\xad), a hyphen (-) will be displayed at the end of the line. If
   * **textOverflow** is not null, lines will be clipped according to the given strategy.
   */
  lineWidth?: number | ParamRef;

  /**
   * How truncate (or wrap) lines of text longer than the given **lineWidth**; one of:
   *
   * - Null (default) - preserve overflowing characters (and wrap if needed)
   * - _clip_ or _clip-end_ - remove characters from the end
   * - _clip-start_ - remove characters from the start
   * - _ellipsis_ or _ellipsis-end_ - replace characters from the end with an ellipsis (…)
   * - _ellipsis-start_ - replace characters from the start with an ellipsis (…)
   * - _ellipsis-middle_ - replace characters from the middle with an ellipsis (…)
   *
   * If no **title** was specified, if text requires truncation, a title containing the
   * non-truncated text will be implicitly added.
   */
  textOverflow?:
    | null
    | 'clip'
    | 'ellipsis'
    | 'clip-start'
    | 'clip-end'
    | 'ellipsis-start'
    | 'ellipsis-middle'
    | 'ellipsis-end'
    | ParamRef;

  /**
   * If true, changes the default **fontFamily** to _monospace_, and uses simplified monospaced text
   * metrics calculations.
   */
  monospace?: boolean | ParamRef;

  /**
   * The [font-family][1]; a constant; defaults to the plot’s font family, which is typically
   * [_system-ui_][2].
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/font-family
   *
   * [2]: https://drafts.csswg.org/css-fonts-4/#valdef-font-family-system-ui
   */
  fontFamily?: string | ParamRef;

  /**
   * The [font size][1] in pixels; either a constant or a channel; defaults to the plot’s font size,
   * which is typically 10. When a number, it is interpreted as a constant; otherwise it is
   * interpreted as a channel.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/font-size
   */
  fontSize?: ChannelValue | ParamRef;

  /**
   * The [font style][1]; a constant; defaults to the plot’s font style, which is typically
   * _normal_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/font-style
   */
  fontStyle?: string | ParamRef;

  /**
   * The [font variant][1]; a constant; if the **text** channel contains numbers or dates, defaults
   * to _tabular-nums_ to facilitate comparing numbers; otherwise defaults to the plot’s font style,
   * which is typically _normal_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/font-variant
   */
  fontVariant?: string | ParamRef;

  /**
   * The [font weight][1]; a constant; defaults to the plot’s font weight, which is typically
   * _normal_.
   *
   * [1]: https://developer.mozilla.org/en-US/docs/Web/CSS/font-weight
   */
  fontWeight?: string | number | ParamRef;
}

/** Options for the tip mark. */
export interface TipOptions extends MarkOptions, TextStyles {
  /** The horizontal position channel specifying the tip’s anchor, typically bound to the _x_ scale. */
  x?: ChannelValueSpec;

  /**
   * The starting horizontal position channel specifying the tip’s anchor, typically bound to the
   * _x_ scale.
   */
  x1?: ChannelValueSpec;

  /**
   * The ending horizontal position channel specifying the tip’s anchor, typically bound to the _x_
   * scale.
   */
  x2?: ChannelValueSpec;

  /** The vertical position channel specifying the tip’s anchor, typically bound to the _y_ scale. */
  y?: ChannelValueSpec;

  /**
   * The starting vertical position channel specifying the tip’s anchor, typically bound to the _y_
   * scale.
   */
  y1?: ChannelValueSpec;

  /**
   * The ending vertical position channel specifying the tip’s anchor, typically bound to the _y_
   * scale.
   */
  y2?: ChannelValueSpec;

  /**
   * The frame anchor specifies defaults for **x** and **y** based on the plot’s frame; it may be
   * one of the four sides (_top_, _right_, _bottom_, _left_), one of the four corners (_top-left_,
   * _top-right_, _bottom-right_, _bottom-left_), or the _middle_ of the frame. For example, for
   * tips distributed horizontally at the top of the frame:
   *
   * ```js
   * Plot.tip(data, { x: 'date', frameAnchor: 'top' });
   * ```
   */
  frameAnchor?: FrameAnchor | ParamRef;

  /**
   * The tip anchor specifies how to orient the tip box relative to its anchor position; it refers
   * to the part of the tip box that is attached to the anchor point. For example, the _top-left_
   * anchor places the top-left corner of tip box near the anchor position, hence placing the tip
   * box below and to the right of the anchor position.
   */
  anchor?: FrameAnchor | ParamRef;

  /**
   * If an explicit tip anchor is not specified, an anchor is chosen automatically such that the tip
   * fits within the plot’s frame; if the preferred anchor fits, it is chosen.
   */
  preferredAnchor?: FrameAnchor | null | ParamRef;

  /**
   * How channel values are formatted for display. If a format is a string, it is interpreted as a
   * (UTC) time format for temporal channels, and otherwise a number format.
   */
  format?: {
    [name in ChannelName]?: boolean | string | ParamRef;
  };

  /** The image filter for the tip’s box; defaults to a drop shadow. */
  pathFilter?: string | ParamRef;

  /** The size of the tip’s pointer in pixels; defaults to 12. */
  pointerSize?: number | ParamRef;

  /** The padding around the text in pixels; defaults to 8. */
  textPadding?: number | ParamRef;
}

/** How to interpolate between control points. */
export type Curve = CurveName;

/** Options for marks that support curves, such as lines and areas. */
export interface CurveOptions extends CurveAutoOptions {
  /**
   * The curve (interpolation) method for connecting adjacent points. One of:
   *
   * - _basis_ - a cubic basis spline (repeating the end points)
   * - _basis-open_ - an open cubic basis spline
   * - _basis-closed_ - a closed cubic basis spline
   * - _bump-x_ - a Bézier curve with horizontal tangents
   * - _bump-y_ - a Bézier curve with vertical tangents
   * - _bundle_ - a straightened cubic basis spline (suitable for lines only, not areas)
   * - _cardinal_ - a cubic cardinal spline (with one-sided differences at the ends)
   * - _cardinal-open_ - an open cubic cardinal spline
   * - _cardinal-closed_ - an closed cubic cardinal spline
   * - _catmull-rom_ - a cubic Catmull–Rom spline (with one-sided differences at the ends)
   * - _catmull-rom-open_ - an open cubic Catmull–Rom spline
   * - _catmull-rom-closed_ - a closed cubic Catmull–Rom spline
   * - _linear_ - a piecewise linear curve (_i.e._, straight line segments)
   * - _linear-closed_ - a closed piecewise linear curve (_i.e._, straight line segments)
   * - _monotone-x_ - a cubic spline that preserves monotonicity in _x_
   * - _monotone-y_ - a cubic spline that preserves monotonicity in _y_
   * - _natural_ - a natural cubic spline
   * - _step_ - a piecewise constant function where _y_ changes at the midpoint of _x_
   * - _step-after_ - a piecewise constant function where _y_ changes after _x_
   * - _step-before_ - a piecewise constant function where _x_ changes after _y_
   */
  curve?: Curve | ParamRef;
}

/** Options for marks that support possibly-projected curves. */
export interface CurveAutoOptions {
  /**
   * The curve (interpolation) method for connecting adjacent points. One of:
   *
   * - _basis_ - a cubic basis spline (repeating the end points)
   * - _basis-open_ - an open cubic basis spline
   * - _basis-closed_ - a closed cubic basis spline
   * - _bump-x_ - a Bézier curve with horizontal tangents
   * - _bump-y_ - a Bézier curve with vertical tangents
   * - _bundle_ - a straightened cubic basis spline (suitable for lines only, not areas)
   * - _cardinal_ - a cubic cardinal spline (with one-sided differences at the ends)
   * - _cardinal-open_ - an open cubic cardinal spline
   * - _cardinal-closed_ - an closed cubic cardinal spline
   * - _catmull-rom_ - a cubic Catmull–Rom spline (with one-sided differences at the ends)
   * - _catmull-rom-open_ - an open cubic Catmull–Rom spline
   * - _catmull-rom-closed_ - a closed cubic Catmull–Rom spline
   * - _linear_ - a piecewise linear curve (_i.e._, straight line segments)
   * - _linear-closed_ - a closed piecewise linear curve (_i.e._, straight line segments)
   * - _monotone-x_ - a cubic spline that preserves monotonicity in _x_
   * - _monotone-y_ - a cubic spline that preserves monotonicity in _y_
   * - _natural_ - a natural cubic spline
   * - _step_ - a piecewise constant function where _y_ changes at the midpoint of _x_
   * - _step-after_ - a piecewise constant function where _y_ changes after _x_
   * - _step-before_ - a piecewise constant function where _x_ changes after _y_
   * - _auto_ (default) - like _linear_, but use the (possibly spherical) projection, if any
   *
   * The _auto_ curve is typically used in conjunction with a spherical projection to interpolate
   * along geodesics.
   */
  curve?: Curve | 'auto' | ParamRef;

  /**
   * The tension option only has an effect on bundle, cardinal and Catmull–Rom splines (_bundle_,
   * _cardinal_, _cardinal-open_, _cardinal-closed_, _catmull-rom_, _catmull-rom-open_, and
   * _catmull-rom-closed_). For bundle splines, it corresponds to [beta][1]; for cardinal splines,
   * [tension][2]; for Catmull–Rom splines, [alpha][3].
   *
   * [1]: https://d3js.org/d3-shape/curve#curveBundle_beta
   *
   * [2]: https://d3js.org/d3-shape/curve#curveCardinal_tension
   *
   * [3]: https://d3js.org/d3-shape/curve#curveCatmullRom_alpha
   */
  tension?: number | ParamRef;
}

/**
 * A built-in stack offset method; one of:
 *
 * - _normalize_ - rescale each stack to fill [0, 1]
 * - _center_ - align the centers of all stacks
 * - _wiggle_ - translate stacks to minimize apparent movement
 *
 * If a given stack has zero total value, the _normalize_ offset will not adjust the stack’s
 * position. Both the _center_ and _wiggle_ offsets ensure that the lowest element across stacks
 * starts at zero for better default axes. The _wiggle_ offset is recommended for streamgraphs in
 * conjunction with the _inside-out_ order. For more, see [Byron & Wattenberg][1].
 *
 * [1]: https://leebyron.com/streamgraph/
 */
export type StackOffsetName = 'center' | 'normalize' | 'wiggle';

/**
 * A stack offset method; one of:
 *
 * - _normalize_ - rescale each stack to fill [0, 1]
 * - _center_ - align the centers of all stacks
 * - _wiggle_ - translate stacks to minimize apparent movement
 *
 * If a given stack has zero total value, the _normalize_ offset will not adjust the stack’s
 * position. Both the _center_ and _wiggle_ offsets ensure that the lowest element across stacks
 * starts at zero for better default axes. The _wiggle_ offset is recommended for streamgraphs in
 * conjunction with the _inside-out_ order. For more, see [Byron & Wattenberg][1].
 *
 * [1]: https://leebyron.com/streamgraph/
 */
export type StackOffset = StackOffsetName;

/**
 * The built-in stack order methods; one of:
 *
 * - _x_ - alias of _value_; for stackX only
 * - _y_ - alias of _value_; for stackY only
 * - _value_ - ascending value (or descending with **reverse**)
 * - _sum_ - total value per series
 * - _appearance_ - position of maximum value per series
 * - _inside-out_ (default with _wiggle_) - order the earliest-appearing series on the inside
 *
 * The _inside-out_ order is recommended for streamgraphs in conjunction with the _wiggle_ offset.
 * For more, see [Byron & Wattenberg][1].
 *
 * [1]: https://leebyron.com/streamgraph/
 */
export type StackOrderName = 'value' | 'x' | 'y' | 'z' | 'sum' | 'appearance' | 'inside-out';

/**
 * How to order layers prior to stacking; one of:
 *
 * - A named stack order method such as _inside-out_ or _sum_
 * - A field name, for natural order of the corresponding values
 * - An array of explicit **z** values in the desired order
 */
export type StackOrder =
  | StackOrderName
  | `-${StackOrderName}`
  | (string & Record<never, never>)
  | any[];

/** Options for the stack transform. */
export interface StackOptions {
  /**
   * After stacking, an optional **offset** can be applied to translate and scale stacks, say to
   * produce a streamgraph; defaults to null for a zero baseline (**y** = 0 for stackY, and **x** =
   * 0 for stackX). If the _wiggle_ offset is used, the default **order** changes to _inside-out_.
   */
  offset?: StackOffset | null | ParamRef;

  /**
   * The order in which stacks are layered; one of:
   *
   * - Null (default) for input order
   * - A named stack order method such as _inside-out_ or _sum_
   * - A field name, for natural order of the corresponding values
   * - A function of data, for natural order of the corresponding values
   * - An array of explicit **z** values in the desired order
   *
   * If the _wiggle_ **offset** is used, as for a streamgraph, the default changes to _inside-out_.
   */
  order?: StackOrder | null | ParamRef;

  /** If true, reverse the effective order of the stacks. */
  reverse?: boolean | ParamRef;

  /**
   * The **z** channel defines the series of each value in the stack. Used when the **order** is
   * _sum_, _appearance_, _inside-out_, or an explicit array of **z** values.
   */
  z?: ChannelValue;
}

/**
 * The built-in marker implementations; one of:
 *
 * - _arrow_ - an arrowhead with _auto_ orientation
 * - _arrow-reverse_ - an arrowhead with _auto-start-reverse_ orientation
 * - _dot_ - a filled _circle_ with no stroke and 2.5px radius
 * - _circle-fill_ - a filled circle with a white stroke and 3px radius
 * - _circle-stroke_ - a stroked circle with a white fill and 3px radius
 * - _circle_ - alias for _circle-fill_
 * - _tick_ - a small opposing line
 * - _tick-x_ - a small horizontal line
 * - _tick-y_ - a small vertical line
 */
export type MarkerName =
  | 'arrow'
  | 'arrow-reverse'
  | 'dot'
  | 'circle'
  | 'circle-fill'
  | 'circle-stroke'
  | 'tick'
  | 'tick-x'
  | 'tick-y';

/** Options for marks that support markers, such as lines and links. */
export interface MarkerOptions {
  /**
   * Shorthand to set the same default for markerStart, markerMid, and markerEnd; one of:
   *
   * - A marker name such as _arrow_ or _circle_
   * - _none_ (default) - no marker
   * - True - alias for _circle-fill_
   * - False or null - alias for _none_
   */
  marker?: MarkerName | 'none' | boolean | null | ParamRef;

  /**
   * The marker for the starting point of a line segment; one of:
   *
   * - A marker name such as _arrow_ or _circle_
   * - _none_ (default) - no marker
   * - True - alias for _circle-fill_
   * - False or null - alias for _none_
   */
  markerStart?: MarkerName | 'none' | boolean | null | ParamRef;

  /**
   * The marker for any middle (interior) points of a line segment. If the line segment only has a
   * start and end point, this option has no effect. One of:
   *
   * - A marker name such as _arrow_ or _circle_
   * - _none_ (default) - no marker
   * - True - alias for _circle-fill_
   * - False or null - alias for _none_
   * - A function - a custom marker function; see below
   */
  markerMid?: MarkerName | 'none' | boolean | null | ParamRef;

  /**
   * The marker for the ending point of a line segment; one of:
   *
   * - A marker name such as _arrow_ or _circle_
   * - _none_ (default) - no marker
   * - True - alias for _circle-fill_
   * - False or null - alias for _none_
   */
  markerEnd?: MarkerName | 'none' | boolean | null | ParamRef;
}
