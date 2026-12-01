import { ParamRef } from '../Param.js';
import { Interval } from '../PlotTypes.js';
import {
  ChannelValueIntervalSpec,
  ChannelValueSpec,
  InsetOptions,
  MarkData,
  MarkOptions,
  StackOptions,
} from './Marks.js';
import { RectCornerOptions } from './Rect.js';

/** Options for the barX and barY marks. */
interface BarOptions extends MarkOptions, InsetOptions, RectCornerOptions, StackOptions {
  /**
   * How to convert a continuous value (**x** for barX, or **y** for barY) into an interval (**x1**
   * and **x2** for barX, or **y1** and **y2** for barY); one of:
   *
   * - A named time interval such as _day_ (for date intervals)
   * - A number (for number intervals), defining intervals at integer multiples of _n_
   *
   * Setting this option disables the implicit stack transform (stackX for barX, or stackY for
   * barY).
   */
  interval?: Interval | ParamRef;
}

/** Options for the barX mark. */
export interface BarXOptions extends BarOptions {
  /**
   * The horizontal position (or length/width) channel, typically bound to the _x_ scale.
   *
   * If neither **x1** nor **x2** nor **interval** is specified, an implicit stackX transform is
   * applied and **x** defaults to the identity function, assuming that _data_ = [_x₀_, _x₁_, _x₂_,
   * …]. Otherwise if an **interval** is specified, then **x1** and **x2** are derived from **x**,
   * representing the lower and upper bound of the containing interval, respectively. Otherwise, if
   * only one of **x1** or **x2** is specified, the other defaults to **x**, which defaults to
   * zero.
   */
  x?: ChannelValueIntervalSpec;

  /**
   * The required primary (starting, often left) horizontal position channel, typically bound to the
   * _x_ scale. Setting this option disables the implicit stackX transform.
   *
   * If _x_ represents ordinal values, use a cell mark instead.
   */
  x1?: ChannelValueSpec;

  /**
   * The required secondary (ending, often right) horizontal position channel, typically bound to
   * the _x_ scale. Setting this option disables the implicit stackX transform.
   *
   * If _x_ represents ordinal values, use a cell mark instead.
   */
  x2?: ChannelValueSpec;

  /**
   * The optional vertical position of the bar; a ordinal channel typically bound to the _y_ scale.
   * If not specified, the bar spans the vertical extent of the frame; otherwise the _y_ scale must
   * be a _band_ scale.
   *
   * If _y_ represents quantitative or temporal values, use a rectX mark instead.
   */
  y?: ChannelValueSpec;
}

/** Options for the barY mark. */
export interface BarYOptions extends BarOptions {
  /**
   * The vertical position (or length/height) channel, typically bound to the _y_ scale.
   *
   * If neither **y1** nor **y2** nor **interval** is specified, an implicit stackY transform is
   * applied and **y** defaults to the identity function, assuming that _data_ = [_y₀_, _y₁_, _y₂_,
   * …]. Otherwise if an **interval** is specified, then **y1** and **y2** are derived from **y**,
   * representing the lower and upper bound of the containing interval, respectively. Otherwise, if
   * only one of **y1** or **y2** is specified, the other defaults to **y**, which defaults to
   * zero.
   */
  y?: ChannelValueIntervalSpec;

  /**
   * The required primary (starting, often bottom) vertical position channel, typically bound to the
   * _y_ scale. Setting this option disables the implicit stackY transform.
   *
   * If _y_ represents ordinal values, use a cell mark instead.
   */
  y1?: ChannelValueSpec;

  /**
   * The required secondary (ending, often top) horizontal position channel, typically bound to the
   * _y_ scale. Setting this option disables the implicit stackY transform.
   *
   * If _y_ represents ordinal values, use a cell mark instead.
   */
  y2?: ChannelValueSpec;

  /**
   * The optional horizontal position of the bar; a ordinal channel typically bound to the _x_
   * scale. If not specified, the bar spans the horizontal extent of the frame; otherwise the _x_
   * scale must be a _band_ scale.
   *
   * If _x_ represents quantitative or temporal values, use a rectY mark instead.
   */
  x?: ChannelValueSpec;
}

/** The barX mark. */
export interface BarX extends MarkData, BarXOptions {
  /**
   * A horizontal bar mark. The required _x_ values should be quantitative or temporal, and the
   * optional _y_ values should be ordinal.
   *
   * If neither **x1** nor **x2** nor **interval** is specified, an implicit stackX transform is
   * applied and **x** defaults to the identity function, assuming that _data_ = [_x₀_, _x₁_, _x₂_,
   * …]. Otherwise if an **interval** is specified, then **x1** and **x2** are derived from **x**,
   * representing the lower and upper bound of the containing interval, respectively. Otherwise, if
   * only one of **x1** or **x2** is specified, the other defaults to **x**, which defaults to
   * zero.
   *
   * The optional **y** ordinal channel specifies the vertical position; it is typically bound to
   * the _y_ scale, which must be a _band_ scale. If the **y** channel is not specified, the bar
   * will span the vertical extent of the plot’s frame.
   *
   * If _y_ is quantitative, use the rectX mark instead. If _x_ is ordinal, use the cell mark
   * instead.
   */
  mark: 'barX';
}

/** The barY mark. */
export interface BarY extends MarkData, BarYOptions {
  /**
   * A vertical bar mark. The required _y_ values should be quantitative or temporal, and the
   * optional _x_ values should be ordinal.
   *
   * If neither **y1** nor **y2** nor **interval** is specified, an implicit stackY transform is
   * applied and **y** defaults to the identity function, assuming that _data_ = [_y₀_, _y₁_, _y₂_,
   * …]. Otherwise if an **interval** is specified, then **y1** and **y2** are derived from **y**,
   * representing the lower and upper bound of the containing interval, respectively. Otherwise, if
   * only one of **y1** or **y2** is specified, the other defaults to **y**, which defaults to
   * zero.
   *
   * The optional **x** ordinal channel specifies the horizontal position; it is typically bound to
   * the _x_ scale, which must be a _band_ scale. If the **x** channel is not specified, the bar
   * will span the horizontal extent of the plot’s frame.
   *
   * If _x_ is quantitative, use the rectY mark instead. If _y_ is ordinal, use the cell mark
   * instead.
   */
  mark: 'barY';
}
