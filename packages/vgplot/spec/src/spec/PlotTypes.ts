/**
 * A symbol indicating a fixed scale domain. A fixed domain is initially determined from data as
 * usual, but subsequently "fixed" so that it does not change over subsequent interactive filtering,
 * ensring stable comparisons.
 */
export type Fixed = 'Fixed';

// For internal use.
export type LiteralTimeInterval =
  | '3 months'
  | '10 years'
  | TimeIntervalName
  | (`${TimeIntervalName}s` & Record<never, never>)
  | (`${number} ${TimeIntervalName}` & Record<never, never>)
  | (`${number} ${TimeIntervalName}s` & Record<never, never>);

/**
 * The built-in time intervals; UTC or local time, depending on context. The _week_ interval is an
 * alias for _sunday_. The _quarter_ interval is every three months, and the _half_ interval is
 * every six months, aligned at the start of the year.
 */
export type TimeIntervalName =
  | 'second'
  | 'minute'
  | 'hour'
  | 'day'
  | 'week'
  | 'month'
  | 'quarter' // 3 months
  | 'half' // 6 months
  | 'year'
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

/**
 * How to partition a continuous range into discrete intervals; one of:
 *
 * - A named time interval such as _day_ (for date intervals)
 * - A number (for number intervals), defining intervals at integer multiples of _n_
 */
export type Interval<T = any> = T extends Date
  ? LiteralTimeInterval
  : T extends number
    ? number
    : never;

/**
 * The built-in scale names; one of:
 *
 * - _x_ - horizontal position
 * - _y_ - vertical position
 * - _fx_ - horizontal facet position
 * - _fy_ - vertical facet position
 * - _r_ - radius (for dots and point geos)
 * - _color_ - color
 * - _opacity_ - opacity
 * - _symbol_ - categorical symbol (for dots)
 * - _length_ - length (for vectors)
 *
 * Position scales may have associated axes. Color, opacity, and symbol scales may have an
 * associated legend.
 */
export type ScaleName = 'x' | 'y' | 'fx' | 'fy' | 'r' | 'color' | 'opacity' | 'symbol' | 'length';

/**
 * The supported scale types for _x_ and _y_ position encodings.
 *
 * For quantitative data, one of:
 *
 * - _linear_ (default) - linear transform (translate and scale)
 * - _pow_ - power (exponential) transform
 * - _sqrt_ - square-root transform; _pow_ with _exponent_ = 0.5
 * - _log_ - logarithmic transform
 * - _symlog_ - bi-symmetric logarithmic transform per Webber et al.
 *
 * For temporal data, one of:
 *
 * - _utc_ (default, recommended) - UTC time
 * - _time_ - local time
 *
 * For ordinal data, one of:
 *
 * - _point_ (for position only) - divide a continuous range into discrete points
 * - _band_ (for position only) - divide a continuous range into discrete points
 *
 * Other scale types:
 *
 * - _identity_ - do not transform values when encoding
 */
export type PositionScaleType =
  | 'linear'
  | 'pow'
  | 'sqrt'
  | 'log'
  | 'symlog'
  | 'utc'
  | 'time'
  | 'point'
  | 'band'
  | 'threshold'
  | 'quantile'
  | 'quantize'
  | 'identity';

/**
 * The supported scale types for _color_ encodings.
 *
 * For quantitative data, one of:
 *
 * - _linear_ (default) - linear transform (translate and scale)
 * - _pow_ - power (exponential) transform
 * - _sqrt_ - square-root transform; _pow_ with _exponent_ = 0.5
 * - _log_ - logarithmic transform
 * - _symlog_ - bi-symmetric logarithmic transform per Webber et al.
 *
 * For temporal data, one of:
 *
 * - _utc_ (default, recommended) - UTC time
 * - _time_ - local time
 *
 * For ordinal data, one of:
 *
 * - _ordinal_ - from discrete inputs to discrete outputs
 *
 * For color, one of:
 *
 * - _categorical_ - equivalent to _ordinal_; defaults to _observable10_
 * - _sequential_ - equivalent to _linear_; defaults to _turbo_
 * - _cyclical_ - equivalent to _linear_; defaults to _rainbow_
 * - _threshold_ - encodes using discrete thresholds; defaults to _rdylbu_
 * - _quantile_ - encodes using quantile thresholds; defaults to _rdylbu_
 * - _quantize_ - uniformly quantizes a continuous domain; defaults to _rdylbu_
 * - _diverging_ - _linear_, but with a pivot; defaults to _rdbu_
 * - _diverging-log_ - _log_, but with a pivot; defaults to _rdbu_
 * - _diverging-pow_ - _pow_, but with a pivot; defaults to _rdbu_
 * - _diverging-sqrt_ - _sqrt_, but with a pivot; defaults to _rdbu_
 * - _diverging-symlog_ - _symlog_, but with a pivot; defaults to _rdbu_
 *
 * Other scale types:
 *
 * - _identity_ - do not transform values when encoding
 */
