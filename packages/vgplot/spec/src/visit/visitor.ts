import type {
  BinTransformNode,
  ColumnParamRefNode,
  CSVDataNode,
  DataNode,
  ExpressionNode,
  FileDataNode,
  HConcatNode,
  HSpaceNode,
  IncludeNode,
  InputNode,
  JSONDataNode,
  LiteralJSONDataNode,
  LiteralNode,
  OptionsNode,
  ParamNode,
  ParamRefNode,
  ParquetDataNode,
  PlotAttributeNode,
  PlotFixedNode,
  PlotFromNode,
  PlotInteractorNode,
  PlotLegendNode,
  PlotMarkNode,
  PlotNode,
  QueryDataNode,
  SelectionNode,
  SpatialDataNode,
  SpecNode,
  TableDataNode,
  TransformNode,
  VConcatNode,
  VSpaceNode,
  WindowFrameNode,
} from '../ast/index.js';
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

  abstract visitBinTransformNode(node: BinTransformNode): R;
  abstract visitColumnParamRefNode(node: ColumnParamRefNode): R;
  abstract visitCSVDataNode(node: CSVDataNode): R;
  abstract visitDataNode(node: DataNode): R;
  abstract visitExpressionNode(node: ExpressionNode): R;
  abstract visitFileDataNode(node: FileDataNode<any, any>): R;
  abstract visitHConcatNode(node: HConcatNode): R;
  abstract visitHSpaceNode(node: HSpaceNode): R;
  abstract visitIncludeNode(node: IncludeNode): R;
  abstract visitInputNode(node: InputNode): R;
  abstract visitJSONDataNode(node: JSONDataNode): R;
  abstract visitLiteralJSONDataNode(node: LiteralJSONDataNode): R;
  abstract visitLiteralNode(node: LiteralNode<any>): R;
  abstract visitOptionsNode(node: OptionsNode): R;
  abstract visitParamNode(node: ParamNode): R;
  abstract visitParamRefNode(node: ParamRefNode): R;
  abstract visitParquetDataNode(node: ParquetDataNode): R;
  abstract visitPlotAttributeNode(node: PlotAttributeNode): R;
  abstract visitPlotFixedNode(node: PlotFixedNode): R;
  abstract visitPlotFromNode(node: PlotFromNode): R;
  abstract visitPlotInteractorNode(node: PlotInteractorNode): R;
  abstract visitPlotLegendNode(node: PlotLegendNode): R;
  abstract visitPlotMarkNode(node: PlotMarkNode): R;
  abstract visitPlotNode(node: PlotNode): R;
  abstract visitQueryDataNode(node: QueryDataNode<any>): R;
  abstract visitSelectionNode(node: SelectionNode): R;
  abstract visitSpatialDataNode(node: SpatialDataNode): R;
  abstract visitSpecNode(node: SpecNode): R;
  abstract visitTableDataNode(node: TableDataNode): R;
  abstract visitTransformNode(node: TransformNode): R;
  abstract visitVConcatNode(node: VConcatNode): R;
  abstract visitVSpaceNode(node: VSpaceNode): R;
  abstract visitWindowFrameNode(node: WindowFrameNode): R;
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
  visitSpecNode(node: SpecNode): void {
    const { root, data, params, plotDefaults } = node;
    this.visit(root);
    this.recordOfNodes(data);
    this.recordOfNodes(params);
    this.iterableOfNodes(plotDefaults);
  }
}
