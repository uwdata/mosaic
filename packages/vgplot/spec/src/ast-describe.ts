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

class Description {
  constructor(
    readonly marks = new Set<ast.PlotMarkNode['name']>(),
    readonly inputs = new Set<ast.InputNode['name']>(),
    readonly interactors = new Set<ast.PlotInteractorNode['name']>(),
    readonly plotAttributes = new Set<PlotAttributeName>(),
    readonly parents = new Set<'plot' | 'hconcat' | 'vconcat' | string>(),
    public hasSQLExpression: boolean = false,
    public hasFixed: boolean = false,
    readonly paramDetail: { array: boolean; date: boolean; column: boolean; value: boolean } = {
      array: false,
      date: false,
      column: false,
      value: false,
    },
    readonly selectionDetail: { include: boolean; selects: Set<ast.SelectionNode['select']> } = {
      include: false,
      selects: new Set(),
    },
    readonly legendDetail: { for: boolean; channels: Set<Legend['legend']> } = {
      for: false,
      channels: new Set(),
    },
    readonly transformDetail: {
      bin: Set<BinInterval | 'infer'>;
      names: Set<TransformName>;
      orderby: boolean;
      partitionby: boolean;
      distinct: boolean;
      frame: boolean;
    } = {
      bin: new Set(),
      names: new Set(),
      orderby: false,
      partitionby: false,
      distinct: false,
      frame: false,
    },
    readonly spacesDetail: {
      spaces: Set<'hspace' | 'vspace'>;
      sizeTypes: Set<'pixel' | 'dimension'>;
    } = { spaces: new Set(), sizeTypes: new Set() },
    public metaDetail: { title: string | undefined; description: boolean; credit: boolean } = {
      title: undefined,
      description: false,
      credit: false,
    },
    readonly dataDetail: {
      fileTypes: Set<FileType>;
      fileNames: Set<string>;
      query: boolean;
      objects: boolean;
    } = { fileTypes: new Set(), fileNames: new Set(), query: false, objects: false },
  ) {}

  get hasParam(): boolean {
    const { array, date, column, value } = this.paramDetail;
    return array || date || column || value;
  }
  get hasSelection(): boolean {
    return Boolean(this.selectionDetail.selects.size);
  }
  get hasTransform(): boolean {
    return Boolean(this.transformDetail.names.size);
  }
  get hasLegend(): boolean {
    return Boolean(this.legendDetail.channels.size);
  }
  get hasMeta(): boolean {
    const { title, description, credit } = this.metaDetail;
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
      paramDetail,
      selectionDetail,
      hasSQLExpression,
      transformDetail,
      dataDetail,
      inputs,
      marks,
      interactors,
      plotAttributes,
      parents,
      legendDetail,
      hasFixed,
      metaDetail,
      spacesDetail,
    } = this;
    return {
      core: { paramDetail, selectionDetail },
      sql: { hasSQLExpression, transformDetail, dataDetail },
      inputs: { inputs },
      vgplot: { parents, plotAttributes, hasFixed, marks, interactors, legendDetail, spacesDetail },
      spec: { metaDetail },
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
    this.inner.paramDetail.column = true;
  }
  visitExpressionNode(_node: ast.ExpressionNode): void {
    this.inner.hasSQLExpression = true;
  }
  visitInputNode(node: ast.InputNode): void {
    this.inner.inputs.add(node.name);
  }
  visitParamArrayNode(_node: ast.ParamArrayNode): void {
    this.inner.paramDetail.array = true;
  }
  visitParamDateNode(_node: ast.ParamDateNode): void {
    this.inner.paramDetail.date = true;
  }
  visitParamValueNode(_node: ast.ParamValueNode): void {
    this.inner.paramDetail.value = true;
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
    const { legendDetail } = this.inner;
    legendDetail.channels.add(node.name);
    if ('for' in node.options.options) {
      legendDetail.for = true;
    }
  }
  visitPlotMarkNode(node: ast.PlotMarkNode): void {
    this.inner.marks.add(node.name);
  }
  visitIncludeNode(_node: ast.IncludeNode): void {
    this.inner.selectionDetail.include = true;
  }
  visitSelectionNode(node: ast.SelectionNode): void {
    this.inner.selectionDetail.selects.add(node.select);
  }
  visitSpecNode(node: ast.SpecNode): void {
    if ('meta' in node) {
      const { title, description, credit } = node.meta;
      this.inner.metaDetail = { title, description: Boolean(description), credit: Boolean(credit) };
    }
  }
  visitBinTransformNode(node: ast.BinTransformNode): void {
    const { transformDetail } = this.inner;
    if ('interval' in node.options.options) {
      const value = node.options.options.interval.toJSON();
      if (typeof value === 'string') {
        transformDetail.bin.add(value as any);
      }
    } else {
      transformDetail.bin.add('infer');
    }
    transformDetail.names.add('bin');
  }
  visitTransformNode(node: ast.TransformNode): void {
    const { transformDetail } = this.inner;
    transformDetail.names.add(node.name);
    const { distinct, orderby, partitionby } = node.options;
    transformDetail.distinct ||= Boolean(distinct);
    transformDetail.orderby ||= Boolean(orderby.length);
    transformDetail.partitionby ||= Boolean(partitionby.length);
  }
  /** Could have detail, but there's only 2 examples that use it. */
  visitWindowFrameNode(_node: ast.WindowFrameNode): void {
    this.inner.transformDetail.frame = true;
  }
  visitFileDataNode(node: ast.FileDataNode<FileType, any>): void {
    const { dataDetail } = this.inner;
    dataDetail.fileTypes.add(node.format);
    dataDetail.fileNames.add(node.file);
  }
  visitLiteralJSONDataNode(_node: ast.LiteralJSONDataNode): void {
    this.inner.dataDetail.objects = true;
  }
  visitTableDataNode(_node: ast.TableDataNode): void {
    this.inner.dataDetail.query = true;
  }
  visitParentNode(node: ast.ParentNode): void {
    this.inner.parents.add(node.type);
  }
  // TODO @dangotbanned: should probably be a base class
  visitSpaceNode(node: ast.HSpaceNode | ast.VSpaceNode): void {
    const { spacesDetail } = this.inner;
    spacesDetail.spaces.add(node.type === 'vspace' ? node.type : 'hspace');
    spacesDetail.sizeTypes.add(typeof node.value === 'number' ? 'pixel' : 'dimension');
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