export type ColorScaleType =
  | 'linear'
  | 'pow'
  | 'sqrt'
  | 'log'
  | 'symlog'
  | 'utc'
  | 'time'
  | 'point'
  | 'band'
  | 'ordinal'
  | 'sequential'
  | 'cyclical'
  | 'diverging'
  | 'diverging-log'
  | 'diverging-pow'
  | 'diverging-sqrt'
  | 'diverging-symlog'
  | 'categorical'
  | 'threshold'
  | 'quantile'
  | 'quantize'
  | 'identity';

/**
 * The supported scale types for continuous encoding channels.
 *
 * For quantitative data, one of:
 *
 * - _linear_ (default) - linear transform (translate and scale)
 * - _pow_ - power (exponential) transform
 * - _sqrt_ - square-root transform; _pow_ with _exponent_ = 0.5
 * - _log_ - logarithmic transform
 * - _symlog_ - bi-symmetric logarithmic transform per Webber et al.
 *
 * For temporal data, one of:
 *
 * - _utc_ (default, recommended) - UTC time
 * - _time_ - local time
 *
 * Other scale types:
 *
 * - _identity_ - do not transform values when encoding
 */
export type ContinuousScaleType =
  | 'linear'
  | 'pow'
  | 'sqrt'
  | 'log'
  | 'symlog'
  | 'utc'
  | 'time'
  | 'identity';

/**
 * The supported scale types for discrete encoding channels. One of:
 *
 * - _ordinal_ - from discrete inputs to discrete outputs
 * - _identity_ - do not transform values when encoding
 */
export type DiscreteScaleType = 'ordinal' | 'identity';

/**
 * The built-in projection implementations; one of:
 *
 * - _albers-usa_ - a U.S.-centric composite projection with insets for Alaska and Hawaii
 * - _albers_ - a U.S.-centric _conic-equal-area_ projection
 * - _azimuthal-equal-area_ - the azimuthal equal-area projection
 * - _azimuthal-equidistant_ - the azimuthal equidistant projection
 * - _conic-conformal_ - the conic conformal projection
 * - _conic-equal-area_ - the conic equal-area projection
 * - _conic-equidistant_ - the conic equidistant projection
 * - _equal-earth_ - the Equal Earth projection Šavrič et al., 2018
 * - _equirectangular_ - the equirectangular (plate carrée) projection
 * - _gnomonic_ - the gnomonic projection
 * - _identity_ - the identity projection
 * - _reflect-y_ - the identity projection, but flipping _y_
 * - _mercator_ - the spherical Mercator projection
 * - _orthographic_ - the orthographic projection
 * - _stereographic_ - the stereographic projection
 * - _transverse-mercator_ - the transverse spherical Mercator projection
 */
export type ProjectionName =
  | 'albers-usa'
  | 'albers'
  | 'azimuthal-equal-area'
  | 'azimuthal-equidistant'
  | 'conic-conformal'
  | 'conic-equal-area'
  | 'conic-equidistant'
  | 'equal-earth'
  | 'equirectangular'
  | 'gnomonic'
  | 'identity'
  | 'reflect-y'
  | 'mercator'
  | 'orthographic'
  | 'stereographic'
  | 'transverse-mercator';

/**
 * How to interpolate range (output) values for continuous scales; one of:
 *
 * - _number_ - linear numeric interpolation
 * - _rgb_ - red, green, blue (sRGB)
 * - _hsl_ - hue, saturation, lightness (HSL; cylindrical sRGB)
 * - _hcl_ - hue, chroma, perceptual lightness (CIELCh_ab; cylindrical CIELAB)
 * - _lab_ - perceptual lightness and opponent colors (L\*a\*b\*, CIELAB)
 */
export type Interpolate = 'number' | 'rgb' | 'hsl' | 'hcl' | 'lab';

