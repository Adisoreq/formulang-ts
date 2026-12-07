import { describe, expect, it } from "vitest";
import { Environment, Executor } from "../../src/index.js";
import { AlgebraStandard, registerAlgebra } from "../../src/algebra/index.js";
import { registerStock } from "../../src/stock/index.js";
import { expectResult } from "../helpers.js";

// Algebra 1.0: the examples of the documents of the standard (docs/standards/algebra), including the ones that the
// JSON conformance tests (tests/conformance/spec/algebra/algebra.json) cover with a tolerance.

function algebraEnvironment(): Environment {
  const environment = Environment.create();
  registerAlgebra(environment);
  return environment;
}

const run = (formula: string, environment = algebraEnvironment()): string =>
  Executor.create().execute(formula, environment).value.toString();

const cases = (rows: readonly (readonly [string, string])[]): void =>
  it.each(rows)("%j → %s", (formula, expected) => expectResult(run(formula), expected));

describe("Registration", () => {
  it("adds algebra-1.0 to STANDARDS", () => {
    const environment = algebraEnvironment();
    expect(environment.supports(AlgebraStandard.identifier)).toBe(true);
    expect(run('REQUIRE "algebra-1.0+"\n1', environment)).toBe("1");
  });

  it("requires core-1.3+ and cannot be registered twice", () => {
    const environment = algebraEnvironment();
    expect(() => registerAlgebra(environment)).toThrow();
  });

  it("keeps the overloads of other environments", () => {
    algebraEnvironment();
    expectResult(run("[1] + [2]", Environment.create()), "ARGUMENT_ERROR");
  });

  it("works with the series of Stock", () => {
    const environment = algebraEnvironment();
    registerStock(environment);
    expect(environment.supports("stock-1.3")).toBe(true);
  });
});

describe("Element-wise arithmetic (README.md#element-wise-arithmetic)", () => {
  cases([
    ["[1, 2, 3] + [10, 20, 30]", "[11, 22, 33]"],
    ["[[1, 2], [3, 4]] - [[1, 1], [1, 1]]", "[[0, 1], [2, 3]]"],
    ["[1, 2] * [3, 4]", "[3, 8]"],
    ["[[1, 2], [3, 4]] * 2", "[[2, 4], [6, 8]]"],
    ["1 / [1, 2, 4]", "[1, 0.5, 0.25]"],
    ["-[1, -2]", "[-1, 2]"],
    ["[1, null] + 1", "[2, null]"],
    ["[1, 2] + null", "[null, null]"],
    ["null - [1, 2]", "[null, null]"],
    ["[] + []", "[]"],
    ["[1, 2] + [1, 2, 3]", "OPERATION_ERROR"],
    ["[[1, 2], [3, 4]] + [10, 20]", "OPERATION_ERROR"],
    ["[1, 2] / [1, 0]", "OPERATION_ERROR"],
    ['["a"] + ["b"]', "OPERATION_ERROR"],
    ['[1, 2] + "a"', "ARGUMENT_ERROR"],
    ['-["a"]', "OPERATION_ERROR"],
    ["[1, 2] % 2", "ARGUMENT_ERROR"],
    ["[1, 2] ^ 2", "ARGUMENT_ERROR"],
    ["MAP([1, 2], (x) => x ^ 2)", "[1, 4]"],
    // The Core overloads are checked first
    ["1 + 2", "3"],
    ['"a" + "b"', "ab"],
  ]);
});

