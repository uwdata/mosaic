import * as tsg from 'ts-json-schema-generator';

import { ensureType } from '../narrow.js';
import { Interface, type Annotations } from './common.js';

/** Pull out the 2 members of an intersection, with some guardrails for regressions. */
function extractIntersection(member: tsg.BaseType): [tsg.BaseType, tsg.BaseType] {
  const types = ensureType(member, tsg.IntersectionType)
    .getTypes()
    .map((t) => {
      ensureType(ensureType(t, tsg.DefinitionType).getType(), tsg.AnnotatedType);
      return t;
    });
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
  { description }: Annotations,
): Generator<Interface> {
  for (const [index, member] of type.getTypes().entries()) {
    const [left, right] = extractIntersection(member);
    const nameChild = `${name}${index + 1}`;
    const id = `object-${nameChild}-extends-${left.getName()}-${right.getName()}`;
    const result = new tsg.ObjectType(id, [left, right], [], false);
    yield new Interface(nameChild, result, { description });
  }
}
