import type * as tsg from 'ts-json-schema-generator';
import { AnnotatedType, ArrayType, OptionalType, RestType } from 'ts-json-schema-generator';
import { SyntaxKind } from 'typescript/ast';

/**
 * Vendored unchanged from [NamedTupleMemberNodeParser.ts][1].
 *
 * The original is not re-exported to `index.ts`, but is used in [`createParser`][2].
 *
 * [1]: https://github.com/vega/ts-json-schema-generator/blob/a5d04b109117396cdeaf0372f656de11bc1dfd49/src/NodeParser/NamedTupleMemberNodeParser.ts#L1-L32
 *
 * [2]: https://github.com/vega/ts-json-schema-generator/blob/a5d04b109117396cdeaf0372f656de11bc1dfd49/factory/parser.ts#L34
 */
export class NamedTupleMemberNodeParser implements tsg.SubNodeParser {
  public constructor(protected childNodeParser: tsg.NodeParser) {}

  public supportsNode(node: tsg.ts.TypeNode): boolean {
    return node.kind === SyntaxKind.NamedTupleMember;
  }

  public createType(
    node: tsg.ts.NamedTupleMember,
    context: tsg.Context,
    reference?: tsg.ReferenceType,
  ): tsg.BaseType {
    const baseType = this.childNodeParser.createType(node.type, context, reference);

    if (baseType instanceof ArrayType && node.getChildAt(0).kind === SyntaxKind.DotDotDotToken) {
      return new RestType(baseType, node.name.text);
    }

    if (!baseType) {
      return baseType;
    }

    const annotated = new AnnotatedType(baseType, { title: node.name.text }, false);
    return node.questionToken ? new OptionalType(annotated) : annotated;
  }
}
