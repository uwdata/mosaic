// oxlint-disable no-console unicorn/max-nested-calls
import * as tsg from 'ts-json-schema-generator';

import { InterfaceMark, IntersectionsMark } from '../ir/marks.js';
import { assertType, assertTypes, ensureType } from '../narrow.js';

export type Logging = 'each-mark' | 'collect' | 'all' | 'expand' | 'none';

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
      maybeInterface = maybeAnn.getType();
      const annotations = maybeAnn.getAnnotations();
      if (typeof annotations?.description === 'string') {
        jsdoc = annotations.description;
      }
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
    for (const mark of interfaces.values()) {
      const { bases } = mark;
      if (bases.length) {
        if (shouldLog) {
          console.log(`Bases for: ${mark.name}`);
        }
        for (const base of bases) {
          if (shouldLog) {
            console.log(' -', base);
          }
          assertType(base, tsg.DefinitionType);
          const annOrObject = base.getType();
          // TODO @dangotbanned: track what's been seen, wrap both in the same interface style, next layer is when type manipulation comes in?
          assertTypes(annOrObject, [tsg.AnnotatedType, tsg.ObjectType]);
        }
      }
    }
    return this;
  }
}
