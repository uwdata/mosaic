const BY_TYPE = new Set(['MARK', 'SINGLE', 'RIGHT_SEMI', 'RIGHT_ANTI']);

/**
 * Indicate if a join type has no keyword of its own, and so is written
 * `JOIN BY (TYPE type)`.
 * @param type The join type.
 */
export function isJoinByType(type: string): boolean {
  return BY_TYPE.has(type);
}
