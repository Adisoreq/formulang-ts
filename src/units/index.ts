/**
 * The Units extension standard (Units 1.0): quantities (`Units.Quantity`) with units of measure, unit literals
 * (`250cm`, `100km/h`), dimensions carried through the arithmetic, conversions, temperatures and the custom units of
 * the host application (`CUSTOM_UNITS`).
 *
 * ```ts
 * import { Environment } from "formulang-ts";
 * import { registerUnits } from "formulang-ts/units";
 *
 * const environment = Environment.create();
 * registerUnits(environment);
 * ```
 *
 * @packageDocumentation
 */
export {
  CUSTOM_UNITS,
  QUANTITY_TYPE,
  UNITS_IDENTIFIER,
  UNITS_REQUIRED_CORE,
  UnitsFunctionNames,
  UnitsWarningCode,
} from "./names.js";
export { UnitsStandard, registerUnits } from "./standard.js";
export {
  BINARY_PREFIXES,
  CATALOG,
  SI_PREFIXES,
  type Dimension,
  type UnitDefinition,
  sameDimension,
} from "./catalog.js";
export { type Factor, UnitExpression, UnitProblem, UnitProblemKind, UnitSystem } from "./expression.js";
export { convert, powerOfTen } from "./conversion.js";
export { checkCustomUnits, readCustomUnits, unitSystem, type CustomUnits } from "./custom-units.js";
export { QuantityType, isQuantity, quantityValue } from "./quantity.js";
export { createUnitsFunctions } from "./functions.js";
