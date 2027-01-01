import fs from 'node:fs';
import path from 'node:path';

import * as tsg from 'ts-json-schema-generator';
import { formatSyntaxKind } from 'typescript/ast';
import type { Program } from 'typescript/sync';

import type { ChainNodeParser } from './NodeParser/index.js';
import { toJSON } from './to-json.js';

type RequireKeys = 'definitions' | '$schema';

type Schema = Required<Pick<tsg.Schema, RequireKeys>> & Omit<tsg.Schema, RequireKeys>;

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

  protected getRootTypeDefinition(rootType: tsg.BaseType, rootNode?: tsg.ts.Node): tsg.Definition {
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

  protected appendRootChildDefinitions(
    rootType: tsg.BaseType,
    childDefinitions: tsg.StringMap<tsg.Definition>,
  ): void {
    const seen = new Set<string>();

    const children = this.typeFormatter
      .getChildren(rootType)
      .filter((child): child is tsg.DefinitionType => child instanceof tsg.DefinitionType)
      .filter((child) => {
        if (!seen.has(child.getId())) {
          seen.add(child.getId());
          return true;
        }
        return false;
      });

    const ids = new Map<string, string>();
    for (const child of children) {
      const name = child.getName();
      const previousId = ids.get(name);
      // Strip def- prefixes from IDs. DefinitionType.getId() returns "def-{innerType.getId()}"
      // and for generic types, nested DefinitionTypes also add def- prefixes. Stripping all
      // of them normalizes the comparison for types that may be wrapped differently.
      const childId = child.getId().replaceAll('def-', '');

      if (previousId && childId !== previousId) {
        throw new tsg.MultipleDefinitionsError(
          name,
          child,
          children.find((c) => c.getId().replaceAll('def-', '') === previousId),
        );
      }
      ids.set(name, childId);
    }

    // oxlint-disable-next-line unicorn/no-array-reduce
    children.reduce((definitions, child) => {
      const name = child.getName();
      if (!(name in definitions)) {
        definitions[name] = this.typeFormatter.getDefinition(child.getType());
      }
      return definitions;
    }, childDefinitions);
  }

  public formatDefinitions(
    defs: tsg.BaseType[],
    { removeUnreachable = true }: { removeUnreachable?: boolean } = {},
  ): Schema {
    const rootTypeDefinitions = defs.map((d) => this.getRootTypeDefinition(d));
    const definitions: tsg.StringMap<tsg.Definition> = {};
    for (const d of defs) {
      try {
        this.appendRootChildDefinitions(d, definitions);
      } catch (error) {
        throw tsg.UnhandledError.from(
          'Unhandled error while appending Child Type Definition.',
          undefined,
          error,
        );
      }
    }
    if (removeUnreachable) {
      /**
       * TODO @dangotbanned: Get this down to having zero diffs when disabled and then remove.
       *
       * [`ChannelDomainOptions`][1] is unreachable, but it is used as an intersection with
       * `ts.TypeLiteralNode` objects. Making [`ChannelDomainOptions`][1] reachable will reduce some
       * duplication.
       *
       * [1]: https://github.com/uwdata/mosaic/blob/c9b5fb1527330b303c6caedaaed4a519eb836256/packages/vgplot/spec/src/spec/marks/Marks.ts#L69-L118
       */
      // oxlint-disable-next-line unicorn/no-array-reduce
      const reachableDefinitions = rootTypeDefinitions.reduce<tsg.StringMap<tsg.Definition>>(
        (acc, def) => Object.assign(acc, tsg.removeUnreachable(def, definitions)),
        {},
      );
      return this.finishSchema(reachableDefinitions);
    }
    return this.finishSchema(definitions);
  }

  public finishSchema(definitions: tsg.StringMap<tsg.Definition>): Schema {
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
