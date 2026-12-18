// oxlint-disable typescript/explicit-module-boundary-types
/** Throw if `value instanceof type` fails. */
export function assertType<T extends abstract new (...args: any) => any>(
  value: any,
  type: T,
  message?: string,
): asserts value is InstanceType<T> {
  if (!(value instanceof type)) {
    const msg =
      message ?? `Expected an instance of '${type.name}', but got '${value.constructor.name}'`;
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

export function assertTypes<Ts extends abstract new (...args: any) => any>(
  value: any,
  types: readonly Ts[],
  message?: string,
): asserts value is InstanceType<Ts> {
  if (types.some((type) => value instanceof type)) {
    return;
  }
  const msg =
    message ??
    `Expected an instance of '${types.map((t) => t.name).join(' | ')}', but got '${value.constructor.name}'`;
  throw new TypeError(msg);
}