describe("Construction and shape functions", () => {
  cases([
    ["ZEROS(3)", "[0, 0, 0]"],
    ["ZEROS(2, 3)", "[[0, 0, 0], [0, 0, 0]]"],
    ["ZEROS(1, 1)", "[[0]]"],
    ["ZEROS(0)", "OPERATION_ERROR"],
    ["ZEROS(2.5)", "OPERATION_ERROR"],
    ["IDENTITY(1)", "[[1]]"],
    ["IDENTITY(3)", "[[1, 0, 0], [0, 1, 0], [0, 0, 1]]"],
    ["IDENTITY(2) * 5", "[[5, 0], [0, 5]]"],
    ["IDENTITY(0)", "OPERATION_ERROR"],
    ["SHAPE([1, 2, 3])", "[3]"],
    ["SHAPE([[1, 2, 3], [4, 5, 6]])", "[2, 3]"],
    ["SHAPE([[1], [2]])", "[2, 1]"],
    ["SHAPE([1, null])", "[2]"],
    ["SHAPE([])", "OPERATION_ERROR"],
    ["SHAPE([[1, 2], [3]])", "OPERATION_ERROR"],
    ['SHAPE(["a"])', "OPERATION_ERROR"],
    ["ISVEC([1, 2, 3])", "true"],
    ["ISVEC([1, null])", "true"],
    ["ISVEC([[1, 2]])", "false"],
    ["ISVEC([])", "false"],
    ['ISVEC([1, "2"])', "false"],
    ["ISVEC(5)", "false"],
    ['ISVEC(ERROR("x"))', "false"],
    ["ISMAT([[1, 2], [3, 4]])", "true"],
    ["ISMAT([[1, 2, 3]])", "true"],
    ["ISMAT([[1], [null]])", "true"],
    ["ISMAT([1, 2])", "false"],
    ["ISMAT([[1, 2], [3]])", "false"],
    ["ISMAT([[]])", "false"],
    ["ISMAT([[[1]]])", "false"],
    ["COLUMN([[1, 2, 3], [4, 5, 6]], 0)", "[1, 4]"],
    ["COLUMN([[1, 2, 3], [4, 5, 6]], 2)", "[3, 6]"],
    ["COLUMN([[1, null], [3, 4]], 1)", "[null, 4]"],
    ["COLUMN([[1, 2], [3, 4]], 2)", "INVALID_INDEX_ERROR"],
    ["COLUMN([[1, 2], [3, 4]], 0.5)", "INVALID_INDEX_ERROR"],
    ["COLUMN([1, 2], 0)", "OPERATION_ERROR"],
  ]);

  it("follows @array_indexing (COLUMN.md)", () => {
    expect(run("@array_indexing = 1\nCOLUMN([[1, 2, 3], [4, 5, 6]], 1)")).toBe("[1, 4]");
  });
});

describe("Vector functions", () => {
  cases([
    ["DOT([1, 2, 3], [4, 5, 6])", "32"],
    ["DOT([1, 0], [0, 1])", "0"],
    ["DOT([3, 4], [3, 4])", "25"],
    ["DOT([1, null], [1, 2])", "null"],
    ["DOT([1, 2], [1, 2, 3])", "OPERATION_ERROR"],
    ["DOT([1, null], [1, 2, 3])", "OPERATION_ERROR"],
    ["DOT([1e200], [1e200])", "OPERATION_ERROR"],
    ["CROSS([1, 0, 0], [0, 1, 0])", "[0, 0, 1]"],
    ["CROSS([0, 1, 0], [1, 0, 0])", "[0, 0, -1]"],
    ["CROSS([1, 2, 3], [4, 5, 6])", "[-3, 6, -3]"],
    ["CROSS([1, 2, 3], [2, 4, 6])", "[0, 0, 0]"],
    ["CROSS([1, null, 0], [0, 1, 0])", "null"],
    ["CROSS([1, 0], [0, 1])", "OPERATION_ERROR"],
    ["NORM([3, 4])", "5"],
    ["NORM([1, 2, 2])", "3"],
    ["NORM([0, 0])", "0"],
    ["NORM([-5])", "5"],
    ["NORM([3, null])", "null"],
    ["NORM([10, 4] - [2.5, -2])", "9.604686356149273"],
    ["NORM([[1, 2]])", "OPERATION_ERROR"],
    ["NORMALIZE([3, 4])", "[0.6, 0.8]"],
    ["NORMALIZE([0, 0, 2])", "[0, 0, 1]"],
    ["NORMALIZE([1, 1])", "[0.7071067811865475, 0.7071067811865475]"],
    ["NORMALIZE([1, null])", "null"],
    ["NORMALIZE([0, 0])", "OPERATION_ERROR"],
  ]);
});

