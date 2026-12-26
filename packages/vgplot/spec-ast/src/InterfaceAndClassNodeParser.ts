import { InterfaceAndClassNodeParser as BaseParser } from 'ts-json-schema-generator';
import type * as tsg from 'ts-json-schema-generator';

export class InterfaceAndClassNodeParser extends BaseParser {
  withPropertyNamesAnnotation(
    node: tsg.ts.InterfaceDeclaration | tsg.ts.ClassDeclaration,
    context: tsg.Context,
    objectType: tsg.ObjectType,
  ): tsg.BaseType {
    const type = super.withPropertyNamesAnnotation(node, context, objectType);
    return type;
  }
}
