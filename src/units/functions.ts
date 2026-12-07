/**
 * The functions of the Units standard (docs/standards/units/README.md#built-in-functions).
 *
 * @module
 */
import type { IValue } from "../abstractions/primitives.js";
import { FunctionType } from "../abstractions/primitives.js";
import type { IContext } from "../abstractions/structures.js";
import { ArgumentTemplate, FlFunction, FunctionOverload, TypeNames, Types, Value } from "../core/index.js";
import { type Dimension, sameDimension } from "./catalog.js";
import { convert } from "./conversion.js";
import type { UnitExpression } from "./expression.js";
import { UnitsFunctionNames as Names } from "./names.js";
import {
  QuantityType,
  isQuantity,
  isRead,
  isUnit,
  notFinite,
  operationError,
  parseUnit,
  quantityValue,
  readQuantity,
  result,
  systemOf,
} from "./quantity.js";

function fn(name: string, ...overloads: FunctionOverload[]): FlFunction {
  return new FlFunction(name, overloads, FunctionType.Function, { sideEffectFree: true });
}

const isNull = (value: IValue): boolean => value.type.base === TypeNames.Null;
const text = (name: string): ArgumentTemplate => ArgumentTemplate.of(name, Types.Text);

/** `QTY(value, unit)`: docs/standards/units/functions/QTY.md */
function qty(): FlFunction {
  return fn(
    Names.qty,
    new FunctionOverload(
      [ArgumentTemplate.of("value", Types.Number, { nullable: true }), text("unit")],
      (args, context) => {
        const value = isNull(args[0]!) ? null : (args[0]!.raw as number);
        const system = systemOf(context);
        // 1. The unit is checked before a null value
        const unit = parseUnit(args[1]!.raw as string, system, value);
        if (!isUnit(unit)) return unit;
        // 2. - 5.
        if (value === null) return Value.null();
        return result(Names.qty, value, unit, system);
      },
    ),
  );
}

/** `CONVERT(quantity, unit)`, `CONVERT(number, from, to)`: docs/standards/units/functions/CONVERT.md */
function convertFunction(): FlFunction {
  const differentDimensions = (): IValue =>
    operationError("CONVERT: the units have different dimensions, so the value cannot be converted.");
  return fn(
    Names.convert,
    new FunctionOverload(
      [ArgumentTemplate.of("quantity", QuantityType, { nullable: true }), text("unit")],
      (args, context) => {
        const system = systemOf(context);
        const unit = parseUnit(args[1]!.raw as string, system);
        if (!isUnit(unit)) return unit;
        if (isNull(args[0]!)) return Value.null();
        const q = readQuantity(args[0]!, system);
        if (!isRead(q)) return q;
        if (!sameDimension(unit.dimension, q.unit.dimension)) return differentDimensions();
        const value = convert(q.value, q.unit, unit);
        return Number.isFinite(value) ? quantityValue(value, unit.canonical) : notFinite(Names.convert);
      },
    ),
    new FunctionOverload(
      [ArgumentTemplate.of("number", Types.Number, { nullable: true }), text("from"), text("to")],
      (args, context) => {
        const system = systemOf(context);
        const from = parseUnit(args[1]!.raw as string, system);
        if (!isUnit(from)) return from;
        const to = parseUnit(args[2]!.raw as string, system);
        if (!isUnit(to)) return to;
        if (isNull(args[0]!)) return Value.null();
        if (!sameDimension(from.dimension, to.dimension)) return differentDimensions();
        const value = convert(args[0]!.raw as number, from, to);
        return Number.isFinite(value) ? Value.number(value) : notFinite(Names.convert);
      },
    ),
  );
}

/** `ISQTY(value)`: docs/standards/units/functions/ISQTY.md. An Error argument is returned. */
function isQty(): FlFunction {
  return fn(
    Names.isQty,
    new FunctionOverload([ArgumentTemplate.any("value")], (args) =>
      args[0]!.type.base === TypeNames.Error ? args[0]! : Value.boolean(isQuantity(args[0]!)),
    ),
  );
}

