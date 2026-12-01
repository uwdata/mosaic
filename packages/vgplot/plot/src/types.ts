import * as ObPlot from '@observablehq/plot';

import type { attributeMap } from './plot-attributes.js';
import type * as mc from '@uwdata/mosaic-core';
import type { Fixed, Transient } from './symbols.js';

/** Marks that require data. */
export type MarkData = 'area' | 'areaX' | 'areaY' | 'arrow' | 'barX' | 'barY' | 'cell' | 'cellX' | 'cellY' | 'contour' | 'delaunayLink' | 'delaunayMesh' | 'hull' | 'voronoi' | 'voronoiMesh' | 'denseLine' | 'density' | 'densityX' | 'densityY' | 'dot' | 'dotX' | 'dotY' | 'circle' | 'hexagon' | 'errorbarX' | 'errorbarY' | 'geo' | 'hexbin' | 'image' | 'line' | 'lineX' | 'lineY' | 'link' | 'raster' | 'heatmap' | 'rasterTile' | 'rect' | 'rectX' | 'rectY' | 'regressionY' | 'tickX' | 'tickY' | 'vector' | 'vectorX' | 'vectorY' | 'spike' | 'waffleX' | 'waffleY';

/** Marks that optionally support data. */
export type MarkDataOptional = 'text' | 'textX' | 'textY' | 'ruleX' | 'ruleY';

/** Marks that do not support data. */
export type MarkDecorator = 'axisFx' | 'axisFy' | 'axisX' | 'axisY' | 'frame' | 'graticule' | 'gridFx' | 'gridFy' | 'gridX' | 'gridY' | 'hexgrid' | 'sphere';

/** The name of a `vgplot/vgplot` mark function. */
export type MarkName = MarkData | MarkDataOptional | MarkDecorator;

/** A {@link MarkName} that is not part of the {@link ObPlot} API.*/
type NotMarkType = 'contour' | 'denseLine' | 'density' | 'densityX' | 'densityY' | 'errorbarX' | 'errorbarY' | 'heatmap' | 'raster' | 'rasterTile' | 'regressionY';

/** The name of an {@link ObPlot} mark function.*/
export type MarkType = Exclude<MarkName, NotMarkType>;

export type AttrName = Parameters<(typeof attributeMap)['get']>[0];

export type Attributes = { [name in AttrName]?: any };

/**Observable Plot spec. */
export type Spec = { [x: string]: any; marks?: ObPlot.Markish[]; };

export type SVGHTMLElement = SVGSVGElement & HTMLElement;

/**Observable plot element .
 * 
 * Unlike the return type of {@link ObPlot.plot} - we use an intersection.
 * This preserves overloads on {@link HTMLElement.addEventListener}, 
 * which we need for {@link PointerEvent}.
*/
export type SVG = SVGHTMLElement & (Omit<ObPlot.Plot, 'legend'> & { legend(name: ScaleName, options?: ObPlot.LegendOptions): SVGHTMLElement | undefined; });

export type Extent = [any, any];

export interface Interactor {
  init: (svg: SVG) => Promise<void> | void;
  reset?(): void;
  publish?(extent: Extent): void;
  clause?(value: unknown): mc.SelectionClause;
}

export type PositionalScaleName = 'x' | 'y' | 'fx' | 'fy';
export type TransformScaleName = 'x' | 'y' | 'color' | 'length' | 'symbol' | 'r' | 'opacity';
export type ScaleName = PositionalScaleName | 'color' | 'length' | 'symbol' | 'r' | 'opacity';

export type ChannelName =
  ScaleName
  | 'ariaLabel'
  | 'fill'
  | 'fillOpacity'
  | 'fontSize'
  | 'geometry'
  | 'height'
  | 'href'
  | 'path'
  | 'rotate'
  | 'src'
  | 'stroke'
  | 'strokeOpacity'
  | 'strokeWidth'
  | 'text'
  | 'title'
  | 'weight'
  | 'width'
  | 'x1'
  | 'x2'
  | 'y1'
  | 'y2'
  | 'z';

export type FixedType = typeof Fixed;
export type TransientType = typeof Transient;
export type CanParam<T> = T | mc.Param<T>;

export type AtLeast2<T> = [T, T, ...T[]];
