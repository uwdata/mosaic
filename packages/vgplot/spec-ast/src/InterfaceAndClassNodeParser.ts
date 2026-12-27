import { InterfaceAndClassNodeParser as BaseParser, ObjectType } from 'ts-json-schema-generator';
import type * as tsg from 'ts-json-schema-generator';

export class InterfaceAndClassNodeParser extends BaseParser {
  constructor(
    typeChecker: tsg.tsApi.Checker,
    childNodeParser: tsg.NodeParser,
    additionalProperties: boolean,
    typeParser: tsg.TypeParser,
    readonly rewriteBaseTypes: (type: tsg.ObjectType) => tsg.AnnotatedType | tsg.ObjectType,
    private readonly program: tsg.tsApi.Program,
  ) {
    super(typeChecker, childNodeParser, additionalProperties, typeParser);
  }
  withPropertyNamesAnnotation(
    node: tsg.ts.InterfaceDeclaration | tsg.ts.ClassDeclaration,
    context: tsg.Context,
    objectType: tsg.ObjectType,
  ): tsg.BaseType {
    const type = super.withPropertyNamesAnnotation(node, context, objectType);
    if (type instanceof ObjectType) {
      // Avoid rewriting nodes originating from files we don't own
      const sourceFile = node.getSourceFile();
      if (sourceFile.isDeclarationFile && this.program.isSourceFileDefaultLibrary(sourceFile)) {
        return type;
      }
      return this.rewriteBaseTypes(type);
    }
    return type;
  }
}
