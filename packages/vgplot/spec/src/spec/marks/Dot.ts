import { ParamRef } from '../Param.js';
import { FrameAnchor, Interval, SymbolType } from '../PlotTypes.js';
import {
  ChannelValue,
  ChannelValueIntervalSpec,
  ChannelValueSpec,
  MarkData,
  MarkOptions,
} from './Marks.js';

/** Options for the dot mark. */
export interface DotOptions extends MarkOptions {
  /** The horizontal position channel specifying the dot’s center, typically bound to the _x_ scale. */
  x?: ChannelValueSpec;

  /** The vertical position channel specifying the dot’s center, typically bound to the _y_ scale. */
  y?: ChannelValueSpec;

  /** An optional ordinal channel for grouping data into series. */
  z?: ChannelValue;

  /**
   * The radius of dots; either a channel or constant. When a number, it is interpreted as a
   * constant radius in pixels. Otherwise it is interpreted as a channel, typically bound to the _r_
   * channel, which defaults to the _sqrt_ type for proportional symbols. The radius defaults to 4.5
   * pixels when using the **symbol** channel, and otherwise 3 pixels. Dots with a nonpositive
   * radius are not drawn.
   */
  r?: ChannelValueSpec | number | ParamRef;

  /**
   * The rotation angle of dots in degrees clockwise; either a channel or a constant. When a number,
   * it is interpreted as a constant; otherwise it is interpreted as a channel. Defaults to 0°,
   * pointing up.
   */
  rotate?: ChannelValue | number | ParamRef;

  /**
   * The categorical symbol; either a channel or a constant. A constant symbol can be specified by a
   * valid symbol name such as _star_, or a symbol object (implementing the draw method); otherwise
   * it is interpreted as a channel. Defaults to _circle_ for the **dot** mark, and _hexagon_ for
   * the **hexagon** mark.
   *
   * If the **symbol** channel’s values are all symbols, symbol names, or nullish, the channel is
   * unscaled (values are interpreted literally); otherwise, the channel is bound to the _symbol_
   * scale.
   */
  symbol?: ChannelValueSpec | SymbolType | ParamRef;

  /**
   * The frame anchor specifies defaults for **x** and **y** based on the plot’s frame; it may be
   * one of the four sides (_top_, _right_, _bottom_, _left_), one of the four corners (_top-left_,
   * _top-right_, _bottom-right_, _bottom-left_), or the _middle_ of the frame. For example, for
   * dots distributed horizontally at the top of the frame:
   *
   * ```js
   * Plot.dot(data, { x: 'date', frameAnchor: 'top' });
   * ```
   */
  frameAnchor?: FrameAnchor | ParamRef;
}

/** Options for the dotX mark. */
export interface DotXOptions extends Omit<DotOptions, 'y'> {
  /** The vertical position of the dot’s center, typically bound to the _y_ scale. */
  y?: ChannelValueIntervalSpec;

  /**
   * An interval (such as _day_ or a number), to transform **y** values to the middle of the
   * interval.
   */
  interval?: Interval | ParamRef;
}

/** Options for the dotY mark. */
export interface DotYOptions extends Omit<DotOptions, 'x'> {
  /** The horizontal position of the dot’s center, typically bound to the _x_ scale. */
  x?: ChannelValueIntervalSpec;

  /**
   * An interval (such as _day_ or a number), to transform **x** values to the middle of the
   * interval.
   */
  interval?: Interval | ParamRef;
}

/** The dot mark. */
export interface Dot extends MarkData, DotOptions {
  /**
   * A dot mark that draws circles, or other symbols, as in a scatterplot.
   *
   * If either **x** or **y** is not specified, the default is determined by the **frameAnchor**
   * option. If none of **x**, **y**, and **frameAnchor** are specified, _data_ is assumed to be an
   * array of pairs [[_x₀_, _y₀_], [_x₁_, _y₁_], [_x₂_, _y₂_], …] such that **x** = [_x₀_, _x₁_,
   * _x₂_, …] and **y** = [_y₀_, _y₁_, _y₂_, …].
   *
   * Dots are sorted by descending radius **r** by default to mitigate overplotting; set the
   * **sort** option to null to draw them in input order.
   */
  mark: 'dot';
}

/** The dotX mark. */
export interface DotX extends MarkData, DotXOptions {
  /**
   * Like dot, except that **x** defaults to the identity function, assuming that _data_ = [_x₀_,
   * _x₁_, _x₂_, …].
   *
   * If an **interval** is specified, such as _day_, **y** is transformed to the middle of the
   * interval.
   */
  mark: 'dotX';
}

/** The dotY mark. */
export interface DotY extends MarkData, DotYOptions {
  /**
   * Like dot, except that **y** defaults to the identity function, assuming that _data_ = [_y₀_,
   * _y₁_, _y₂_, …].
   *
   * If an **interval** is specified, such as _day_, **x** is transformed to the middle of the
   * interval.
   */
  mark: 'dotY';
}

/** The circle mark. */
export interface Circle extends MarkData, Exclude<DotOptions, 'symbol'> {
  /** Like dot, except that the **symbol** option is set to _circle_. */
  mark: 'circle';
}

/** The hexagon mark. */
export interface Hexagon extends MarkData, Exclude<DotOptions, 'symbol'> {
  /** Like dot, except that the **symbol** option is set to _hexagon_. */
  mark: 'hexagon';
}
