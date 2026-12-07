/**
 * Unit expressions (docs/standards/units/README.md#unit-expressions): the parsing, the symbol resolution, the
 * canonical form, and the dimension, the coefficient and the decimal exponent of an expression.
 *
 * @module
 */
import {
  BINARY_PREFIXES,
  CATALOG,
  type Dimension,
  PREFIX_ORDER,
  SI_PREFIXES,
  type UnitDefinition,
  addDimension,
} from "./catalog.js";

/** One factor of a unit expression: a symbol with a whole exponent other than `0`. */
export interface Factor {
  readonly symbol: string;
  readonly exponent: number;
  readonly unit: UnitDefinition;
}

/** A parsed unit expression, with its factors in the order of the canonical form. */
export class UnitExpression {
  /** The dimension: the sum of the dimensions of the factors multiplied by their exponents. */
  readonly dimension: Dimension;
  /** See docs/standards/units/README.md#conversion. */
  readonly coefficient: number;
  /** The decimal exponent, see docs/standards/units/README.md#conversion. */
  readonly exponent: number;
  /** The canonical form (docs/standards/units/README.md#canonical-form). */
  readonly canonical: string;

  /** @param factors The factors in the order of the canonical form, with different symbols. */
  constructor(readonly factors: readonly Factor[]) {
    const dim = new Map<string, number>();
    let coefficient = 1;
    let exponent = 0;
    for (const factor of factors) {
      addDimension(dim, factor.unit.dimension, factor.exponent);
      exponent += factor.unit.exponent * factor.exponent;
      const c = factor.unit.coefficient;
      // Once for every unit of the exponent; a coefficient 1 changes nothing
      for (let i = 0; c !== 1 && i < Math.abs(factor.exponent); i++) {
        coefficient = factor.exponent > 0 ? coefficient * c : coefficient / c;
        if (coefficient === 0 || !Number.isFinite(coefficient)) break;
      }
    }
    this.dimension = dim;
    this.coefficient = coefficient;
    this.exponent = exponent;
    this.canonical = canonicalForm(factors);
  }

  /** The offset of an expression that is a single offset unit (`C`, `F`), `0` otherwise. */
  get offset(): number {
    const [first] = this.factors;
    return this.factors.length === 1 && first!.exponent === 1 ? first!.unit.offset : 0;
  }

  /** Whether the expression is an offset unit (`C`, `F`). */
  get isOffsetUnit(): boolean {
    return this.offset !== 0;
  }

  /** Whether the expression has no dimension (e.g. `""` or `"m/cm"`). */
  get dimensionless(): boolean {
    return this.dimension.size === 0;
  }

  /**
   * The expression of the factors (in their order, each with its exponent), merged and ordered as in the canonical
   * form (docs/standards/units/README.md#canonical-form, steps 2 - 4).
   */
  static of(factors: readonly Factor[]): UnitExpression {
    const merged: { symbol: string; exponent: number; unit: UnitDefinition }[] = [];
    for (const factor of factors) {
      const same = merged.find((m) => m.symbol === factor.symbol);
      if (same !== undefined) same.exponent += factor.exponent;
      else merged.push({ ...factor });
    }
    const kept = merged.filter((f) => f.exponent !== 0);
    return new UnitExpression([...kept.filter((f) => f.exponent > 0), ...kept.filter((f) => f.exponent < 0)]);
  }
}

function canonicalForm(factors: readonly Factor[]): string {
  if (factors.length === 0) return "";
  const write = (f: Factor): string => (Math.abs(f.exponent) === 1 ? f.symbol : `${f.symbol}^${Math.abs(f.exponent)}`);
  const positive = factors.filter((f) => f.exponent > 0).map(write);
  const negative = factors.filter((f) => f.exponent < 0).map((f) => `/${write(f)}`);
  return (positive.length === 0 ? "1" : positive.join("*")) + negative.join("");
}

/** Why a unit expression is not valid. */
export const UnitProblemKind = {
  /** The text does not match the pattern of a unit expression: an `OPERATION_ERROR`. */
  syntax: "syntax",
  /** A symbol cannot be resolved: an `UNKNOWN_SYMBOL_ERROR`. */
  unknown: "unknown",
  /** An offset unit is combined with other factors or has an exponent: an `OPERATION_ERROR`. */
  offset: "offset",
} as const;
export type UnitProblemKind = (typeof UnitProblemKind)[keyof typeof UnitProblemKind];

