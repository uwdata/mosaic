import { CastNode } from '../ast/cast.js';
import type { DataTypeNode } from '../ast/type.js';
import type { ExprValue } from '../types.js';
import { asNode } from '../util/ast.js';

/**
 * Perform a type cast.
 * @param expr The expression to type cast.
 * @param type The type to cast to: a type node, or a string that is
 *  written to the query as-is.
 */
export function cast(expr: ExprValue, type: string | DataTypeNode) {
  return new CastNode(asNode(expr), type);
}

/**
 * Cast an expression to a 32-bit integer type.
 * @param expr The expression to type cast.
 */
export function int32(expr: ExprValue) {
  return cast(expr, 'INTEGER');
}

/**
 * Cast an expression to a 32-bit floating point number type.
 * @param expr The expression to type cast.
 */
export function float32(expr: ExprValue) {
  return cast(expr, 'FLOAT');
}

/**
 * Cast an expression to a 64-bit floating point number type.
 * @param expr The expression to type cast.
 */
export function float64(expr: ExprValue) {
  return cast(expr, 'DOUBLE');
}

/**
 * Perform a type cast that returns NULL if the cast fails.
 * @param expr The expression to type cast.
 * @param type The type to cast to: a type node, or a string that is
 *  written to the query as-is.
 */
export function tryCast(expr: ExprValue, type: string | DataTypeNode) {
  return new CastNode(asNode(expr), type, true);
}
