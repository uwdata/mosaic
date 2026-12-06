/**
 * Summarize the features used within a top-level AST spec node.
 *
 * Intended as a metadata collection tool that produces tags we can attach to examples.
 */

import type { FileType } from '../../ast/DataNode.js';
import type * as ast from '../../ast/index.js';
import type { PlotAttributeName } from '../../config/plots.js';
import type { TransformName } from '../../config/transforms.js';
import type { BinInterval } from '../../index.js';
import type { Legend } from '../../spec/PlotLegend.js';
import { ASTVisitor } from '../visitor.js';

type Mark = ast.PlotMarkNode['name'];
type Input = ast.InputNode['name'];
type Interactor = ast.PlotInteractorNode['name'];
type Param = 'array' | 'column' | 'date' | 'value';
type Select = ast.SelectionNode['select'];
type Parent = 'plot' | 'hconcat' | 'vconcat';
type Space = 'hspace' | 'vspace';
type Invoked = 'directive' | 'standalone';
type Channel = Legend['legend'];

interface Selections {
  include: boolean;
  selects: Set<Select>;
}
interface Legends {
  invoked: Set<Invoked>;
  channels: Set<Channel>;
}

interface Transforms {
  bin: Set<BinInterval | 'infer'>;
  names: Set<TransformName>;
  orderby: boolean;
  partitionby: boolean;
  distinct: boolean;
  frame: boolean;
}
interface Spaces {
  spaces: Set<Space>;
  sizeTypes: Set<'pixel' | 'dimension'>;
}

interface Meta {
  title: string | undefined;
  description: boolean;
  credit: boolean;
}

interface Data {
  fileTypes: Set<FileType>;
  fileNames: Set<string>;
  query: boolean;
  objects: boolean;
}

type Tag =
  | `param:${Param}`
  | `selection:${Select | 'include'}`
  | `sql:${FileType | 'expression' | 'table' | 'objects'}`
  | `file:${string}`
  | `sql:transform:${TransformName}`
  | `sql:window:${'orderby' | 'partitionby' | 'frame'}`
  | 'sql:aggregate:distinct'
  | `inputs:${Input}`
  | `vgplot:mark:${Mark}`
  | `vgplot:interactor:${Interactor}`
  | `vgplot:${Parent | Space | 'fixed'}`
  | `vgplot:legend:${Invoked | Channel}`;

class Description {
  constructor(
    readonly data: Data = {
      fileTypes: new Set(),
      fileNames: new Set(),
      query: false,
      objects: false,
    },
    public meta: Meta = { title: undefined, description: false, credit: false },
    public hasExpression: boolean = false,
    public hasFixed: boolean = false,
    readonly inputs = new Set<Input>(),
    readonly interactors = new Set<Interactor>(),
    readonly legends: Legends = { invoked: new Set(), channels: new Set() },
    readonly marks = new Set<Mark>(),
    readonly params = new Set<Param>(),
    readonly parents = new Set<Parent>(),
    readonly plotAttributes = new Set<PlotAttributeName>(),
    readonly selections: Selections = { include: false, selects: new Set() },
    readonly spaces: Spaces = { spaces: new Set(), sizeTypes: new Set() },
    readonly transforms: Transforms = {
      bin: new Set(),
      names: new Set(),
      orderby: false,
      partitionby: false,
      distinct: false,
      frame: false,
    },
  ) {}

  /**
   * Expected to be used for self-linting the examples.
   *
   * https://github.com/uwdata/mosaic/issues/1153#issuecomment-5302826226
   */
  get hasMeta(): boolean {
    const { title, description, credit } = this.meta;
    return Boolean(title) || description || credit;
  }

  /**
   * Group details by where the features are documented on the [API Reference][1].
   *
   * This view would be useful for connecting those features to the examples that use them.
   *
   * [1]: https://idl.uw.edu/mosaic/api/
   */
  // oxlint-disable-next-line typescript/explicit-function-return-type
  byPackage() {
    const {
      params,
      selections,
      hasExpression,
      transforms,
      data,
      inputs,
      marks,
      interactors,
      plotAttributes,
      parents,
      legends,
      hasFixed,
      meta,
      spaces,
    } = this;
    return {
      core: { params, selections },
      sql: { hasExpression, transforms, data },
      inputs: { inputs },
      vgplot: { parents, plotAttributes, hasFixed, marks, interactors, legends, spaces },
      spec: { meta },
    };
  }

