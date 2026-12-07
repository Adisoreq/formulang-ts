/**
 * Gaussian elimination with partial pivoting, step by step as specified by
 * docs/standards/algebra/README.md#elimination, so that the floating-point operations are done in the same order as
 * in every other implementation.
 *
 * @module
 */

/** The relative threshold of a pivot: a smaller one makes the matrix singular. */
const SINGULAR_THRESHOLD = 1e-12;

/** Result of the elimination: the matrices are changed in place. */
export interface Elimination {
  /** The matrix is singular: the elimination stopped. */
  readonly singular: boolean;
  /** The number of the swaps of rows. */
  readonly swaps: number;
}

/**
 * Eliminates the square matrix `a` (made upper triangular) and applies the same row operations to the right-hand side
 * `b` (a matrix with as many rows as `a`), if given. Both are changed in place.
 */
export function eliminate(a: number[][], b?: number[][]): Elimination {
  const n = a.length;
  // 1. The scale: the greatest absolute value
  let scale = 0;
  for (const row of a) for (const element of row) scale = Math.max(scale, Math.abs(element));
  if (scale === 0) return { singular: true, swaps: 0 };
  // 2. Every column
  let swaps = 0;
  for (let c = 0; c < n; c++) {
    // 2.1 The pivot row: the first one with the greatest absolute value
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    // 2.2
    if (Math.abs(a[p]![c]!) <= SINGULAR_THRESHOLD * scale) return { singular: true, swaps };
    // 2.3
    if (p !== c) {
      [a[p], a[c]] = [a[c]!, a[p]!];
      if (b !== undefined) [b[p], b[c]] = [b[c]!, b[p]!];
      swaps++;
    }
    // 2.4
    const pivotRow = a[c]!;
    for (let r = c + 1; r < n; r++) {
      const row = a[r]!;
      const f = row[c]! / pivotRow[c]!;
      for (let j = c; j < n; j++) row[j] = row[j]! - f * pivotRow[j]!;
      if (b !== undefined) {
        const target = b[r]!;
        const source = b[c]!;
        for (let j = 0; j < target.length; j++) target[j] = target[j]! - f * source[j]!;
      }
    }
  }
  return { singular: false, swaps };
}

/** 3. Back substitution: the solution of the eliminated upper triangular `a` and right-hand side `b`. */
export function backSubstitute(a: readonly (readonly number[])[], b: readonly (readonly number[])[]): number[][] {
  const n = a.length;
  const columns = b[0]?.length ?? 0;
  const x: number[][] = Array.from({ length: n }, () => new Array<number>(columns).fill(0));
  for (let r = n - 1; r >= 0; r--) {
    for (let j = 0; j < columns; j++) {
      let s = 0;
      for (let k = r + 1; k < n; k++) s += a[r]![k]! * x[k]![j]!;
      x[r]![j] = (b[r]![j]! - s) / a[r]![r]!;
    }
  }
  return x;
}
