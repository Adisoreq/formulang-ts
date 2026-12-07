import type { IFunction } from "../abstractions/functions.js";
import type { IAbstractTree, IEnvironment, IStandard, IStandardVersion } from "../abstractions/structures.js";
import { AbstractTree, type Environment, StandardVersion, TypeNames, satisfies } from "../core/index.js";
import { elementwiseOverloads, negationOverloads } from "./elementwise.js";
import { createAlgebraFunctions } from "./functions.js";
import {
  ALGEBRA_ELEMENTWISE_FUNCTIONS,
  ALGEBRA_IDENTIFIER,
  ALGEBRA_NEGATION_FUNCTION,
  ALGEBRA_REQUIRED_CORE,
} from "./names.js";

/** The Algebra standard, `algebra-1.0` (docs/standards/algebra/README.md). It adds no types. */
export class AlgebraStandard implements IStandard {
  /** Identifier of the implemented version. */
  static readonly identifier = ALGEBRA_IDENTIFIER;
  /** Required version of the Core standard, in the `REQUIRE` format. */
  static readonly requiredCore = ALGEBRA_REQUIRED_CORE;

  readonly id = "algebra";
  readonly name = "Algebra";
  readonly version: IStandardVersion = new StandardVersion(1, 0);
  readonly extendedTypes: readonly string[] = Object.freeze([]);
  readonly extendedTypeTree: IAbstractTree<string> = new AbstractTree<string>(TypeNames.Object, TypeNames.Object);
  readonly namedFunctions: readonly IFunction[] = Object.freeze(createAlgebraFunctions());

  /** Whether the environment supports the required version of the Core standard (`core-1.3+`). */
  static isCoreSupported(environment: IEnvironment): boolean {
    return environment.standards.some((standard) => satisfies(standard, "core", ["1", "3+"]));
  }
}

/**
 * Adds the Algebra standard to an environment: `algebra-1.0` in `STANDARDS`, the functions of the standard, and the
 * element-wise overloads of `ADD`, `SUB`, `MUL`, `DIV` and `NEG`, checked after the overloads these functions have.
 *
 * @throws {Error} if the environment does not support `core-1.3+`, or the standard is already registered.
 */
export function registerAlgebra(environment: Environment): AlgebraStandard {
  if (!AlgebraStandard.isCoreSupported(environment)) {
    throw new Error(`The Algebra standard requires ${AlgebraStandard.requiredCore}.`);
  }
  const standard = new AlgebraStandard();
  environment.registerStandard(standard);
  for (const name of ALGEBRA_ELEMENTWISE_FUNCTIONS) {
    environment.extendFunction(name, elementwiseOverloads(environment.getFunction(name)!));
  }
  const negation = environment.getFunction(ALGEBRA_NEGATION_FUNCTION)!;
  environment.extendFunction(ALGEBRA_NEGATION_FUNCTION, negationOverloads(negation));
  return standard;
}
