import fs from 'node:fs';
import path from 'node:path';

import * as tsg from 'ts-json-schema-generator';
import { formatSyntaxKind } from 'typescript/ast';
import type { Program } from 'typescript/sync';

import { toJSON } from './to-json.js';

type RequireKeys = 'definitions' | '$schema';

type Schema = Required<Pick<tsg.Schema, RequireKeys>> & Omit<tsg.Schema, RequireKeys>;

export class SchemaGenerator extends tsg.SchemaGenerator {
  declare protected readonly config: tsg.Config;
  constructor(
    program: Program,
    nodeParser: tsg.NodeParser,
    typeFormatter: tsg.TypeFormatter,
    config: tsg.Config,
    ownsProgram = false,
  ) {
    super(program, nodeParser, typeFormatter, config, ownsProgram);
  }

  get parser(): tsg.NodeParser {
    return this.nodeParser;
  }

  /** TODO dangotbanned: this logging is excessive */
  public getRootNodes(fullNames: string[] | undefined): tsg.ts.Node[] {
    console.log('Getting root node(s)');
    const roots = super.getRootNodes(fullNames);
    console.log(`Found ${roots.length} root node(s)`);
    console.log(roots.map((n) => `  kind: ${formatSyntaxKind(n.kind)}`).join('\n'));
    console.log('Parsing into `ts-json-schema-generator` representation');
    return roots;
  }

  public formatDefinitions(
    defs: tsg.BaseType[],
    { removeUnreachable = true }: { removeUnreachable?: boolean } = {},
  ): tsg.StringMap<tsg.Definition> {
    // @ts-expect-error `ts.Node` is required here, but it is only passed to error messages and there it is optional
    const rootTypeDefinitions = defs.map((d) => this.getRootTypeDefinition(d, undefined));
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
      // TODO @dangotbanned: Probably remove this? (removing it preserves `{Aggregate,Window}Options`)
      // oxlint-disable-next-line unicorn/no-array-reduce
      const reachableDefinitions = rootTypeDefinitions.reduce<tsg.StringMap<tsg.Definition>>(
        (acc, def) => Object.assign(acc, tsg.removeUnreachable(def, definitions)),
        {},
      );
      return reachableDefinitions;
    }
    return definitions;
  }

  public finishSchema(definitions: tsg.StringMap<tsg.Definition>): Schema {
    const id = this.config?.schemaId ? { $id: this.config.schemaId } : {};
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
