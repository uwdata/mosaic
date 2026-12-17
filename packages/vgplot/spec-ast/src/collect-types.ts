/**
 * Scratch space for learning how `ts-json-schema-generator` works.
 *
 * Run with `pnpm collect-types`
 */

// oxlint-disable no-console
import * as tsg from 'ts-json-schema-generator';

const SPEC_DIR = '../spec';
const SPEC_SPEC_DIR = `${SPEC_DIR}/src/spec`;
const SPEC_MODULE = `${SPEC_SPEC_DIR}/Spec.ts`;
const SPEC_TSCONFIG = `${SPEC_DIR}/tsconfig.json`;

const ROOT_TYPE = 'Spec';

const config: tsg.CompletedConfig = {
  ...tsg.DEFAULT_CONFIG,
  path: SPEC_MODULE,
  tsconfig: SPEC_TSCONFIG,
  type: ROOT_TYPE,
  skipTypeCheck: true,
  encodeRefs: false,
  functions: 'hide',
  expose: 'all',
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

/** Subclassing to get access to protected `getRootNodes`, which handles everything TSC-side. */
class SchemaGenerator extends tsg.SchemaGenerator {
  public collect(): void {
    console.log('Getting root node');
    const rootNodes = this.getRootNodes([ROOT_TYPE]);
    if (rootNodes.length !== 1) {
      throw new Error(`Expect 1 root node, but got ${rootNodes.length}}`);
    }
    const [rootTS] = rootNodes;
    console.log('Parsing into `ts-json-schema-generator` representation');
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
}

export function run(): void {
  using program = tsg.createProgram(config);
  const parser = tsg.createParser(program, config);

  /** There's some type transformation logic coupled in here IIUC */
  const formatter = tsg.createFormatter(config);
  const generator = new SchemaGenerator(program, parser, formatter, config);
  generator.collect();
}

run();