  /**
   * TODO dangotbanned: Urgently need to split into smaller classes.
   *
   * This representation is awful to work with
   */
  // oxlint-disable-next-line max-statements complexity
  byPackageJSON(): Record<string, any> {
    const {
      params,
      selections,
      hasExpression,
      transforms,
      data,
      inputs,
      marks,
      interactors,
      plotAttributes,
      parents,
      legends,
      hasFixed,
      meta,
      spaces,
    } = this;

    const result: Record<string, any> = {};
    if (params.size || selections.selects.size) {
      const core: Record<string, any> = (result.core = {});
      if (params.size) {
        core.params = [...params];
      }
      if (selections.selects.size) {
        core.selections = {
          selects: [...selections.selects],
          ...(selections.include ? { include: selections.include } : {}),
        };
      }
    }
    const sql: Record<string, any> = hasExpression ? { hasExpression } : {};
    if (transforms.names.size) {
      sql.transforms = { names: [...transforms.names] };
      for (const [k, v] of [
        ['distinct', transforms.distinct],
        ['frame', transforms.frame],
        ['orderby', transforms.orderby],
        ['partitionby', transforms.partitionby],
      ] as const) {
        if (v) {
          sql.transforms[k] = v;
        }
      }
      if (transforms.bin.size) {
        sql.transforms.bin = [...transforms.bin];
      }
    }
    if (data.fileNames.size || data.objects || data.query) {
      sql.data = data.objects ? { objects: data.objects } : {};
      if (data.query) {
        sql.data.query = data.query;
      }
      if (data.fileNames.size) {
        sql.data.fileNames = [...data.fileNames];
        sql.data.fileTypes = [...data.fileTypes];
      }
    }
    result.sql = sql;

    if (inputs.size) {
      // TODO @dangotbanned: the inner one should be called `names` or something
      result.inputs = { inputs: [...inputs] };
    }
    /* - `parents` should cover everything except "Sortable Table" (`table.yaml`)
     * - `spaces` requires other components to have meaning
     * - `legends` needs to be inside a plot or name one
     * - `marks` needs to be inside a parent
     * - `interactors` needs to be inside a plot
     */
    if (parents.size || plotAttributes.size || hasFixed) {
      const vgplot: Record<string, any> = (result.vgplot = {});
      if (parents.size) {
        vgplot.parents = [...parents];
      }
      if (plotAttributes.size) {
        vgplot.plotAttributes = [...plotAttributes];
      }
      if (hasFixed) {
        vgplot.hasFixed = hasFixed;
      }
      if (marks.size) {
        vgplot.marks = [...marks];
      }
      if (interactors.size) {
        vgplot.interactors = [...interactors];
      }
      if (legends.invoked.size) {
        const { invoked, channels } = legends;
        vgplot.legends = { invoked: [...invoked], channels: [...channels] };
      }
      if (spaces.spaces.size) {
        vgplot.spaces = { spaces: [...spaces.spaces], sizeTypes: [...spaces.sizeTypes] };
      }
    }

    if (meta.title) {
      result.spec = { meta };
    }
    return result;
  }

  /**
   * Flatten everything that can reasonably be represented as a string #tag.
   *
   * TODO dangotbanned: Use classes for the sections and call a method on each instead of this
   * insane branching
   */
  // oxlint-disable-next-line max-statements complexity
  asTags(): Tag[] {
    const result: Tag[] = [];
    for (const name of this.params) {
      result.push(`param:${name}`);
    }
    const { include, selects } = this.selections;
    if (selects.size) {
      if (include) {
        result.push('selection:include');
      }
      for (const name of selects) {
        result.push(`selection:${name}`);
      }
    }
    if (this.hasExpression) {
      result.push('sql:expression');
    }

    const { fileTypes, fileNames, query, objects } = this.data;
    if (query) {
      result.push('sql:table');
    }
    if (objects) {
      result.push('sql:objects');
    }
    for (const name of fileTypes) {
      result.push(`sql:${name}`);
    }
    for (const name of fileNames) {
      // TODO @dangotbanned: remove the `data/` prefix on entry
      result.push(`file:${name}`);
    }
    if (this.transforms.names.size) {
      const { names, orderby, partitionby, distinct, frame } = this.transforms;
      for (const name of names) {
        /* TODO @dangotbanned: might wanna restrict which kinds are added to `names` in the first place
         * - `IntervalTransform` isn't mentioned on the API ref
         * - `ColumnTransform` is spread across many different pages
         */
        result.push(`sql:transform:${name}`);
      }
      // TODO @dangotbanned: `window` should be a set
      if (orderby) {
        result.push('sql:window:orderby');
      }
      if (partitionby) {
        result.push('sql:window:partitionby');
      }
      if (frame) {
        result.push('sql:window:frame');
      }
      if (distinct) {
        result.push('sql:aggregate:distinct');
      }
    }

    for (const name of this.inputs) {
      result.push(`inputs:${name}`);
    }

    const {
      marks,
      interactors,
      parents,
      legends,
      hasFixed,
      spaces: { spaces },
    } = this;

    if (hasFixed) {
      result.push('vgplot:fixed');
    }
    for (const name of marks) {
      result.push(`vgplot:mark:${name}`);
    }
    for (const name of interactors) {
      result.push(`vgplot:interactor:${name}`);
    }
    for (const name of parents) {
      result.push(`vgplot:${name}`);
    }
    for (const name of spaces) {
      result.push(`vgplot:${name}`);
    }
    if (legends.invoked.size) {
      for (const name of legends.invoked) {
        result.push(`vgplot:legend:${name}`);
      }
      for (const name of legends.channels) {
        result.push(`vgplot:legend:${name}`);
      }
    }
    return result;
  }

