import { LiteralNode } from '../ast/literal.js';
import { VerbatimNode } from '../ast/verbatim.js';
import type { LiteralValue } from '../types.js';
import { Decimal } from '../util/decimal.js';

/**
 * Return a SQL AST node for a literal value. The supported types are
 * null, string, number, bigint, boolean, Date, RegExp, and Decimal.
 * Otherwise, the input value will be directly coerced to a string.
 * @param value The literal value.
 */
export function literal(value: LiteralValue | unknown) {
  // TODO @dangotbanned: Remove `unknown` after (https://github.com/uwdata/mosaic/pull/1483)
  return new LiteralNode(value);
}

/**
 * Return a SQL AST node for an exact decimal literal, such as 1.50.
 * Unlike a JavaScript number, the literal keeps every digit as written.
 * @param text The digits of the number: an optional sign, digits and at
 *  most one decimal point.
 */
export function decimal(text: string) {
  return new LiteralNode(new Decimal(text));
}

/**
 * Return a SQL AST node for verbatim string content.
 * @param value The verbatim value.
 * @param hint A type hint for analyzing verbatim content.
 */
export function verbatim(value: string, hint?: string) {
  return new VerbatimNode(value, hint);
}
