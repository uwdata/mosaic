import * as tsg from 'ts-json-schema-generator';

import { ensureType, ensureTypes } from '../narrow.js';

const SAFETY_OBJECT_BASES_DEF =
  '`ObjectType.getBaseTypes()` has only ever returned `DefinitionType`s.';

/** A flatter {@link tsg.ObjectType} node, which can expand back into a {@link tsg.DefinitionType}. */
export class Interface {
  constructor(
    readonly name: string,
    readonly type: tsg.ObjectType,
    readonly jsdoc: string = '',
  ) {}

  /** Reconstruct the definition the interface came from, optionally replacing the interface type. */
  intoDef(replacement?: tsg.ObjectType): tsg.DefinitionType {
    const { name, type, jsdoc: description } = this;
    const annotated = new tsg.AnnotatedType(replacement ?? type, { description }, false);
    return new tsg.DefinitionType(name, annotated);
  }
  *iterBases(): Generator<tsg.DefinitionType> {
    for (const base of this.type.getBaseTypes()) {
      yield ensureType(base, tsg.DefinitionType, SAFETY_OBJECT_BASES_DEF);
    }
  }
  *iterBaseNames(): Generator<string> {
    for (const base of this.type.getBaseTypes()) {
      yield base.getName();
    }
  }

  /**
   * Convert from a {@link tsg.DefinitionType}, assuming it does not contain aliases or type
   * manipulation.
   *
   * {@link tsg.DefinitionType.getType} must return an {@link tsg.ObjectType} or an
   * {@link tsg.AnnotatedType} that wraps one directly.
   *
   * See ([uwdata/mosaic#1488][1]) for the changes that provide the guarantee.
   *
   * [1]: https://github.com/uwdata/mosaic/pull/1488
   */
  static fromDefUnsafe(definition: tsg.DefinitionType): Interface {
    const name = definition.getName();
    const annOrObject = ensureTypes(definition.getType(), [tsg.ObjectType, tsg.AnnotatedType]);
    if (annOrObject instanceof tsg.AnnotatedType) {
      const annotations = annOrObject.getAnnotations();
      const jsdoc = typeof annotations?.description === 'string' ? annotations.description : '';
      return new Interface(name, ensureType(annOrObject.getType(), tsg.ObjectType), jsdoc);
    }
    return new Interface(name, annOrObject);
  }

  get bases(): readonly tsg.BaseType[] {
    return this.type.getBaseTypes();
  }
  get properties(): readonly tsg.ObjectProperty[] {
    return this.type.getProperties();
  }
}
