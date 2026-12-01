import { ChannelValueSpec, InsetOptions, MarkData, MarkOptions, MarkerOptions } from './Marks.js';

/** Options for the tickX mark. */
export interface TickXOptions
  extends MarkOptions, MarkerOptions, Omit<InsetOptions, 'insetLeft' | 'insetRight'> {
  /** The required horizontal position of the tick; a channel typically bound to the _x_ scale. */
  x?: ChannelValueSpec;

  /**
   * The optional vertical position of the tick; an ordinal channel typically bound to the _y_
   * scale. If not specified, the tick spans the vertical extent of the frame; otherwise the _y_
   * scale must be a _band_ scale.
   *
   * If _y_ represents quantitative or temporal values, use a ruleX mark instead.
   */
  y?: ChannelValueSpec;
}

/** Options for the tickY mark. */
export interface TickYOptions
  extends MarkOptions, MarkerOptions, Omit<InsetOptions, 'insetTop' | 'insetBottom'> {
  /** The required vertical position of the tick; a channel typically bound to the _y_ scale. */
  y?: ChannelValueSpec;

  /**
   * The optional horizontal position of the tick; an ordinal channel typically bound to the _x_
   * scale. If not specified, the tick spans the horizontal extent of the frame; otherwise the _x_
   * scale must be a _band_ scale.
   *
   * If _x_ represents quantitative or temporal values, use a ruleY mark instead.
   */
  x?: ChannelValueSpec;
}

/** The tickX mark. */
export interface TickX extends MarkData, TickXOptions {
  /**
   * A horizontally-positioned tickX mark (a vertical line, |). The **x** channel specifies the
   * tick’s horizontal position and defaults to identity, assuming that _data_ = [_x₀_, _x₁_, _x₂_,
   * …]; the optional **y** ordinal channel specifies its vertical position.
   *
   * If _y_ represents quantitative or temporal values, use a ruleX mark instead.
   */
  mark: 'tickX';
}

/** The tickY mark. */
export interface TickY extends MarkData, TickYOptions {
  /**
   * A vertically-positioned tickY mark (a horizontal line, —). The **y** channel specifies the
   * tick's vertical position and defaults to identity, assuming that _data_ = [_y₀_, _y₁_, _y₂_,
   * …]; the optional **x** ordinal channel specifies its horizontal position.
   *
   * If _x_ represents quantitative or temporal values, use a ruleY mark instead.
   */
  mark: 'tickY';
}