describe("Matrix functions", () => {
  cases([
    ["MATMUL([[1, 2], [3, 4]], [[0, 1], [1, 0]])", "[[2, 1], [4, 3]]"],
    ["MATMUL([[1, 2, 3], [4, 5, 6]], [[7, 8], [9, 10], [11, 12]])", "[[58, 64], [139, 154]]"],
    ["MATMUL([[1, 2], [3, 4]], [5, 6])", "[17, 39]"],
    ["MATMUL([5, 6], [[1, 2], [3, 4]])", "[23, 34]"],
    ["MATMUL(IDENTITY(2), [[1, 2], [3, 4]])", "[[1, 2], [3, 4]]"],
    ["MATMUL([[1, null], [3, 4]], [1, 1])", "null"],
    ["MATMUL([1, 2], [3, 4])", "OPERATION_ERROR"],
    ["MATMUL([[1, 2, 3]], [[1, 2]])", "OPERATION_ERROR"],
    ["MATMUL([[1, 2], [3, 4]], [1, 2, 3])", "OPERATION_ERROR"],
    [
      "$angle = RAD(90)\nMATMUL([[COS($angle), -SIN($angle)], [SIN($angle), COS($angle)]], [1, 0])",
      // [0, 1] up to rounding: 6.123233995736766e-17, serialized like every Number
      "[0.0000000000000000612323399573677, 1]",
    ],
    ["TRANSPOSE([[1, 2, 3], [4, 5, 6]])", "[[1, 4], [2, 5], [3, 6]]"],
    ["TRANSPOSE([[1, 2], [3, 4]])", "[[1, 3], [2, 4]]"],
    ["TRANSPOSE([[1, 2, 3]])", "[[1], [2], [3]]"],
    ["TRANSPOSE([[1, null]])", "[[1], [null]]"],
    ["TRANSPOSE([1, 2, 3])", "OPERATION_ERROR"],
    ["TRACE([[1, 2], [3, 4]])", "5"],
    ["TRACE(IDENTITY(3))", "3"],
    ["TRACE([[7]])", "7"],
    ["TRACE([[null, 2], [3, 4]])", "null"],
    ["TRACE([[1, null], [3, 4]])", "null"],
    ["TRACE([[1, 2, 3], [4, 5, 6]])", "OPERATION_ERROR"],
    ["DET([[1, 2], [3, 4]])", "-2"],
    ["DET([[5]])", "5"],
    ["DET([[2, 0, 0], [0, 3, 0], [0, 0, 4]])", "24"],
    ["DET([[0, 1], [1, 0]])", "-1"],
    // The floating-point operations of the elimination of the standard
    ["DET([[2, -3, 1], [2, 0, -1], [1, 4, 5]])", "48.99999999999999"],
    ["DET([[1, 2], [2, 4]])", "0"],
    ["DET([[1, 2, 3], [4, 5, 6], [7, 8, 9]])", "0"],
    ["DET([[0, 0], [0, 0]])", "0"],
    ["DET([[1, null], [3, 4]])", "null"],
    ["DET([[1, 2, 3], [4, 5, 6]])", "OPERATION_ERROR"],
    ["INVERSE([[4, 7], [2, 6]])", "[[0.6000000000000001, -0.7000000000000001], [-0.2, 0.4]]"],
    // [[-2, 1], [1.5, -0.5]] with the rounding errors of the elimination
    ["INVERSE([[1, 2], [3, 4]])", "[[-1.9999999999999998, 1], [1.4999999999999998, -0.49999999999999994]]"],
    ["INVERSE([[2, 0], [0, 4]])", "[[0.5, 0], [0, 0.25]]"],
    ["INVERSE([[1, 1, 0], [0, 1, 1], [1, 0, 1]])", "[[0.5, -0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, 0.5]]"],
    ["INVERSE([[1, null], [3, 4]])", "null"],
    ["INVERSE([[1, 2], [2, 4]])", "OPERATION_ERROR"],
    ["SOLVE([[2, 1], [1, 3]], [3, 5])", "[0.8, 1.4]"],
    ["ROUND(SOLVE([[1, 1, 1], [0, 2, 5], [2, 5, -1]], [6, -4, 27]), 9)", "ARGUMENT_ERROR"],
    ["MAP(SOLVE([[1, 1, 1], [0, 2, 5], [2, 5, -1]], [6, -4, 27]), (x) => ROUND(x, 9))", "[5, 3, -2]"],
    ["SOLVE([[0, 2], [3, 0]], [4, 9])", "[3, 2]"],
    ["SOLVE([[2, 1], [1, 3]], [[3, 1], [5, 0]])", "[[0.8, 0.6], [1.4, -0.2]]"],
    ["SOLVE([[2, 1], [1, 3]], [3, null])", "null"],
    ["SOLVE([[1, 2], [2, 4]], [1, 2])", "OPERATION_ERROR"],
    ["SOLVE([[2, 1], [1, 3]], [1, 2, 3])", "OPERATION_ERROR"],
    ["SOLVE([[1, 2, 3], [4, 5, 6]], [1, 2])", "OPERATION_ERROR"],
  ]);
});
