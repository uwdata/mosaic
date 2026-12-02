import type { AtLeast2, MarkType } from '../types.js';

/** Placeholder for the mark subclass to use. */
export enum Class {
  /**
   * `Mark` itself.
   *
   * Represents what is on `main`, but it is going to be divided further here into at least
   * data/non-data marks.
   */
  Base,
  Connected,
  Contour,
  DenseLine,
  Density1D,
  Density2D,
  ErrorBar,
  Geo,
  Hexbin,
  Heatmap,
  Raster,
  RasterTile,
  Regression,
}

/**
 * How a `MarkType` is derived.
 *
 * Where a `MarkName` represents a `vgplot` function, a `MarkType` represents an observable plot
 * function.
 */
export enum Type {
  /** It is identical to the `MarkName`. */
  Name,

  /** The `MarkName` maps to a unique class, which uses a constant `MarkType` of some other mark. */
  ClassStatic,

  /**
   * The `MarkName` maps to a class which is generic over `MarkType`, typically the class is shared
   * by X/Y variants.
   *
   * This is 1:1 for `MarkName`:`MarkType`.
   */
  ClassGeneric,

  /**
   * The mark has an optional `type` field, which the user can provide to override a default.
   *
   * Similar to {@link Type.ClassGeneric}, but this is 1:M for `MarkName`:`MarkType, + a default.
   */
  UserGeneric,
}

/** A hack to make the {@link Type} enum an ADT. */
export type TypeSpec =
  | Type.Name
  | [t: Type.ClassStatic, value: MarkType]
  | [t: Type.ClassGeneric, variant: MarkType, union: AtLeast2<MarkType>]
  | [t: Type.UserGeneric, defaultValue: MarkType, union: AtLeast2<MarkType>];

/** Whether a mark supports data. */
export enum Data {
  /** Supports parsing fields and access to them in a mark, speaks to mosaic-core. */
  Required,

  /** Supports parsing values, doesn't participate in things like `prepare` and `query`. */
  Never,

  /** Switches between the `Required` and `Never` behaviors based on the presence of data. */
  Optional,
}

/**
 * A flag to determine if we should annotate the SVG output with a [`data-index`][1] attribute.
 *
 * This is a property of the {@link MarkType} and does not change with the presence of data (like
 * {@link Data.Optional}).
 *
 * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/data-*
 */
export enum DataIndex {
  /**
   * A member of `guideMarks`.
   *
   * They recieve a `Mark.index` of `-1`, which is skipped during the `annotatePlot` call of
   * `plotRenderer`.
   *
   * Almost aligns with {@link Data.Never}, with the exception of [`sphere`][1] and [`graticule`][2]
   * which _generate_ data internally.
   *
   * [1]: https://observablehq.github.io/plot/marks/geo#sphere
   *
   * [2]: https://observablehq.github.io/plot/marks/geo#graticule
   */
  Never = -1,

  /**
   * Any other mark.
   *
   * They recieve a `Mark.index` which is the count of previously added marks in `Plot.marks` which
   * are not {@link DataIndex.Never}.
   *
   * `1` in this context means _it is true that this is not the other one..._
   */
  Annotate = 1,
}
