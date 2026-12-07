/**
 * The built-in units of Units 1.0 (docs/standards/units/catalog.md): the units, the SI and the binary prefixes.
 *
 * @module
 */

/**
 * The exponents of the base dimensions (docs/standards/units/README.md#dimensions), without the exponents `0`. A
 * custom base dimension is keyed by `custom:<symbol>`, so it never equals a built-in one.
 */
export type Dimension = ReadonlyMap<string, number>;

/** A unit with exactly one symbol (`m`, `km`, `kWh`), resolved from the catalog or from the custom units. */
export interface UnitDefinition {
  readonly symbol: string;
  readonly dimension: Dimension;
  /** The size of the unit in the coherent units of its dimension, without the decimal exponent. */
  readonly coefficient: number;
  /** The decimal exponent: the size of the unit is `coefficient * 10^exponent`. */
  readonly exponent: number;
  /** `0` for every unit except the temperatures `C` and `F`. */
  readonly offset: number;
  /** Whether the unit accepts the SI prefixes. */
  readonly prefixes: boolean;
  /** Whether the unit also accepts the binary prefixes (only the units of the `data` dimension). */
  readonly binaryPrefixes: boolean;
}

/** A dimension from the exponents of its base dimensions. */
export function dimension(exponents: Readonly<Record<string, number>>): Dimension {
  return new Map(Object.entries(exponents).filter(([, e]) => e !== 0));
}

const D = {
  length: dimension({ length: 1 }),
  area: dimension({ length: 2 }),
  volume: dimension({ length: 3 }),
  mass: dimension({ mass: 1 }),
  time: dimension({ time: 1 }),
  speed: dimension({ length: 1, time: -1 }),
  frequency: dimension({ time: -1 }),
  temperature: dimension({ temperature: 1 }),
  force: dimension({ mass: 1, length: 1, time: -2 }),
  pressure: dimension({ mass: 1, length: -1, time: -2 }),
  energy: dimension({ mass: 1, length: 2, time: -2 }),
  power: dimension({ mass: 1, length: 2, time: -3 }),
  current: dimension({ current: 1 }),
  voltage: dimension({ mass: 1, length: 2, time: -3, current: -1 }),
  resistance: dimension({ mass: 1, length: 2, time: -3, current: -2 }),
  amount: dimension({ amount: 1 }),
  luminosity: dimension({ luminosity: 1 }),
  data: dimension({ data: 1 }),
};

type Row = [
  symbol: string,
  dimension: Dimension,
  coefficient: number,
  exponent: number,
  offset: number,
  prefixes: 0 | 1 | 2,
];

// prefixes: 0 no, 1 SI, 2 SI and binary
const ROWS: readonly Row[] = [
  // Length
  ["m", D.length, 1, 0, 0, 1],
  ["in", D.length, 0.0254, 0, 0, 0],
  ["ft", D.length, 0.3048, 0, 0, 0],
  ["yd", D.length, 0.9144, 0, 0, 0],
  ["mi", D.length, 1609.344, 0, 0, 0],
  ["nmi", D.length, 1852, 0, 0, 0],
  // Area and volume
  ["ha", D.area, 1, 4, 0, 0],
  ["L", D.volume, 1, -3, 0, 1],
  ["l", D.volume, 1, -3, 0, 1],
  ["gal", D.volume, 3.785411784, -3, 0, 0],
  // Mass
  ["g", D.mass, 1, -3, 0, 1],
  ["t", D.mass, 1, 3, 0, 0],
  ["lb", D.mass, 0.45359237, 0, 0, 0],
  ["oz", D.mass, 0.028349523125, 0, 0, 0],
  // Time
  ["s", D.time, 1, 0, 0, 1],
  ["min", D.time, 60, 0, 0, 0],
  ["h", D.time, 3600, 0, 0, 0],
  ["d", D.time, 86400, 0, 0, 0],
  ["wk", D.time, 604800, 0, 0, 0],
  // Speed and frequency
  ["mph", D.speed, 0.44704, 0, 0, 0],
  ["kn", D.speed, 0.5144444444444445, 0, 0, 0],
  ["Hz", D.frequency, 1, 0, 0, 1],
  // Temperature
  ["K", D.temperature, 1, 0, 0, 1],
  ["C", D.temperature, 1, 0, 273.15, 0],
  ["F", D.temperature, 0.5555555555555556, 0, 459.67, 0],
  // Mechanics
  ["N", D.force, 1, 0, 0, 1],
  ["lbf", D.force, 4.4482216152605, 0, 0, 0],
  ["Pa", D.pressure, 1, 0, 0, 1],
  ["bar", D.pressure, 1, 5, 0, 1],
  ["atm", D.pressure, 101325, 0, 0, 0],
  ["psi", D.pressure, 6894.757293168361, 0, 0, 0],
  ["J", D.energy, 1, 0, 0, 1],
  ["Wh", D.energy, 3600, 0, 0, 1],
  ["cal", D.energy, 4.184, 0, 0, 1],
  ["W", D.power, 1, 0, 0, 1],
  // Electricity, amount and light
  ["A", D.current, 1, 0, 0, 1],
  ["V", D.voltage, 1, 0, 0, 1],
  ["Ohm", D.resistance, 1, 0, 0, 1],
  ["mol", D.amount, 1, 0, 0, 1],
  ["cd", D.luminosity, 1, 0, 0, 1],
  // Data
  ["bit", D.data, 1, 0, 0, 2],
  ["B", D.data, 8, 0, 0, 2],
];

/** The units of the catalog of `units-1.0`, by symbol. */
export const CATALOG: ReadonlyMap<string, UnitDefinition> = new Map(
  ROWS.map(([symbol, dim, coefficient, exponent, offset, prefixes]) => [
    symbol,
    Object.freeze({
      symbol,
      dimension: dim,
      coefficient,
      exponent,
      offset,
      prefixes: prefixes > 0,
      binaryPrefixes: prefixes === 2,
    }),
  ]),
);

/** The SI prefixes and their decimal exponents. */
export const SI_PREFIXES: ReadonlyMap<string, number> = new Map([
  ["P", 15],
  ["T", 12],
  ["G", 9],
  ["M", 6],
  ["k", 3],
  ["h", 2],
  ["da", 1],
  ["d", -1],
  ["c", -2],
  ["m", -3],
  ["u", -6],
  ["n", -9],
  ["p", -12],
]);

/** The binary prefixes and their factors (powers of two). */
export const BINARY_PREFIXES: ReadonlyMap<string, number> = new Map([
  ["Ki", 1024],
  ["Mi", 1048576],
  ["Gi", 1073741824],
  ["Ti", 1099511627776],
]);

/** The prefixes in the order of the symbol resolution: the prefixes with 2 letters first. */
export const PREFIX_ORDER: readonly string[] = [...SI_PREFIXES.keys(), ...BINARY_PREFIXES.keys()].sort(
  (a, b) => b.length - a.length,
);

/** Whether two dimensions are equal. */
export function sameDimension(a: Dimension, b: Dimension): boolean {
  if (a.size !== b.size) return false;
  for (const [base, exponent] of a) if (b.get(base) !== exponent) return false;
  return true;
}

/** The product of the dimension raised to `power` with `into` (changed in place). */
export function addDimension(into: Map<string, number>, dim: Dimension, power: number): void {
  for (const [base, exponent] of dim) {
    const sum = (into.get(base) ?? 0) + exponent * power;
    if (sum === 0) into.delete(base);
    else into.set(base, sum);
  }
}