  /** TODO dangotbanned: replace using `byPackage` here when there's a tabular representation. */
  finish(): ReturnType<Description['byPackage']> {
    return this.byPackage();
  }
}

export class ASTDescribe extends ASTVisitor {
  private inner: Description;

  constructor() {
    super();
    this.inner = new Description();
  }

  asTags(): Tag[] {
    return this.inner.asTags();
  }
  collect(): ReturnType<Description['finish']> {
    return this.inner.finish();
  }

  byPackageJSON(): Record<string, any> {
    return this.inner.byPackageJSON();
  }
  visitColumnParamRefNode(_node: ast.ColumnParamRefNode): void {
    this.inner.params.add('column');
  }
  visitExpressionNode(_node: ast.ExpressionNode): void {
    this.inner.hasExpression = true;
  }
  visitInputNode(node: ast.InputNode): void {
    this.inner.inputs.add(node.name);
  }
  visitParamArrayNode(_node: ast.ParamArrayNode): void {
    this.inner.params.add('array');
  }
  visitParamDateNode(_node: ast.ParamDateNode): void {
    this.inner.params.add('date');
  }
  visitParamValueNode(_node: ast.ParamValueNode): void {
    this.inner.params.add('value');
  }
  visitPlotAttributeNode(node: ast.PlotAttributeNode): void {
    this.inner.plotAttributes.add(node.name);
  }
  visitPlotFixedNode(_node: ast.PlotFixedNode): void {
    this.inner.hasFixed = true;
  }
  visitPlotInteractorNode(node: ast.PlotInteractorNode): void {
    this.inner.interactors.add(node.name);
  }
  visitPlotLegendNode(node: ast.PlotLegendNode): void {
    const { channels, invoked } = this.inner.legends;
    channels.add(node.name);
    invoked.add('for' in node.options.options ? 'standalone' : 'directive');
  }
  visitPlotMarkNode(node: ast.PlotMarkNode): void {
    this.inner.marks.add(node.name);
  }
  visitIncludeNode(_node: ast.IncludeNode): void {
    this.inner.selections.include = true;
  }
  visitSelectionNode(node: ast.SelectionNode): void {
    this.inner.selections.selects.add(node.select);
  }

  /**
   * TODO dangotbanned: add something for {@link ast.SpecNode.plotDefaults}.
   *
   * The values are captured by {@link ASTDescribe.visitPlotAttributeNode}, but the spec-level usage
   * is more like defining a theme than plot-level.
   */
  visitSpecNode(node: ast.SpecNode): void {
    if (node['meta']) {
      const { title, description, credit } = node.meta;
      this.inner.meta = { title, description: Boolean(description), credit: Boolean(credit) };
    }
  }
  visitBinTransformNode(node: ast.BinTransformNode): void {
    const { bin, names } = this.inner.transforms;
    if ('interval' in node.options.options) {
      const value = node.options.options.interval.toJSON();
      if (typeof value === 'string') {
        bin.add(value as any);
      }
    } else {
      bin.add('infer');
    }
    names.add('bin');
  }
  visitTransformNode(node: ast.TransformNode): void {
    const { transforms } = this.inner;
    transforms.names.add(node.name);
    const { distinct, orderby, partitionby } = node.options;
    transforms.distinct ||= Boolean(distinct);
    transforms.orderby ||= Boolean(orderby.length);
    transforms.partitionby ||= Boolean(partitionby.length);
  }
  /** Could have detail, but there's only 2 examples that use it. */
  visitWindowFrameNode(_node: ast.WindowFrameNode): void {
    this.inner.transforms.frame = true;
  }
  visitFileDataNode(node: ast.FileDataNode<FileType, any>): void {
    const { fileTypes, fileNames } = this.inner.data;
    fileTypes.add(node.format);
    fileNames.add(node.file);
  }
  visitLiteralJSONDataNode(_node: ast.LiteralJSONDataNode): void {
    this.inner.data.objects = true;
  }
  visitTableDataNode(_node: ast.TableDataNode): void {
    this.inner.data.query = true;
  }
  visitParentNode(node: ast.ParentNode): void {
    //@ts-expect-error `type` is not generic in the base class, and these cases can only be plot | hconcat | vconcat
    this.inner.parents.add(node.type);
  }
  // TODO @dangotbanned: should probably be a base class
  visitSpaceNode(node: ast.HSpaceNode | ast.VSpaceNode): void {
    const { spaces, sizeTypes } = this.inner.spaces;
    spaces.add(node.type === 'vspace' ? node.type : 'hspace');
    sizeTypes.add(typeof node.value === 'number' ? 'pixel' : 'dimension');
  }
  visitHSpaceNode(node: ast.HSpaceNode): void {
    this.visitSpaceNode(node);
  }
  visitVSpaceNode(node: ast.VSpaceNode): void {
    this.visitSpaceNode(node);
  }
}

/** https://github.com/uwdata/mosaic/compare/ts-stack-fixes...spec/ast-visitor-1 */
export function astDescribe(spec: ast.SpecNode): ReturnType<ASTDescribe['collect']> {
  return new ASTDescribe().traverse(spec).collect();
}