/** The built-in color schemes, cased. */
type ColorSchemeCase =
  | 'Accent'
  | 'Category10'
  | 'Dark2'
  | 'Observable10'
  | 'Paired'
  | 'Pastel1'
  | 'Pastel2'
  | 'Set1'
  | 'Set2'
  | 'Set3'
  | 'Tableau10'
  | 'BrBG'
  | 'PRGn'
  | 'PiYG'
  | 'PuOr'
  | 'RdBu'
  | 'RdGy'
  | 'RdYlBu'
  | 'RdYlGn'
  | 'Spectral'
  | 'BuRd'
  | 'BuYlRd'
  | 'Blues'
  | 'Greens'
  | 'Greys'
  | 'Oranges'
  | 'Purples'
  | 'Reds'
  | 'Turbo'
  | 'Viridis'
  | 'Magma'
  | 'Inferno'
  | 'Plasma'
  | 'Cividis'
  | 'Cubehelix'
  | 'Warm'
  | 'Cool'
  | 'BuGn'
  | 'BuPu'
  | 'GnBu'
  | 'OrRd'
  | 'PuBu'
  | 'PuBuGn'
  | 'PuRd'
  | 'RdPu'
  | 'YlGn'
  | 'YlGnBu'
  | 'YlOrBr'
  | 'YlOrRd'
  | 'Rainbow'
  | 'Sinebow';

/**
 * The built-in color schemes. For categorical data, one of:
 *
 * - _Accent_ - eight colors
 * - _Category10_ - ten colors
 * - _Dark2_ - eight colors
 * - _Observable10_ (default) - ten colors
 * - _Paired_ - twelve paired colors
 * - _Pastel1_ - nine colors
 * - _Pastel2_ - eight colors
 * - _Set1_ - nine colors
 * - _Set2_ - eight colors
 * - _Set3_ - twelve colors
 * - _Tableau10_ - ten colors
 *
 * For diverging data, one of:
 *
 * - _BrBG_ - from brown to white to blue-green
 * - _PRGn_ - from purple to white to green
 * - _PiYG_ - from pink to white to yellow-green
 * - _PuOr_ - from purple to white to orange
 * - _RdBu_ (default) - from red to white to blue
 * - _RdGy_ - from red to white to gray
 * - _RdYlBu_ - from red to yellow to blue
 * - _RdYlGn_ - from red to yellow to green
 * - _Spectral_ - from red to blue, through the spectrum
 * - _BuRd_ - from blue to white to red
 * - _BuYlRd_ - from blue to yellow to red
 *
 * For sequential data, one of:
 *
 * - _Blues_ - from white to blue
 * - _Greens_ - from white to green
 * - _Greys_ - from white to gray
 * - _Oranges_ - from white to orange
 * - _Purples_ - from white to purple
 * - _Reds_ - from white to red
 * - _Turbo_ (default) - from blue to red, through the spectrum
 * - _Viridis_ - from blue to green to yellow
 * - _Magma_ - from purple to orange to yellow
 * - _Inferno_ - from purple to orange to yellow
 * - _Plasma_ - from purple to orange to yellow
 * - _Cividis_ - from blue to yellow
 * - _Cubehelix_ - from black to white, rotating hue
 * - _Warm_ - from purple to green, through warm hues
 * - _Cool_ - from green to to purple, through cool hues
 * - _BuGn_ - from light blue to dark green
 * - _BuPu_ - from light blue to dark purple
 * - _GnBu_ - from light green to dark blue
 * - _OrRd_ - from light orange to dark red
 * - _PuBu_ - from light purple to dark blue
 * - _PuBuGn_ - from light purple to blue to dark green
 * - _PuRd_ - from light purple to dark red
 * - _RdPu_ - from light red to dark purple
 * - _YlGn_ - from light yellow to dark green
 * - _YlGnBu_ - from light yellow to green to dark blue
 * - _YlOrBr_ - from light yellow to orange to dark brown
 * - _YlOrRd_ - from light yellow to orange to dark red
 *
 * For cyclical data, one of:
 *
 * - _Rainbow_ (default) - the less-angry rainbow color scheme
 * - _Sinebow_ - Bumgardner and Loyd’s “sinebow” scheme
 */
export type ColorScheme = ColorSchemeCase | (Lowercase<ColorSchemeCase> & Record<never, never>);