/** A unit expression that is not valid. */
export class UnitProblem {
  constructor(
    readonly kind: UnitProblemKind,
    readonly message: string,
    /** The unknown symbol. */
    readonly symbol?: string,
    /** The text before the `/` that precedes the unknown symbol (`m` of `m/x`), if a `/` precedes it. */
    readonly beforeSlash?: string,
  ) {}
}

const FACTOR = /([A-Za-z]+)(?:\^(-?[0-9]+))?/y;

/**
 * The units known in an environment: the catalog of `units-1.0` and the custom units of the host application, with
 * the symbol resolution (docs/standards/units/README.md#symbol-resolution).
 */
export class UnitSystem {
  readonly #parsed = new Map<string, UnitExpression | UnitProblem>();

  /** @param custom The custom units by symbol. */
  constructor(readonly custom: ReadonlyMap<string, UnitDefinition> = new Map()) {}

  /** The system of the catalog only, without custom units. */
  static readonly builtIn = new UnitSystem();

  /** The unit of a symbol: exactly, then with a prefix; `undefined` if it is not defined. */
  resolve(symbol: string): UnitDefinition | undefined {
    const exact = CATALOG.get(symbol) ?? this.custom.get(symbol);
    if (exact !== undefined) return exact;
    for (const prefix of PREFIX_ORDER) {
      if (!symbol.startsWith(prefix) || symbol.length === prefix.length) continue;
      const rest = symbol.slice(prefix.length);
      const unit = CATALOG.get(rest) ?? this.custom.get(rest);
      if (unit === undefined || !unit.prefixes) continue;
      const si = SI_PREFIXES.get(prefix);
      if (si !== undefined) return { ...unit, symbol, exponent: unit.exponent + si };
      const factor = BINARY_PREFIXES.get(prefix)!;
      if (unit.binaryPrefixes) return { ...unit, symbol, coefficient: unit.coefficient * factor };
    }
    return undefined;
  }

  /** The parsed unit expression of a text, or the problem of a text that is not a valid unit expression. */
  parse(text: string): UnitExpression | UnitProblem {
    let result = this.#parsed.get(text);
    if (result === undefined) {
      result = this.#parse(text);
      this.#parsed.set(text, result);
    }
    return result;
  }

  #parse(text: string): UnitExpression | UnitProblem {
    const source = text.replace(/\s+/g, "");
    if (source === "") return new UnitExpression([]);
    const syntax = (): UnitProblem =>
      new UnitProblem(UnitProblemKind.syntax, `"${text}" is not a valid unit expression.`);
    const raw: { symbol: string; exponent: number; at: number }[] = [];
    let i = 0;
    if (source[0] === "1" && (source.length === 1 || source[1] === "*" || source[1] === "/")) i = 1;
    let sign = 1;
    let expectFactor = i === 0;
    while (i < source.length || expectFactor) {
      if (!expectFactor) {
        const operator = source[i];
        if (operator !== "*" && operator !== "/") return syntax();
        sign = operator === "/" ? -1 : 1;
        i++;
      }
      FACTOR.lastIndex = i;
      const match = FACTOR.exec(source);
      if (match === null) return syntax();
      const exponent = match[2] === undefined ? 1 : Number(match[2]);
      if (exponent === 0 || !Number.isSafeInteger(exponent)) return syntax();
      raw.push({ symbol: match[1]!, exponent: sign * exponent, at: i });
      i = FACTOR.lastIndex;
      expectFactor = false;
    }
    const factors: Factor[] = [];
    for (const { symbol, exponent, at } of raw) {
      const unit = this.resolve(symbol);
      if (unit === undefined) {
        const slash = source[at - 1] === "/";
        return new UnitProblem(
          UnitProblemKind.unknown,
          `Unit "${symbol}" is not defined.`,
          symbol,
          slash ? source.slice(0, at - 1) : undefined,
        );
      }
      factors.push({ symbol, exponent, unit });
    }
    const offset = factors.find((f) => f.unit.offset !== 0);
    if (offset !== undefined && (factors.length !== 1 || offset.exponent !== 1)) {
      return new UnitProblem(
        UnitProblemKind.offset,
        `"${text}" combines the temperature "${offset.symbol}" with other units or an exponent; ` +
          'only a temperature alone may be in C or F (use "K" in combinations).',
      );
    }
    return UnitExpression.of(factors);
  }
}
