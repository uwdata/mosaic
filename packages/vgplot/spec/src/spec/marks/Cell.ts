import { ChannelValueSpec, InsetOptions, MarkData, MarkOptions } from './Marks.js';
import { RectCornerOptions } from './Rect.js';

/** Options for the cell mark. */
export interface CellOptions extends MarkOptions, InsetOptions, RectCornerOptions {
  /**
   * The horizontal position of the cell; an optional ordinal channel typically bound to the _x_
   * scale. If not specified, the cell spans the horizontal extent of the frame; otherwise the _x_
   * scale must be a _band_ scale.
   *
   * If _x_ represents quantitative or temporal values, use a barX mark instead; if _y_ is also
   * quantitative or temporal, use a rect mark.
   */
  x?: ChannelValueSpec;

  /**
   * The vertical position of the cell; an optional ordinal channel typically bound to the _y_
   * scale. If not specified, the cell spans the vertical extent of the frame; otherwise the _y_
   * scale must be a _band_ scale.
   *
   * If _y_ represents quantitative or temporal values, use a barY mark instead; if _x_ is also
   * quantitative or temporal, use a rect mark.
   */
  y?: ChannelValueSpec;
}

/** The cell mark. */
export interface Cell extends MarkData, CellOptions {
  /**
   * A rectangular cell mark. Along with **x** and/or **y**, a **fill** channel is typically
   * specified to encode value as color.
   *
   * If neither **x** nor **y** are specified, _data_ is assumed to be an array of pairs [[_x₀_,
   * _y₀_], [_x₁_, _y₁_], [_x₂_, _y₂_], …] such that **x** = [_x₀_, _x₁_, _x₂_, …] and **y** =
   * [_y₀_, _y₁_, _y₂_, …].
   *
   * Both **x** and **y** should be ordinal; if only **x** is quantitative (or temporal), use a barX
   * mark; if only **y** is quantitative, use a barY mark; if both are quantitative, use a rect
   * mark.
   */
  mark: 'cell';
}

/** The cellX mark. */
export interface CellX extends MarkData, CellOptions {
  /**
   * Like cell, but **x** defaults to the zero-based index [0, 1, 2, …], and if **stroke** is not a
   * channel, **fill** defaults to the identity function, assuming that _data_ = [_x₀_, _x₁_, _x₂_,
   * …].
   */
  mark: 'cellX';
}

/** The cellY mark. */
export interface CellY extends MarkData, CellOptions {
  /**
   * Like cell, but **y** defaults to the zero-based index [0, 1, 2, …], and if **stroke** is not a
   * channel, **fill** defaults to the identity function, assuming that _data_ = [_y₀_, _y₁_, _y₂_,
   * …].
   */
  mark: 'cellY';
}
