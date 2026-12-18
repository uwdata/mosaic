/** Throw if `value instanceof type` fails. */
export function assertType<T extends abstract new (...args: any) => any>(
  value: unknown,
  type: T,
  message?: string,
): asserts value is InstanceType<T> {
  if (!(value instanceof type)) {
    const msg = message ?? `Expected an instance of '${type.name}', but got '${value}'`;
    throw new TypeError(msg);
  }
}

/**
 * Throw if `value instanceof type` fails, returning the narrowed `value`.
 *
 * Like {@link assertType}, but supports chaining from the result.
 */
export function ensureType<T extends abstract new (...args: any) => any>(
  value: unknown,
  type: T,
  message?: string,
): InstanceType<T> {
  assertType(value, type, message);
  return value;
}
