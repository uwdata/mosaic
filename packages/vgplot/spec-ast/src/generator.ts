import fs from 'node:fs';
import path from 'node:path';

import * as tsg from 'ts-json-schema-generator';
import { formatSyntaxKind } from 'typescript/ast';
import type { Program } from 'typescript/sync';

import type { ChainNodeParser } from './NodeParser/index.js';
import { toJSON } from './to-json.js';

type RequireKeys = 'definitions' | '$schema';

type DefinitionX = tsg.Definition & { 'x-base-names'?: string[] };

type Schema = Required<Pick<tsg.Schema, RequireKeys>> & Omit<tsg.Schema, RequireKeys>;

function normalizeComparisonId(type: tsg.BaseType): string {
  return type.getId().replaceAll('def-', '');
}

function mapAsPrivate(toReplace: Set<string>): (current: string) => string {
  const remap = new Map(toReplace.values().map((old) => [old, `_${old}`]));
  return (current: string) => remap.get(current) ?? current;
}

export class SchemaGenerator extends tsg.SchemaGenerator {
  declare protected readonly config: tsg.Config;
  declare protected readonly nodeParser: ChainNodeParser;
  constructor(
    program: Program,
    nodeParser: ChainNodeParser,
    typeFormatter: tsg.TypeFormatter,
    config: tsg.Config,
    ownsProgram = false,
  ) {
    super(program, nodeParser, typeFormatter, config, ownsProgram);
  }

  get parser(): ChainNodeParser {
    return this.nodeParser;
  }

  public getRootNodes(fullNames: string[]): tsg.ts.Node[] {
    console.log('Inspecting roots:', fullNames);
    const roots = super.getRootNodes(fullNames);
    const render = roots
      .map((n, index) => `  ${fullNames[index]}: ts.${formatSyntaxKind(n.kind)}`)
      .join('\n');
    console.log(render);
    return roots;
  }

  protected getRootTypeDefinition(rootType: tsg.BaseType, rootNode?: tsg.ts.Node): DefinitionX {
    try {
      return this.typeFormatter.getDefinition(rootType);
    } catch (error) {
      throw tsg.UnhandledError.from(
        'Unhandled error while creating Root Type Definition.',
        rootNode,
        error,
      );
    }
  }

  /**
   * Similar to {@link tsg.SchemaGenerator.appendRootChildDefinitions}.
   *
   * But uses a single pass and a `Map` instead of an object.
   */
  private extendWithChildDefinitions(
    root: tsg.BaseType,
    definitions: Map<string, DefinitionX>,
  ): Map<string, DefinitionX> {
    const seen = new Set<string>();
    const ids = new Map<string, string>();
    const { typeFormatter: formatter } = this;
    for (const child of formatter.getChildren(root)) {
      if (!(child instanceof tsg.DefinitionType && seen.size !== seen.add(child.getId()).size)) {
        // oxlint-disable-next-line no-continue
        continue;
      }
      const name = child.getName();
      const previousId = ids.get(name);
      const childId = normalizeComparisonId(child);
      ids.set(name, childId);
      if (previousId && childId !== previousId) {
        const defB = formatter
          .getChildren(root)
          .find((c) => normalizeComparisonId(c) === previousId);
        throw new tsg.MultipleDefinitionsError(name, child, defB);
      }
      if (!definitions.has(name)) {
        definitions.set(name, formatter.getDefinition(child.getType()));
      }
    }
    return definitions;
  }

  /**
   * Traverse the types, converting them to a json schema with extensions.
   *
   * (Like upstream) we lift unique definitions are lifted from the children of `defs`. What's new
   * is that we also have definitions originating from {@link ChainNodeParser.seenBases}
   * (`x-base-names`). They are merged with some changes that are convenient to do here.
   *
   * ### Where's {@link tsg.removeUnreachable}?
   *
   * It was incompatible with `x-base-names`. Since the internals are private, it was removed.
   *
   * Prior to removal, it caught a single unreachable definition ([`ChannelDomainOptions`][1]).
   * Intersections with `ts.TypeLiteralNode` objects are not covered by the extension in
   * `IntersectionNodeParser.ts`.
   *
   * The result only adds 60 lines to the schema, but ideally we'd fix the duplication inside
   * `ChannelDomain{Sort,ValueSpec}` instead of producing unreachable definitions in the first
   * place.
   *
   * [1]: https://github.com/uwdata/mosaic/blob/c9b5fb1527330b303c6caedaaed4a519eb836256/packages/vgplot/spec/src/spec/marks/Marks.ts#L69-L118
   */
  public formatDefinitions(types: tsg.BaseType[]): Schema {
    const definitions = new Map<string, DefinitionX>();
    let privateBaseNames: Set<string>;
    try {
      for (const d of types) {
        this.extendWithChildDefinitions(d, definitions);
      }
      const { seenBases } = this.parser;
      /**
       * Definitions to rename to `_<Name>`, denoting private.
       *
       * - If they were already in the schema (e.g. `PlotAttributes` is a base of `Plot`) they need to
       *   be left as-is.
       * - Everything else is an implementation detail, so that can be baked into the definition name
       *   and handled downstream without traversing to detect these cases.
       */
      privateBaseNames = new Set(seenBases.keys()).difference(definitions);
      for (const d of seenBases.values()) {
        this.extendWithChildDefinitions(d, definitions);
      }
    } catch (error) {
      throw tsg.UnhandledError.from(
        'Unhandled error while appending Child Type Definition.',
        undefined,
        error,
      );
    }
    const replace = mapAsPrivate(privateBaseNames);
    const entries = Object.fromEntries(
      definitions.entries().map(([name, d]) => {
        if (d['x-base-names']) {
          d['x-base-names'] = d['x-base-names'].map(replace);
        }
        return [replace(name), d];
      }),
    );
    return this.finishSchema(entries);
  }

  public finishSchema(definitions: tsg.StringMap<DefinitionX>): Schema {
    const id = this.config?.schemaId ? { $id: this.config.schemaId } : {};
    console.log(`Finished schema with ${Object.keys(definitions).length} definitions`);
    return { ...id, $schema: 'http://json-schema.org/draft-07/schema#', definitions };
  }

  /** Writes the schema to the file, or to stdout. */
  public writeSchema(schema: Schema, file?: string): void {
    const schemaString = toJSON(schema, this.config);
    if (file) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, schemaString);
    } else {
      console.log(schemaString);
    }
  }
}
