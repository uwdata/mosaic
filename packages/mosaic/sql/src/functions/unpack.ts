import type { ExprValue } from '../types.js';
import { UnpackNode } from '../ast/unpack.js';
import { asNode } from '../util/ast.js';

/**
 * Create an UNPACK expression, which spreads the entries of its argument
 * into the function arguments or list literal that contains it, as in
 * `[UNPACK(COLUMNS(*) + 1)]`. DuckDB requires the argument to contain a
 * COLUMNS or star expression. To unpack a COLUMNS expression alone, the
 * `unpack` flag of `columns` writes the shorter `*COLUMNS(...)`.
 * @param expr The expression to unpack. A string is a column name.
 */
export function unpack(expr: ExprValue) {
  return new UnpackNode(asNode(expr));
}
