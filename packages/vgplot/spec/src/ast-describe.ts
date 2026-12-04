/**
 * Summarize the features used within a top-level AST spec node.
 *
 * Intended as a metadata collection tool that produces tags we can attach to examples.
 */

import type * as ast from './ast/index.js';
import type { PlotAttributeName } from './config/plots.js';
import type { Legend } from './spec/PlotLegend.js';
import { ASTVisitor } from './visit/visitor.js';

class ASTDescribe extends ASTVisitor {
  marks: Set<ast.PlotMarkNode['name']>;
  inputs: Set<ast.InputNode['name']>;
  interactors: Set<ast.PlotInteractorNode['name']>;
  plotAttributes: Set<PlotAttributeName>;
  hasParams: boolean;
  hasSelection: boolean;
  hasSQLExpression: boolean;
  hasLegend: boolean;
  paramsDetail: { array: boolean; date: boolean; column: boolean; value: boolean };
  selectionDetail: { include: boolean; selects: Set<ast.SelectionNode['select']> };
  legendDetail: { for: boolean; channels: Set<Legend['legend']> };
  fixed: boolean;
  constructor() {
    super();
    this.marks = new Set();
    this.inputs = new Set();
    this.interactors = new Set();
    this.plotAttributes = new Set();
    this.hasParams = false;
    this.hasSelection = false;
    this.hasSQLExpression = false;
    this.hasLegend = false;
    this.paramsDetail = { array: false, date: false, column: false, value: false };
    this.selectionDetail = { include: false, selects: new Set() };
    this.legendDetail = { for: false, channels: new Set() };
    this.fixed = false;
  }
  visitColumnParamRefNode(_node: ast.ColumnParamRefNode): void {
    this.paramsDetail.column = true;
  }
  visitExpressionNode(_node: ast.ExpressionNode): void {
    this.hasSQLExpression = true;
  }
  visitInputNode(node: ast.InputNode): void {
    this.inputs.add(node.name);
  }
  visitParamArrayNode(_node: ast.ParamArrayNode): void {
    this.paramsDetail.array = true;
  }
  visitParamDateNode(_node: ast.ParamDateNode): void {
    this.paramsDetail.date = true;
  }
  visitParamValueNode(_node: ast.ParamValueNode): void {
    this.paramsDetail.value = true;
  }
  visitPlotAttributeNode(node: ast.PlotAttributeNode): void {
    this.plotAttributes.add(node.name);
  }
  visitPlotFixedNode(_node: ast.PlotFixedNode): void {
    this.fixed = true;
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
    this.hasParams = Object.keys(node.params).length >= 1;
  }

  // TODO
  visitBinTransformNode: (node: ast.BinTransformNode) => void;
  visitTransformNode: (node: ast.TransformNode) => void;
  visitWindowFrameNode: (node: ast.WindowFrameNode) => void;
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
