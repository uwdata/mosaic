import { ParamRef } from '../Param.js';
import { Interval } from '../PlotTypes.js';
import {
  ChannelValueIntervalSpec,
  ChannelValueSpec,
  InsetOptions,
  MarkDataOptional,
  MarkOptions,
  MarkerOptions,
} from './Marks.js';

/** Options for the ruleX and ruleY marks. */
interface RuleOptions extends MarkOptions, MarkerOptions {
  /**
   * How to convert a continuous value (**y** for ruleX, or **x** for ruleY) into an interval
   * (**y1** and **y2** for ruleX, or **x1** and **x2** for ruleY); one of:
   *
   * - A named time interval such as _day_ (for date intervals)
   * - A number (for number intervals), defining intervals at integer multiples of _n_
   */
  interval?: Interval | ParamRef;
}

/** Options for the ruleX mark. */
export interface RuleXOptions extends RuleOptions, Omit<InsetOptions, 'insetLeft' | 'insetRight'> {
  /**
   * The horizontal position of the tick; an optional channel bound to the _x_ scale. If not
   * specified, the rule will be horizontally centered in the plot’s frame.
   */
  x?: ChannelValueSpec;

  /**
   * Shorthand for specifying both the primary and secondary vertical position of the tick as the
   * bounds of the containing interval; can only be used in conjunction with the **interval**
   * option.
   */
  y?: ChannelValueIntervalSpec;

  /**
   * The primary (starting, often bottom) vertical position of the tick; a channel bound to the _y_
   * scale.
   *
   * If _y_ represents ordinal values, use a tickX mark instead.
   */
  y1?: ChannelValueSpec;

  /**
   * The secondary (ending, often top) vertical position of the tick; a channel bound to the _y_
   * scale.
   *
   * If _y_ represents ordinal values, use a tickX mark instead.
   */
  y2?: ChannelValueSpec;
}

/** Options for the ruleY mark. */
export interface RuleYOptions extends RuleOptions, Omit<InsetOptions, 'insetTop' | 'insetBottom'> {
  /**
   * Shorthand for specifying both the primary and secondary horizontal position of the tick as the
   * bounds of the containing interval; can only be used in conjunction with the **interval**
   * option.
   */
  x?: ChannelValueIntervalSpec;

  /**
   * The primary (starting, often left) horizontal position of the tick; a channel bound to the _x_
   * scale.
   *
   * If _x_ represents ordinal values, use a tickY mark instead.
   */
  x1?: ChannelValueSpec;

  /**
   * The secondary (ending, often right) horizontal position of the tick; a channel bound to the _x_
   * scale.
   *
   * If _x_ represents ordinal values, use a tickY mark instead.
   */
  x2?: ChannelValueSpec;

  /**
   * The vertical position of the tick; an optional channel bound to the _y_ scale. If not
   * specified, the rule will be vertically centered in the plot’s frame.
   */
  y?: ChannelValueSpec;
}

/** The ruleX mark. */
export interface RuleX extends MarkDataOptional, RuleXOptions {
  /**
   * A horizontally-positioned ruleX mark (a vertical line, |). The **x** channel specifies the
   * rule’s horizontal position and defaults to identity, assuming that _data_ = [_x₀_, _x₁_, _x₂_,
   * …]; the optional **y1** and **y2** channels specify its vertical extent.
   *
   * The ruleX mark is often used to highlight specific _x_ values. If _y_ represents ordinal
   * values, use a tickX mark instead.
   */
  mark: 'ruleX';
}

/** The ruleY mark. */
export interface RuleY extends MarkDataOptional, RuleXOptions {
  /**
   * A vertically-positioned ruleY mark (a horizontal line, —). The **y** channel specifies the
   * rule's vertical position and defaults to identity, assuming that _data_ = [_y₀_, _y₁_, _y₂_,
   * …]; the optional **x1** and **x2** channels specify its horizontal extent.
   *
   * The ruleY mark is often used to highlight specific _y_ values. If _x_ represents ordinal
   * values, use a tickY mark instead.
   */
  mark: 'ruleY';
}
