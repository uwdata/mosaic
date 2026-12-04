import type * as ast from '../ast/index.js';
import type { ASTAny } from './types.js';

const STOP = new Set(['ASTNode', 'Object']);

const getProto = Object.getPrototypeOf;

type ASTExports = typeof ast;
export type KnownASTNodeName = keyof ASTExports;
export type KnownASTNode = ASTExports[KnownASTNodeName];
export type VisitName<N extends string = string> = `visit${N}`;
type ConcreteASTNodeName = Exclude<
  KnownASTNodeName,
  'ASTNode' | 'QueryDataNode' | 'DataNode' | 'FileDataNode' | 'ParamNode'
>;

type GenerateVisitMethods<NodeNames extends KnownASTNodeName, R> = {
  [N in NodeNames as VisitName<N>]: (node: InstanceType<ASTExports[N]>) => R;
};
export type VisitMethods<R> = GenerateVisitMethods<KnownASTNodeName, R>;

export type VisitMethodsPartial<R> = Partial<GenerateVisitMethods<ConcreteASTNodeName, R>> & {
  visitASTNode(node: ASTAny): R;
};

/** Only helpful on hover of `implements VisitMethodsPartial` to see what the options are. */
export abstract class Require1Test<R> implements VisitMethodsPartial<R> {
  abstract visitASTNode(node: ASTAny): R;
}

/**
 * These methods were generated with the 'Implement interface `VisitMethods<R>`' quick fix.
 *
 * Using `implements` and exposing `GenerateVisitMethods` seems like the best way to support
 * prototype-chain-fallback.
 */
export abstract class RequireAllTest<R> implements VisitMethods<R> {
  abstract visitASTNode: (node: ASTAny) => R;
  abstract visitColumnParamRefNode: (node: ast.ColumnParamRefNode) => R;
  abstract visitCSVDataNode: (node: ast.CSVDataNode) => R;
  abstract visitDataNode: (node: ast.DataNode) => R;
  abstract visitFileDataNode: (node: ast.FileDataNode<any, any>) => R;
  abstract visitJSONDataNode: (node: ast.JSONDataNode) => R;
  abstract visitLiteralJSONDataNode: (node: ast.LiteralJSONDataNode) => R;
  abstract visitParquetDataNode: (node: ast.ParquetDataNode) => R;
  abstract visitQueryDataNode: (node: ast.QueryDataNode<any>) => R;
  abstract visitSpatialDataNode: (node: ast.SpatialDataNode) => R;
  abstract visitTableDataNode: (node: ast.TableDataNode) => R;
  abstract visitExpressionNode: (node: ast.ExpressionNode) => R;
  abstract visitHConcatNode: (node: ast.HConcatNode) => R;
  abstract visitHSpaceNode: (node: ast.HSpaceNode) => R;
  abstract visitInputNode: (node: ast.InputNode) => R;
  abstract visitLiteralNode: (node: ast.LiteralNode<any>) => R;
  abstract visitOptionsNode: (node: ast.OptionsNode) => R;
  abstract visitParamNode: (node: ast.ParamNode) => R;
  abstract visitParamArrayNode: (node: ast.ParamArrayNode) => R;
  abstract visitParamDateNode: (node: ast.ParamDateNode) => R;
  abstract visitParamValueNode: (node: ast.ParamValueNode) => R;
  abstract visitParamRefNode: (node: ast.ParamRefNode) => R;
  abstract visitPlotAttributeNode: (node: ast.PlotAttributeNode) => R;
  abstract visitPlotFixedNode: (node: ast.PlotFixedNode) => R;
  abstract visitPlotFromNode: (node: ast.PlotFromNode) => R;
  abstract visitPlotInteractorNode: (node: ast.PlotInteractorNode) => R;
  abstract visitPlotLegendNode: (node: ast.PlotLegendNode) => R;
  abstract visitPlotMarkNode: (node: ast.PlotMarkNode) => R;
  abstract visitPlotNode: (node: ast.PlotNode) => R;
  abstract visitIncludeNode: (node: ast.IncludeNode) => R;
  abstract visitSelectionNode: (node: ast.SelectionNode) => R;
  abstract visitSpecNode: (node: ast.SpecNode) => R;
  abstract visitBinTransformNode: (node: ast.BinTransformNode) => R;
  abstract visitTransformNode: (node: ast.TransformNode) => R;
  abstract visitVConcatNode: (node: ast.VConcatNode) => R;
  abstract visitVSpaceNode: (node: ast.VSpaceNode) => R;
  abstract visitWindowFrameNode: (node: ast.WindowFrameNode) => R;
}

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
  protected abstract visitASTNode(node: ASTAny): R;
}

// oxlint-disable-next-line capitalized-comments
export abstract class ASTVisitor extends ASTTraverser<void> /*implements VisitMethods<void>*/ {
  protected visitASTNode(_node: ASTAny): void {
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
