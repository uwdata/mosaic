// oxlint-disable typescript/explicit-module-boundary-types

function formatError(want: string, got: object, extra: string | undefined): string {
  const msg = `Expected an instance of '${want}', but got '${got.constructor.name}'`;
  return extra ? `${msg}\n${extra}` : msg;
}

/** Throw if `value instanceof type` fails. */
export function assertType<T extends abstract new (...args: any) => any>(
  value: any,
  type: T,
  message?: string,
): asserts value is InstanceType<T> {
  if (!(value instanceof type)) {
    throw new TypeError(formatError(type.name, value, message));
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
  throw new TypeError(formatError(types.map((t) => t.name).join(' | '), value, message));
}

export function ensureTypes<Ts extends abstract new (...args: any) => any>(
  value: any,
  types: readonly Ts[],
  message?: string,
): InstanceType<Ts> {
  assertTypes(value, types, message);
  return value;
}

export function assertDefined<T>(value: T | undefined): asserts value is T {
  if (value === undefined) {
    throw new TypeError('Expected a value but got "undefined"');
  }
}

export function ensureDefined<T>(value: T | undefined): T {
  assertDefined(value);
  return value;
}
