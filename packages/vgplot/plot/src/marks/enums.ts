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

  /** The mark has an optional `type` field, which the user can provide to override a default. */
  UserDefined,
}

/** Whether a mark supports data. */
export enum Data {
  /** Supports parsing fields and access to them in a mark, speaks to mosaic-core. */
  Required,

  /** Supports parsing values, doesn't participate in this like `prepare` and `query`. */
  Never,

  /** Switches between the `Required` and `Never` behaviors based on the presence of data. */
  Optional,
}

/**
 * A flag to determine if we should annotate the SVG output with a [`data-index`][1] attribute.
 *
 * [1]: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/data-*
 */
export enum DataIndex {
  /**
   * A member of `guideMarks`.
   *
   * These recieve a `Mark.index` of `-1`, which is skipped during the `annotatePlot` call of
   * `plotRenderer`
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
