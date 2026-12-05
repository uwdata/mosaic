/**
 * Summarize the features used within a top-level AST spec node.
 *
 * Intended as a metadata collection tool that produces tags we can attach to examples.
 */

import type { FileType } from './ast/DataNode.js';
import type * as ast from './ast/index.js';
import type { PlotAttributeName } from './config/plots.js';
import type { TransformName } from './config/transforms.js';
import type { BinInterval } from './index.js';
import type { Legend } from './spec/PlotLegend.js';
import { ASTVisitor } from './visit/visitor.js';

type Mark = ast.PlotMarkNode['name'];
type Input = ast.InputNode['name'];
type Interactor = ast.PlotInteractorNode['name'];
type Param = 'array' | 'column' | 'date' | 'value';
type Select = ast.SelectionNode['select'];

interface Selections {
  include: boolean;
  selects: Set<Select>;
}
interface Legends {
  invoked: Set<'directive' | 'standalone'>;
  channels: Set<Legend['legend']>;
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
  spaces: Set<'hspace' | 'vspace'>;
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
    readonly parents = new Set<'plot' | 'hconcat' | 'vconcat' | string>(),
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

  get hasParam(): boolean {
    return Boolean(this.params.size);
  }
  get hasSelection(): boolean {
    return Boolean(this.selections.selects.size);
  }
  get hasTransform(): boolean {
    return Boolean(this.transforms.names.size);
  }
  get hasLegend(): boolean {
    return Boolean(this.legends.channels.size);
  }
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

  /** TODO dangotbanned: replace using `byPackage` here when there's a tabular representation. */
  finish(): ReturnType<Description['byPackage']> {
    return this.byPackage();
  }
}

class ASTDescribe extends ASTVisitor {
  private inner: Description;

  constructor() {
    super();
    this.inner = new Description();
  }

  collect(): ReturnType<Description['finish']> {
    return this.inner.finish();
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
  visitSpecNode(node: ast.SpecNode): void {
    if ('meta' in node) {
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
