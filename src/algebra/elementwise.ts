/**
 * The element-wise arithmetic of Algebra (docs/standards/algebra/README.md#element-wise-arithmetic): overloads of
 * `ADD`, `SUB`, `MUL`, `DIV` and `NEG` for Arrays, added after the Core overloads.
 *
 * @module
 */
import type { IFunction, IFunctionOverload } from "../abstractions/functions.js";
import type { IValue } from "../abstractions/primitives.js";
import type { IContext } from "../abstractions/structures.js";
import { ArgumentTemplate, Errors, FunctionOverload, TypeNames, Types, Value } from "../core/index.js";
import { arrayElements, isScalar } from "./shape.js";

const operationError = (message: string): IValue => Value.error(Errors.operationError(message));

function elementError(name: string, position: number): IValue {
  return operationError(
    `${name}: the elements at the position ${position} are neither two Arrays nor two Numbers or null.`,
  );
}

/**
 * The overloads of a binary function **F** (`ADD`, `SUB`, `MUL`, `DIV`) for Arrays.
 *
 * @param core The function before the overloads are added: it computes a pair of Numbers or `null`.
 */
export function elementwiseOverloads(core: IFunction): IFunctionOverload[] {
  const name = core.name;
  // Overload A: Array and Array
  const pair = (a: readonly IValue[], b: readonly IValue[], context: IContext): IValue => {
    if (a.length !== b.length) {
      return operationError(`${name}: the arrays have different lengths (${a.length} and ${b.length}).`);
    }
    const result: IValue[] = [];
    for (let k = 0; k < a.length; k++) {
      const x = a[k]!;
      const y = b[k]!;
      const xs = arrayElements(x);
      const ys = arrayElements(y);
      let element: IValue;
      if (xs !== undefined && ys !== undefined) element = pair(xs, ys, context);
      else if (isScalar(x) && isScalar(y)) element = core.invoke([x, y], context);
      else return elementError(name, k);
      if (element.type.base === TypeNames.Error) return element;
      result.push(element);
    }
    return Value.array(result);
  };
  // Overloads B and C: an Array and a scalar, on either side
  const withScalar = (array: readonly IValue[], scalar: IValue, scalarFirst: boolean, context: IContext): IValue => {
    const result: IValue[] = [];
    for (let k = 0; k < array.length; k++) {
      const x = array[k]!;
      const xs = arrayElements(x);
      let element: IValue;
      if (xs !== undefined) element = withScalar(xs, scalar, scalarFirst, context);
      else if (isScalar(x)) element = core.invoke(scalarFirst ? [scalar, x] : [x, scalar], context);
      else return operationError(`${name}: the element at the position ${k} is neither an Array, a Number nor null.`);
      if (element.type.base === TypeNames.Error) return element;
      result.push(element);
    }
    return Value.array(result);
  };
  const array = (argument: string): ArgumentTemplate => ArgumentTemplate.of(argument, Types.Array);
  const scalar = (argument: string): ArgumentTemplate =>
    ArgumentTemplate.of(argument, Types.Number, { nullable: true });
  return [
    new FunctionOverload([array("a"), array("b")], (args, context) =>
      pair(args[0]!.raw as readonly IValue[], args[1]!.raw as readonly IValue[], context),
    ),
    new FunctionOverload([array("a"), scalar("b")], (args, context) =>
      withScalar(args[0]!.raw as readonly IValue[], args[1]!, false, context),
    ),
    new FunctionOverload([scalar("a"), array("b")], (args, context) =>
      withScalar(args[1]!.raw as readonly IValue[], args[0]!, true, context),
    ),
  ];
}

/** The overload `NEG(num <Array>)`. @param core The function `NEG` before the overload is added. */
export function negationOverloads(core: IFunction): IFunctionOverload[] {
  const negate = (elements: readonly IValue[], context: IContext): IValue => {
    const result: IValue[] = [];
    for (let k = 0; k < elements.length; k++) {
      const x = elements[k]!;
      const xs = arrayElements(x);
      let element: IValue;
      if (xs !== undefined) element = negate(xs, context);
      else if (isScalar(x)) element = core.invoke([x], context);
      else return operationError(`NEG: the element at the position ${k} is neither an Array, a Number nor null.`);
      if (element.type.base === TypeNames.Error) return element;
      result.push(element);
    }
    return Value.array(result);
  };
  return [
    new FunctionOverload([ArgumentTemplate.of("num", Types.Array)], (args, context) =>
      negate(args[0]!.raw as readonly IValue[], context),
    ),
  ];
}
