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

/** Throw if `value instanceof type` fails. */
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

/**
 * Throw if `value instanceof type` fails, returning the narrowed `value`.
 *
 * Like {@link assertType}, but supports chaining from the result.
 */
function ensureType<T extends abstract new (...args: any) => any>(
  value: unknown,
  type: T,
  message?: string,
): InstanceType<T> {
  assertType(value, type, message);
  return value;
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

class Interface {
  constructor(
    readonly name: string,
    readonly type: tsg.ObjectType,
    readonly jsdoc: string,
  ) {}

  /** Reconstruct the definition the interface came from, optionally replacing the interface type. */
  intoDef(replacement?: tsg.ObjectType): tsg.DefinitionType {
    const { name, type, jsdoc: description } = this;
    const annotated = new tsg.AnnotatedType(replacement ?? type, { description }, false);
    return new tsg.DefinitionType(name, annotated);
  }

  get bases(): readonly tsg.BaseType[] {
    return this.type.getBaseTypes();
  }
  get properties(): readonly tsg.ObjectProperty[] {
    return this.type.getProperties();
  }

  static fromIntersectionMember(type: tsg.BaseType, jsdoc: string): Interface {
    const obj = ensureType(ensureType(type, tsg.DefinitionType).getType(), tsg.ObjectType);
    return new Interface(type.getName(), obj, jsdoc);
  }
}

/** An IR for either `DensityX` or `DensityY`. */
class IntersectionsMark {
  constructor(
    readonly name: string,
    /**
     * The union of these intersections represents 1 mark.
     *
     * It has 4 elements, meaning that e.g. `DensityX` can be one of 4 anonymous interfaces.
     */
    readonly intersections: readonly [left: Interface, right: Interface][],
    readonly jsdoc: string,
  ) {}

  static fromUnion(name: string, type: tsg.UnionType, jsdoc: string): IntersectionsMark {
    const intersections = type.getTypes().map((member): [Interface, Interface] => {
      const types = ensureType(member, tsg.IntersectionType)
        .getTypes()
        .map((t) => Interface.fromIntersectionMember(t, jsdoc));
      // oxlint-disable-next-line no-magic-numbers
      if (types.length !== 2) {
        const got = types.map((o) => o.name).join(', ');
        throw new TypeError(`Expected an intersection with 2 members, but got: ${got}`);
      }
      return [types[0], types[1]];
    });
    return new IntersectionsMark(name, intersections, jsdoc);
  }
}

class MarksContext {
  /** A union member that resolves to a single interface. */
  readonly interfaces = new Map<string, Interface>();
  /** A union member that expands an into intersection of anonymous interfaces. */
  readonly intersections = new Map<string, IntersectionsMark>();
  readonly logging: 'each-mark' | 'none';

  constructor({ logging }: { logging: 'each-mark' | 'none' }) {
    this.logging = logging;
  }

  private visitMarkDefinition(defn: tsg.BaseType): void {
    assertType(defn, tsg.DefinitionType);
    const name = defn.getName();
    const maybeAnn = defn.getType();
    let jsdoc: string = '';
    /** `Image` special-case (https://github.com/uwdata/mosaic/pull/1484). */
    let maybeInterface: tsg.BaseType = maybeAnn;
    if (maybeAnn instanceof tsg.AnnotatedType) {
      maybeInterface = maybeAnn.getType();
      const annotations = maybeAnn.getAnnotations();
      if (typeof annotations?.description === 'string') {
        jsdoc = annotations.description;
      }
    }

    if (maybeInterface instanceof tsg.ObjectType) {
      this.interfaces.set(name, new Interface(name, maybeInterface, jsdoc));
      return;
    }
    let maybeUnion: tsg.BaseType;
    if (
      maybeInterface instanceof tsg.AliasType &&
      (maybeUnion = maybeInterface.getType()) instanceof tsg.UnionType
    ) {
      this.intersections.set(name, IntersectionsMark.fromUnion(name, maybeUnion, jsdoc));
      return;
    }
    const got = maybeInterface.constructor.name;
    throw new TypeError(`Expected '${name}' to be an interface or union, but got '${got}'`);
  }

  visitMarks(definitions: readonly tsg.BaseType[]): this {
    if (this.logging === 'each-mark') {
      for (const [index, defn] of definitions.entries()) {
        console.log(`Definition ${index}:\n`, defn);
        this.visitMarkDefinition(defn);
      }
    } else {
      for (const defn of definitions) {
        this.visitMarkDefinition(defn);
      }
    }
    return this;
  }
}

function flattenPlotMark(roots: Roots): void {
  const [{ type: PlotMark }] = roots;
  assertType(PlotMark, tsg.DefinitionType);

  const PlotMarkAnn = PlotMark.getType();

  assertType(PlotMarkAnn, tsg.AnnotatedType);
  const PlotMarkAlias = PlotMarkAnn.getType();
  assertType(PlotMarkAlias, tsg.AliasType);
  const PlotMarkUnion = PlotMarkAlias.getType();
  assertType(PlotMarkUnion, tsg.UnionType);
  const members = PlotMarkUnion.getTypes();
  console.log(`Found ${members.length} members in ${PlotMark.getName()}`);
  const collected = new MarksContext({ logging: 'each-mark' }).visitMarks(members);
  console.log(`Finished collection:\n\n`, collected);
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
