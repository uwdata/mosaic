import { ARRAY_TYPE, TYPE, TYPE_FIELD } from '../constants.js';
import { type ExprNode, SQLNode } from './node.js';

/**
 * A data type, as in the target of a type cast.
 */
export type DataTypeNode = TypeNode | ArrayTypeNode;

/**
 * A named data type, with any arguments: INTEGER, DECIMAL(10, 2),
 * MAP(VARCHAR, INTEGER), STRUCT(a INTEGER), or a user-defined type.
 */
export class TypeNode extends SQLNode {
  /**
   * The parts of the type's name: the name alone, or the catalog and
   * schema followed by the name. Names are held as-is, without quotes.
   */
  readonly name: string[];
  /**
   * The arguments of the type: expressions such as the width and scale
   * of a DECIMAL or the values of an ENUM, types such as the key and
   * value of a MAP, or the fields of a STRUCT or UNION.
   */
  readonly args: (ExprNode | DataTypeNode | TypeFieldNode)[];

  /**
   * Instantiate a type node.
   * @param name The type name, or the parts of a qualified type name.
   * @param args The arguments of the type.
   */
  constructor(
    name: string | string[],
    args: (ExprNode | DataTypeNode | TypeFieldNode)[] = []
  ) {
    super(TYPE);
    this.name = [name].flat();
    this.args = args;
  }
}

/**
 * A named field of a STRUCT or UNION type.
 */
export class TypeFieldNode extends SQLNode {
  /** The field name, held as-is, without quotes. */
  readonly name: string;
  /** The field type. */
  readonly dataType: DataTypeNode;

  /**
   * Instantiate a type field node.
   * @param name The field name.
   * @param dataType The field type.
   */
  constructor(name: string, dataType: DataTypeNode) {
    super(TYPE_FIELD);
    this.name = name;
    this.dataType = dataType;
  }
}

/**
 * A list or fixed-size array type, as in INTEGER[] or INTEGER[3].
 */
export class ArrayTypeNode extends SQLNode {
  /** The type of the elements. */
  readonly element: DataTypeNode;
  /** The number of elements of a fixed-size array, or undefined for a list. */
  readonly size?: ExprNode;

  /**
   * Instantiate an array type node.
   * @param element The type of the elements.
   * @param size The number of elements of a fixed-size array.
   *  If undefined, the type is a list of any length.
   */
  constructor(element: DataTypeNode, size?: ExprNode) {
    super(ARRAY_TYPE);
    this.element = element;
    this.size = size;
  }
}
