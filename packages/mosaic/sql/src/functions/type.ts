import { type ExprNode, isNode } from '../ast/node.js';
import { ArrayTypeNode, type DataTypeNode, TypeFieldNode, TypeNode } from '../ast/type.js';
import { asLiteral } from '../util/ast.js';
import { literal } from './literal.js';

type TypeValue = string | DataTypeNode;

const TYPE_NAME = /^\w+( \w+)*$/;

function asType(value: TypeValue): DataTypeNode {
  if (typeof value !== 'string') return value;
  if (!TYPE_NAME.test(value)) {
    throw new Error(
      `Not a type name: ${JSON.stringify(value)}. `
      + 'Use dataType, arrayType or structType for other types.'
    );
  }
  return new TypeNode(value);
}

/**
 * Create a named data type, for use in a type cast. Unlike a type
 * written as a string, the type can be analyzed, and its names are
 * quoted as needed.
 * @param name The type name, such as 'INTEGER' or 'DECIMAL'. An array of
 *  names gives a qualified name, such as ['my_schema', 'my_type'].
 * @param args The arguments of the type, if any. Non-node values are
 *  interpreted as literals, as in `dataType('DECIMAL', 10, 2)` or
 *  `dataType('ENUM', 'a', 'b')`. Pass type nodes for types that take
 *  types, as in `dataType('MAP', dataType('VARCHAR'), dataType('INTEGER'))`.
 */
export function dataType(
  name: string | string[],
  ...args: (ExprNode | DataTypeNode | string | number)[]
) {
  return new TypeNode(name, args.map(arg => isNode(arg) ? arg : literal(arg)));
}

/**
 * Create a list type, as in INTEGER[], or with a size a fixed-size array
 * type, as in INTEGER[3].
 * @param element The type of the elements. A string is a type name
 *  such as 'INTEGER'; one that is more than a name, such as
 *  'DECIMAL(10, 2)' or 'INTEGER[]', is an error.
 * @param size The number of elements of a fixed-size array.
 */
export function arrayType(element: TypeValue, size?: number | ExprNode) {
  return new ArrayTypeNode(
    asType(element),
    size == null ? undefined : asLiteral(size)
  );
}

/**
 * Create a struct type, as in STRUCT(a INTEGER, b VARCHAR).
 * @param fields The fields of the struct: an object of field names
 *  and types. A string is a type name such as 'INTEGER'; one that is
 *  more than a name, such as 'DECIMAL(10, 2)' or 'INTEGER[]', is an error.
 */
export function structType(fields: Record<string, TypeValue>) {
  return new TypeNode(
    'STRUCT',
    Object.entries(fields).map(([name, type]) => new TypeFieldNode(name, asType(type)))
  );
}
