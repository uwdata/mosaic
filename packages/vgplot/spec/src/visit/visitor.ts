import type * as ast from '../ast/index.js';
import { iterDescendants } from './traversal.js';
import type { ASTAny } from './types.js';

const STOP = new Set(['ASTNode', 'Object', undefined]);
const VISIT = 'visit';
const VISIT_DEFAULT = 'visitASTNode';

/**
 * Use to climb up the prototype chain.
 *
 * The first call should pass `instance.constructor`, with all subsequent calls just passing the
 * result back in for the next one.
 */
const getParentClass = Object.getPrototypeOf as (
  constructor: object['constructor'],
) => object['constructor'];

type ASTExports = typeof ast;
export type KnownASTNodeName = keyof ASTExports;
export type KnownASTNode = ASTExports[KnownASTNodeName];
export type VisitName<N extends string = string> = `visit${N}`;
export type ConcreteASTNodeName = Exclude<
  KnownASTNodeName,
  'ASTNode' | 'QueryDataNode' | 'DataNode' | 'FileDataNode' | 'ParamNode' | 'ParentNode'
>;

export type GenerateVisitMethods<NodeNames extends KnownASTNodeName, R> = {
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
  abstract visitParentNode: (node: ast.ParentNode) => R;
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

/** Generic spec AST utility. */
abstract class ASTDispatch<R> {
  [method: VisitName]: (node: ASTAny) => R;
  private readonly resolvedCache: Map<string, VisitName>;
  constructor() {
    this.resolvedCache = new Map<string, VisitName>();
  }

  protected getVisitMethodName(node: ASTAny): VisitName | VisitName<'ASTNode'> {
    const { resolvedCache } = this;
    const { name: classNameOriginal } = node.constructor;
    let methodName: VisitName | undefined = resolvedCache.get(classNameOriginal);
    if (methodName) {
      return methodName;
    }
    let { constructor } = node;
    let className = classNameOriginal;
    while (!STOP.has(className)) {
      if ((methodName = `${VISIT}${className}`) in this) {
        resolvedCache.set(classNameOriginal, methodName);
        return methodName;
      }
      constructor = getParentClass(constructor);
      className = constructor?.name;
    }
    methodName = VISIT_DEFAULT;
    resolvedCache.set(classNameOriginal, methodName);
    return methodName;
  }

  public visit(node: ASTAny): R {
    return this[this.getVisitMethodName(node)](node);
  }

  /** The default behavior to use when a narrower `visit*` method is not defined for `node`. */
  protected abstract visitASTNode(node: ASTAny): R;
}

/** Base class for AST operators that only observe the contents of an AST. */
export class ASTVisitor extends ASTDispatch<void> {
  visitASTNode(_node: ASTAny): void {
    return;
  }

  public traverse(root: ASTAny): this {
    for (const node of iterDescendants(root)) {
      this.visit(node);
    }
    return this;
  }
}
