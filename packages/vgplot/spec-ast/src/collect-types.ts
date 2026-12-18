// oxlint-disable max-statements
/**
 * Scratch space for learning how `ts-json-schema-generator` works.
 *
 * Run with `pnpm collect-types`
 */

import * as tsg from 'ts-json-schema-generator';

type Roots = { node: tsg.ts.Node; type: tsg.BaseType }[];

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

function assertType<T extends abstract new (...args: any) => any>(
  value: unknown,
  type: T,
  message?: string,
): asserts value is InstanceType<T> {
  if (!(value instanceof type)) {
    const msg = message ?? `Expected an instance of '${type.name}', but got '${value}'`;
    throw new TypeError(msg);
  }
}

class SchemaGenerator extends tsg.SchemaGenerator {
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

  public parseRootNodes(...rootNames: string[]): { node: tsg.ts.Node; type: tsg.BaseType }[] {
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
  transform?: (collected: Collect) => Transform,
  expose: 'all' | 'export' = 'all',
): Collect | Transform {
  const p = `${SPEC_SPEC_DIR}/${specSubModule}`;
  console.log(`Generating from '${p}'`);
  const config: tsg.CompletedConfig = { ...BASE_CONFIG, path: p, expose };

  // Disposed at end of scope
  using program = tsg.createProgram(config);
  const parser = tsg.createParser(program, config);
  const formatter = tsg.createFormatter(config);
  const generator = new SchemaGenerator(program, parser, formatter, config, true);
  const result = collect(generator);
  return transform ? transform(result) : result;
}

export function exploreSpec(): void {
  runTask('Spec.ts', (g) => g.exploreSpec());
}

/** 154 roots (everything exported) */
export function exploreMarks(): void {
  runTask('marks/index.ts', (g) => g.parseRootNodes());
}

const INTERSECTION_LENGTH = 2;

function flattenPlotMark(roots: Roots): void {
  const [{ type: PlotMark }] = roots;
  assertType(PlotMark, tsg.DefinitionType);

  const PlotMarkAnn = PlotMark.getType();

  assertType(PlotMarkAnn, tsg.AnnotatedType); //AnnotatedType (has a jsdoc in `.annotations.description`) -> AliasType -> UnionType
  const PlotMarkAlias = PlotMarkAnn.getType();
  assertType(PlotMarkAlias, tsg.AliasType);
  const PlotMarkUnion = PlotMarkAlias.getType();
  assertType(PlotMarkUnion, tsg.UnionType);
  const members = PlotMarkUnion.getTypes();

  /**
   * 65 members.
   *
   * - 63 `DefinitionType` -> `AnnotatedType` -> `ObjectType`
   * - 2 (density x/y) `DefinitionType` -> `AnnotatedType` -> `AliasType` -> `UnionType` ->
   *   `IntersectionType` -> [`DefinitionType` -> `ObjectType`, `DefinitionType` -> `ObjectType`]
   */
  console.log(`Found ${members.length} members in ${PlotMark.getName()}`);

  /** A union member that resolves to a single interface. */
  const objects = new Map<string, tsg.DefinitionType>();

  /** A union member that expands an intersection of anonymous */
  const intersections = new Map<string, tsg.DefinitionType>();

  for (const [index, defn] of members.entries()) {
    console.log(`Member ${index}:\n`, defn);
    assertType(defn, tsg.DefinitionType);
    const maybeAnn = defn.getType();
    /** `Image` special-case (https://github.com/uwdata/mosaic/pull/1484). */
    const maybeInterface = maybeAnn instanceof tsg.AnnotatedType ? maybeAnn.getType() : maybeAnn;
    if (maybeInterface instanceof tsg.ObjectType) {
      objects.set(defn.getName(), defn);
    } else if (maybeInterface instanceof tsg.AliasType) {
      /**
       * `Density{X,Y}` are intersections distributed over a union with 4 members on the rhs.
       *
       * Therefore, they each contribute 4 anonymous `ObjectType`s, but are deeply nested in a
       * complicated way compared to the other 63.
       */
      const union = maybeInterface.getType();
      assertType(union, tsg.UnionType);
      const subMembers = union.getTypes();
      console.log(`Found ${subMembers.length} members in ${defn.getName()}`);
      for (const [sIndex, sValue] of subMembers.entries()) {
        assertType(sValue, tsg.IntersectionType);
        const intersectionMembers = sValue.getTypes();
        const memberNames = intersectionMembers.map((t) => {
          assertType(t, tsg.DefinitionType);
          return t.getName();
        });
        if (memberNames.length !== INTERSECTION_LENGTH) {
          throw new TypeError(
            `Expected an intersection with ${INTERSECTION_LENGTH} members, but got: ${memberNames}`,
          );
        }
        console.log(`Sub-member ${sIndex} (${memberNames.join(' & ')}):\n`, sValue);
      }

      intersections.set(defn.getName(), defn);
    } else {
      throw new TypeError(
        `Expected either an interface or union, but got '${maybeInterface.constructor.name}'`,
      );
    }
  }
}

/**
 * Single root, all `*Options` should be reachable via bases.
 *
 * TODO dangotbanned: flatten out and find bases
 */
export function explorePlotMark(): void {
  runTask('PlotMark.ts', (g) => g.parseRootNodes('PlotMark'), flattenPlotMark);
}

explorePlotMark();
