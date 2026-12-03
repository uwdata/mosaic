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

/** A function defined over the result of a constructor. */
type TypeDispatch<C extends Constructor, R> = (inst: Constructed<C>) => R;

type ChildBound = ASTAny | readonly ASTAny[];
type ChildBoundNested = ChildBound | Record<string, ChildBound>;

type KeyOfAssignableValues<T, U> = { [P in keyof T]: T[P] extends U ? P : never }[keyof T];

type GetChildKeys<AST extends ASTAny> = KeyOfAssignableValues<AST, ChildBoundNested>;

export type GetChildFields<AST extends ASTAny> = Pick<
  AST,
  KeyOfAssignableValues<AST, ChildBoundNested>
>;

type Keys<AST extends ASTAny> = readonly GetChildKeys<AST>[];

/** Inference helper for `Map` entries. */
export function typeDispatch<C extends Constructor, R>(
  ctor: C,
  fn: TypeDispatch<C, R>,
): [C, TypeDispatch<C, R>] {
  return [ctor, fn] as const;
}

/**
 * Like {@link typeDispatch} but `keys` is inferring the names of relevant fields.
 *
 * Unlike using regular strings, this at least would catch typos.
 *
 * Downsides include:
 *
 * - Not exhaustive, so a new field isn't flagged as missing
 * - `Record` picks up `any`s
 */
export function astKeys<C extends Constructor>(
  ctor: C,
  keys: Keys<Constructed<C>> = [],
): [C, Keys<Constructed<C>>] {
  return [ctor, keys];
}

type Children = ASTAny | Iterable<ASTAny> | Record<string, ASTAny>;

type GetChildren<C extends Constructor> = TypeDispatch<C, readonly Children[]>;

const noChildren = (inst: ASTAny) => [];
const onlyChildren = <T extends ASTAny & { readonly children: ASTAny[] }>(inst: T) => [
  inst.children,
];
const onlyOptionsNode = <T extends ASTAny & { readonly options: ast.OptionsNode }>(inst: T) => [
  inst.options,
];

/**
 * Maps ASTNode types to the instance properties that require traversal.
 *
 * ## Notes
 *
 * This shape is temporary, just trying to get everything defined together
 *
 * ### Alternatives
 *
 * The most obvious one gives up on typing:
 *
 * ```ts
 * type ASTNodeName = string;
 * type FieldName = string;
 *
 * // Both sides of this are unhelpful
 * type StringsAllTheWayDown = Map<ASTNodeName, FieldName[]>;
 * ```
 *
 * {@link astKeys} is an improvement on that.
 *
 * Could also define as a `static` on `ASTNode`, which keeps things local- but can't be generic.
 */
