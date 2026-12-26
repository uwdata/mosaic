// oxlint-disable no-bitwise
import * as tsg from 'ts-json-schema-generator';

import { AnnotatedNodeParser } from './AnnotatedNodeParser.js';
import { InterfaceAndClassNodeParser } from './InterfaceAndClassNodeParser.js';

/**
 * The TypeScript API only hands out handles to the declarations of a symbol. This resolves them to
 * the nodes.
 */
function getDeclarations(symbol: tsg.tsApi.Symbol | undefined): tsg.ts.Declaration[] {
  if (!symbol) {
    return [];
  }

  return symbol.declarations
    .map((declaration) => declaration.resolve())
    .filter((declaration): declaration is tsg.ts.Declaration => declaration !== undefined);
}

class NamedTupleMemberNodeParser implements tsg.SubNodeParser {
  public constructor(protected childNodeParser: tsg.NodeParser) {}

  public supportsNode(node: tsg.ts.TypeNode): boolean {
    return node.kind === tsg.ts.SyntaxKind.NamedTupleMember;
  }

  public createType(
    node: tsg.ts.NamedTupleMember,
    context: tsg.Context,
    reference?: tsg.ReferenceType,
  ): tsg.BaseType {
    const baseType = this.childNodeParser.createType(node.type, context, reference);

    if (
      baseType instanceof tsg.ArrayType &&
      node.getChildAt(0).kind === tsg.ts.SyntaxKind.DotDotDotToken
    ) {
      return new tsg.RestType(baseType, node.name.text);
    }

    if (!baseType) {
      return baseType;
    }

    const annotated = new tsg.AnnotatedType(baseType, { title: node.name.text }, false);
    return node.questionToken ? new tsg.OptionalType(annotated) : annotated;
  }
}

class ImportTypeNodeParser implements tsg.SubNodeParser {
  public constructor(
    protected typeChecker: tsg.tsApi.Checker,
    protected childNodeParser: tsg.NodeParser,
  ) {}

  public supportsNode(node: tsg.ts.ImportTypeNode): boolean {
    return node.kind === tsg.ts.SyntaxKind.ImportType;
  }

  public createType(node: tsg.ts.ImportTypeNode, context: tsg.Context): tsg.BaseType {
    // Resolve the symbol from the qualifier (e.g., `MyType` in `import("./module").MyType`)
    const symbolLocation = node.qualifier ?? node;
    let typeSymbol = this.typeChecker.getSymbolAtLocation(symbolLocation);

    // Handle transitive re-exports
    if (typeSymbol && typeSymbol.flags & tsg.tsApi.SymbolFlags.Alias) {
      typeSymbol = this.typeChecker.getAliasedSymbol(typeSymbol);
    }

    return this.childNodeParser.createType(
      getDeclarations(typeSymbol)[0],
      this.createSubContext(node, context),
    );
  }

  protected createSubContext(node: tsg.ts.ImportTypeNode, parentContext: tsg.Context): tsg.Context {
    const subContext = new tsg.Context(node);
    if (node.typeArguments?.length) {
      for (const typeArg of node.typeArguments) {
        subContext.pushArgument(this.childNodeParser.createType(typeArg, parentContext));
      }
    }
    return subContext;
  }
}

interface ParserNamespace {
  withExpose(parser: tsg.SubNodeParser): tsg.ExposeNodeParser;
  withJsDoc<P extends tsg.SubNodeParser>(parser: P): P | tsg.AnnotatedNodeParser;
  withJsDocTypes<P extends tsg.TypeParser>(parser: P): P | tsg.AnnotatedTypeParser;
}

function createParserNamespace(
  program: tsg.tsApi.Program,
  checker: tsg.tsApi.Checker,
  { jsDoc, expose, markdownDescription, fullDescription, extraTags }: tsg.CompletedConfig,
): ParserNamespace {
  const namespace: ParserNamespace = {
    withExpose: (parser) => new tsg.ExposeNodeParser(checker, parser, expose, jsDoc),
    withJsDoc: (parser) => parser,
    withJsDocTypes: (parser) => parser,
  };
  if (jsDoc === 'extended' || jsDoc === 'basic') {
    const tags = new Set(extraTags);
    const annotations =
      jsDoc === 'extended'
        ? new tsg.ExtendedAnnotationsReader(checker, tags, markdownDescription, fullDescription)
        : new tsg.BasicAnnotationsReader(tags);
    namespace.withJsDoc = (parser) => new AnnotatedNodeParser(parser, annotations, program);
    namespace.withJsDocTypes = (parser) => new tsg.AnnotatedTypeParser(parser, annotations);
  }
  return namespace;
}

/**
 * Initialize a new `tsg.ChainNodeParser`.
 *
 * Vendored from [ts-json-schema-generator/factory/parser.ts][1].
 *
 * Changing how `createParser` works is much simpler than working with the nodes after parsing. The
 * `augmentor` hook doesn't provide the right tools to be able to make the tiny change I want to do,
 * so the downside is lots of duplicated code.
 *
 * ## Notes
 *
 * - Non-exported dependencies of {@link tsg.createParser} are either vendored here too, or commented
 *   out if they're not strictly needed for our use case
 *
 * [1]: https://github.com/vega/ts-json-schema-generator/blob/a5d04b109117396cdeaf0372f656de11bc1dfd49/factory/parser.ts
 */
