// TODO: handle case where identifiers are already quoted?
export function parseIdentifier(id: string) {
  return id.split('.');
}

export function quoteIdentifier(value: string) {
  // escape double quotes if they occur in identifier
  return `"${value.replaceAll('"', '""')}"`;
}

export function unquote(s?: string) {
  return s && isDoubleQuoted(s) ? s.slice(1, -1) : s;
}

function isDoubleQuoted(s: string) {
  return s[0] === '"' && s[s.length-1] === '"';
}

const PLAIN_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Indicate if a name is a plain identifier: letters, digits and
 * underscores, not starting with a digit.
 * @param name The name to test.
 */
export function isPlainIdentifier(name: string) {
  return PLAIN_IDENTIFIER.test(name);
}

/**
 * Write a name unquoted if it can be read back that way, and in double
 * quotes otherwise. A name is quoted unless it is a plain identifier and
 * the provided test does not reject it (for example as a reserved word).
 * @param name The name to write.
 * @param mustQuote A test for plain identifiers that need quotes.
 */
export function quoteIfNeeded(name: string, mustQuote: (lowercase: string) => boolean) {
  return isPlainIdentifier(name) && !mustQuote(name.toLowerCase())
    ? name
    : quoteIdentifier(name);
}
