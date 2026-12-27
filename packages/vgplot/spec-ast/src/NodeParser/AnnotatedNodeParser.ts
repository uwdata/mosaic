// oxlint-disable max-statements
import { AnnotatedType, AnnotatedNodeParser as BaseParser } from 'ts-json-schema-generator';
import * as tsg from 'ts-json-schema-generator';

function isTypeAliasDeclaration(node: tsg.ts.Node): node is tsg.ts.TypeAliasDeclaration {
  return node.kind === tsg.ts.SyntaxKind.TypeAliasDeclaration;
}

export class AnnotatedNodeParser extends BaseParser {
  /**
   * Vendored from upstream w/ changes.
   *
   * - `nullable` is always false
   * - Non-JSDoc annotations are merged when the result would otherwise be
   *   `AnnotatedType<AnnotatedType>`
   */
  public createType(
    node: tsg.ts.Node,
    context: tsg.Context,
    reference?: tsg.ReferenceType,
  ): tsg.BaseType {
    const annotatedNode = this.getAnnotatedNode(node);
    let annotations = this.annotationsReader.getAnnotations(annotatedNode);
    const nullable = false;

    // Short-circuit parsing the underlying type if an explicit ref annotation was passed.
    if (annotations && '$ref' in annotations) {
      return new AnnotatedType(new tsg.AnyType(), annotations, nullable);
    }

    let baseType = this.childNodeParser.createType(node, context, reference);

    // Don't return annotations for lib types such as Exclude.
    // Sourceless nodes may not have a fileName, just ignore them.
    if (this.isDefaultLibraryFile(node)) {
      // Special case for Exclude<T, U>: use the annotation of T.
      if (isTypeAliasDeclaration(node) && node.name.text === 'Exclude') {
        let t = context.getArgument('T');

        // Handle optional properties.
        if (t instanceof tsg.UnionType) {
          t = tsg.removeUndefined(t).newType;
        }

        if (t instanceof tsg.DefinitionType) {
          t = t.getType();
        }

        if (t instanceof AnnotatedType) {
          annotations = t.getAnnotations();
        } else {
          return baseType;
        }
      }
    }

    // Avoid doubly nested annotations when they are a result of extension fields
    if (baseType instanceof AnnotatedType) {
      const baseAnnotations = baseType.getAnnotations();
      for (const key of Object.keys(baseAnnotations)
        .values()
        .filter((k) => k !== 'description')) {
        const value = baseAnnotations[key];
        if (!annotations) {
          annotations = { [key]: value };
        } else {
          annotations[key] = value;
        }
      }
      baseType = baseType.getType();
    }
    return !annotations ? baseType : new AnnotatedType(baseType, annotations, nullable);
  }
}
