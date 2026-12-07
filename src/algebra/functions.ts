/**
 * The functions of the Algebra standard (docs/standards/algebra/functions/README.md).
 *
 * @module
 */
import type { IValue } from "../abstractions/primitives.js";
import { FunctionType } from "../abstractions/primitives.js";
import type { IContext } from "../abstractions/structures.js";
import {
  ArgumentTemplate,
  Errors,
  FlFunction,
  type FunctionImplementation,
  FunctionOverload,
  Types,
  Value,
  arrayIndexing,
} from "../core/index.js";
import { backSubstitute, eliminate } from "./elimination.js";
import { AlgebraFunctionNames as Names } from "./names.js";
import { type NumberMatrix, hasNull, matrixOf, squareMatrixOf, vectorOf } from "./shape.js";

const operationError = (message: string): IValue => Value.error(Errors.operationError(message));

const numberValue = (value: number): IValue => Value.number(value);
const vectorValue = (values: readonly (number | null)[]): IValue =>
  Value.array(values.map((v) => (v === null ? Value.null() : Value.number(v))));
const matrixValue = (rows: readonly (readonly (number | null)[])[]): IValue => Value.array(rows.map(vectorValue));

/** A finite Number, or the `OPERATION_ERROR` of a result that is not finite. */
function finite(name: string, value: number): IValue {
  return Number.isFinite(value) ? numberValue(value) : notFinite(name);
}

const notFinite = (name: string): IValue => operationError(`${name}: the result is not a finite number.`);
const allFinite = (values: readonly number[]): boolean => values.every(Number.isFinite);

function fn(name: string, ...overloads: FunctionOverload[]): FlFunction {
  return new FlFunction(name, overloads, FunctionType.Function, { sideEffectFree: true });
}

function arrays(names: readonly string[], implementation: FunctionImplementation): FunctionOverload {
  return new FunctionOverload(
    names.map((name) => ArgumentTemplate.of(name, Types.Array)),
    implementation,
  );
}

const isSize = (value: number): boolean => Number.isInteger(value) && value >= 1;

// The checks of the sizes, with the messages of the OPERATION_ERROR

const notVector = (name: string, argument: string): IValue =>
  operationError(`${name}: "${argument}" is not a vector (a non-empty Array of Numbers or null).`);
const notMatrix = (name: string, argument: string): IValue =>
  operationError(`${name}: "${argument}" is not a matrix (a non-empty Array of vectors of the same length).`);
const notSquare = (name: string, argument: string): IValue =>
  operationError(`${name}: "${argument}" is not a square matrix.`);

/** A copy of a matrix without `null` elements (checked before). */
const numbers = (matrix: NumberMatrix): number[][] => matrix.map((row) => row.map((v) => v!));

// 1. Construction and shape functions

/** `ZEROS(length)`, `ZEROS(rows, columns)`: docs/standards/algebra/functions/ZEROS.md */
function zeros(): FlFunction {
  return fn(
    Names.zeros,
    new FunctionOverload([ArgumentTemplate.of("length", Types.Number)], (a) => {
      const length = a[0]!.raw as number;
      if (!isSize(length)) return operationError("ZEROS: the length must be a whole number of at least 1.");
      return vectorValue(new Array<number>(length).fill(0));
    }),
    new FunctionOverload(
      [ArgumentTemplate.of("rows", Types.Number), ArgumentTemplate.of("columns", Types.Number)],
      (a) => {
        const rows = a[0]!.raw as number;
        const columns = a[1]!.raw as number;
        if (!isSize(rows) || !isSize(columns)) {
          return operationError("ZEROS: the rows and the columns must be whole numbers of at least 1.");
        }
        return matrixValue(Array.from({ length: rows }, () => new Array<number>(columns).fill(0)));
      },
    ),
  );
}

const identityMatrix = (n: number): number[][] =>
  Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));

/** `IDENTITY(n)`: docs/standards/algebra/functions/IDENTITY.md */
function identity(): FlFunction {
  return fn(
    Names.identity,
    new FunctionOverload([ArgumentTemplate.of("n", Types.Number)], (a) => {
      const n = a[0]!.raw as number;
      if (!isSize(n)) return operationError("IDENTITY: n must be a whole number of at least 1.");
      return matrixValue(identityMatrix(n));
    }),
  );
}

/** `SHAPE(value)`: docs/standards/algebra/functions/SHAPE.md */
function shape(): FlFunction {
  return fn(
    Names.shape,
    arrays(["value"], (a) => {
      const vector = vectorOf(a[0]!);
      if (vector !== undefined) return vectorValue([vector.length]);
      const matrix = matrixOf(a[0]!);
      if (matrix !== undefined) return vectorValue([matrix.length, matrix[0]!.length]);
      return operationError("SHAPE: the value is neither a vector nor a matrix.");
    }),
  );
}

/** `ISVEC(value)` and `ISMAT(value)`: docs/standards/algebra/functions/ISVEC.md, ISMAT.md */
function check(name: string, test: (value: IValue) => boolean): FlFunction {
  return fn(name, new FunctionOverload([ArgumentTemplate.any("value")], (a) => Value.boolean(test(a[0]!))));
}

