import { PlaceholderNode } from '../ast/placeholder.js';

/**
 * Create a placeholder for a prepared statement parameter, as in `$1` or
 * `$name`. The value is given when the query is run, and is not part of
 * the query text. A query may use numbered or named parameters, not both.
 * @param param The 1-based position of a numbered parameter,
 *  or the name of a named parameter.
 */
export function placeholder(param: number | string) {
  if (typeof param === 'number' && !(Number.isSafeInteger(param) && param > 0)) {
    throw new Error(`A parameter position must be a positive integer: ${param}`);
  }
  return new PlaceholderNode(param);
}
