import * as tsg from 'ts-json-schema-generator';

export type HasType = tsg.DefinitionType | tsg.AliasType | tsg.AnnotatedType | tsg.OptionalType;
export type HasTypes = tsg.UnionType | tsg.IntersectionType | tsg.TupleType | tsg.EnumType;

export type NestedType = HasType | HasTypes | tsg.ObjectType | tsg.ArrayType;

export type NonNestedType =
  | tsg.AnyType
  | tsg.NeverType
  | tsg.LiteralType
  | tsg.UndefinedType
  | tsg.UnknownType
  | tsg.PrimitiveType;

/**
 * Exaustiveness-checking version of {@link tsg.BaseType}.
 *
 * Excludes non-exported, function-related, and so-far-unseen types:
 *
 * - InferType
 * - FunctionType
 * - ReferenceType (cycles)
 * - RestType
 * - VoidType
 *
 * Also no subclasses of {@link NonNestedType}s, as they are traversed the same as their parent.
 */
export type GenType = NestedType | NonNestedType;

/** Yield the children of `type`, if it has any. */
export function* iterChildren(type: GenType | tsg.BaseType): Generator<tsg.BaseType> {
  if ('getType' in type) {
    if (!(type instanceof tsg.ReferenceType)) {
      yield type.getType();
    }
  } else if ('getTypes' in type) {
    yield* type.getTypes();
  } else if (type instanceof tsg.ObjectType) {
    yield* type.getBaseTypes();
    yield* type.getProperties().map((op) => op.getType());
    const additional = type.getAdditionalProperties();
    if (additional && typeof additional !== 'boolean') {
      yield additional;
    }
  } else if (type instanceof tsg.ArrayType) {
    yield type.getItem();
  } else {
    return;
  }
}

/** Recursively yield all descendant nodes, including `type` itself. */
export function* iterDescendants(type: GenType | tsg.BaseType): Generator<tsg.BaseType> {
  yield type;
  yield* iterChildren(type).flatMap((child) => iterDescendants(child));
}