/** The dimension of a quantity, a Number (none) or a unit expression, or the Error of an argument. */
function dimensionOf(value: IValue, context: IContext): Dimension | IValue {
  const system = systemOf(context);
  if (value.type.base === TypeNames.Number) return new Map();
  if (value.type.base === TypeNames.Text) {
    const unit = parseUnit(value.raw as string, system);
    return isUnit(unit) ? unit.dimension : unit;
  }
  const q = readQuantity(value, system);
  return isRead(q) ? q.unit.dimension : q;
}

const isDimension = (value: Dimension | IValue): value is Dimension => value instanceof Map;

/** `COMPATIBLE(a, b)`: docs/standards/units/functions/COMPATIBLE.md */
function compatible(): FlFunction {
  const argument = (name: string): ArgumentTemplate =>
    ArgumentTemplate.oneOf(name, [QuantityType, Types.Number, Types.Text], { nullable: true });
  return fn(
    Names.compatible,
    new FunctionOverload([argument("a"), argument("b")], (args, context) => {
      // 1. Every Text is parsed first, with its errors
      const dimensions: (Dimension | IValue | null)[] = [];
      for (const arg of args) {
        if (isNull(arg)) {
          dimensions.push(null);
          continue;
        }
        const dim = dimensionOf(arg, context);
        if (!isDimension(dim)) return dim;
        dimensions.push(dim);
      }
      // 2. - 4.
      const [a, b] = dimensions as (Dimension | null)[];
      return Value.boolean(a !== null && b !== null && sameDimension(a!, b!));
    }),
  );
}

/** A value in the unit of `a`: the quantity or the Number. */
interface Operand {
  readonly value: number;
  readonly unit: UnitExpression | undefined;
}

/** `EQUIV(a, b, tolerance?)`: docs/standards/units/functions/EQUIV.md */
function equiv(): FlFunction {
  const operand = (name: string, nullable: boolean, optional = false): ArgumentTemplate =>
    ArgumentTemplate.oneOf(name, [QuantityType, Types.Number], { nullable, optional });
  return fn(
    Names.equiv,
    new FunctionOverload(
      [operand("a", true), operand("b", true), operand("tolerance", false, true)],
      (args, context) => {
        // 1.
        if (isNull(args[0]!) || isNull(args[1]!)) return Value.boolean(false);
        const system = systemOf(context);
        const read = (value: IValue): Operand | IValue => {
          if (value.type.base === TypeNames.Number) return { value: value.raw as number, unit: undefined };
          return readQuantity(value, system);
        };
        const isOperand = (value: Operand | IValue): value is Operand => !("raw" in value);
        const a = read(args[0]!);
        if (!isOperand(a)) return a;
        const b = read(args[1]!);
        if (!isOperand(b)) return b;
        const none: Dimension = new Map();
        // 2.
        if (!sameDimension(a.unit?.dimension ?? none, b.unit?.dimension ?? none)) return Value.boolean(false);
        // 3. The tolerance in the unit of a
        let t = 0;
        if (args[2] !== undefined) {
          const tolerance = read(args[2]);
          if (!isOperand(tolerance)) return tolerance;
          if (tolerance.unit === undefined) {
            t = tolerance.value;
          } else {
            if (a.unit === undefined || !sameDimension(tolerance.unit.dimension, a.unit.dimension)) {
              return operationError("EQUIV: the tolerance has a dimension other than the dimension of a.");
            }
            t = convert(tolerance.value, tolerance.unit, a.unit, true);
          }
          if (t < 0) return operationError("EQUIV: the tolerance is negative.");
        }
        // 4. and 5.
        const bValue = a.unit === undefined || b.unit === undefined ? b.value : convert(b.value, b.unit, a.unit);
        return Value.boolean(Math.abs(a.value - bValue) <= t);
      },
    ),
  );
}

/** Every function of the Units standard. */
export function createUnitsFunctions(): FlFunction[] {
  return [qty(), convertFunction(), isQty(), compatible(), equiv()];
}
