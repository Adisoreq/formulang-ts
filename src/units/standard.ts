import type { IFunction } from "../abstractions/functions.js";
import { SyntaxFeature } from "../abstractions/processing.js";
import type { IAbstractTree, IEnvironment, IStandard, IStandardVersion } from "../abstractions/structures.js";
import { AbstractTree, type Environment, Errors, StandardVersion, TypeNames, Value, satisfies } from "../core/index.js";
import {
  additionOverloads,
  aggregateOverloads,
  comparisonOverloads,
  powerOverloads,
  productOverloads,
  rootOverloads,
  roundOverloads,
  signOverloads,
} from "./arithmetic.js";
import { checkCustomUnits } from "./custom-units.js";
import { createUnitsFunctions } from "./functions.js";
import { CUSTOM_UNITS, QUANTITY_TYPE, UNITS_IDENTIFIER, UNITS_REQUIRED_CORE } from "./names.js";
import { quantityEqualityCheck } from "./warnings.js";

/** The Units standard, `units-1.0` (docs/standards/units/README.md). */
export class UnitsStandard implements IStandard {
  /** Identifier of the implemented version. */
  static readonly identifier = UNITS_IDENTIFIER;
  /** Required version of the Core standard, in the `REQUIRE` format. */
  static readonly requiredCore = UNITS_REQUIRED_CORE;

  readonly id = "units";
  readonly name = "Units";
  readonly version: IStandardVersion = new StandardVersion(1, 0);
  readonly extendedTypes: readonly string[] = Object.freeze([QUANTITY_TYPE]);
  readonly extendedTypeTree: IAbstractTree<string>;
  readonly namedFunctions: readonly IFunction[] = Object.freeze(createUnitsFunctions());

  constructor() {
    const tree = new AbstractTree<string>(TypeNames.Object, TypeNames.Object);
    tree.addNode(QUANTITY_TYPE, QUANTITY_TYPE, TypeNames.Object);
    this.extendedTypeTree = tree;
  }

  /** Whether the environment supports the required version of the Core standard (`core-1.3+`). */
  static isCoreSupported(environment: IEnvironment): boolean {
    return environment.standards.some((standard) => satisfies(standard, "core", ["1", "3+"]));
  }
}

/**
 * Adds the Units standard to an environment: `units-1.0` in `STANDARDS`, the type `Units.Quantity`, the functions of
 * the standard, the constant `CUSTOM_UNITS` (`[]`) with its environment check, the overloads of the Core functions
 * for quantities (checked after the overloads these functions have), the warning `QUANTITY_EQUALITY` and the unit
 * literals (`250cm`).
 *
 * @throws {Error} if the environment does not support `core-1.3+`, or the standard is already registered.
 */
export function registerUnits(environment: Environment): UnitsStandard {
  if (!UnitsStandard.isCoreSupported(environment)) {
    throw new Error(`The Units standard requires ${UnitsStandard.requiredCore}.`);
  }
  const standard = new UnitsStandard();
  environment.registerStandard(standard);
  environment.initConstant(CUSTOM_UNITS, Value.array([], CUSTOM_UNITS));
  const core = (name: string): IFunction => environment.getFunction(name)!;
  const extend: [string, () => ReturnType<typeof additionOverloads>][] = [
    ["ADD", () => additionOverloads("ADD", 1)],
    ["SUB", () => additionOverloads("SUB", -1)],
    ["MUL", () => productOverloads("MUL", false)],
    ["DIV", () => productOverloads("DIV", true)],
    ["NEG", () => signOverloads((value) => -value)],
    ["ABS", () => signOverloads(Math.abs)],
    ["ROUND", () => roundOverloads(core("ROUND"))],
    ["POW", () => powerOverloads(core("POW"))],
    ["SQRT", () => rootOverloads(core("SQRT"))],
    ["LES", () => comparisonOverloads("LES", (a, b) => a < b)],
    ["LEQ", () => comparisonOverloads("LEQ", (a, b) => a <= b)],
    ["GRE", () => comparisonOverloads("GRE", (a, b) => a > b)],
    ["GEQ", () => comparisonOverloads("GEQ", (a, b) => a >= b)],
    ["MIN", () => aggregateOverloads("MIN")],
    ["MAX", () => aggregateOverloads("MAX")],
    ["SUM", () => aggregateOverloads("SUM")],
    ["AVG", () => aggregateOverloads("AVG")],
  ];
  for (const [name, overloads] of extend) environment.extendFunction(name, overloads());
  environment.registerEnvironmentCheck((env, report) => {
    for (const problem of checkCustomUnits(env)) report(Errors.environmentError(problem));
  });
  environment.registerWarningCheck(quantityEqualityCheck);
  environment.enableSyntax(SyntaxFeature.unitLiterals);
  return standard;
}