/** `COLUMN(matrix, index)`: docs/standards/algebra/functions/COLUMN.md */
function column(): FlFunction {
  return fn(
    Names.column,
    new FunctionOverload(
      [ArgumentTemplate.of("matrix", Types.Array), ArgumentTemplate.of("index", Types.Number)],
      (a, context: IContext) => {
        const matrix = matrixOf(a[0]!);
        if (matrix === undefined) return notMatrix(Names.column, "matrix");
        const index = a[1]!.raw as number;
        const position = index - arrayIndexing(context);
        if (!Number.isInteger(index) || position < 0 || position >= matrix[0]!.length) {
          return Value.error(Errors.invalidIndexError(`COLUMN: the matrix has no column at the index ${index}.`));
        }
        return vectorValue(matrix.map((row) => row[position]!));
      },
    ),
  );
}

// 2. Vector functions

/** The sum of `a[k] * b[k]`, added from the first position, starting from 0. */
function dotProduct(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k]! * b[k]!;
  return sum;
}

/** `DOT(a, b)`: docs/standards/algebra/functions/DOT.md */
function dot(): FlFunction {
  return fn(
    Names.dot,
    arrays(["a", "b"], (args) => {
      const a = vectorOf(args[0]!);
      const b = vectorOf(args[1]!);
      if (a === undefined) return notVector(Names.dot, "a");
      if (b === undefined) return notVector(Names.dot, "b");
      if (a.length !== b.length) {
        return operationError(`DOT: the vectors have different lengths (${a.length} and ${b.length}).`);
      }
      if (hasNull(a) || hasNull(b)) return Value.null();
      return finite(Names.dot, dotProduct(a as number[], b as number[]));
    }),
  );
}

/** `CROSS(a, b)`: docs/standards/algebra/functions/CROSS.md */
function cross(): FlFunction {
  return fn(
    Names.cross,
    arrays(["a", "b"], (args) => {
      const a = vectorOf(args[0]!);
      const b = vectorOf(args[1]!);
      if (a?.length !== 3 || b?.length !== 3)
        return operationError("CROSS: the arguments must be vectors of length 3.");
      if (hasNull(a) || hasNull(b)) return Value.null();
      const [a1, a2, a3] = a as number[];
      const [b1, b2, b3] = b as number[];
      const result = [a2! * b3! - a3! * b2!, a3! * b1! - a1! * b3!, a1! * b2! - a2! * b1!];
      return allFinite(result) ? vectorValue(result) : notFinite(Names.cross);
    }),
  );
}

/** The norm of a vector without `null` elements: the square root of the sum of the squares. */
const normOf = (vector: readonly number[]): number => Math.sqrt(dotProduct(vector, vector));

/** `NORM(vector)`: docs/standards/algebra/functions/NORM.md */
function norm(): FlFunction {
  return fn(
    Names.norm,
    arrays(["vector"], (args) => {
      const vector = vectorOf(args[0]!);
      if (vector === undefined) return notVector(Names.norm, "vector");
      if (hasNull(vector)) return Value.null();
      return finite(Names.norm, normOf(vector as number[]));
    }),
  );
}

/** `NORMALIZE(vector)`: docs/standards/algebra/functions/NORMALIZE.md */
function normalize(): FlFunction {
  return fn(
    Names.normalize,
    arrays(["vector"], (args) => {
      const vector = vectorOf(args[0]!);
      if (vector === undefined) return notVector(Names.normalize, "vector");
      if (hasNull(vector)) return Value.null();
      const length = normOf(vector as number[]);
      if (length === 0) return operationError("NORMALIZE: the zero vector has no direction.");
      if (!Number.isFinite(length)) return notFinite(Names.normalize);
      return vectorValue((vector as number[]).map((v) => v / length));
    }),
  );
}

// 3. Matrix functions

/** `MATMUL(a, b)`: docs/standards/algebra/functions/MATMUL.md */
function matmul(): FlFunction {
  return fn(
    Names.matmul,
    arrays(["a", "b"], (args) => {
      const aMatrix = matrixOf(args[0]!);
      const bMatrix = matrixOf(args[1]!);
      // 1. The sizes; a vector is used as a row (a) or as a column (b)
      let a: NumberMatrix;
      let b: NumberMatrix;
      let shape: "matrix" | "column" | "row";
      if (aMatrix !== undefined && bMatrix !== undefined) {
        [a, b, shape] = [aMatrix, bMatrix, "matrix"];
      } else if (aMatrix !== undefined) {
        const vector = vectorOf(args[1]!);
        if (vector === undefined) return operationError("MATMUL: b is neither a vector nor a matrix.");
        [a, b, shape] = [aMatrix, vector.map((v) => [v]), "column"];
      } else if (bMatrix !== undefined) {
        const vector = vectorOf(args[0]!);
        if (vector === undefined) return operationError("MATMUL: a is neither a vector nor a matrix.");
        [a, b, shape] = [[vector], bMatrix, "row"];
      } else {
        return operationError("MATMUL: the product of two vectors is DOT; the arguments must include a matrix.");
      }
      if (a[0]!.length !== b.length) {
        return operationError(`MATMUL: the sizes do not fit (${a[0]!.length} columns of a and ${b.length} rows of b).`);
      }
      // 2. Missing values
      if (hasNull(a) || hasNull(b)) return Value.null();
      // 3. The products
      const product: number[][] = a.map((row) =>
        b[0]!.map((_, j) => {
          let sum = 0;
          for (let k = 0; k < row.length; k++) sum += row[k]! * b[k]![j]!;
          return sum;
        }),
      );
      // 4.
      if (!product.every(allFinite)) return notFinite(Names.matmul);
      if (shape === "column") return vectorValue(product.map((row) => row[0]!));
      if (shape === "row") return vectorValue(product[0]!);
      return matrixValue(product);
    }),
  );
}

