// oxlint-disable guard-for-in
import * as ast from '../ast/index.js';
import { ASTNode } from '../ast/index.js';
import type { ASTAny } from './types.js';

/** The runtime type of `this.constructor` or static type of `typeof this`. */
type Constructor<R = any> = abstract new (...args: any) => R;

/**
 * The return type of a constructor.
 *
 * This is almost the same as {@link InstanceType}, mainly rewritten to highlight the use of `infer`.
 */
type Constructed<C extends Constructor> = C extends abstract new (...args: any) => infer R
  ? R
  : never;

type ChildBound = ASTAny | readonly ASTAny[];
type ChildBoundNested = ChildBound | Record<string, ChildBound>;
type KeyOfAssignableValues<T, U> = { [P in keyof T]: T[P] extends U ? P : never }[keyof T];
type GetChildKeys<AST extends ASTAny> = KeyOfAssignableValues<AST, ChildBoundNested>;

type InferKeys<AST extends ASTAny> = readonly GetChildKeys<AST>[];

/**
 * Inference helper for `Map` entries.
 *
 * `keys` is inferring the names of relevant fields.
 *
 * Unlike using regular strings, this at least would catch typos.
 *
 * Downsides include:
 *
 * - Not exhaustive, so a new field isn't flagged as missing
 * - `Record` picks up `any`(s)
 * - If the bound is `ASTNode<any, any>`
 *
 *   - The base case is a unit tuple, which isn't inferred via `[]` (that becomes `undefined[]`)
 *   - A generic function reusing that bound needs to cast everywhere to reintroduce `ChildBoundNested`,
 *     which is fragile
 */
function astKeys<C extends Constructor>(
  ctor: C,
  keys: InferKeys<Constructed<C>> = [],
): [C, InferKeys<Constructed<C>>] {
  return [ctor, keys];
}

/**
 * Maps ASTNode types to the property names that require traversal.
 *
 * ## Notes
 *
 * This shape is temporary, just trying to get everything defined together
 *
 * ### Alternatives
 *
 * 1. Define as a `static string[]` on `ASTNode`
 *
 *    - Keeps knowledge local to each node
 *    - Trivially extensible
 *    - `static` isn't compatible with generics
 * 2. Define each as lambda that accesses the fields
 *
 *    - Similar constraints on the typing can be used
 *    - The call either always needs to be evaluated or use a sentinel
 *    - Would only provide the values and not the names
 */
const CHILDREN_KEYS = new Map<Constructor<ASTAny>, InferKeys<any>>([
  astKeys(ast.ASTNode),
  astKeys(ast.BinTransformNode, ['arg', 'options']),
  astKeys(ast.ColumnParamRefNode, ['param']),
  astKeys(ast.CSVDataNode, ['options']),
  astKeys(ast.DataNode),
  astKeys(ast.ExpressionNode, ['params']),
  astKeys(ast.FileDataNode<any, any>, ['options']),
  astKeys(ast.HConcatNode, ['children']),
  astKeys(ast.HSpaceNode),
  astKeys(ast.IncludeNode, ['refs']),
  astKeys(ast.InputNode, ['options']),
  astKeys(ast.JSONDataNode, ['options']),
  astKeys(ast.LiteralNode),
  astKeys(ast.LiteralJSONDataNode, ['options']),
  astKeys(ast.OptionsNode, ['options']),
  astKeys(ast.ParamArrayNode<any>, ['value']),
  astKeys(ast.ParamDateNode),
  astKeys(ast.ParamNode),
  astKeys(ast.ParamRefNode),
  astKeys(ast.ParamValueNode<any>, ['value']),
  astKeys(ast.ParentNode<any, any>, ['children']),
  astKeys(ast.ParquetDataNode, ['options']),
  astKeys(ast.PlotAttributeNode<any>, ['value']),
  astKeys(ast.PlotFixedNode),
  astKeys(ast.PlotFromNode, ['table', 'options']),
  astKeys(ast.PlotInteractorNode, ['options']),
  astKeys(ast.PlotLegendNode, ['options']),
  astKeys(ast.PlotMarkNode, ['data', 'options']),
  astKeys(ast.PlotNode, ['children', 'attributes']),
  astKeys(ast.QueryDataNode),
  astKeys(ast.SelectionNode, ['options']),
  astKeys(ast.SpatialDataNode, ['options']),
  astKeys(ast.SpecNode, ['root', 'data', 'params', 'plotDefaults']),
  astKeys(ast.TableDataNode, ['options']),
  //@ts-expect-error `TransformOptions` mixes in non-ast types https://github.com/dangotbanned/mosaic/blob/ebfc1b1e4821e453b036aeb04a22edec4f7cdf3e/packages/vgplot/spec/src/ast/TransformNode.ts#L46-L47
  astKeys(ast.TransformNode, ['args', 'options']),
  astKeys(ast.VConcatNode, ['children']),
  astKeys(ast.VSpaceNode),
  astKeys(ast.WindowFrameNode),
]);

export function getAstKeys<AST extends ASTAny>(constructor: Constructor<AST>): InferKeys<AST> {
  const keys = CHILDREN_KEYS.get(constructor) as InferKeys<AST>;
  if (!keys) {
    throw new Error(`Missing iteration definition for 'ASTNode' subclass '${constructor.name}'`);
  }
  return keys;
}

const isArray = Array.isArray as (arg: any) => arg is readonly ASTAny[];

/** Iterate over the direct children of `node`. */
export function* iterChildren<AST extends ASTAny>(node: AST): Generator<ASTAny> {
  const keys = getAstKeys(node.constructor as Constructor<AST>);
  for (const name of keys) {
    const field = node[name] as AST[GetChildKeys<AST>] & ChildBoundNested;
    if (field instanceof ASTNode) {
      yield field;
    } else if (isArray(field)) {
      if (field.length) {
        yield* field.values();
      }
    } else if (typeof field === 'object') {
      for (const key in field) {
        const inner = field[key];
        if (inner instanceof ASTNode) {
          yield inner;
        } else if (isArray(inner) && inner.length && inner[0] instanceof ASTNode) {
          yield* inner.values();
        }
      }
    }
  }
}

/** Recursively yield all descendant nodes, including `node` itself. */
export function* iterDescendants<AST extends ASTAny>(node: AST): Generator<ASTAny> {
  yield node;
  for (const child of iterChildren(node)) {
    yield* iterDescendants(child);
  }
}
