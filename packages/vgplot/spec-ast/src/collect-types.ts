/**
 * Scratch space for learning how `ts-json-schema-generator` works.
 *
 * Run with `pnpm collect-types`
 */

import fs from 'node:fs';
import path from 'node:path';

import * as tsg from 'ts-json-schema-generator';
import type { Program } from 'typescript/sync';

import { MarksContext } from './conversion/MarksContext.js';
import { assertType } from './narrow.js';
import { overrideNodeParser } from './node-parser.js';
import { toJSON } from './to-json.js';

type Roots = { node: tsg.ts.Node; type: tsg.BaseType }[];

type RequireKeys = 'definitions' | '$schema';

type Schema = Required<Pick<tsg.Schema, RequireKeys>> & Omit<tsg.Schema, RequireKeys>;

const SPEC_DIR = '../spec';
const SPEC_SPEC_DIR = `${SPEC_DIR}/src/spec`;
export const SPEC_MODULE = `${SPEC_SPEC_DIR}/Spec.ts`;
const SPEC_TSCONFIG = `${SPEC_DIR}/tsconfig.json`;

const ROOT_TYPE = 'Spec';

const BASE_CONFIG: tsg.CompletedConfig = {
  ...tsg.DEFAULT_CONFIG,
  tsconfig: SPEC_TSCONFIG,
  skipTypeCheck: true,
  encodeRefs: false,
  functions: 'hide',
};

class SchemaGenerator extends tsg.SchemaGenerator {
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

  /** Subclassing provides access to `getRootNodes`, which handles everything TSC-side. */
  public exploreSpec(): void {
    console.log('Getting root node');
    const rootNodes = this.getRootNodes([ROOT_TYPE]);
    if (rootNodes.length !== 1) {
      throw new Error(`Expected 1 root node, but got ${rootNodes.length}}`);
    }
    const [rootTS] = rootNodes;
    console.log('Parsing into `ts-json-schema-generator` representation');

    /**
     * `Spec` traversal.
     *
     * ```ts
     * rootTSG.type.type.type.types[8]
     *   // Plot
     *   .types[1].type.type
     *   // Plot.plot
     *   .properties[0].type.type.item
     *   // PlotMark
     *   .types[0].type.type.type
     *   // Area
     *   .types[0].type.type
     *   // AreaOptions
     *   .baseTypes[1].type.type
     *   // MarkOptions
     *   .baseTypes[0];
     * ```
     *
     * ## Notes
     *
     * - `.type` -> `.getType()`
     * - `.types` -> `UnionType.getTypes()` (most likely, but others share it)
     * - `.properties` -> `ObjectType.getProperties()`
     * - `.baseTypes` -> `ObjectType.getBaseTypes()`
     * - `.item` -> `ArrayType.getItem()`
     */
    const rootTSG = this.nodeParser.createType(rootTS, new tsg.Context());

    console.log('Finished root node:\n', rootTSG);

    assertType(rootTSG, tsg.DefinitionType);
    const annotatedType = rootTSG.getType();
    assertType(annotatedType, tsg.AnnotatedType);
    const aliasType = annotatedType.getType();
    assertType(aliasType, tsg.AliasType);
    const unionType = aliasType.getType();
    assertType(unionType, tsg.UnionType);
    console.log('Spec union:\n', unionType);

    /**
     * ## Goals
     *
     * 1. Collecting `ObjectType.baseTypes` (especially types that are not exported like `*Options`)
     * 2. Injecting lineage into `x-*` extension fields
     */
    for (const type of unionType.getTypes()) {
      assertType(type, tsg.IntersectionType);
      for (const inner of type.getTypes()) {
        // Generated `id` is something like
        // `{type}-{path_to_file.ts}-{line_no_start}-{line_no_end}-{path_to_file.ts}-0-{line_no_eof}`
        console.log(inner);
      }
    }
  }

