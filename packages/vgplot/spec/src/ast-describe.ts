/**
 * Summarize the features used within a top-level AST spec node.
 *
 * Intended as a metadata collection tool that produces tags we can attach to examples.
 */

import type * as ast from './ast/index.js';
import type { PlotAttributeName } from './config/plots.js';
import type { TransformName } from './config/transforms.js';
import type { BinInterval } from './index.js';
import type { Legend } from './spec/PlotLegend.js';
import { ASTVisitor } from './visit/visitor.js';

class ASTDescribe extends ASTVisitor {
  marks: Set<ast.PlotMarkNode['name']>;
  inputs: Set<ast.InputNode['name']>;
  interactors: Set<ast.PlotInteractorNode['name']>;
  plotAttributes: Set<PlotAttributeName>;
  hasParam: boolean;
  hasSelection: boolean;
  hasSQLExpression: boolean;
  hasLegend: boolean;
  hasFixed: boolean;
  hasTransform: boolean;
  hasWindowFrame: boolean;
  paramDetail: { array: boolean; date: boolean; column: boolean; value: boolean };
  selectionDetail: { include: boolean; selects: Set<ast.SelectionNode['select']> };
  legendDetail: { for: boolean; channels: Set<Legend['legend']> };
  transformDetail: {
    bin: Set<BinInterval | 'infer'>;
    names: Set<TransformName>;
    orderby: boolean;
    partitionby: boolean;
    distinct: boolean;
  };

  constructor() {
    super();
    this.marks = new Set();
    this.inputs = new Set();
    this.interactors = new Set();
    this.plotAttributes = new Set();
    this.hasParam = false;
    this.hasSelection = false;
    this.hasSQLExpression = false;
    this.hasLegend = false;
    this.hasFixed = false;
    this.hasTransform = false;
    this.hasWindowFrame = false;
    this.paramDetail = { array: false, date: false, column: false, value: false };
    this.selectionDetail = { include: false, selects: new Set() };
    this.legendDetail = { for: false, channels: new Set() };
    this.transformDetail = {
      bin: new Set(),
      names: new Set(),
      orderby: false,
      partitionby: false,
      distinct: false,
    };
  }
  visitColumnParamRefNode(_node: ast.ColumnParamRefNode): void {
    this.paramDetail.column = true;
  }
  visitExpressionNode(_node: ast.ExpressionNode): void {
    this.hasSQLExpression = true;
  }
  visitInputNode(node: ast.InputNode): void {
    this.inputs.add(node.name);
  }
  visitParamArrayNode(_node: ast.ParamArrayNode): void {
    this.paramDetail.array = true;
  }
  visitParamDateNode(_node: ast.ParamDateNode): void {
    this.paramDetail.date = true;
  }
  visitParamValueNode(_node: ast.ParamValueNode): void {
    this.paramDetail.value = true;
  }
  visitPlotAttributeNode(node: ast.PlotAttributeNode): void {
    this.plotAttributes.add(node.name);
  }
  visitPlotFixedNode(_node: ast.PlotFixedNode): void {
    this.hasFixed = true;
  }
  visitPlotInteractorNode(node: ast.PlotInteractorNode): void {
    this.interactors.add(node.name);
  }
  visitPlotLegendNode(node: ast.PlotLegendNode): void {
    this.hasLegend = true;
    this.legendDetail.channels.add(node.name);
    if ('for' in node.options.options) {
      this.legendDetail.for = true;
    }
  }
  visitPlotMarkNode(node: ast.PlotMarkNode): void {
    this.marks.add(node.name);
  }
  visitIncludeNode(_node: ast.IncludeNode): void {
    this.selectionDetail.include = true;
  }
  visitSelectionNode(node: ast.SelectionNode): void {
    this.hasSelection = true;
    this.selectionDetail.selects.add(node.select);
  }
  visitSpecNode(node: ast.SpecNode): void {
    this.hasParam = Object.keys(node.params).length >= 1;
  }

  visitBinTransformNode(node: ast.BinTransformNode): void {
    this.hasTransform = true;
    const { transformDetail } = this;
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
    this.hasTransform = true;
    const { transformDetail } = this;
    transformDetail.names.add(node.name);
    const { distinct, orderby, partitionby } = node.options;
    transformDetail.distinct ||= Boolean(distinct);
    transformDetail.orderby ||= Boolean(orderby.length);
    transformDetail.partitionby ||= Boolean(partitionby.length);
  }

  /** Could have detail, but there's only 2 examples that use it. */
  visitWindowFrameNode(_node: ast.WindowFrameNode): void {
    this.hasWindowFrame = true;
  }

  // TODO
  visitCSVDataNode: (node: ast.CSVDataNode) => void;
  visitJSONDataNode: (node: ast.JSONDataNode) => void;
  visitLiteralJSONDataNode: (node: ast.LiteralJSONDataNode) => void;
  visitParquetDataNode: (node: ast.ParquetDataNode) => void;
  visitSpatialDataNode: (node: ast.SpatialDataNode) => void;
  visitTableDataNode: (node: ast.TableDataNode) => void;

  // Probably too common to be helpful
  visitPlotNode: (node: ast.PlotNode) => void;
  visitHConcatNode: (node: ast.HConcatNode) => void;
  visitVConcatNode: (node: ast.VConcatNode) => void;
  visitPlotFromNode: (node: ast.PlotFromNode) => void;
}

export function astDescribe(spec: ast.SpecNode): unknown {
  const visitor = new ASTDescribe();
  visitor.traverse(spec);

  throw new Error('TODO @dangotbanned: think about how to present what we collect');
}
