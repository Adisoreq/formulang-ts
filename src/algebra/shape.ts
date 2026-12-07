/**
 * Vectors and matrices (docs/standards/algebra/README.md#vectors-and-matrices): plain Array values.
 *
 * @module
 */
import type { IValue } from "../abstractions/primitives.js";
import { TypeNames } from "../core/index.js";

/** A matrix of numbers, `null` for a `null` element. Positions are zero-based. */
export type NumberMatrix = (number | null)[][];

/** Whether the value is a **Number** or `null`: an element of a vector, or the scalar of the element-wise arithmetic. */
export function isScalar(value: IValue): boolean {
  const base = value.type.base;
  return base === TypeNames.Number || base === TypeNames.Null;
}

/** The elements of an Array value, or `undefined` for another value. */
export function arrayElements(value: IValue): readonly IValue[] | undefined {
  return value.type.base === TypeNames.Array && Array.isArray(value.raw) ? (value.raw as readonly IValue[]) : undefined;
}

/** The elements of a vector (a non-empty Array of Numbers and `null`), or `undefined` if the value is not a vector. */
export function vectorOf(value: IValue): (number | null)[] | undefined {
  const elements = arrayElements(value);
  if (elements === undefined || elements.length === 0) return undefined;
  const numbers: (number | null)[] = [];
  for (const element of elements) {
    if (!isScalar(element)) return undefined;
    numbers.push(element.type.base === TypeNames.Null ? null : (element.raw as number));
  }
  return numbers;
}

/**
 * The rows of a matrix (a non-empty Array of vectors of the same length), or `undefined` if the value is not a
 * matrix.
 */
export function matrixOf(value: IValue): NumberMatrix | undefined {
  const rows = arrayElements(value);
  if (rows === undefined || rows.length === 0) return undefined;
  const matrix: NumberMatrix = [];
  for (const row of rows) {
    const vector = vectorOf(row);
    if (vector === undefined || vector.length !== (matrix[0]?.length ?? vector.length)) return undefined;
    matrix.push(vector);
  }
  return matrix;
}

/** A square matrix, or `undefined`. */
export function squareMatrixOf(value: IValue): NumberMatrix | undefined {
  const matrix = matrixOf(value);
  return matrix !== undefined && matrix.length === matrix[0]!.length ? matrix : undefined;
}

/** Whether a vector or a matrix has a `null` element. */
export function hasNull(elements: readonly (number | null)[] | NumberMatrix): boolean {
  return elements.some((element) => (Array.isArray(element) ? element.includes(null) : element === null));
}
