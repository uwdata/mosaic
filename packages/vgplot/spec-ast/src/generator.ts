import fs from 'node:fs';
import path from 'node:path';

import * as tsg from 'ts-json-schema-generator';
import { formatSyntaxKind } from 'typescript/ast';
import type { Program } from 'typescript/sync';

import type { ChainNodeParser } from './NodeParser/index.js';
import { toJSON } from './to-json.js';

type RequireKeys = 'definitions' | '$schema';

type Schema = Required<Pick<tsg.Schema, RequireKeys>> & Omit<tsg.Schema, RequireKeys>;

function normalizeComparisonId(type: tsg.BaseType): string {
  return type.getId().replaceAll('def-', '');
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

  /**
   * Similar to {@link tsg.SchemaGenerator.appendRootChildDefinitions}.
   *
   * But uses a single pass and a `Map` instead of an object.
   */
  private extendWithChildDefinitions(
    root: tsg.BaseType,
    definitions: Map<string, tsg.Definition>,
  ): Map<string, tsg.Definition> {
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

  public formatDefinitions(
    defs: tsg.BaseType[],
    { removeUnreachable = true }: { removeUnreachable?: boolean } = {},
  ): Schema {
    const rootTypeDefinitions = defs.map((d) => this.getRootTypeDefinition(d));
    const definitions = new Map<string, tsg.Definition>();
    try {
      for (const d of defs) {
        this.extendWithChildDefinitions(d, definitions);
      }
    } catch (error) {
      throw tsg.UnhandledError.from(
        'Unhandled error while appending Child Type Definition.',
        undefined,
        error,
      );
    }
    /** Can't easily change to a Map as `src::Utils::removeUnreachable::addReachable` is private. */
    const entries = Object.fromEntries(definitions);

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
        (acc, def) => Object.assign(acc, tsg.removeUnreachable(def, entries)),
        {},
      );
      return this.finishSchema(reachableDefinitions);
    }
    return this.finishSchema(entries);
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
