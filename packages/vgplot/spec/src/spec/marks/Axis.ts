import { ParamRef } from '../Param.js';
import { Interval } from '../PlotTypes.js';
import { MarkOptions } from './Marks.js';
import { RuleXOptions, RuleYOptions } from './Rule.js';
import { TextOptions } from './Text.js';
import { TickXOptions, TickYOptions } from './Tick.js';

/** The scale options used by axis and grid marks. */
interface ScaleOptions {
  /**
   * Enforces uniformity for data at regular intervals, such as integer values or daily samples. The
   * interval may be one of:
   *
   * - A named time interval such as _day_ (for date intervals)
   * - A number (for number intervals), defining intervals at integer multiples of _n_
   *
   * This option sets the internal transform to the given interval’s _interval_.floor function. In
   * addition, the default **domain** will align with interval boundaries.
   */
  interval?: Interval | ParamRef;

  /**
   * The desired approximate number of axis ticks, or an explicit array of tick values, or an
   * interval such as _day_ or _month_.
   */
  ticks?: number | Interval | any[] | ParamRef;

  /**
   * The length of axis tick marks in pixels; negative values extend in the opposite direction.
   * Defaults to 6 for _x_ and _y_ axes and _color_ and _opacity_ _ramp_ legends, and 0 for _fx_ and
   * _fy_ axes.
   */
  tickSize?: number | ParamRef;

  /**
   * The desired approximate spacing between adjacent axis ticks, affecting the default **ticks**;
   * defaults to 80 pixels for _x_ and _fx_, and 35 pixels for _y_ and _fy_.
   */
  tickSpacing?: number | ParamRef;

  /**
   * The distance between an axis tick mark and its associated text label (in pixels); often
   * defaults to 3, but may be affected by **xTickSize** and **xTickRotate**.
   */
  tickPadding?: number | ParamRef;

  /**
   * How to format inputs (abstract values) for axis tick labels; one of:
   *
   * - A [d3-format][1] string for numeric scales
   * - A [d3-time-format][2] string for temporal scales
   *
   * [1]: https://d3js.org/d3-time
   *
   * [2]: https://d3js.org/d3-time-format
   */
  tickFormat?: string | null | ParamRef;

  /** The rotation angle of axis tick labels in degrees clocksize; defaults to 0. */
  tickRotate?: number | ParamRef;

  /**
   * A textual label to show on the axis or legend; if null, show no label. By default the scale
   * label is inferred from channel definitions, possibly with an arrow (↑, →, ↓, or ←) to indicate
   * the direction of increasing value.
   *
   * For axes and legends only.
   */
  label?: string | null | ParamRef;

  /**
   * Where to place the axis **label** relative to the plot’s frame. For vertical position scales
   * (_y_ and _fy_), may be _top_, _bottom_, or _center_; for horizontal position scales (_x_ and
   * _fx_), may be _left_, _right_, or _center_. Defaults to _center_ for ordinal scales (including
   * _fx_ and _fy_), and otherwise _top_ for _y_, and _right_ for _x_.
   */
  labelAnchor?: 'top' | 'right' | 'bottom' | 'left' | 'center' | ParamRef;

  /** The axis **label** position offset (in pixels); default depends on margins and orientation. */
  labelOffset?: number | ParamRef;

  /**
   * Whether to apply a directional arrow such as → or ↑ to the scale label. If _auto_ (the
   * default), the presence of the arrow depends on whether the scale is ordinal.
   */
  labelArrow?: 'auto' | 'up' | 'right' | 'down' | 'left' | 'none' | true | false | null | ParamRef;
}

/** The subset of scale options for grids. */
type GridScaleOptions = Pick<ScaleOptions, 'interval' | 'ticks' | 'tickSpacing'>;

/** The subset of scale options for axes. */
type AxisScaleOptions = Pick<
  ScaleOptions,
  | 'tickSize'
  | 'tickPadding'
  | 'tickFormat'
  | 'tickRotate'
  | 'label'
  | 'labelOffset'
  | 'labelAnchor'
  | 'labelArrow'
>;

