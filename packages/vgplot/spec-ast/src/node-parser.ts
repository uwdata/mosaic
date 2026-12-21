/** Extensions to {@link tsg.NodeParser}. */

import * as tsg from 'ts-json-schema-generator';

import { assertType, ensureDefined } from './narrow.js';

/**
 * A different take on how to handle utility types.
 *
 * ## Problems
 *
 * {@link tsg.MappedTypeNodeParser.createType} is where `Omit` ends up doing the properties
 * expansion.
 *
 * This is particularly bad for a `Mark`, because most cases omit 1-3 properties ofrom a total of
 * 40-50, and end up with an anonymous 40+ property base. That base is wrapped multiple layers deep
 * in definition/alias/annotated because `Omit` is composed of `Pick` and `Exclude`, which produces
 * a Mapped Type over a conditional type.
 *
 * IIRC, we have 60-70 marks so there's huge amount of duplication in schema that traces back here.
 *
 * ## Constraints
 *
 * Once these types have been expanded into `ObjectType`, it is too late to fix things - so
 * prevention is the goal instead of repair/augmenting. This kind of type is simply too complex to
 * wrangle:
 *
 * ```ts
 * // AreaXOptions extends Omit<AreaOptions, 'y1' | 'y2'>
 * DefinitionType({
 *   name: 'Omit<AreaOptions,("y1"|"y2")>',
 *   type: AliasType({
 *     id: 'alias-139...<...marks_Area.ts-115-1602...,("y1"|"y2")>',
 *     type: DefinitionType({
 *       name: 'Pick<AreaOptions,Exclude<("x1"|"x2"|...|"tension"),("y1"|"y2")>>',
 *       type: AliasType({
 *         id: 'indexed-type-139...<...marks_Area.ts-115-1602...,def-alias-139...<("x1"|"x2"|...|"tension"),("y1"|"y2")>>',
 *         type: ObjectType('<49 properties>'),
 *       }),
 *     }),
 *   }),
 * });
 * ```
 *
 * `MappedTypeNodeParser` has the context of `id: 'indexed-type-139...`, meaning that whatever
 * changes we make to `createType` will still need to be unnested at some point later
 * ({@link tsg.derefType})
 *
 * We'll need to store the utility types in a way that preserves the semantics of what they're
 * doing, but doesn't actually create each new `ObjectType`. Resolving the keys for a `Omit` expands
 * an `Exclude` - which may be unavoidable here.
 */
class LazyMappedTypeNodeParser extends tsg.MappedTypeNodeParser {
  constructor(childNodeParser: tsg.NodeParser, additionalProperties: boolean = false) {
    super(childNodeParser, additionalProperties);
  }

  createType(node: tsg.ts.MappedTypeNode, context: tsg.Context): tsg.BaseType {
    const constraintType = this.childNodeParser.createType(
      ensureDefined(node.typeParameter.constraint),
      context,
    );
    const keyListType = tsg.derefType(constraintType);
    const id = `indexed-type-${tsg.getKey(node, context)}`;

    if (keyListType instanceof tsg.UnionType) {
      // Key type resolves to a set of known properties
      return new tsg.ObjectType(
        id,
        [],
        this.getProperties(node, keyListType, context),
        this.getAdditionalProperties(node, keyListType, context),
      );
    }

    if (keyListType instanceof tsg.LiteralType) {
      // Key type resolves to single known property
      return new tsg.ObjectType(
        id,
        [],
        this.getProperties(node, new tsg.UnionType([keyListType]), context),
        this.additionalProperties,
      );
    }
    const type = super.createType(node, context);
    return type;
  }
}

/** Hook for {@link tsg.createParser}'s `augmentor` parameter. */
export function overrideNodeParser(parser: tsg.MutableParser): void {
  assertType(parser, tsg.ChainNodeParser);
  parser.addNodeParser(new LazyMappedTypeNodeParser(parser));
}
