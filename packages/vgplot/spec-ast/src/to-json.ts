import { stringify as stableStringify } from 'safe-stable-stringify';
import type * as tsg from 'ts-json-schema-generator';

/** Converts a JavaScript value to a JavaScript Object Notation (JSON) string. */
export function toJSON(obj: object, { minify, sortProps }: tsg.Config = {}): string {
  const stringify = sortProps ? stableStringify : JSON.stringify;
  return (minify ? stringify(obj) : stringify(obj, undefined, 2)) ?? '';
}
