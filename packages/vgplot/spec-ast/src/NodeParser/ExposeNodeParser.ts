import type * as tsg from 'ts-json-schema-generator';
import { DefinitionType, ExposeNodeParser as BaseParser } from 'ts-json-schema-generator';
import { SyntaxKind } from 'typescript/ast';

const MAYBE_GENERIC = new Set<tsg.ts.SyntaxKind>([
  SyntaxKind.InterfaceDeclaration,
  SyntaxKind.TypeAliasDeclaration,
]);

type SupportsTypeParameters = tsg.ts.InterfaceDeclaration | tsg.ts.TypeAliasDeclaration;

export function hasTypeParameters(node: tsg.ts.Node): boolean {
  return (
    MAYBE_GENERIC.has(node.kind) &&
    Boolean((node as SupportsTypeParameters)?.typeParameters?.length)
  );
}

/**
 * Overrides `expose: 'all'` to exclude generic definitions.
 *
 * In practice, it means that we avoid definitions like `Record<string,any>`,
 * `Unary<TransformField>`.
 */
export class ExposeNodeParser extends BaseParser {
  createType(node: tsg.ts.Node, context: tsg.Context, reference?: tsg.ReferenceType): tsg.BaseType {
    const baseType = this.subNodeParser.createType(node, context, reference);
    return node.kind === SyntaxKind.TypeLiteral || hasTypeParameters(node)
      ? baseType
      : new DefinitionType(this.getDefinitionName(node, context), baseType);
  }
}
