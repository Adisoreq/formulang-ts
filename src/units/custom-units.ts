/**
 * The custom units of the host application: the environment constant `CUSTOM_UNITS`
 * (docs/standards/units/README.md#custom-units) and its environment checks.
 *
 * @module
 */
import type { IObject, IValue } from "../abstractions/primitives.js";
import { ContainerType } from "../abstractions/primitives.js";
import type { IEnvironment } from "../abstractions/structures.js";
import { TypeNames } from "../core/index.js";
import { type UnitDefinition, dimension } from "./catalog.js";
import { UnitExpression, UnitSystem } from "./expression.js";
import { CUSTOM_UNITS } from "./names.js";

/** The unit system of the custom units and the problems of the elements that do not meet the rules. */
export interface CustomUnits {
  readonly system: UnitSystem;
  readonly problems: readonly string[];
}

// CUSTOM_UNITS is a constant: its array never changes, so it is read once
const cache = new WeakMap<readonly IValue[], CustomUnits>();

/** The Array of the environment constant `CUSTOM_UNITS`, or `undefined` if it is missing or not an Array. */
function customUnitsArray(environment: IEnvironment): readonly IValue[] | undefined {
  const container = environment.getProperty(CUSTOM_UNITS);
  if (container?.containerType !== ContainerType.Constant || !container.canAccessValue) return undefined;
  const value = container.getValue();
  return value.type.base === TypeNames.Array && Array.isArray(value.raw) ? (value.raw as readonly IValue[]) : undefined;
}

/**
 * The units of the environment: the catalog and the custom units that meet the rules (an element that does not is
 * left out; the environment checks report it before an execution).
 */
export function unitSystem(environment: IEnvironment): UnitSystem {
  const array = customUnitsArray(environment);
  return array === undefined ? UnitSystem.builtIn : readCustomUnits(array).system;
}

/** The custom units of the Array and the problems of its elements. */
export function readCustomUnits(array: readonly IValue[]): CustomUnits {
  let result = cache.get(array);
  if (result === undefined) {
    result = build(array);
    cache.set(array, result);
  }
  return result;
}

function build(array: readonly IValue[]): CustomUnits {
  const custom = new Map<string, UnitDefinition>();
  const problems: string[] = [];
  array.forEach((element, i) => {
    const problem = (message: string): void => {
      problems.push(`Element ${i} of the environment constant "${CUSTOM_UNITS}" ${message}`);
    };
    if (element.type.base !== TypeNames.Object) {
      problem("is not an Object.");
      return;
    }
    const object = element.raw as IObject;
    const read = (key: string): IValue | undefined => object.getProperty(key)?.getValue();
    const symbolValue = read("symbol");
    if (symbolValue?.type.base !== TypeNames.Text || !/^[A-Za-z]+$/.test(symbolValue.raw as string)) {
      problem('has no "symbol" of letters only.');
      return;
    }
    const symbol = symbolValue.raw as string;
    const described = `("${symbol}")`;
    if (UnitSystem.builtIn.resolve(symbol) !== undefined) {
      problem(`${described}: the symbol is a unit of the catalog of units-1.0.`);
      return;
    }
    if (custom.has(symbol)) {
      problem(`${described}: the symbol is repeated.`);
      return;
    }
    const name = read("name");
    if (name !== undefined && name.type.base !== TypeNames.Text) {
      problem(`${described}: "name" is not a Text.`);
      return;
    }
    const prefixes = read("prefixes");
    if (prefixes !== undefined && prefixes.type.base !== TypeNames.Boolean) {
      problem(`${described}: "prefixes" is not a Boolean.`);
      return;
    }
    const factorValue = read("factor");
    if (factorValue !== undefined && factorValue.type.base !== TypeNames.Number) {
      problem(`${described}: "factor" is not a Number.`);
      return;
    }
    const factor = factorValue === undefined ? 1 : (factorValue.raw as number);
    if (!Number.isFinite(factor) || factor <= 0) {
      problem(`${described}: "factor" is not a finite number greater than 0.`);
      return;
    }
    const unitValue = read("unit");
    let definition: UnitDefinition;
    const accepts = prefixes?.raw === true;
    if (unitValue === undefined || unitValue.type.base === TypeNames.Null) {
      if (factor !== 1) {
        problem(`${described}: "factor" must be 1 for a new base dimension (without "unit").`);
        return;
      }
      definition = {
        symbol,
        dimension: dimension({ [`custom:${symbol}`]: 1 }),
        coefficient: 1,
        exponent: 0,
        offset: 0,
        prefixes: accepts,
        binaryPrefixes: false,
      };
    } else {
      if (unitValue.type.base !== TypeNames.Text) {
        problem(`${described}: "unit" is neither a Text nor null.`);
        return;
      }
      // Built-in units and the custom units listed before this one
      const expression = new UnitSystem(new Map(custom)).parse(unitValue.raw as string);
      if (!(expression instanceof UnitExpression)) {
        problem(`${described}: "unit" is not valid: ${expression.message}`);
        return;
      }
      if (expression.factors.some((f) => f.unit.offset !== 0)) {
        problem(`${described}: "unit" contains a temperature with an offset (C or F).`);
        return;
      }
      definition = {
        symbol,
        dimension: expression.dimension,
        coefficient: factor * expression.coefficient,
        exponent: expression.exponent,
        offset: 0,
        prefixes: accepts,
        binaryPrefixes: false,
      };
    }
    custom.set(symbol, Object.freeze(definition));
  });
  return { system: custom.size === 0 ? UnitSystem.builtIn : new UnitSystem(custom), problems };
}

/**
 * The environment check of Units (docs/standards/units/README.md#environment-checks): `CUSTOM_UNITS` is an Array of
 * Objects that meet the rules of custom units.
 */
export function checkCustomUnits(environment: IEnvironment): string[] {
  const array = customUnitsArray(environment);
  if (array === undefined) {
    return [`Environment constant "${CUSTOM_UNITS}" is missing or is not of type Array.`];
  }
  return [...readCustomUnits(array).problems];
}
