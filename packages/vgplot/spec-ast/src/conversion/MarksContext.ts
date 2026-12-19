// oxlint-disable no-console unicorn/max-nested-calls no-continue max-statements no-use-before-define
import * as tsg from 'ts-json-schema-generator';

import { InterfaceMark, IntersectionsMark } from '../ir/marks.js';
import { assertType, assertTypes, ensureType } from '../narrow.js';

export type Logging = 'each-mark' | 'collect' | 'all' | 'expand' | 'none';

interface TypeDoc {
  type: tsg.BaseType;
  jsdoc: string;
}

interface ObjectBase {
  readonly name: string;
  readonly type: tsg.ObjectType;
  readonly jsdoc: string;
}

type SeenNames = Set<string>;

function unwrapAnnotatedType(type: tsg.AnnotatedType): TypeDoc {
  const annotations = type.getAnnotations();
  const jsdoc = typeof annotations?.description === 'string' ? annotations.description : '';
  return { type: type.getType(), jsdoc };
}

const SAFETY_OBJECT_BASES_DEF =
  '`ObjectTypes.getBaseTypes()` has only returned `DefinitionType` at depths {1, 2}.';

/** Insert logging into each step of `getBaseTypes` iteration. */
function* iterLogBases(
  name: string,
  type: tsg.ObjectType,
  shouldLog: boolean,
  seen: SeenNames,
): Generator<tsg.DefinitionType> {
  if (seen.has(name)) {
    if (shouldLog) {
      console.log(`Skipped seen ObjectType: ${name}`);
    }
    return;
  }
  if (!shouldLog) {
    for (const base of type.getBaseTypes()) {
      yield ensureType(base, tsg.DefinitionType, SAFETY_OBJECT_BASES_DEF);
    }
  } else {
    const bases = type.getBaseTypes();
    if (bases.length) {
      console.log(`Bases for: ${name}`);
      for (const base of bases) {
        const defn = ensureType(base, tsg.DefinitionType, SAFETY_OBJECT_BASES_DEF);
        const defnName = defn.getName();
        if (seen.has(defnName)) {
          console.log(` - Skipped seen ${defnName}`);
          return;
        } else {
          console.log(' -', base);
          yield defn;
        }
      }
    } else {
      console.log(`No bases: ${name}`);
    }
  }
}

function recurseDefinitionBases(defn: tsg.DefinitionType, seen: SeenNames): void {
  const baseName = defn.getName();
  seen.add(baseName);
  const baseType = defn.getType();
  assertTypes(baseType, [tsg.AnnotatedType, tsg.ObjectType, tsg.AliasType]);
  if (baseType instanceof tsg.AnnotatedType) {
    const { type: maybeObj, jsdoc } = unwrapAnnotatedType(baseType);
    assertTypes(maybeObj, [tsg.ObjectType, tsg.AliasType]);
    if (maybeObj instanceof tsg.ObjectType) {
      return recurseObjectBases({ name: baseName, type: maybeObj, jsdoc }, seen);
    }
    return recurseAliasType(maybeObj, seen);
  } else if (baseType instanceof tsg.ObjectType) {
    return recurseObjectBases({ name: baseName, type: baseType, jsdoc: '' }, seen);
  } else {
    return recurseAliasType(baseType, seen);
  }
}

/**
 * Defn name is marked as seen before the call.
 *
 * ObjectType is different as it passes that name down (since everything else is wrappers)
 */
function recurseAliasType(type: tsg.AliasType, seen: SeenNames): void {
  const aliasName = type.getName();
  if (seen.has(aliasName)) {
    return;
  }
  seen.add(aliasName);
  const innerType = type.getType();
  // got an ObjectType for `AreaXOptions extends Omit<AreaOptions, 'y1' | 'y2'>`
  assertTypes(innerType, [tsg.DefinitionType, tsg.ObjectType], `in: '${aliasName}'`);
  if (innerType instanceof tsg.DefinitionType) {
    return recurseDefinitionBases(innerType, seen);
  }
  // getName() -> indexed-type-...
  // These objects are the `Omit`/`Pick` cases and they've already been expanded
  console.log(`       Found aliased object with ${innerType.getProperties().length} properties`);
  recurseObjectBases({ name: innerType.getName(), type: innerType, jsdoc: '' }, seen);
}

/**
 * Incredibly rough heritage traversal.
 *
 * - Doesn't do anything beyond log everything new that's seen
 * - Writing this made it clear that the problem needs to be solved in `MappedTypeNodeParser` instead
 */
