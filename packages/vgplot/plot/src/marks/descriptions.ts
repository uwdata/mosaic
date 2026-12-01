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
  ['text', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['textX', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['textY', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['ruleX', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['ruleY', Class.Base, Type.Name, Data.Optional, DataIndex.Annotate],
  ['graticule', Class.Base, Type.Name, Data.Never, DataIndex.Annotate], // (special case of geo)
  ['sphere', Class.Base, Type.Name, Data.Never, DataIndex.Annotate], // (special case of geo)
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
  ['area', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['areaX', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['areaY', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['line', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['lineX', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['lineY', Class.Connected, Type.Name, Data.Required, DataIndex.Annotate],
  ['contour', Class.Contour, [Type.ClassStatic, 'geo'], Data.Required, DataIndex.Annotate],
  ['denseLine', Class.DenseLine, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate], // Inherits type from `RasterMark`
  [
    'density',
    Class.Density2D,
    [Type.UserGeneric, 'dot', ['cell', 'circle', 'dot', 'hexagon', 'text']],
    Data.Required,
    DataIndex.Annotate,
  ],
  [
    'densityX',
    Class.Density1D,
    [Type.ClassGeneric, 'areaX', ['areaX', 'areaY']], // User specified type is ignored?
    Data.Required,
    DataIndex.Annotate,
  ],
  [
    'densityY',
    Class.Density1D,
    [Type.ClassGeneric, 'areaY', ['areaX', 'areaY']], // User specified type is ignored?
    Data.Required,
    DataIndex.Annotate,
  ],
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
  ['geo', Class.Geo, Type.Name, Data.Required, DataIndex.Annotate],
  ['heatmap', Class.Heatmap, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate], // Inherits type from `RasterMark`
  [
    'hexbin',
    Class.Hexbin,
    [Type.UserGeneric, 'hexagon', ['circle', 'dot', 'hexagon', 'text']],
    Data.Required,
    DataIndex.Annotate,
  ],
  ['raster', Class.Raster, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  ['rasterTile', Class.RasterTile, [Type.ClassStatic, 'image'], Data.Required, DataIndex.Annotate],
  ['regressionY', Class.Regression, [Type.ClassStatic, 'line'], Data.Required, DataIndex.Annotate],
] as const;
