const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/**
 * An exact decimal number, held by its digits. Use as the value of a
 * literal for a number that a JavaScript number can not hold as written:
 * 1.50 (the scale is part of a DECIMAL's type) or a number of more than
 * 17 significant digits.
 */
export class Decimal {
  /** The digits as written: an optional sign, digits, and at most one decimal point. */
  readonly text: string;

  /**
   * Instantiate a decimal value.
   * @param text The digits of the number, such as '1.50' or '-.5'.
   *  Anything other than an optional sign, digits and at most one
   *  decimal point is an error; exponents are not accepted.
   */
  constructor(text: string) {
    if (typeof text !== 'string' || !DECIMAL.test(text)) {
      throw new Error(`Not a decimal number: ${JSON.stringify(text)}`);
    }
    this.text = text;
  }

  /** The digits as written. */
  toString() {
    return this.text;
  }

  /** The nearest JavaScript number, for arithmetic that may be approximate. */
  valueOf() {
    return Number(this.text);
  }
}