function recurseObjectBases({ name, type }: ObjectBase, seen: SeenNames): void {
  for (const baseDefn of iterLogBases(name, type, true, seen)) {
    recurseDefinitionBases(baseDefn, seen);
  }
}

export class MarksContext {
  /** A union member that resolves to a single interface. */
  readonly interfaces = new Map<string, InterfaceMark>();
  /** A union member that expands an into intersection of anonymous interfaces. */
  readonly intersections = new Map<string, IntersectionsMark>();
  readonly logging: Logging;

  constructor({ logging }: { logging: Logging }) {
    this.logging = logging;
  }

  private visitDef(defn: tsg.BaseType): void {
    assertType(defn, tsg.DefinitionType);
    const name = defn.getName();
    const maybeAnn = defn.getType();
    let jsdoc: string = '';
    /** `Image` special-case (https://github.com/uwdata/mosaic/pull/1484). */
    let maybeInterface: tsg.BaseType = maybeAnn;
    if (maybeAnn instanceof tsg.AnnotatedType) {
      ({ type: maybeInterface, jsdoc } = unwrapAnnotatedType(maybeAnn));
    }

    if (maybeInterface instanceof tsg.ObjectType) {
      this.interfaces.set(name, new InterfaceMark(name, maybeInterface, jsdoc));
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

  private visitMarks(definitions: readonly tsg.BaseType[]): this {
    if (this.logging === 'each-mark' || this.logging === 'all') {
      for (const [index, defn] of definitions.entries()) {
        console.log(`Definition ${index}:\n`, defn);
        this.visitDef(defn);
      }
    } else {
      for (const defn of definitions) {
        this.visitDef(defn);
      }
    }
    return this;
  }

  /**
   * Populate the context with mark definitions.
   *
   * They're unnested into representations that can be converted back into
   * {@link tsg.DefinitionType}s.
   */
  collect(plotMark: tsg.BaseType): this {
    assertType(plotMark, tsg.DefinitionType);
    const members = ensureType(
      ensureType(
        ensureType(plotMark.getType(), tsg.AnnotatedType).getType(),
        tsg.AliasType,
      ).getType(),
      tsg.UnionType,
    ).getTypes();
    console.log(`Found ${members.length} members in ${plotMark.getName()}`);
    if (this.logging === 'collect' || this.logging === 'all') {
      console.log(`Finished collection:\n\n`, this.visitMarks(members));
      return this;
    } else {
      return this.visitMarks(members);
    }
  }

  expand(): this {
    const { interfaces } = this;
    const shouldLog = this.logging === 'expand' || this.logging === 'all';

    /** TODO @dangotbanned: decide which level of unwrapped defn goes here. */
    const seen: SeenNames = new Set();
    for (const mark of interfaces.values()) {
      for (const base of iterLogBases(mark.name, mark.type, shouldLog, seen)) {
        const baseName = base.getName();
        if (!seen.has(baseName)) {
          const annOrObject = base.getType();
          // TODO @dangotbanned: track what's been seen, wrap both in the same interface style, next layer is when type manipulation comes in?
          assertTypes(annOrObject, [tsg.AnnotatedType, tsg.ObjectType]);

          let obj: tsg.ObjectType;
          let annOrObjectUnwrap: tsg.BaseType | undefined;
          let jsdoc = '';
          if (annOrObject instanceof tsg.AnnotatedType) {
            ({ type: annOrObjectUnwrap, jsdoc } = unwrapAnnotatedType(annOrObject));
            if (!(annOrObjectUnwrap instanceof tsg.ObjectType)) {
              assertType(annOrObjectUnwrap, tsg.AliasType);
              /* See (https://github.com/uwdata/mosaic/pull/1486)
               * - `Exclude<DotOptions,"symbol">`is equivalent to `DotOptions`
               * - Need to handle (`Circle`,`Hexagon`) eventually
               * - But this means we can assume `Exclude` will not appear in this position
               */
              console.log(
                `Temporarily skipping uwdata/mosaic#1486 bug for '${mark.name}' base '${baseName}'`,
              );
              continue;
            }
            obj = annOrObjectUnwrap;
          } else {
            obj = annOrObject;
          }
          recurseObjectBases({ name: baseName, type: obj, jsdoc }, seen);
        }
      }
    }
    return this;
  }
}
