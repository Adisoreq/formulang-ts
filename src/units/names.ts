/**
 * Names of the Units standard, shared by its modules.
 *
 * @module
 */

/** Identifier of the implemented version of the Units standard. */
export const UNITS_IDENTIFIER = "units-1.0";

/** Required version of the Core standard, in the `REQUIRE` format. */
export const UNITS_REQUIRED_CORE = "core-1.3+";

/** The extended type of a quantity (docs/standards/units/types/Quantity.md). */
export const QUANTITY_TYPE = "Units.Quantity";

/** The environment constant of the custom units of the host application. */
export const CUSTOM_UNITS = "CUSTOM_UNITS";

/** Names of the functions of the Units standard. */
export const UnitsFunctionNames = {
  qty: "QTY",
  convert: "CONVERT",
  isQty: "ISQTY",
  compatible: "COMPATIBLE",
  equiv: "EQUIV",
} as const;

/** Codes of the warnings of the Units standard (docs/standards/units/README.md#warnings). */
export const UnitsWarningCode = {
  /** An operand of `==`, `!=` or `<>` is a unit literal. */
  QuantityEquality: "QUANTITY_EQUALITY",
} as const;
