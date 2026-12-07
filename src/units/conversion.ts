/**
 * The conversion of a value between two unit expressions with the same dimension, step by step as specified by
 * docs/standards/units/README.md#conversion.
 *
 * @module
 */
import type { UnitExpression } from "./expression.js";

/** `10^n`: the floating-point number nearest to the power of ten (exact for `n <= 22`). */
export function powerOfTen(n: number): number {
  return Number(`1e${n}`);
}

/**
 * Converts `value` from the unit expression `from` to `to` (with the same dimension). A **difference conversion**
 * (`difference`) ignores the offsets of the temperatures. The result may be infinite; the caller checks it.
 */
export function convert(value: number, from: UnitExpression, to: UnitExpression, difference = false): number {
  // 1.
  let s = value + (difference ? 0 : from.offset);
  // 2.
  s = (s * from.coefficient) / to.coefficient;
  // 3.
  const d = from.exponent - to.exponent;
  if (d > 0) s = s * powerOfTen(d);
  else if (d < 0) s = s / powerOfTen(-d);
  // 4.
  return s - (difference ? 0 : to.offset);
}
