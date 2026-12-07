/**
 * The overloads that Units adds to the Core functions (docs/standards/units/README.md#arithmetic,
 * #comparisons, #aggregates), checked after the overloads these functions have.
 *
 * @module
 */
import type { IFunction, IFunctionOverload } from "../abstractions/functions.js";
import type { IValue } from "../abstractions/primitives.js";
import type { IContext } from "../abstractions/structures.js";
import {
  ArgumentTemplate,
  type FunctionImplementation,
  FunctionOverload,
  type OverloadGuard,
  TypeNames,
  Types,
  Value,
} from "../core/index.js";
import { sameDimension } from "./catalog.js";
import { convert } from "./conversion.js";
import { type Factor, UnitExpression } from "./expression.js";
import {
  type Quantity,
  QuantityType,
  isQuantity,
  isRead,
  notFinite,
  operationError,
  quantityValue,
  readQuantity,
  result,
  systemOf,
} from "./quantity.js";

const quantity = (name: string): ArgumentTemplate => ArgumentTemplate.of(name, QuantityType);
const number = (name: string): ArgumentTemplate => ArgumentTemplate.of(name, Types.Number);
const nothing = (name: string): ArgumentTemplate => ArgumentTemplate.of(name, Types.Null);

const overload = (templates: ArgumentTemplate[], implementation: FunctionImplementation, guard?: OverloadGuard) =>
  new FunctionOverload(templates, implementation, guard);

/** Reads the quantity arguments (at the given positions) and computes the result, or returns the Error of one. */
function withQuantities(
  positions: readonly number[],
  compute: (quantities: Quantity[], args: readonly IValue[], context: IContext) => IValue,
): FunctionImplementation {
  return (args, context) => {
    const system = systemOf(context);
    const quantities: Quantity[] = [];
    for (const position of positions) {
      const read = readQuantity(args[position]!, system);
      if (!isRead(read)) return read;
      quantities.push(read);
    }
    return compute(quantities, args, context);
  };
}

const differentDimensions = (name: string): IValue =>
  operationError(`${name}: the quantities have different dimensions.`);
const withNumber = (name: string): IValue =>
  operationError(`${name}: a Number has no dimension, so it cannot be combined with a quantity; use QTY.`);
const offsetUnit = (name: string): IValue =>
  operationError(`${name}: a temperature in C or F cannot be multiplied, divided or raised to a power; use K.`);

// Addition and subtraction

/** `ADD` and `SUB` (docs/standards/units/README.md#addition-and-subtraction). */
export function additionOverloads(name: string, sign: 1 | -1): IFunctionOverload[] {
  return [
    overload(
      [quantity("a"), quantity("b")],
      withQuantities([0, 1], ([a, b], _args, context) => {
        if (!sameDimension(a!.unit.dimension, b!.unit.dimension)) return differentDimensions(name);
        const converted = convert(b!.value, b!.unit, a!.unit, true);
        return result(name, a!.value + sign * converted, a!.unit, systemOf(context));
      }),
    ),
    overload([quantity("a"), nothing("b")], () => Value.null()),
    overload([nothing("a"), quantity("b")], () => Value.null()),
    overload([quantity("a"), number("b")], () => withNumber(name)),
    overload([number("a"), quantity("b")], () => withNumber(name)),
  ];
}

// Multiplication and division

/** The factors of the expression with every exponent multiplied by `power`. */
const scaled = (unit: UnitExpression, power: number): Factor[] =>
  unit.factors.map((f) => ({ ...f, exponent: f.exponent * power }));

