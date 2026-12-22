// oxlint-disable no-console
import * as tsg from 'ts-json-schema-generator';

import { Interface } from '../ir/common.js';
import { synthesizeInterfacesFromIntersections } from '../ir/marks.js';
import { assertType, ensureType } from '../narrow.js';

export type Logging = 'each-mark' | 'collect' | 'all' | 'expand' | 'none';

interface TypeDoc {
  type: tsg.BaseType;
  jsdoc: string;
}

type ReplacePlotMark = (members: readonly tsg.DefinitionType[]) => tsg.DefinitionType;

function unwrapAnnotatedType(type: tsg.AnnotatedType): TypeDoc {
  const annotations = type.getAnnotations();
  const jsdoc = typeof annotations?.description === 'string' ? annotations.description : '';
  return { type: type.getType(), jsdoc };
}

function expandInterfaceBases(type: Interface, seen: Map<string, Interface>): void {
  seen.set(type.name, type);
  for (const base of type.iterBases()) {
    const baseName = base.getName();
    if (!seen.has(baseName)) {
      expandInterfaceBases(Interface.fromDefUnsafe(base), seen);
    }
  }
}

function logExpanded(type: Interface): void {
  const message =
    type.bases.length === 0
      ? type.name
      : `${type.name} extends ${[...type.iterBaseNames()].join(', ')}`;
  console.log(message);
}

export class MarksContext {
  /**
   * A union member that resolves to a single interface.
   *
   * An intersection is synthesized into an interface with 2 parents.
   */
  readonly interfaces = new Map<string, Interface>();

  /** Unique interfaces that appear anywhere the lineage of {@link interfaces}. */
  readonly interfacesBases = new Map<string, Interface>();

  readonly logging: Logging;

  private _replacePlotMark:
    | ((members: readonly tsg.DefinitionType[]) => tsg.DefinitionType)
    | undefined = undefined;

  /** Returns a closure over the original `PlotMark`, to substitute in new members. */
  get replacePlotMark(): ReplacePlotMark {
    if (this._replacePlotMark) {
      return this._replacePlotMark;
    }
    throw new TypeError('replacePlotMark() requested before initialized');
  }

  set replacePlotMark(fn: ReplacePlotMark) {
    this._replacePlotMark = fn;
  }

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
      this.interfaces.set(name, new Interface(name, maybeInterface, jsdoc));
      return;
    }
    let maybeUnion: tsg.BaseType;
    if (
      maybeInterface instanceof tsg.AliasType &&
      (maybeUnion = maybeInterface.getType()) instanceof tsg.UnionType
    ) {
      for (const rewritten of synthesizeInterfacesFromIntersections(name, maybeUnion, jsdoc)) {
        this.interfaces.set(rewritten.name, rewritten);
      }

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
    const plotMarkName = plotMark.getName();
    const plotMarkType = ensureType(plotMark.getType(), tsg.AnnotatedType);
    const plotMarkAnnotations = plotMarkType.getAnnotations();
    const plotMarkAlias = plotMarkType.getType();
    const plotMarkAliasId = plotMarkAlias.getId();
    assertType(plotMarkAlias, tsg.AliasType);
    const members = ensureType(plotMarkAlias.getType(), tsg.UnionType).getTypes();

    this.replacePlotMark = (unionMembers): tsg.DefinitionType => {
      const alias = new tsg.AliasType(plotMarkAliasId, new tsg.UnionType(unionMembers));
      const annotated = new tsg.AnnotatedType(alias, plotMarkAnnotations, false);
      return new tsg.DefinitionType(plotMarkName, annotated);
    };

    console.log(`Found ${members.length} members in ${plotMarkName}`);
    if (this.logging === 'collect' || this.logging === 'all') {
      console.log(`Finished collection:\n\n`, this.visitMarks(members));
      return this;
    } else {
      return this.visitMarks(members);
    }
  }
  // oxlint-disable unicorn/no-array-for-each
  /**
   * Recursively convert the base types of each mark, flattening unique types into
   * {@link interfacesBases}.
   */
  expandBases(): this {
    const seen = this.interfacesBases;
    for (const mark of this.interfaces.values()) {
      for (const base of mark.iterBases()) {
        const baseName = base.getName();
        if (!seen.has(baseName)) {
          expandInterfaceBases(Interface.fromDefUnsafe(base), seen);
        }
      }
    }

    if (this.logging === 'expand' || this.logging === 'all') {
      console.log('Finished interfaces bases expansion\nInterfaces lineage:');
      this.interfaces.values().forEach(logExpanded);

      console.log('\nBases lineage:');
      this.interfacesBases.values().forEach(logExpanded);
    }
    return this;
  }
  // oxlint-enable unicorn/no-array-for-each

  /**
   * Take lineage info and rewrite everything as having 0 bases.
   *
   * Any definition that had bases removed will list them under their `x-base-names`.
   */
  finish(): tsg.DefinitionType[] {
    const plotMarkTypes = Array.from(this.interfaces.values(), (mark) => mark.intoDef());
    return [
      this.replacePlotMark(plotMarkTypes),
      ...this.interfacesBases.values().map((base) => base.intoDef()),
    ];
  }
}
