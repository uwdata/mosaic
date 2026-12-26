import {
  AnnotatedType,
  InterfaceAndClassNodeParser as BaseParser,
  ObjectType,
} from 'ts-json-schema-generator';
import type * as tsg from 'ts-json-schema-generator';

export class InterfaceAndClassNodeParser extends BaseParser {
  withPropertyNamesAnnotation(
    node: tsg.ts.InterfaceDeclaration | tsg.ts.ClassDeclaration,
    context: tsg.Context,
    objectType: tsg.ObjectType,
  ): tsg.BaseType {
    const type = super.withPropertyNamesAnnotation(node, context, objectType);
    if (type instanceof ObjectType) {
      const bases = type.getBaseTypes();
      if (bases.length) {
        /** TODO @dangotbanned: follow these and remove the actual base types */
        const annotations = { 'x-base-names': bases.map((t) => t.getName()) };
        return new AnnotatedType(objectType, annotations, false);
      }
    }
    return type;
  }
}
