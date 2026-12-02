import { Class, Data, DataIndex, Type } from './enums.js';

/**
 * A _temporary_, dense overview of each mark.
 *
 * TODO dangotbanned: Add `reqs` for each subclass that defines it.
 *
 * - Per-channel `mc.Stats` to request in field info
 * - Subclasses of `Mark` either do this unconditionally, or branch based on `mark.type`
 */
export const MARK_DESCRIPTIONS = [
  // `Class.Base` never has `reqs`
  ['barX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['barY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['cell', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['cellX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['cellY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['rect', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['rectX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['rectY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['dot', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['dotX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['dotY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['circle', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['hexagon', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['tickX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['tickY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['vector', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['vectorX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['vectorY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['spike', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['image', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['voronoi', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['voronoiMesh', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['delaunayLink', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['delaunayMesh', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['hull', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['arrow', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['link', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['waffleX', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  ['waffleY', Class.Base, Type.Name, Data.Required, DataIndex.Annotate],
  /**
   * `'area' | 'line'` use `ConnectedMark` on main but have identical behavior to `Mark`, based on
   * defining `reqs`.
   *
   * Moving these types let's us reason about `reqs` much earlier:
   *
   * 1. All subclasses of `Mark` require data
   * 2. A subset request statistics (`reqs`) for the fields refered to by channels (currently `'x` |
   *    'y'`)
   * 3. When a subclass declares `reqs`, it **always declares them**
   * 4. While the current impl looks varied, we can know precisely what the `reqs` will be from the
   *    `MarkName` alone.
   * 5. As we have the `MarkName` prior to parsing `Field`s, we can attach the stats _there_ per-field
   *    instead of during [`Mark.fieldInfoRequests`][1] where they're currently merged in a tricky
   *    way
   *
   * [1]: https://github.com/uwdata/mosaic/blob/eb62b968c1b9d883ec13c4343f1192a25e345aff/packages/vgplot/plot/src/marks/Mark3.ts#L203-L221
   */
  ['area', Class.Base, Type.Name, Data.Required, DataIndex.Annotate], // Connected on main
  ['line', Class.Base, Type.Name, Data.Required, DataIndex.Annotate], // Connected on main
  ['text', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['textX', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['textY', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['ruleX', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['ruleY', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['graticule', Class.Base, Type.Name, Data.Never, DataIndex.Annotate],
  ['sphere', Class.Base, Type.Name, Data.Never, DataIndex.Annotate],
  ['hexgrid', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['frame', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['axisX', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['axisY', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['axisFx', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['axisFy', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['gridX', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['gridY', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['gridFx', Class.Base, Type.Name, Data.Never, DataIndex.Never],
  ['gridFy', Class.Base, Type.Name, Data.Never, DataIndex.Never],

  // `Class.Connected` has `reqs` that are keyed to the inverse of what the type name suffix was
  ['areaX', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate], // (reqs={y: ['count', 'min', 'max']})
  ['areaY', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate], // (reqs={x: ['count', 'min', 'max']})
  ['lineX', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate], // (reqs={y: ['count', 'min', 'max']})
  ['lineY', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate], // (reqs={x: ['count', 'min', 'max']})

  // All `Grid2DMark`s  & `HexbinMark` have (reqs={x: ['min', 'max'], y: ['min', 'max']})
  ['contour', Class.Contour, [Type.ClassStatic, 'geo'], Data.Required, DataIndex.Annotate],
  ['denseLine', Class.DenseLine, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  ['heatmap', Class.Heatmap, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  ['raster', Class.Raster, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  ['rasterTile', Class.RasterTile, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  [
    'hexbin',
    Class.Hexbin,
    [Type.UserGeneric, 'hexagon', ['circle', 'dot', 'hexagon', 'text']],
    Data.Required,
    DataIndex.Annotate,
  ],
  [
    'density',
    Class.Density2D,
    [Type.UserGeneric, 'dot', ['cell', 'circle', 'dot', 'hexagon', 'text']],
    Data.Required,
    DataIndex.Annotate,
  ],

  // `Class.Density1D` does the same inverse thing as `Class.Connected`
  [
    'densityX',
    Class.Density1D,
    [Type.ClassGeneric, 'areaX', ['areaX', 'areaY']], // User specified type is ignored?
    Data.Required,
    DataIndex.Annotate,
  ], // (reqs={y: ['min', 'max']})
  [
    'densityY',
    Class.Density1D,
    [Type.ClassGeneric, 'areaY', ['areaX', 'areaY']], // User specified type is ignored?
    Data.Required,
    DataIndex.Annotate,
  ], // (reqs={x: ['min', 'max']})

  // `Class.ErrorBar` doesn't specify `reqs`, but looks like it is managing something similar
  [
    'errorbarX',
    Class.ErrorBar,
    [Type.ClassGeneric, 'ruleX', ['ruleX', 'ruleY']],
    Data.Required,
    DataIndex.Annotate,
  ],
  [
    'errorbarY',
    Class.ErrorBar,
    [Type.ClassGeneric, 'ruleY', ['ruleX', 'ruleY']],
    Data.Required,
    DataIndex.Annotate,
  ],
  ['geo', Class.Geo, Type.Name, Data.Required, DataIndex.Annotate], // (reqs=never)
  ['regressionY', Class.Regression, [Type.ClassStatic, 'line'], Data.Required, DataIndex.Annotate], // (reqs=never)
] as const;