export const CHILDREN = new Map<Constructor<ASTAny>, GetChildren<any>>([
  typeDispatch(ast.ASTNode, noChildren),
  typeDispatch(ast.BinTransformNode, (inst) => [inst.arg, inst.options]),
  typeDispatch(ast.ColumnParamRefNode, (inst) => [inst.param]),
  typeDispatch(ast.CSVDataNode, onlyOptionsNode),
  typeDispatch(ast.ExpressionNode, (inst) => [inst.params]),
  typeDispatch(ast.FileDataNode, onlyOptionsNode),
  typeDispatch(ast.HConcatNode, onlyChildren),
  typeDispatch(ast.HSpaceNode, noChildren),
  typeDispatch(ast.InputNode, onlyOptionsNode),
  typeDispatch(ast.JSONDataNode, onlyOptionsNode),
  typeDispatch(ast.LiteralNode, noChildren),
  typeDispatch(ast.LiteralJSONDataNode, onlyOptionsNode),
  typeDispatch(ast.OptionsNode, (inst) => [inst.options]),
  typeDispatch(ast.ParamArrayNode, (inst) => [inst.value]),
  typeDispatch(ast.ParamDateNode, noChildren),
  typeDispatch(ast.ParamNode, noChildren),
  typeDispatch(ast.ParamRefNode, noChildren),
  typeDispatch(ast.ParamValueNode, (inst) => [inst.value]),
  typeDispatch(ast.ParquetDataNode, onlyOptionsNode),
  typeDispatch(ast.PlotAttributeNode, (inst) => [inst.value]),
  typeDispatch(ast.PlotFixedNode, noChildren),
  typeDispatch(ast.PlotFromNode, (inst) => [inst.table, inst.options]),
  typeDispatch(ast.PlotInteractorNode, onlyOptionsNode),
  typeDispatch(ast.PlotLegendNode, onlyOptionsNode),
  typeDispatch(ast.PlotMarkNode, (inst) => [inst.data, inst.options]),
  typeDispatch(ast.PlotNode, (inst) => [inst.children, inst.attributes]),
  typeDispatch(ast.SpatialDataNode, onlyOptionsNode),
  typeDispatch(ast.SpecNode, (inst) => [inst.root, inst.data, inst.params, inst.plotDefaults]),
  typeDispatch(ast.TableDataNode, onlyOptionsNode),
  typeDispatch(ast.TransformNode, (inst) => [
    inst.args,
    /* This one is kinda awkward, but it's an issue everywhere else too */
    inst.options.orderby,
    inst.options.partitionby,
    inst.options.frame,
  ]),
  typeDispatch(ast.VConcatNode, onlyChildren),
  typeDispatch(ast.VSpaceNode, noChildren),
  typeDispatch(ast.WindowFrameNode, noChildren),
]);

export const CHILDREN_KEYS = new Map<Constructor<ASTAny>, Keys<any>>([
  astKeys(ast.ASTNode),
  astKeys(ast.BinTransformNode, ['arg', 'options']),
  astKeys(ast.ColumnParamRefNode, ['param']),
  astKeys(ast.CSVDataNode, ['options']),
  astKeys(ast.ExpressionNode, ['params']),
  astKeys(ast.FileDataNode<any, any>, ['options']),
  astKeys(ast.HConcatNode, ['children']),
  astKeys(ast.HSpaceNode),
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
  astKeys(ast.ParquetDataNode, ['options']),
  astKeys(ast.PlotAttributeNode<any>, ['value']),
  astKeys(ast.PlotFixedNode),
  astKeys(ast.PlotFromNode, ['table', 'options']),
  astKeys(ast.PlotInteractorNode, ['options']),
  astKeys(ast.PlotLegendNode, ['options']),
  astKeys(ast.PlotMarkNode, ['data', 'options']),
  astKeys(ast.PlotNode, ['children', 'attributes']),
  astKeys(ast.SpatialDataNode, ['options']),
  astKeys(ast.SpecNode, ['root', 'data', 'params', 'plotDefaults']),
  astKeys(ast.TableDataNode, ['options']),
  //@ts-expect-error `TransformOptions` mixes in non-ast types https://github.com/dangotbanned/mosaic/blob/ebfc1b1e4821e453b036aeb04a22edec4f7cdf3e/packages/vgplot/spec/src/ast/TransformNode.ts#L46-L47
  astKeys(ast.TransformNode, ['args', 'options']),
  astKeys(ast.VConcatNode, ['children']),
  astKeys(ast.VSpaceNode),
  astKeys(ast.WindowFrameNode),
]);

function getAstKeys<AST extends ASTAny>(node: AST): Keys<AST> {
  const match = CHILDREN_KEYS.get(node.constructor as Constructor<AST>) as Keys<AST>;
  if (!match) {
    throw new Error(`No implementation defined for '${node.constructor.name}'`);
  }
  return match;
}

const isArray = Array.isArray as (arg: any) => arg is readonly ASTAny[];

/** Iterate over the direct children of `node`. */
export function* iterChildren<AST extends ASTAny>(node: AST): Generator<ASTAny> {
  const keys = getAstKeys(node);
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
