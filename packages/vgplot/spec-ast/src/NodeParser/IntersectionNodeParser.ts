import { IntersectionNodeParser as BaseParser } from 'ts-json-schema-generator';
import type * as tsg from 'ts-json-schema-generator';

/** TODO dangotbanned: Move the `Density{X,Y}` rewrite here. */
export class IntersectionNodeParser extends BaseParser {
  createType(node: tsg.ts.IntersectionTypeNode, context: tsg.Context): tsg.BaseType {
    const result = super.createType(node, context);
    return result;
  }
}