/**
 * The built-in symbol implementations. For fill, one of:
 *
 * - _circle_ - a circle
 * - _cross_ - a Greek cross with arms of equal length
 * - _diamond_ - a rhombus
 * - _square_ - a square
 * - _star_ - a pentagonal star (pentagram)
 * - _triangle_ - an up-pointing triangle
 * - _wye_ - a Y with arms of equal length
 *
 * For stroke (based on [Heman Robinson’s research][1]), one of:
 *
 * - _circle_ - a circle
 * - _plus_ - a plus sign
 * - _times_ - an X with arms of equal length
 * - _triangle2_ - an (alternate) up-pointing triangle
 * - _asterisk_ - an asterisk
 * - _square2_ - a (alternate) square
 * - _diamond2_ - a rotated square
 *
 * The _hexagon_ symbol is also supported.
 *
 * [1]: https://www.tandfonline.com/doi/abs/10.1080/10618600.2019.1637746
 */
export type SymbolType =
  | 'asterisk'
  | 'circle'
  | 'cross'
  | 'diamond'
  | 'diamond2'
  | 'hexagon'
  | 'plus'
  | 'square'
  | 'square2'
  | 'star'
  | 'times'
  | 'triangle'
  | 'triangle2'
  | 'wye';

/**
 * How to anchor a mark relative to the plot’s frame; one of:
 *
 * - _middle_ - centered in the middle
 * - In the middle of one of the edges: _top_, _right_, _bottom_, _left_
 * - In one of the corners: _top-left_, _top-right_, _bottom-right_, _bottom-left_
 */
export type FrameAnchor =
  | 'middle'
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'right'
  | 'bottom-right'
  | 'bottom'
  | 'bottom-left'
  | 'left';

// from https://github.com/observablehq/plot/blob/main/src/reducer.d.ts
type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

// For internal use.
export type ReducerPercentile =
  | (`p${Digit}${Digit}` & Record<never, never>) // see https://github.com/microsoft/TypeScript/issues/29729
  | 'p25'
  | 'p50'
  | 'p75';

/**
 * How to reduce aggregated (binned or grouped) values; one of:
 *
 * - _first_ - the first value, in input order
 * - _last_ - the last value, in input order
 * - _count_ - the number of elements (frequency)
 * - _distinct_ - the number of distinct values
 * - _sum_ - the sum of values
 * - _proportion_ - the sum proportional to the overall total (weighted frequency)
 * - _proportion-facet_ - the sum proportional to the facet total
 * - _deviation_ - the standard deviation
 * - _min_ - the minimum value
 * - _min-index_ - the zero-based index of the minimum value
 * - _max_ - the maximum value
 * - _max-index_ - the zero-based index of the maximum value
 * - _mean_ - the mean value (average)
 * - _median_ - the median value
 * - _variance_ - the variance per [Welford’s algorithm][1]
 * - _mode_ - the value with the most occurrences
 * - _pXX_ - the percentile value, where XX is a number in [00,99]
 * - _identity_ - the array of values
 *
 * [1]: https://en.wikipedia.org/wiki/Algorithms_for_calculating_variance#Welford's_online_algorithm
 */
export type Reducer =
  | 'first'
  | 'last'
  | 'identity'
  | 'count'
  | 'distinct'
  | 'sum'
  | 'proportion'
  | 'proportion-facet'
  | 'deviation'
  | 'min'
  | 'min-index'
  | 'max'
  | 'max-index'
  | 'mean'
  | 'median'
  | 'variance'
  | 'mode'
  | ReducerPercentile;

/** The built-in curve implementations. */
export type CurveName =
  | 'basis'
  | 'basis-closed'
  | 'basis-open'
  | 'bundle'
  | 'bump-x'
  | 'bump-y'
  | 'cardinal'
  | 'cardinal-closed'
  | 'cardinal-open'
  | 'catmull-rom'
  | 'catmull-rom-closed'
  | 'catmull-rom-open'
  | 'linear'
  | 'linear-closed'
  | 'monotone-x'
  | 'monotone-y'
  | 'natural'
  | 'step'
  | 'step-after'
  | 'step-before';

/** The built-in encoding channel names. */
export type ChannelName =
  | 'ariaLabel'
  | 'fill'
  | 'fillOpacity'
  | 'fontSize'
  | 'fx'
  | 'fy'
  | 'geometry'
  | 'height'
  | 'href'
  | 'length'
  | 'opacity'
  | 'path'
  | 'r'
  | 'rotate'
  | 'src'
  | 'stroke'
  | 'strokeOpacity'
  | 'strokeWidth'
  | 'symbol'
  | 'text'
  | 'title'
  | 'weight'
  | 'width'
  | 'x'
  | 'x1'
  | 'x2'
  | 'y'
  | 'y1'
  | 'y2'
  | 'z';
