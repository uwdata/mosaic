/**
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

// oxlint-disable unicorn/max-nested-calls unicorn/no-nested-ternary unicorn/consistent-function-scoping no-bitwise typescript/no-non-null-assertion
import * as tsg from 'ts-json-schema-generator';

function castArray<T>(input: undefined | T | T[]): undefined | T[] {
  if (input === undefined) {
    return undefined;
  }

  return Array.isArray(input) ? input : [input];
}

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
    const typeSymbol = this.typeChecker.getSymbolAtLocation(symbolLocation)!;

    // Handle transitive re-exports
    if (typeSymbol.flags & tsg.tsApi.SymbolFlags.Alias) {
      const aliasedSymbol = this.typeChecker.getAliasedSymbol(typeSymbol);
      return this.childNodeParser.createType(
        getDeclarations(aliasedSymbol)[0],
        this.createSubContext(node, context),
      );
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

export function createParser(
  program: tsg.tsApi.Program,
  config: tsg.CompletedConfig,
  augmentor?: tsg.ParserAugmentor,
): tsg.NodeParser {
  const typeChecker = program.getProject().checker;
  const chainNodeParser = new tsg.ChainNodeParser(typeChecker, []);
  const typeParser = tsg.createTypeParser(program, config, chainNodeParser);
  const extraTags = new Set(config.extraTags);
  const annotationsReader =
    config.jsDoc === 'extended'
      ? new tsg.ExtendedAnnotationsReader(
          typeChecker,
          extraTags,
          config.markdownDescription,
          config.fullDescription,
        )
      : config.jsDoc === 'basic'
        ? new tsg.BasicAnnotationsReader(extraTags)
        : undefined;

  function withExpose(nodeParser: tsg.SubNodeParser): tsg.SubNodeParser {
    return new tsg.ExposeNodeParser(typeChecker, nodeParser, config.expose, config.jsDoc);
  }
  function withTopRef(_nodeParser: tsg.NodeParser): tsg.NodeParser {
    const typeArr = castArray(config.type);
    // If we have multiple types, don't set a top-level $ref.
    const topRefFullName = typeArr && typeArr.length === 1 ? typeArr[0] : undefined;
    return new tsg.TopRefNodeParser(chainNodeParser, topRefFullName, config.topRef);
  }
  function withJsDoc(nodeParser: tsg.SubNodeParser): tsg.SubNodeParser {
    return annotationsReader
      ? new tsg.AnnotatedNodeParser(nodeParser, annotationsReader, program)
      : nodeParser;
  }
  function withJsDocTypes(parser: tsg.TypeParser): tsg.TypeParser {
    return annotationsReader ? new tsg.AnnotatedTypeParser(parser, annotationsReader) : parser;
  }
  function withCircular(nodeParser: tsg.SubNodeParser): tsg.SubNodeParser {
    return new tsg.CircularReferenceNodeParser(nodeParser);
  }

  if (augmentor) {
    augmentor(chainNodeParser);
  }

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
    .addNodeParser(withJsDoc(new tsg.ParameterParser(chainNodeParser)))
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
      new tsg.IndexedAccessTypeNodeParser(typeChecker, withJsDoc(chainNodeParser), typeParser),
    )
    //.addNodeParser(new InferTypeNodeParser(typeChecker, chainNodeParser))
    .addNodeParser(new tsg.TypeofNodeParser(typeChecker, chainNodeParser, typeParser))
    .addNodeParser(new tsg.MappedTypeNodeParser(chainNodeParser, config.additionalProperties))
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

    .addNodeParser(
      withCircular(
        withExpose(withJsDoc(new tsg.TypeAliasNodeParser(typeChecker, chainNodeParser))),
      ),
    )
    .addNodeParser(withExpose(withJsDoc(new tsg.EnumNodeParser(typeChecker))))
    .addNodeParser(
      withCircular(
        withExpose(
          withJsDoc(
            /**
             * TODO dangotbanned: Override
             * {@link tsg.InterfaceAndClassNodeParser.withPropertyNamesAnnotation}.
             *
             * The chain of `createType` -> `getBaseTypes` creates the `ObjectType` mid-call to
             * `withPropertyNamesAnnotation`.
             *
             * Doing the `getBaseTypes` -> `x-base-names` dance there will work for the entire
             * schema, rather than special cases some subsets.
             */
            new tsg.InterfaceAndClassNodeParser(
              typeChecker,
              withJsDoc(chainNodeParser),
              config.additionalProperties,
              withJsDocTypes(typeParser),
            ),
          ),
        ),
      ),
    )
    .addNodeParser(
      withCircular(
        withExpose(
          withJsDoc(
            new tsg.TypeLiteralNodeParser(
              typeChecker,
              withJsDoc(chainNodeParser),
              config.additionalProperties,
            ),
          ),
        ),
      ),
    )

    .addNodeParser(new tsg.ArrayNodeParser(chainNodeParser));

  if (config.functions !== 'fail') {
    chainNodeParser
      .addNodeParser(new tsg.ConstructorNodeParser(chainNodeParser, config.functions))
      .addNodeParser(new tsg.FunctionNodeParser(chainNodeParser, config.functions));
  }

  return withTopRef(chainNodeParser);
}