/** `MUL` and `DIV` (docs/standards/units/README.md#multiplication-and-division). */
export function productOverloads(name: string, divide: boolean): IFunctionOverload[] {
  const zero = (): IValue => operationError(`${name}: division by 0.`);
  return [
    // 1. Two quantities
    overload(
      [quantity("a"), quantity("b")],
      withQuantities([0, 1], ([a, b], _args, context) => {
        if (a!.unit.isOffsetUnit || b!.unit.isOffsetUnit) return offsetUnit(name);
        const system = systemOf(context);
        // Matching factors: a factor of b takes the symbol of the first factor of a of the same dimension
        const matched: Factor[] = b!.unit.factors.map((factor) => {
          const match = a!.unit.factors.find(
            (f) => f.symbol !== factor.symbol && sameDimension(f.unit.dimension, factor.unit.dimension),
          );
          return match === undefined ? factor : { ...factor, symbol: match.symbol, unit: match.unit };
        });
        const target = UnitExpression.of(matched);
        const value = convert(b!.value, b!.unit, target);
        if (divide && value === 0) return zero();
        const unit = UnitExpression.of([...a!.unit.factors, ...scaled(target, divide ? -1 : 1)]);
        return result(name, divide ? a!.value / value : a!.value * value, unit, system);
      }),
    ),
    // 2. A quantity and a Number
    overload(
      [quantity("a"), number("b")],
      withQuantities([0], ([a], args, context) => {
        const b = args[1]!.raw as number;
        if (divide && b === 0) return zero();
        return result(name, divide ? a!.value / b : a!.value * b, a!.unit, systemOf(context));
      }),
    ),
    // 3. A Number and a quantity
    overload(
      [number("a"), quantity("b")],
      withQuantities([1], ([b], args, context) => {
        const a = args[0]!.raw as number;
        if (!divide) return result(name, a * b!.value, b!.unit, systemOf(context));
        if (b!.unit.isOffsetUnit) return offsetUnit(name);
        if (b!.value === 0) return zero();
        return result(name, a / b!.value, UnitExpression.of(scaled(b!.unit, -1)), systemOf(context));
      }),
    ),
    // 4. and 5. null
    overload([quantity("a"), nothing("b")], () => Value.null()),
    overload([nothing("a"), quantity("b")], () => Value.null()),
  ];
}

// Sign and rounding

/** `NEG` and `ABS`: the value of the function in the same unit. */
export function signOverloads(compute: (value: number) => number): IFunctionOverload[] {
  return [
    overload(
      [quantity("num")],
      withQuantities([0], ([q]) => quantityValue(compute(q!.value), q!.unit.canonical)),
    ),
  ];
}

/** Calls a Core function with Numbers and gives its Number, or its Error. */
function coreNumber(core: IFunction, args: readonly IValue[], context: IContext): number | IValue {
  const value = core.invoke(args, context);
  return value.type.base === TypeNames.Number ? (value.raw as number) : value;
}

/** `ROUND(number <Units.Quantity>, precision? <Number>)`: rounded in its own unit. */
export function roundOverloads(core: IFunction): IFunctionOverload[] {
  return [
    overload(
      [quantity("number"), ArgumentTemplate.of("precision", Types.Number, { optional: true })],
      withQuantities([0], ([q], args, context) => {
        const rounded = coreNumber(core, [Value.number(q!.value), ...args.slice(1)], context);
        if (typeof rounded !== "number") return rounded;
        return result(core.name, rounded, q!.unit, systemOf(context));
      }),
    ),
  ];
}

// Powers and roots

/**
 * The unit of a power of the quantity (docs/standards/units/README.md#powers-and-roots, steps 1 and 2), or its
 * `OPERATION_ERROR`. The unit is checked before the value is computed.
 */
function poweredUnit(name: string, q: Quantity, exponent: number): UnitExpression | IValue {
  if (q.unit.isOffsetUnit) return offsetUnit(name);
  const factors = scaled(q.unit, exponent);
  if (factors.some((f) => !Number.isInteger(f.exponent))) {
    return operationError(`${name}: the exponents of the unit "${q.unit.canonical}" would not be whole numbers.`);
  }
  return UnitExpression.of(factors);
}

/** `POW(base <Units.Quantity>, exp <Number>)`. @param core The Core `POW`. */
export function powerOverloads(core: IFunction): IFunctionOverload[] {
  return [
    overload(
      [quantity("base"), number("exp")],
      withQuantities([0], ([q], args, context) => {
        const unit = poweredUnit(core.name, q!, args[1]!.raw as number);
        if (!(unit instanceof UnitExpression)) return unit;
        const value = coreNumber(core, [Value.number(q!.value), args[1]!], context);
        return typeof value === "number" ? result(core.name, value, unit, systemOf(context)) : value;
      }),
    ),
  ];
}