export function createParser(
  program: tsg.tsApi.Program,
  config: tsg.CompletedConfig,
  augmentor?: tsg.ParserAugmentor,
): tsg.ChainNodeParser {
  const typeChecker = program.getProject().checker;
  const chainNodeParser = new tsg.ChainNodeParser(typeChecker, []);
  const typeParser = tsg.createTypeParser(program, config, chainNodeParser);
  const { additionalProperties } = config;
  const ns = createParserNamespace(program, typeChecker, config);

  if (augmentor) {
    augmentor(chainNodeParser);
  }

  const chainJsDoc = ns.withJsDoc(chainNodeParser);
  const typeJsDoc = ns.withJsDocTypes(typeParser);
  const typeAliasParser = ns.withExpose(
    ns.withJsDoc(new tsg.TypeAliasNodeParser(typeChecker, chainNodeParser)),
  );
  /**
   * TODO dangotbanned: Override `withPropertyNamesAnnotation`.
   *
   * The chain of `createType` -> `getBaseTypes` creates the `ObjectType` mid-call to
   * `withPropertyNamesAnnotation`.
   *
   * Doing the `getBaseTypes` -> `x-base-names` dance there will work for the entire schema, rather
   * than special cases some subsets.
   */
  const interfaceParser = ns.withExpose(
    ns.withJsDoc(
      new InterfaceAndClassNodeParser(typeChecker, chainJsDoc, additionalProperties, typeJsDoc),
    ),
  );
  const typeLiteralParser = ns.withExpose(
    ns.withJsDoc(new tsg.TypeLiteralNodeParser(typeChecker, chainJsDoc, additionalProperties)),
  );

  const enumParser = ns.withExpose(ns.withJsDoc(new tsg.EnumNodeParser(typeChecker)));

  chainNodeParser
    .addNodeParser(new tsg.HiddenNodeParser(typeChecker))
    .addNodeParser(new tsg.StringTypeNodeParser())
    .addNodeParser(new tsg.SymbolTypeNodeParser())
    .addNodeParser(new tsg.NumberTypeNodeParser())
    .addNodeParser(new tsg.BooleanTypeNodeParser())
    .addNodeParser(new tsg.AnyTypeNodeParser())
    .addNodeParser(new tsg.UnknownTypeNodeParser())
    .addNodeParser(new tsg.VoidTypeNodeParser())
    .addNodeParser(new tsg.UndefinedTypeNodeParser())
    .addNodeParser(new tsg.NeverTypeNodeParser())
    .addNodeParser(new tsg.ObjectTypeNodeParser())
    .addNodeParser(new tsg.AsExpressionNodeParser(chainNodeParser))
    //.addNodeParser(new BinaryExpressionNodeParser(chainNodeParser))
    //.addNodeParser(new SatisfiesNodeParser(chainNodeParser))
    .addNodeParser(ns.withJsDoc(new tsg.ParameterParser(chainNodeParser)))
    .addNodeParser(new tsg.StringLiteralNodeParser())
    .addNodeParser(new tsg.StringTemplateLiteralNodeParser(chainNodeParser))
    .addNodeParser(new tsg.IntrinsicNodeParser())
    .addNodeParser(new tsg.NumberLiteralNodeParser())
    .addNodeParser(new tsg.BooleanLiteralNodeParser())
    .addNodeParser(new tsg.NullLiteralNodeParser())
    .addNodeParser(
      new tsg.ObjectLiteralExpressionNodeParser(chainNodeParser, typeChecker, typeParser),
    )
    .addNodeParser(new tsg.ArrayLiteralExpressionNodeParser(chainNodeParser))

    .addNodeParser(new tsg.PrefixUnaryExpressionNodeParser(chainNodeParser))

    .addNodeParser(new tsg.LiteralNodeParser(chainNodeParser))
    .addNodeParser(new tsg.ParenthesizedNodeParser(chainNodeParser))

    //.addNodeParser(new PromiseNodeParser(typeChecker, typeParser))
    .addNodeParser(new tsg.TypeReferenceNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new ImportTypeNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.ExpressionWithTypeArgumentsNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(
      new tsg.IndexedAccessTypeNodeParser(typeChecker, ns.withJsDoc(chainNodeParser), typeParser),
    )
    //.addNodeParser(new InferTypeNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.TypeofNodeParser(typeChecker, chainNodeParser, typeParser))
    .addNodeParser(new tsg.MappedTypeNodeParser(chainNodeParser, additionalProperties))
    .addNodeParser(new tsg.ConditionalTypeNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.TypeOperatorNodeParser(chainNodeParser))

    .addNodeParser(new tsg.UnionNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.IntersectionNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.TupleNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new NamedTupleMemberNodeParser(chainNodeParser))
    .addNodeParser(new tsg.OptionalTypeNodeParser(chainNodeParser))
    .addNodeParser(new tsg.RestTypeNodeParser(chainNodeParser))
    //.addNodeParser(new IdentifierNodeParser(chainNodeParser, typeChecker))
    //.addNodeParser(new SpreadElementNodeParser(chainNodeParser))

    .addNodeParser(new tsg.CallExpressionParser(typeChecker, chainNodeParser, typeParser))
    //.addNodeParser(new NewExpressionParser(typeChecker, chainNodeParser, typeParser))
    .addNodeParser(new tsg.PropertyAccessExpressionParser(typeChecker, chainNodeParser))

    .addNodeParser(new tsg.CircularReferenceNodeParser(typeAliasParser))
    .addNodeParser(enumParser)
    .addNodeParser(new tsg.CircularReferenceNodeParser(interfaceParser))
    .addNodeParser(new tsg.CircularReferenceNodeParser(typeLiteralParser))
    .addNodeParser(new tsg.ArrayNodeParser(chainNodeParser));

  if (config.functions !== 'fail') {
    chainNodeParser
      .addNodeParser(new tsg.ConstructorNodeParser(chainNodeParser, config.functions))
      .addNodeParser(new tsg.FunctionNodeParser(chainNodeParser, config.functions));
  }

  return chainNodeParser;
}
