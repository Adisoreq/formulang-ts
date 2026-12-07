import type { IFunction, IFunctionOverload } from "../../abstractions/functions.js";
import type { IError, IValue } from "../../abstractions/primitives.js";
import type { IExpressionNode } from "../../abstractions/processing.js";
import { ContainerType } from "../../abstractions/primitives.js";
import type { IEnvironment, IStandard } from "../../abstractions/structures.js";
import { FlFunction, Procedure, isProcedure } from "../functions/function.js";
import { FlObject } from "../primitives/object.js";
import type { MetadataChecker } from "../processing/warnings.js";
import { TypeNames } from "../primitives/types.js";
import { Value } from "../primitives/value.js";
import { numberToString, SerializationVariables } from "../serialization/serializer.js";
import { CoreStandard } from "../standards/core-standard.js";
import { AbstractTree } from "./abstract-tree.js";
import { EnvironmentConstants, EnvironmentVariables } from "./context-variables.js";
import { standardIdentifier } from "./standard.js";

/**
 * Environment of the Core standard (docs/core/environment.md): the supported standards with their functions and
 * extended types, the environment constants and the default values of the environment variables.
 *
 * A formula never changes the environment: it changes the copies of the environment variables in its context.
 */
export class Environment extends FlObject implements IEnvironment {
  /**
   * Clock of the `NOW` constant: Unix time in milliseconds, UTC. Every pre-execution reads it once
   * (docs/semantics/pre-execution.md), so `NOW` does not change during an execution. `undefined`: `NOW` is the
   * value of the environment constant, set by the host application with {@link setNow}.
   */
  clock: (() => number) | undefined = Date.now;

  readonly #standards: string[] = [];
  readonly #extendedTypes: string[] = [];
  readonly #typeTree = new AbstractTree<string>(TypeNames.Object, TypeNames.Object);
  readonly #functions = new Map<string, IFunction>();
  #functionsRevision = 0;
  readonly #syntax = new Set<string>();
  readonly #environmentChecks: EnvironmentCheck[] = [];
  readonly #warningChecks: WarningCheck[] = [];

  protected constructor() {
    super();
  }

  /**
   * An environment that supports the Core standard: its functions and procedures, the constants `STANDARDS`,
   * `E`, `PI`, `PHI`, `NOW`, `TRUE`, `FALSE` and `NULL`, the variables `array_indexing`, `suppress_errors` and
   * `time_offset`, and the serialization variables.
   */
  static create(): Environment {
    const environment = new Environment();
    // Constants
    environment.initConstant("STANDARDS", Value.array([], "STANDARDS"));
    environment.initConstant("E", Value.number(Math.E, "E"));
    environment.initConstant("PI", Value.number(Math.PI, "PI"));
    environment.initConstant("PHI", Value.number((1 + Math.sqrt(5)) / 2, "PHI"));
    environment.initConstant(EnvironmentConstants.now, nowValue(Date.now()));
    // Keyword constants
    environment.initConstant("TRUE", Value.boolean(true, "TRUE"));
    environment.initConstant("FALSE", Value.boolean(false, "FALSE"));
    environment.initConstant("NULL", Value.null("NULL"));
    // Variables
    environment.initVariable(EnvironmentVariables.arrayIndexing, Value.number(0, "0"));
    environment.initVariable(EnvironmentVariables.suppressErrors, Value.boolean(false, "false"));
    environment.initVariable(EnvironmentVariables.timeOffset, Value.number(0, "0"));
    // Serialization variables
    environment.initVariable(SerializationVariables.decimalPlace, Value.number(-1, "-1"));
    environment.initVariable(SerializationVariables.splitArray, Value.boolean(false, "false"));
    environment.initVariable(SerializationVariables.splitObject, Value.boolean(false, "false"));
    environment.initVariable(SerializationVariables.includeObjectClass, Value.boolean(false, "false"));
    environment.initVariable(SerializationVariables.maxArrayPreview, Value.number(-1, "-1"));

    // core-1.3 is backward compatible: STANDARDS lists core-1.0 - core-1.2 too, so REQUIRE "core-1.0" keeps working
    for (const compatible of CoreStandard.compatibleIdentifiers) environment.registerStandard(compatible);
    environment.registerStandard(CoreStandard.instance);
    return environment;
  }