/** `TRANSPOSE(matrix)`: docs/standards/algebra/functions/TRANSPOSE.md */
function transpose(): FlFunction {
  return fn(
    Names.transpose,
    arrays(["matrix"], (args) => {
      const matrix = matrixOf(args[0]!);
      if (matrix === undefined) return notMatrix(Names.transpose, "matrix");
      return matrixValue(matrix[0]!.map((_, j) => matrix.map((row) => row[j]!)));
    }),
  );
}

/** `TRACE(matrix)`: docs/standards/algebra/functions/TRACE.md */
function trace(): FlFunction {
  return fn(
    Names.trace,
    arrays(["matrix"], (args) => {
      const matrix = squareMatrixOf(args[0]!);
      if (matrix === undefined) return notSquare(Names.trace, "matrix");
      if (hasNull(matrix)) return Value.null();
      let sum = 0;
      for (let i = 0; i < matrix.length; i++) sum += matrix[i]![i]!;
      return finite(Names.trace, sum);
    }),
  );
}

/** `DET(matrix)`: docs/standards/algebra/functions/DET.md */
function det(): FlFunction {
  return fn(
    Names.det,
    arrays(["matrix"], (args) => {
      const matrix = squareMatrixOf(args[0]!);
      if (matrix === undefined) return notSquare(Names.det, "matrix");
      if (hasNull(matrix)) return Value.null();
      const a = numbers(matrix);
      const { singular, swaps } = eliminate(a);
      if (singular) return numberValue(0);
      let product = swaps % 2 === 0 ? 1 : -1;
      for (let i = 0; i < a.length; i++) product *= a[i]![i]!;
      return finite(Names.det, product);
    }),
  );
}

/**
 * The solution of `a * x = b` (an Array of rows, `b` with as many rows as `a`), or the `OPERATION_ERROR` of a singular
 * matrix or of a result that is not finite.
 */
function solveMatrix(name: string, a: number[][], b: number[][]): number[][] | IValue {
  if (eliminate(a, b).singular) {
    return operationError(`${name}: the matrix is singular (the system has no solution or infinitely many).`);
  }
  const x = backSubstitute(a, b);
  return x.every(allFinite) ? x : notFinite(name);
}

/** `INVERSE(matrix)`: docs/standards/algebra/functions/INVERSE.md */
function inverse(): FlFunction {
  return fn(
    Names.inverse,
    arrays(["matrix"], (args) => {
      const matrix = squareMatrixOf(args[0]!);
      if (matrix === undefined) return notSquare(Names.inverse, "matrix");
      if (hasNull(matrix)) return Value.null();
      const x = solveMatrix(Names.inverse, numbers(matrix), identityMatrix(matrix.length));
      return Array.isArray(x) ? matrixValue(x) : x;
    }),
  );
}

/** `SOLVE(a, b)`: docs/standards/algebra/functions/SOLVE.md */
function solve(): FlFunction {
  return fn(
    Names.solve,
    arrays(["a", "b"], (args) => {
      // 1.
      const a = squareMatrixOf(args[0]!);
      if (a === undefined) return notSquare(Names.solve, "a");
      // 2. A vector is one right-hand side
      const vector = vectorOf(args[1]!);
      const b = vector !== undefined ? vector.map((v) => [v]) : matrixOf(args[1]!);
      if (b?.length !== a.length) {
        return operationError(`SOLVE: b must be a vector of length ${a.length} or a matrix of ${a.length} rows.`);
      }
      // 3.
      if (hasNull(a) || hasNull(b)) return Value.null();
      // 4. and 5.
      const x = solveMatrix(Names.solve, numbers(a), numbers(b));
      if (!Array.isArray(x)) return x;
      return vector !== undefined ? vectorValue(x.map((row) => row[0]!)) : matrixValue(x);
    }),
  );
}

/** Every function of the Algebra standard. */
export function createAlgebraFunctions(): FlFunction[] {
  return [
    zeros(),
    identity(),
    shape(),
    check(Names.isVec, (value) => vectorOf(value) !== undefined),
    check(Names.isMat, (value) => matrixOf(value) !== undefined),
    column(),
    dot(),
    cross(),
    norm(),
    normalize(),
    matmul(),
    transpose(),
    trace(),
    det(),
    inverse(),
    solve(),
  ];
}