/** Options for the grid marks. */
export interface GridOptions extends GridScaleOptions {
  /**
   * The side of the frame on which to place the axis: _top_ or _bottom_ for horizontal axes (axisX
   * and axisFx) and their associated vertical grids (gridX and gridFx), or _left_ or _right_ for
   * vertical axes (axisY and axisFY) and their associated horizontal grids (gridY and gridFy).
   *
   * The default **anchor** depends on the associated scale:
   *
   * - _x_ - _bottom_
   * - _y_ - _left_
   * - _fx_ - _top_ if there is a _bottom_ _x_ axis, and otherwise _bottom_
   * - _fy_ - _right_ if there is a _left_ _y_ axis, and otherwise _right_
   *
   * For grids, the **anchor** also affects the extent of grid lines when the opposite dimension is
   * specified (**x** for gridY and **y** for gridX).
   */
  anchor?: 'top' | 'right' | 'bottom' | 'left' | ParamRef;

  /**
   * A shorthand for setting both **fill** and **stroke**; affects the stroke of tick vectors and
   * grid rules, and the fill of tick texts and axis label texts; defaults to _currentColor_.
   */
  color?: MarkOptions['stroke'];

  /**
   * A shorthand for setting both **fillOpacity** and **strokeOpacity**; affects the stroke opacity
   * of tick vectors and grid rules, and the fill opacity of tick texts and axis label texts;
   * defaults to 1 for axes and 0.1 for grids.
   */
  opacity?: MarkOptions['opacity'];
}

/** Options for the axis marks. */
export interface AxisOptions extends GridOptions, MarkOptions, TextOptions, AxisScaleOptions {
  /** The tick text **stroke**, say for a _white_ outline to improve legibility; defaults to null. */
  textStroke?: MarkOptions['stroke'];
  /** The tick text **strokeOpacity**; defaults to 1; has no effect unless **textStroke** is set. */
  textStrokeOpacity?: MarkOptions['strokeOpacity'];
  /** The tick text **strokeWidth**; defaults to 4; has no effect unless **textStroke** is set. */
  textStrokeWidth?: MarkOptions['strokeWidth'];
}

/** Options for the axisX and axisFx marks. */
export interface AxisXOptions extends AxisOptions, Omit<TickXOptions, 'data'> {}

/** Options for the axisY and axisFy marks. */
export interface AxisYOptions extends AxisOptions, Omit<TickYOptions, 'data'> {}

/** Options for the gridX and gridFx marks. */
export interface GridXOptions extends GridOptions, Omit<RuleXOptions, 'data' | 'interval'> {}

/** Options for the gridY and gridFy marks. */
export interface GridYOptions extends GridOptions, Omit<RuleYOptions, 'data' | 'interval'> {}

/** The axisX mark. */
export interface AxisX extends AxisXOptions {
  /**
   * An axis mark to document the visual encoding of the horizontal position _x_ scale, comprised of
   * (up to) three marks: a vector for ticks, a text for tick labels, and another text for an axis
   * label. The data defaults to tick values sampled from the _x_ scale’s domain; if desired, use
   * one of the **ticks**, **tickSpacing**, or **interval** options.
   *
   * The **facetAnchor** option defaults to _bottom-empty_ if **anchor** is _bottom_, and
   * _top-empty_ if **anchor** is _top_. The default margins likewise depend on **anchor** as
   * follows; in order of **marginTop**, **marginRight**, **marginBottom**, and **marginLeft**, in
   * pixels:
   *
   * - _top_ - 30, 20, 0, 20
   * - _bottom_ - 0, 20, 30, 20
   *
   * For simplicity, and for consistent layout across plots, default axis margins are not affected
   * by tick labels. If tick labels are too long, either increase the margin or shorten the labels:
   * use the _k_ SI-prefix tick format; use the **transform** _y_-scale option to show thousands or
   * millions; or use the **textOverflow** and **lineWidth** options to clip.
   */
  mark: 'axisX';
}