  public parseRootNodes(...rootNames: string[]): Roots {
    console.log('Getting root node(s)');
    const rootNodes = this.getRootNodes(rootNames);
    console.log(`Found ${rootNodes.length} root node(s)`);
    console.log('Parsing into `ts-json-schema-generator` representation');

    const parser = this.nodeParser;
    const rootsTSG = rootNodes.map((node) => {
      const result = { node, type: parser.createType(node, new tsg.Context()) };
      console.log('Finished root node:\n', result.type);
      return result;
    });

    return rootsTSG;
  }

  public createSchemaFromDefinitions(defs: tsg.DefinitionType[]): Schema {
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

    // TODO @dangotbanned: Probably remove this? (removing it preserves `{Aggregate,Window}Options`)
    // oxlint-disable-next-line unicorn/no-array-reduce
    const reachableDefinitions = rootTypeDefinitions.reduce<tsg.StringMap<tsg.Definition>>(
      (acc, def) => Object.assign(acc, tsg.removeUnreachable(def, definitions)),
      {},
    );

    return {
      ...(this.config?.schemaId ? { $id: this.config.schemaId } : {}),
      $schema: 'http://json-schema.org/draft-07/schema#',
      definitions: reachableDefinitions,
    };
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

/**
 * Writing out the concepts in `ts-json-schema-generator`.
 *
 * - `BaseType`
 *
 *   - The IR for `ts-json-schema-generator`
 * - `*NodeParser`
 *
 *   - Mostly 1 class per `BaseType`
 *   - An instance of each is init during `createParser`
 *   - `.supportsNode(node: ts.Node): node is TsNodeT`
 *   - `createType(node: TsNodeT): BaseTypeT | SynthesizedTypeT`
 *
 *       - May perform some transformation from the source node (`SynthesizedTypeT`)
 *       - May require inference (`CheckerTypeParser`), which depends on `this.typeChecker`
 * - `TypeFormatter`
 *
 *   - Init for `createFormatter` is very similar to `createParser`, just using a different hierarchy
 *   - Outputs the JSON Schema defs
 *   - `ObjectTypeFormatter` is where the `extends` merging happens
 */
export const HOW_GEN_WORKS = '';

export function runTask<Collect, Transform>(
  specSubModule: 'Spec.ts' | 'marks/index.ts' | `${string}.ts`,
  collect: (gen: SchemaGenerator) => Collect,
  transform?: (gen: SchemaGenerator, collected: Collect) => Transform,
  expose: 'all' | 'export' = 'all',
): Collect | Transform {
  const p = `${SPEC_SPEC_DIR}/${specSubModule}`;
  console.log(`Generating from '${p}'`);
  const config: tsg.CompletedConfig = { ...BASE_CONFIG, path: p, expose };

  // Disposed at end of scope
  using program = tsg.createProgram(config);
  const parser = tsg.createParser(program, config, overrideNodeParser);
  const formatter = tsg.createFormatter(config);
  const generator = new SchemaGenerator(program, parser, formatter, config, true);
  const result = collect(generator);
  return transform ? transform(generator, result) : result;
}

export function exploreSpec(): void {
  runTask('Spec.ts', (g) => g.exploreSpec());
}

/** 154 roots (everything exported) */
export function exploreMarks(): void {
  runTask('marks/index.ts', (g) => g.parseRootNodes());
}

/** Single root, all `*Options` should be reachable via bases. */
export function explorePlotMark(file?: string): void {
  runTask(
    'PlotMark.ts',
    (g) => g.parseRootNodes('PlotMark'),
    (g, roots: Roots) => {
      const schema = g.createSchemaFromDefinitions(
        new MarksContext({ logging: 'none' }).collect(roots[0].type).expandBases().finish(),
      );

      console.log('Finished building schema');
      g.writeSchema(schema, file);
      // 281 defs from PlotMark
      console.log(
        `Finished writing schema (${Object.keys(schema.definitions ?? {}).length} defs):`,
      );
    },
  );
}

explorePlotMark('dist/plot-mark-schema-1.json');
