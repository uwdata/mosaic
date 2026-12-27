import type * as tsg from 'ts-json-schema-generator';
import {
  AnnotatedType,
  DefinitionType,
  ObjectType,
  ChainNodeParser as BaseParser,
} from 'ts-json-schema-generator';

export class ChainNodeParser extends BaseParser {
  /** Stores every base definition for use after we've finished parsing everything. */
  readonly seenBases = new Map<string, tsg.DefinitionType>();
  constructor(typeChecker: tsg.tsApi.Checker, nodeParsers: tsg.SubNodeParser[] = []) {
    super(typeChecker, nodeParsers);
  }

  rewriteBaseTypes(type: tsg.ObjectType): tsg.AnnotatedType | tsg.ObjectType {
    const bases = type.getBaseTypes();
    if (bases.length) {
      const names: string[] = [];
      for (const base of bases) {
        // HACK @dangotbanned: Prevents a generic base from being re-exposed
        // Currently only hit by things like `interface Meta extends Record<string, any>`
        if (!(base instanceof DefinitionType)) {
          return type;
        }
        const name = base.getName();
        names.push(name);
        if (!this.seenBases.has(name)) {
          this.seenBases.set(name, base);
        }
      }
      const withoutBases = new ObjectType(
        type.getId(),
        [],
        type.getProperties(),
        type.getAdditionalProperties(),
        type.getNonPrimitive(),
        type.hasNumericIndex(),
      );
      return new AnnotatedType(withoutBases, { 'x-base-names': names }, false);
    }
    return type;
  }
}
