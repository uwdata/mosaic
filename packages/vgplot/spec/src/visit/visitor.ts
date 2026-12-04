import type * as ast from '../ast/index.js';
import type { ASTAny } from './types.js';

const STOP = new Set(['ASTNode', 'Object']);

const getProto = Object.getPrototypeOf;

export type VisitName<S extends string = string> = `visit${S}`;

/**
 * Generic spec AST utility.
 *
 * ## Notes
 *
 * - Original idea was to have two direct implementations, which share the astract methods and
 *   single-dispatch logic
 *
 *   - `ASTVisitor` (`ASTTraverser<void>`)
 *   - `ASTTransformer` (`ASTTraverser<ASTAny>`)
 * - But this will be a huge copy/paste without defining iteration per-node **first** (preferably
 *   somewhere else)
 */
abstract class ASTTraverser<R> {
  [method: VisitName]: (node: ASTAny) => R;
  private readonly resolvedCache: Map<string, VisitName>;
  constructor() {
    this.resolvedCache = new Map<string, VisitName>();
  }

  protected getVisitName(node: ASTAny): VisitName | VisitName<'ASTNode'> {
    let ctor = node.constructor;
    const classNameOriginal = ctor.name;
    let methodName: VisitName | undefined = this.resolvedCache.get(classNameOriginal);
    if (methodName) {
      return methodName;
    }
    let className = classNameOriginal;
    while (className && !STOP.has(className)) {
      methodName = `visit${className}`;
      if (methodName in this) {
        this.resolvedCache.set(classNameOriginal, methodName);
        return methodName;
      }
      ctor = getProto(ctor).constructor;
      className = ctor?.name;
    }
    return 'visitASTNode';
  }
  public visit(node: ASTAny): R {
    const methodName = this.getVisitName(node);
    return this[methodName](node);
  }
  /**
   * TODO @dangotbanned: maybe remove the rest afterwards, since the not implemented autofix would
   * block prototype chain lookup.
   *
   * The index signature is already enforcing the typing and preventing incorrect visit methods
   */
  abstract visitASTNode(node: ASTAny): R;

  abstract visitBinTransformNode(node: ast.BinTransformNode): R;
  abstract visitColumnParamRefNode(node: ast.ColumnParamRefNode): R;
  abstract visitCSVDataNode(node: ast.CSVDataNode): R;
  abstract visitDataNode(node: ast.DataNode): R;
  abstract visitExpressionNode(node: ast.ExpressionNode): R;
  abstract visitFileDataNode(node: ast.FileDataNode<any, any>): R;
  abstract visitHConcatNode(node: ast.HConcatNode): R;
  abstract visitHSpaceNode(node: ast.HSpaceNode): R;
  abstract visitIncludeNode(node: ast.IncludeNode): R;
  abstract visitInputNode(node: ast.InputNode): R;
  abstract visitJSONDataNode(node: ast.JSONDataNode): R;
  abstract visitLiteralJSONDataNode(node: ast.LiteralJSONDataNode): R;
  abstract visitLiteralNode(node: ast.LiteralNode<any>): R;
  abstract visitOptionsNode(node: ast.OptionsNode): R;
  abstract visitParamNode(node: ast.ParamNode): R;
  abstract visitParamRefNode(node: ast.ParamRefNode): R;
  abstract visitParquetDataNode(node: ast.ParquetDataNode): R;
  abstract visitPlotAttributeNode(node: ast.PlotAttributeNode): R;
  abstract visitPlotFixedNode(node: ast.PlotFixedNode): R;
  abstract visitPlotFromNode(node: ast.PlotFromNode): R;
  abstract visitPlotInteractorNode(node: ast.PlotInteractorNode): R;
  abstract visitPlotLegendNode(node: ast.PlotLegendNode): R;
  abstract visitPlotMarkNode(node: ast.PlotMarkNode): R;
  abstract visitPlotNode(node: ast.PlotNode): R;
  abstract visitQueryDataNode(node: ast.QueryDataNode<any>): R;
  abstract visitSelectionNode(node: ast.SelectionNode): R;
  abstract visitSpatialDataNode(node: ast.SpatialDataNode): R;
  abstract visitSpecNode(node: ast.SpecNode): R;
  abstract visitTableDataNode(node: ast.TableDataNode): R;
  abstract visitTransformNode(node: ast.TransformNode): R;
  abstract visitVConcatNode(node: ast.VConcatNode): R;
  abstract visitVSpaceNode(node: ast.VSpaceNode): R;
  abstract visitWindowFrameNode(node: ast.WindowFrameNode): R;
}

export abstract class ASTVisitor extends ASTTraverser<void> {
  visitASTNode(_node: ASTAny): void {
    return;
  }
  protected recordOfNodes(record: Record<string, ASTAny>): void {
    // oxlint-disable-next-line guard-for-in
    for (const name in record) {
      this.visit(record[name]);
    }
  }
  protected iterableOfNodes(iterable: Iterable<ASTAny>): void {
    for (const node of iterable) {
      this.visit(node);
    }
  }
  visitSpecNode(node: ast.SpecNode): void {
    const { root, data, params, plotDefaults } = node;
    this.visit(root);
    this.recordOfNodes(data);
    this.recordOfNodes(params);
    this.iterableOfNodes(plotDefaults);
  }
}
