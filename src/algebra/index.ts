/**
 * The Algebra extension standard (Algebra 1.0): vectors and matrices as plain Arrays, the element-wise arithmetic of
 * `+`, `-`, `*`, `/` and the unary `-`, and the vector and matrix functions.
 *
 * ```ts
 * import { Environment, evaluate } from "formulang-ts";
 * import { registerAlgebra } from "formulang-ts/algebra";
 *
 * const environment = Environment.create();
 * registerAlgebra(environment);
 * ```
 *
 * @packageDocumentation
 */
export {
  ALGEBRA_ELEMENTWISE_FUNCTIONS,
  ALGEBRA_IDENTIFIER,
  ALGEBRA_NEGATION_FUNCTION,
  ALGEBRA_REQUIRED_CORE,
  AlgebraFunctionNames,
} from "./names.js";
export { AlgebraStandard, registerAlgebra } from "./standard.js";
export { createAlgebraFunctions } from "./functions.js";
export { elementwiseOverloads, negationOverloads } from "./elementwise.js";
export { eliminate, backSubstitute, type Elimination } from "./elimination.js";