/** The axisFx mark. */
export interface AxisFx extends AxisXOptions {
  /**
   * An axis mark to document the visual encoding of the horizontal facet position _fx_ scale,
   * comprised of (up to) three marks: a vector for ticks, a text for tick labels, and another text
   * for an axis label. The data defaults to the _fx_ scale’s domain; if desired, use one of the
   * **ticks**, **tickSpacing**, or **interval** options.
   *
   * The **facetAnchor** and **frameAnchor** options defaults to **anchor**. The default margins
   * likewise depend on **anchor** as follows; in order of **marginTop**, **marginRight**,
   * **marginBottom**, and **marginLeft**, in pixels:
   *
   * - _top_ - 30, 20, 0, 20
   * - _bottom_ - 0, 20, 30, 20
   *
   * For simplicity, and for consistent layout across plots, default axis margins are not affected
   * by tick labels. If tick labels are too long, either increase the margin or shorten the labels:
   * use the _k_ SI-prefix tick format; use the **transform** _y_-scale option to show thousands or
   * millions; or use the **textOverflow** and **lineWidth** options to clip.
   */
  mark: 'axisFx';
}

/** The axisY mark. */
export interface AxisY extends AxisYOptions {
  /**
   * An axis mark to document the visual encoding of the vertical position _y_ scale, comprised of
   * (up to) three marks: a vector for ticks, a text for tick labels, and another text for an axis
   * label. The data defaults to tick values sampled from the _y_ scale’s domain; if desired, use
   * one of the **ticks**, **tickSpacing**, or **interval** options.
   *
   * The **facetAnchor** option defaults to _right-empty_ if **anchor** is _right_, and _left-empty_
   * if **anchor** is _left_. The default margins likewise depend on **anchor** as follows; in order
   * of **marginTop**, **marginRight**, **marginBottom**, and **marginLeft**, in pixels:
   *
   * - _right_ - 20, 40, 20, 0
   * - _left_ - 20, 0, 20, 40
   *
   * For simplicity, and for consistent layout across plots, default axis margins are not affected
   * by tick labels. If tick labels are too long, either increase the margin or shorten the labels:
   * use the _k_ SI-prefix tick format; or use the **textOverflow** and **lineWidth** options to
   * clip.
   */
  mark: 'axisY';
}

/** The axisFy mark. */
export interface AxisFy extends AxisYOptions {
  /**
   * An axis mark to document the visual encoding of the vertical facet position _fy_ scale,
   * comprised of (up to) three marks: a vector for ticks, a text for tick labels, and another text
   * for an axis label. The data defaults to the _fy_ scale’s domain; if desired, use one of the
   * **ticks**, **tickSpacing**, or **interval** options.
   *
   * The **facetAnchor** option defaults to _right-empty_ if **anchor** is _right_, and _left-empty_
   * if **anchor** is _left_. The default margins likewise depend on **anchor** as follows; in order
   * of **marginTop**, **marginRight**, **marginBottom**, and **marginLeft**, in pixels:
   *
   * - _right_ - 20, 40, 20, 0
   * - _left_ - 20, 0, 20, 40
   *
   * For simplicity, and for consistent layout across plots, default axis margins are not affected
   * by tick labels. If tick labels are too long, either increase the margin or shorten the labels:
   * use the _k_ SI-prefix tick format; or use the **textOverflow** and **lineWidth** options to
   * clip.
   */
  mark: 'axisFy';
}

/** The gridX mark. */
export interface GridX extends GridXOptions {
  /**
   * A horizontally-positioned ruleX mark (a vertical line, |) that renders a grid for the _x_
   * scale. The data defaults to tick values sampled from the _x_ scale’s domain; if desired, use
   * one of the **ticks**, **tickSpacing**, or **interval** options.
   */
  mark: 'gridX';
}

/** The gridFx mark. */
export interface GridFx extends GridXOptions {
  /**
   * A horizontally-positioned ruleX mark (a vertical line, |) that renders a grid for the _fx_
   * scale. The data defaults to the _fx_ scale’s domain; if desired, use the **ticks** option.
   */
  mark: 'gridFx';
}

/** The gridY mark. */
export interface GridY extends GridYOptions {
  /**
   * A vertically-positioned ruleY mark (a horizontal line, —) that renders a grid for the _y_
   * scale. The data defaults to tick values sampled from the _y_ scale’s domain; if desired, use
   * one of the **ticks**, **tickSpacing**, or **interval** options.
   */
  mark: 'gridY';
}

/** The gridFy mark. */
export interface GridFy extends GridYOptions {
  /**
   * A vertically-positioned ruleY mark (a horizontal line, —) that renders a grid for the _fy_
   * scale. The data defaults to the _fy_ scale’s domain; if desired, use the **ticks** option.
   */
  mark: 'gridFy';
}
