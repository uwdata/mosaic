import * as tsg from 'ts-json-schema-generator';

import { assertType, ensureType } from '../narrow.js';
import { Interface } from './common.js';

/** Brand for an already known `tsg.DefinitionType.getType` result. */
type WrapsObjectType = tsg.DefinitionType & { getType(): tsg.ObjectType };

/** Pull out the 2 members of an intersection, with some guardrails for regressions. */
function extractIntersection(member: tsg.BaseType): [WrapsObjectType, WrapsObjectType] {
  const types = ensureType(member, tsg.IntersectionType)
    .getTypes()
    .map((t) => {
      assertType(ensureType(t, tsg.DefinitionType).getType(), tsg.ObjectType);
      return t as WrapsObjectType;
    });
  // oxlint-disable-next-line no-magic-numbers
  if (types.length !== 2) {
    const got = types.map((o) => o.getName()).join(', ');
    throw new TypeError(`Expected an intersection with 2 members, but got: ${got}`);
  }
  return [types[0], types[1]];
}

/**
 * Convert a union of _n_ intersections into _n_ independent mark interfaces.
 *
 * Aligns the definitions of `Density{X,Y}` with all other marks.
 */
export function* synthesizeInterfacesFromIntersections(
  name: string,
  type: tsg.UnionType,
  jsdoc: string,
): Generator<Interface> {
  for (const [index, member] of type.getTypes().entries()) {
    const [left, right] = extractIntersection(member);
    const nameChild = `${name}${index + 1}`;
    const id = `object-${nameChild}-extends-${left.getName()}-${right.getName()}`;
    const result = new tsg.ObjectType(id, [left, right], [], false);
    yield new Interface(nameChild, result, jsdoc);
  }
}
