import * as tsg from 'ts-json-schema-generator';

import { ensureType } from '../narrow.js';

export class InterfaceMark {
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

  static fromIntersectionMember(type: tsg.BaseType, jsdoc: string): InterfaceMark {
    const obj = ensureType(ensureType(type, tsg.DefinitionType).getType(), tsg.ObjectType);
    return new InterfaceMark(type.getName(), obj, jsdoc);
  }
}

/** An IR for either `DensityX` or `DensityY`. */
export class IntersectionsMark {
  constructor(
    readonly name: string,
    /**
     * The union of these intersections represents 1 mark.
     *
     * It has 4 elements, meaning that e.g. `DensityX` can be one of 4 anonymous interfaces.
     */
    readonly intersections: readonly [left: InterfaceMark, right: InterfaceMark][],
    readonly jsdoc: string,
  ) {}

  static fromUnion(name: string, type: tsg.UnionType, jsdoc: string): IntersectionsMark {
    const intersections = type.getTypes().map((member): [InterfaceMark, InterfaceMark] => {
      const types = ensureType(member, tsg.IntersectionType)
        .getTypes()
        .map((t) => InterfaceMark.fromIntersectionMember(t, jsdoc));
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
