import type { IFunction } from "../../abstractions/functions.js";
import type { IError, IObject, IType, IValue } from "../../abstractions/primitives.js";
import { PrimitiveType } from "../../abstractions/primitives.js";
import { Errors } from "../errors.js";
import { numberToString, serialize, textToLiteral } from "../serialization/serializer.js";
import { TypeNames, Types } from "./types.js";

// Values are immutable, so the most common ones with their default expressions are single instances
const shared: { null?: Value; true?: Value; false?: Value; success?: Value } = {};

// The arrays of 64 or more elements made by Value.array (e.g. a series of candles): they never change, so the types
// of their elements can be checked once (argument-template.ts)
const LONG_ARRAY = 64;
const longArrays = new WeakSet<readonly IValue[]>();

/** @internal Whether the array is the raw value of an Array of 64 or more elements made by {@link Value.array}. */
export function isLongValueArray(elements: readonly IValue[]): boolean {
  return longArrays.has(elements);
}

/**
 * Immutable value. Create values with the static factories (`Value.number(5)`, `Value.text("a")`, ...).
 * A value is changed only through the container that stores it. It is frozen only with {@link Value.freezeValues}.
 */
export class Value implements IValue {
  /**
   * Whether every value and every array made by {@link Value.array} is frozen (`false` by default). A value never
   * changes: its properties are `readonly`, the array of an Array is `readonly IValue[]`, and no function of the
   * library changes them. Many values are shared (`null`, `true`, `false`, `SUCCESS`, the elements of `CLOSE`), so a
   * change by the host application would change the results everywhere. Freezing makes such a change throw an
   * exception, but it makes every value slower to create and every operation on an array (`slice`, `some`, a loop)
   * several times slower in V8, so it is meant for tests and debugging. Set it once, before the values are made: it
   * does not change the values that exist.
   */
  static freezeValues = false;

  readonly primitiveType = PrimitiveType.Value;
  // Expression of a Number made by Value.number without one is formatted when it is first read: most numbers
  // computed by a formula are never shown, and formatting every one of them was a large part of the execution time
  #expression: string | undefined;

  constructor(
    readonly raw: unknown,
    readonly type: IType,
    expression: string = "",
  ) {
    this.#expression = expression;
    if (Value.freezeValues) Object.freeze(this);
  }

  get expression(): string {
    return (this.#expression ??= numberToString(this.raw as number));
  }

  get canAccessValue(): boolean {
    return true;
  }

  get canUpdateValue(): IError {
    return Errors.operationError("A value cannot be changed; store it in a variable instead.");
  }

  getValue(): IValue {
    return this;
  }

  setValue(_value: IValue): IError {
    return this.canUpdateValue;
  }

  /** Whether the base type of the value is `base`. */
  is(base: string): boolean {
    return this.type.base === base;
  }

  asBoolean(): boolean | undefined {
    return typeof this.raw === "boolean" ? this.raw : undefined;
  }

  asNumber(): number | undefined {
    return typeof this.raw === "number" ? this.raw : undefined;
  }

  asText(): string | undefined {
    return typeof this.raw === "string" ? this.raw : undefined;
  }

  asError(): IError | undefined {
    return this.type.base === TypeNames.Error ? (this.raw as IError) : undefined;
  }

  asArray(): readonly IValue[] | undefined {
    return this.type.base === TypeNames.Array ? (this.raw as readonly IValue[]) : undefined;
  }

  asObject(): IObject | undefined {
    return this.type.base === TypeNames.Object ? (this.raw as IObject) : undefined;
  }

  asDelegate(): IFunction | undefined {
    return this.type.base === TypeNames.Delegate ? (this.raw as IFunction) : undefined;
  }

  /** Serialization with the default options (docs/standards/core/semantics/serialization.md). */
  toString(): string {
    return serialize(this);
  }

  // Factories

  static null(expression = "null"): Value {
    return expression === "null"
      ? (shared.null ??= new Value(null, Types.Null, expression))
      : new Value(null, Types.Null, expression);
  }

  /** State of a declared variable without a value. It is never the value of an expression. */
  static undefined(expression = ""): Value {
    return new Value(null, Types.Undefined, expression);
  }

  static boolean(value: boolean, expression?: string): Value {
    if (expression === undefined || expression === (value ? "true" : "false")) {
      return value
        ? (shared.true ??= new Value(true, Types.Boolean, "true"))
        : (shared.false ??= new Value(false, Types.Boolean, "false"));
    }
    return new Value(value, Types.Boolean, expression);
  }

  static number(value: number, expression?: string): Value {
    const result = new Value(value, Types.Number, expression);
    if (expression === undefined) result.#expression = undefined;
    return result;
  }

  static text(value: string, expression: string = textToLiteral(value)): Value {
    return new Value(value, Types.Text, expression);
  }

  static error(error: IError, expression = ""): Value {
    return new Value(error, Types.Error, expression);
  }

  /** The `SUCCESS` Error, returned by procedures. */
  static success(expression = ""): Value {
    return expression === ""
      ? (shared.success ??= Value.error(Errors.success()))
      : Value.error(Errors.success(), expression);
  }

  static array(values: Iterable<IValue>, expression = ""): Value {
    const elements = Array.isArray(values) ? values.slice() : [...values];
    if (Value.freezeValues) Object.freeze(elements);
    if (elements.length >= LONG_ARRAY) longArrays.add(elements);
    return new Value(elements, Types.Array, expression);
  }

  /** An Object, optionally of an extended type (e.g. `Stock.Candle`). */
  static object(value: IObject, extendedType?: string, expression = ""): Value {
    const type = extendedType === undefined ? Types.Object : Types.of(TypeNames.Object, extendedType);
    return new Value(value, type, expression);
  }

  static delegate(fn: IFunction, expression: string = fn.name): Value {
    return new Value(fn, Types.Delegate, expression);
  }
}

/** Whether the value is an Error (also `SUCCESS`). */
export function isError(value: IValue): boolean {
  return value.type.base === TypeNames.Error;
}

/** Whether the value is an Error other than `SUCCESS`. */
export function isFailure(value: IValue): boolean {
  return value.type.base === TypeNames.Error && (value.raw as IError).isFailed();
}
