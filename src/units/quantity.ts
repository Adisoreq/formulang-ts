/**
 * Quantities (docs/standards/units/README.md#quantities): values of the extended type `Units.Quantity`.
 *
 * @module
 */
import type { IObject, IValue } from "../abstractions/primitives.js";
import type { IContext } from "../abstractions/structures.js";
import { Errors, FlObject, TypeNames, Types, Value, numberToString } from "../core/index.js";
import { convert } from "./conversion.js";
import { type UnitExpression, UnitProblem, UnitProblemKind, type UnitSystem } from "./expression.js";
import { unitSystem } from "./custom-units.js";
import { QUANTITY_TYPE } from "./names.js";

/** The type of the arguments of a quantity: `Object` with the extended type `Units.Quantity`. */
export const QuantityType = Types.of(TypeNames.Object, QUANTITY_TYPE);

/** A quantity read from its value: the number and the parsed unit. */
export interface Quantity {
  readonly value: number;
  readonly unit: UnitExpression;
}

export const operationError = (message: string): IValue => Value.error(Errors.operationError(message));

/** Whether the value is a quantity. */
export function isQuantity(value: IValue): boolean {
  return value.type.base === TypeNames.Object && value.type.extended === QUANTITY_TYPE;
}

/** The value of a quantity `{ value, unit }`, the unit in the canonical form. */
export function quantityValue(value: number, unit: string): IValue {
  const object = new FlObject();
  object.initVariable("value", Value.number(value));
  object.initVariable("unit", Value.text(unit));
  return Value.object(object, QUANTITY_TYPE);
}

/** The units of the environment of the execution. */
export function systemOf(context: IContext): UnitSystem {
  return unitSystem(context.environment);
}

/**
 * Reads a quantity, or gives the Error of a quantity whose unit is not valid (a quantity of the host application
 * with a unit it does not define).
 */
export function readQuantity(value: IValue, system: UnitSystem): Quantity | IValue {
  const object = value.raw as IObject;
  const number = object.getProperty("value")?.getValue();
  const unit = object.getProperty("unit")?.getValue();
  if (number?.type.base !== TypeNames.Number || unit?.type.base !== TypeNames.Text) {
    return operationError(`The ${QUANTITY_TYPE} has no Number "value" and Text "unit".`);
  }
  const expression = parseUnit(unit.raw as string, system);
  return isUnit(expression) ? { value: number.raw as number, unit: expression } : expression;
}

/** Whether the result of {@link parseUnit} or {@link readQuantity} is not an Error. */
export function isUnit(value: UnitExpression | IValue): value is UnitExpression {
  return !("raw" in value);
}

export function isRead(value: Quantity | IValue): value is Quantity {
  return !("raw" in value);
}

/**
 * The parsed unit expression of a text, or its Error: an `OPERATION_ERROR` of a text that is not a valid unit
 * expression, an `UNKNOWN_SYMBOL_ERROR` of a symbol that is not defined.
 *
 * @param value The number of a unit literal or of `QTY`, for the message of a symbol after `/` (`10m / x`).
 */
export function parseUnit(text: string, system: UnitSystem, value?: number | null): UnitExpression | IValue {
  const result = system.parse(text);
  if (!(result instanceof UnitProblem)) return result;
  if (result.kind !== UnitProblemKind.unknown) return operationError(result.message);
  let message = result.message;
  if (result.beforeSlash !== undefined) {
    const number = typeof value === "number" ? numberToString(value) : "";
    message += ` To divide by ${result.symbol}, write "${number}${result.beforeSlash} / ${result.symbol}".`;
  }
  return Value.error(Errors.unknownSymbolError(message));
}

/**
 * The result of a computation in a unit expression: a quantity, or the Number converted to `""` if the expression has
 * no dimension (docs/standards/units/README.md#dimensionless-results); an `OPERATION_ERROR` if it is not finite.
 */
export function result(name: string, value: number, unit: UnitExpression, system: UnitSystem): IValue {
  if (unit.dimensionless) {
    const number = convert(value, unit, system.parse("") as UnitExpression);
    return Number.isFinite(number) ? Value.number(number) : notFinite(name);
  }
  return Number.isFinite(value) ? quantityValue(value, unit.canonical) : notFinite(name);
}

export const notFinite = (name: string): IValue => operationError(`${name}: the result is not a finite number.`);