/** `SQRT(num <Units.Quantity>)`: like `POW(num, 0.5)`. @param core The Core `SQRT`. */
export function rootOverloads(core: IFunction): IFunctionOverload[] {
  return [
    overload(
      [quantity("num")],
      withQuantities([0], ([q], _args, context) => {
        const unit = poweredUnit(core.name, q!, 0.5);
        if (!(unit instanceof UnitExpression)) return unit;
        const value = coreNumber(core, [Value.number(q!.value)], context);
        return typeof value === "number" ? result(core.name, value, unit, systemOf(context)) : value;
      }),
    ),
  ];
}

// Comparisons

/** `LES`, `LEQ`, `GRE`, `GEQ` (docs/standards/units/README.md#comparisons). */
export function comparisonOverloads(name: string, compare: (a: number, b: number) => boolean): IFunctionOverload[] {
  return [
    overload(
      [quantity("a"), quantity("b")],
      withQuantities([0, 1], ([a, b]) => {
        if (!sameDimension(a!.unit.dimension, b!.unit.dimension)) return differentDimensions(name);
        return Value.boolean(compare(a!.value, convert(b!.value, b!.unit, a!.unit)));
      }),
    ),
    overload([quantity("a"), nothing("b")], () => Value.boolean(false)),
    overload([nothing("a"), quantity("b")], () => Value.boolean(false)),
    overload([quantity("a"), number("b")], () => withNumber(name)),
    overload([number("a"), quantity("b")], () => withNumber(name)),
  ];
}

// Aggregates

type Aggregate = "MIN" | "MAX" | "SUM" | "AVG";

/** A non-empty Array of quantities and `null`, with at least one quantity (rule 1 of the aggregates). */
const quantityArray: OverloadGuard = (args) => {
  const elements = args[0]!.raw as readonly IValue[];
  let found = false;
  for (const element of elements) {
    if (isQuantity(element)) found = true;
    else if (element.type.base !== TypeNames.Null) return false;
  }
  return found;
};

function aggregate(name: Aggregate, elements: readonly IValue[], context: IContext): IValue {
  // 2.
  if (elements.some((e) => e.type.base === TypeNames.Null)) return Value.null();
  const system = systemOf(context);
  const quantities: Quantity[] = [];
  for (const element of elements) {
    const read = readQuantity(element, system);
    if (!isRead(read)) return read;
    quantities.push(read);
  }
  // 3. and 4.
  const unit = quantities[0]!.unit;
  if (quantities.some((q) => !sameDimension(q.unit.dimension, unit.dimension))) return differentDimensions(name);
  const values = quantities.map((q) => convert(q.value, q.unit, unit));
  // 5.
  if (name === "MIN" || name === "MAX") {
    let best = 0;
    for (let i = 1; i < values.length; i++) {
      if (name === "MIN" ? values[i]! < values[best]! : values[i]! > values[best]!) best = i;
    }
    return elements[best]!;
  }
  let sum = 0;
  for (const value of values) sum += value;
  if (!Number.isFinite(sum)) return notFinite(name);
  return result(name, name === "SUM" ? sum : sum / values.length, unit, system);
}

/** `MIN`, `MAX` (2 or more quantities, or an Array), `SUM` and `AVG` (an Array). */
export function aggregateOverloads(name: Aggregate): IFunctionOverload[] {
  const array = overload(
    [ArgumentTemplate.of("quantities", Types.Array)],
    (args, context) => aggregate(name, args[0]!.raw as readonly IValue[], context),
    quantityArray,
  );
  if (name === "SUM" || name === "AVG") return [array];
  return [
    overload(
      [
        quantity("a"),
        quantity("b"),
        ArgumentTemplate.of("quantities", QuantityType, { multiple: true, optional: true }),
      ],
      (args, context) => aggregate(name, args, context),
    ),
    array,
  ];
}
