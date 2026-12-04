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
    public hasParam: boolean = false,
    public hasSelection: boolean = false,
    public hasSQLExpression: boolean = false,
    public hasLegend: boolean = false,
    public hasFixed: boolean = false,
    public hasTransform: boolean = false,
    public hasWindowFrame: boolean = false,
    public hasMeta: boolean = false,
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
    } = { bin: new Set(), names: new Set(), orderby: false, partitionby: false, distinct: false },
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

  finish(): unknown {
    throw new Error('Description.finish() is not yet implemented');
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
    this.inner.hasLegend = true;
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
    const { inner } = this;
    inner.hasSelection = true;
    inner.selectionDetail.selects.add(node.select);
  }
  visitSpecNode(node: ast.SpecNode): void {
    const { inner } = this;
    inner.hasParam = Object.keys(node.params).length >= 1;
    if ('meta' in node) {
      inner.hasMeta = true;
      const { title, description, credit } = node.meta;
      inner.metaDetail = { title, description: Boolean(description), credit: Boolean(credit) };
    }
  }

  visitBinTransformNode(node: ast.BinTransformNode): void {
    this.inner.hasTransform = true;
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
    this.inner.hasTransform = true;
    const { transformDetail } = this.inner;
    transformDetail.names.add(node.name);
    const { distinct, orderby, partitionby } = node.options;
    transformDetail.distinct ||= Boolean(distinct);
    transformDetail.orderby ||= Boolean(orderby.length);
    transformDetail.partitionby ||= Boolean(partitionby.length);
  }

  /** Could have detail, but there's only 2 examples that use it. */
  visitWindowFrameNode(_node: ast.WindowFrameNode): void {
    this.inner.hasWindowFrame = true;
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

  // Probably too common to be helpful
  visitPlotNode: (node: ast.PlotNode) => void;
  visitHConcatNode: (node: ast.HConcatNode) => void;
  visitVConcatNode: (node: ast.VConcatNode) => void;
  visitPlotFromNode: (node: ast.PlotFromNode) => void;
}

export function astDescribe(spec: ast.SpecNode): ReturnType<ASTDescribe['collect']> {
  return new ASTDescribe().traverse(spec).collect();
}
