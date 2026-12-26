import * as tsg from 'ts-json-schema-generator';

import { ensureType, ensureTypes } from '../narrow.js';

export interface Annotations extends tsg.Annotations {
  description: string;

  /**
   * An ordered array of base definition names that the definition directly inherits properties
   * from.
   */
  'x-base-names'?: string[];
}

interface TypeDoc {
  type: tsg.BaseType;
  annotations: Annotations;
}

export function unwrapAnnotatedType(type: tsg.AnnotatedType): TypeDoc {
  const annotations = type.getAnnotations();
  return { type: type.getType(), annotations: { description: '', ...annotations } };
}

const SAFETY_OBJECT_BASES_DEF =
  '`ObjectType.getBaseTypes()` has only ever returned `DefinitionType`s.';

/** A flatter {@link tsg.ObjectType} node, which can expand back into a {@link tsg.DefinitionType}. */
export class Interface {
  constructor(
    readonly name: string,
    readonly type: tsg.ObjectType,
    readonly annotations: Annotations = { description: '' },
  ) {}

  /** Reconstruct the original definition, omitting `baseTypes`. */
  intoDef(): tsg.DefinitionType {
    const { name } = this;
    const { annotations } = this;
    let { type } = this;
    if (this.bases.length) {
      annotations['x-base-names'] = [...this.iterBaseNames()];
      type = new tsg.ObjectType(type.getId(), [], this.properties, false);
    }
    return new tsg.DefinitionType(name, new tsg.AnnotatedType(type, annotations, false));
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
      const { type, annotations } = unwrapAnnotatedType(annOrObject);
      return new Interface(name, ensureType(type, tsg.ObjectType), annotations);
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