  /**
   * Pins the `NOW` constant to a point in time (Unix time in milliseconds, UTC) and stops reading the clock
   * ({@link clock} becomes `undefined`), e.g. for deterministic tests.
   */
  setNow(unixTimeMilliseconds: number): void {
    this.clock = undefined;
    this.setConstant(EnvironmentConstants.now, nowValue(unixTimeMilliseconds));
  }

  /**
   * The value of `NOW` for a new execution: the current time of the {@link clock}, or the value of the `NOW`
   * constant of the environment. `undefined` if the environment has neither.
   */
  static readNow(environment: IEnvironment): IValue | undefined {
    if (environment instanceof Environment && environment.clock !== undefined) return nowValue(environment.clock());
    const container = environment.getProperty(EnvironmentConstants.now);
    return container?.containerType === ContainerType.Constant && container.canAccessValue
      ? container.getValue()
      : undefined;
  }

  get standards(): readonly string[] {
    return [...this.#standards];
  }

  supports(standard: string): boolean {
    return this.#standards.includes(standard);
  }

  get extendedTypes(): readonly string[] {
    return [...this.#extendedTypes];
  }

  get extendedTypeTree(): AbstractTree<string> {
    return this.#typeTree;
  }

  get functions(): readonly IFunction[] {
    return [...this.#functions.values()];
  }

  getFunction(name: string): IFunction | undefined {
    return this.#functions.get(name);
  }

  /**
   * Adds a standard: its extended types, its functions, and its identifier (`<id>-<version>`) to `STANDARDS`.
   * A string adds only the identifier.
   *
   * @throws {Error} if a function or an extended type of the standard is already defined.
   */
  registerStandard(standard: IStandard | string): void {
    if (typeof standard === "string") {
      if (this.#standards.includes(standard)) return;
      this.#standards.push(standard);
      const identifiers = this.#standards.map((s) => Value.text(s));
      this.setConstant("STANDARDS", Value.array(identifiers, "STANDARDS"));
      return;
    }
    for (const type of standard.extendedTypes) {
      const parent = standard.extendedTypeTree.getNode(type)?.parent?.key;
      this.registerExtendedType(type, parent === undefined || parent === TypeNames.Object ? undefined : parent);
    }
    for (const fn of standard.namedFunctions) this.registerFunction(fn);
    this.registerStandard(standardIdentifier(standard));
  }

  /** @throws {Error} if a function with the same name is already defined. */
  registerFunction(fn: IFunction): void {
    if (this.#functions.has(fn.name)) throw new Error(`Function "${fn.name}" is already defined.`);
    this.#functions.set(fn.name, fn);
    this.#functionsRevision++;
  }

  /**
   * Adds overloads to a function of this environment, e.g. the overloads that an extension standard adds to a function
   * of a standard it requires (docs/standards/README.md, "Overloads added by extension standards"). They are checked
   * after the overloads the function has, so they only match arguments that matched no overload before. The
   * function is replaced in this environment only; other environments keep theirs.
   *
   * Formulas prepared before are prepared again for their next execution ({@link functionsRevision}).
   *
   * @returns The function before the overloads were added.
   * @throws {Error} if the function is not defined, or is not a {@link FlFunction}.
   */
  extendFunction(name: string, overloads: readonly IFunctionOverload[]): IFunction {
    const original = this.#functions.get(name);
    if (!(original instanceof FlFunction)) {
      throw new Error(
        original === undefined
          ? `Function "${name}" is not defined.`
          : `Function "${name}" cannot be extended: it is not a FlFunction.`,
      );
    }
    const all = [...original.overloads, ...overloads];
    const extended =
      original instanceof Procedure && isProcedure(original)
        ? new Procedure(
            name,
            {
              parameterCount: original.parameterCount,
              takesVariable: original.takesVariable,
              writesMemoryOnly: original.writesMemoryOnly,
            },
            all,
          )
        : new FlFunction(name, all, original.functionType, { sideEffectFree: original.sideEffectFree });
    this.#functions.set(name, extended);
    this.#functionsRevision++;
    return original;
  }

  /** Changes every time a function is registered or extended. */
  get functionsRevision(): number {
    return this.#functionsRevision;
  }

  /**
   * Enables a syntax added by an extension standard (`SyntaxFeature`), e.g. the unit literals of Units. Done by the
   * registration of the standard.
   */
  enableSyntax(feature: string): void {
    this.#syntax.add(feature);
  }

  hasSyntax(feature: string): boolean {
    return this.#syntax.has(feature);
  }

  /**
   * Adds a check of the environment of an extension standard (e.g. the `CUSTOM_UNITS` of Units) to the Core
   * environment checks of the validation (docs/standards/core/semantics/validation.md#environment-checks).
   */
  registerEnvironmentCheck(check: EnvironmentCheck): void {
    this.#environmentChecks.push(check);
  }

  /** The checks added by {@link registerEnvironmentCheck}, in their order. */
  get environmentChecks(): readonly EnvironmentCheck[] {
    return this.#environmentChecks;
  }

  /** Adds a warning of an extension standard (e.g. `QUANTITY_EQUALITY` of Units), checked for every sequence. */
  registerWarningCheck(check: WarningCheck): void {
    this.#warningChecks.push(check);
  }

  /** The checks added by {@link registerWarningCheck}, in their order. */
  get warningChecks(): readonly WarningCheck[] {
    return this.#warningChecks;
  }

  /**
   * Adds an extended type, derived from `parentType` (default: `Object`). Parents are registered before children.
   *
   * @throws {Error} if the type already exists or the parent does not exist.
   */
  registerExtendedType(extendedType: string, parentType?: string): void {
    this.#typeTree.addNode(extendedType, extendedType, parentType ?? TypeNames.Object);
    this.#extendedTypes.push(extendedType);
  }

  readonly #metadataCheckers = new Map<string, MetadataChecker>();

  /**
   * Adds the check of a top-level key of the metadata (docs/core/metadata.md, "Metadata keys"): the key of an
   * extension standard (its name in lowercase, e.g. `stock`) or `x` of the host application. A value of a wrong type
   * is a `METADATA_TYPE` warning.
   *
   * @throws {Error} if the key already has a check.
   */
  registerMetadataChecker(key: string, checker: MetadataChecker): void {
    if (this.#metadataCheckers.has(key)) throw new Error(`Metadata key "${key}" already has a check.`);
    this.#metadataCheckers.set(key, checker);
  }

  /** The check of a top-level metadata key, or `undefined`. */
  getMetadataChecker(key: string): MetadataChecker | undefined {
    return this.#metadataCheckers.get(key);
  }
}

/** Checks the environment and reports every problem as an `ENVIRONMENT_ERROR` (see `Errors.environmentError`). */
export type EnvironmentCheck = (environment: IEnvironment, report: (error: IError) => void) => void;

/**
 * Checks the expression tree of a sequence and reports warnings of an extension standard. `report` adds a warning
 * with the position of the sequence (like the Core warnings).
 */
export type WarningCheck = (
  root: IExpressionNode,
  report: (code: string, message: string) => void,
  environment: IEnvironment,
) => void;

/** A `NOW` value: Unix time in milliseconds. */
export function nowValue(unixTimeMilliseconds: number): IValue {
  return Value.number(unixTimeMilliseconds, numberToString(unixTimeMilliseconds));
}
