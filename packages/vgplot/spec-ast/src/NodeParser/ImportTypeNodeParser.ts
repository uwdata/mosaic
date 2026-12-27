import type * as tsg from 'ts-json-schema-generator';
import { Context } from 'ts-json-schema-generator';
import { SyntaxKind } from 'typescript/ast';
import { SymbolFlags } from 'typescript/sync';

function getDeclarations(symbol: tsg.tsApi.Symbol | undefined): tsg.ts.Declaration[] {
  if (!symbol) {
    return [];
  }
  return symbol.declarations
    .map((declaration) => declaration.resolve())
    .filter((declaration): declaration is tsg.ts.Declaration => declaration !== undefined);
}

export class ImportTypeNodeParser implements tsg.SubNodeParser {
  public constructor(
    protected typeChecker: tsg.tsApi.Checker,
    protected childNodeParser: tsg.NodeParser,
  ) {}

  public supportsNode(node: tsg.ts.ImportTypeNode): boolean {
    return node.kind === SyntaxKind.ImportType;
  }

  public createType(node: tsg.ts.ImportTypeNode, context: tsg.Context): tsg.BaseType {
    // Resolve the symbol from the qualifier (e.g., `MyType` in `import("./module").MyType`)
    const symbolLocation = node.qualifier ?? node;
    let typeSymbol = this.typeChecker.getSymbolAtLocation(symbolLocation);

    // Handle transitive re-exports
    // oxlint-disable-next-line no-bitwise
    if (typeSymbol && typeSymbol.flags & SymbolFlags.Alias) {
      typeSymbol = this.typeChecker.getAliasedSymbol(typeSymbol);
    }

    return this.childNodeParser.createType(
      getDeclarations(typeSymbol)[0],
      this.createSubContext(node, context),
    );
  }

  protected createSubContext(node: tsg.ts.ImportTypeNode, parentContext: tsg.Context): tsg.Context {
    const subContext = new Context(node);
    if (node.typeArguments?.length) {
      for (const typeArg of node.typeArguments) {
        subContext.pushArgument(this.childNodeParser.createType(typeArg, parentContext));
      }
    }
    return subContext;
  }
}
