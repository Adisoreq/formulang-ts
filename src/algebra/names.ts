/**
 * Names of the Algebra standard, shared by its modules.
 *
 * @module
 */

/** Identifier of the implemented version of the Algebra standard. */
export const ALGEBRA_IDENTIFIER = "algebra-1.0";

/** Required version of the Core standard, in the `REQUIRE` format. */
export const ALGEBRA_REQUIRED_CORE = "core-1.3+";

/** Names of the functions of the Algebra standard. */
export const AlgebraFunctionNames = {
  zeros: "ZEROS",
  identity: "IDENTITY",
  shape: "SHAPE",
  isVec: "ISVEC",
  isMat: "ISMAT",
  column: "COLUMN",
  dot: "DOT",
  cross: "CROSS",
  norm: "NORM",
  normalize: "NORMALIZE",
  matmul: "MATMUL",
  transpose: "TRANSPOSE",
  trace: "TRACE",
  det: "DET",
  inverse: "INVERSE",
  solve: "SOLVE",
} as const;

/** The Core functions that Algebra adds element-wise overloads to (docs/standards/algebra/README.md). */
export const ALGEBRA_ELEMENTWISE_FUNCTIONS: readonly string[] = Object.freeze(["ADD", "SUB", "MUL", "DIV"]);

/** The Core function of the unary `-`, with an Algebra overload for an Array. */
export const ALGEBRA_NEGATION_FUNCTION = "NEG";
