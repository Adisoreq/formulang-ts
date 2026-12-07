/**
 * Runner of the language-independent conformance tests of the standard (FormuLang `tests/README.md`, copied to
 * `tests/conformance/spec`): builds the environment, the context and the registry of a case, executes its formula
 * and compares the outcome with `expected`. A port of the `ConformanceRunner` of FormuLang.NET.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Context,
  CoreStandard,
  Environment,
  ExecutionResult,
  Executor,
  FlObject,
  type IError,
  type IObject,
  type IValue,
  IterationContext,
  TimeContext,
  TypeNames,
  Validator,
  Value,
  serialize,
} from "../../src/index.js";
import { AlgebraStandard, registerAlgebra } from "../../src/algebra/index.js";
import type { PatternDefinition } from "../../src/stock/index.js";
import { UnitsStandard, registerUnits } from "../../src/units/index.js";
import {
  type Candle,
  Definition,
  type FormulaCollection,
  IndicatorDefinition,
  InvalidDefinitionError,
  StrategyDefinition,
  IndicatorContext,
  PatternContext,
  StockContext,
  type StockContextOptions,
  StockStandard,
  StrategyContext,
  type TimeframeCandles,
  registerStock,
} from "../../src/stock/index.js";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

export interface ConformanceCase {
  readonly id: string;
  readonly file: string;
  readonly standards: readonly string[];
  readonly context: JsonObject;
  readonly environment: JsonObject | undefined;
  readonly registry: JsonObject | undefined;
  readonly formula: string;
  readonly expected: JsonObject;
  /** Formula models: the given parameter values. */
  readonly given: JsonObject;
}

/** Standards implemented by the library. A case that requires another standard is skipped. */
// The 1.1 versions are backward compatible, so the cases of the 1.0 versions apply too
export const supportedStandards: ReadonlySet<string> = new Set([
  ...CoreStandard.compatibleIdentifiers,
  CoreStandard.identifier,
  ...StockStandard.compatibleIdentifiers,
  StockStandard.identifier,
  AlgebraStandard.identifier,
  UnitsStandard.identifier,
]);

export const specDirectory = join(dirname(fileURLToPath(import.meta.url)), "spec");

// Loading

function jsonFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return jsonFiles(path);
      return entry.name.endsWith(".json") && entry.name !== "schema.json" ? [path] : [];
    })
    .sort();
}

/** A formula is a text, or an array of lines joined with a new line. */
const readFormula = (formula: Json): string => (Array.isArray(formula) ? formula.join("\n") : (formula as string));

export function loadCases(): ConformanceCase[] {
  const cases: ConformanceCase[] = [];
  const ids = new Set<string>();
  for (const path of jsonFiles(specDirectory)) {
    const file = relative(specDirectory, path).replaceAll("\\", "/");
    const root = JSON.parse(readFileSync(path, "utf8")) as JsonObject;
    const standards = root["standards"] as string[];
    const defaults = root["defaults"] as JsonObject | undefined;
    for (const item of root["cases"] as JsonObject[]) {
      const id = item["id"] as string;
      if (ids.has(id)) throw new Error(`The case identifier "${id}" is used more than once.`);
      ids.add(id);
      const pick = (key: string): JsonObject | undefined => (item[key] ?? defaults?.[key]) as JsonObject | undefined;
      cases.push({
        id,
        file,
        standards: [...standards, ...((item["standards"] as string[] | undefined) ?? [])],
        context: pick("context") ?? { type: "Default" },
        environment: pick("environment"),
        registry: pick("registry"),
        formula: readFormula(item["formula"]!),
        expected: item["expected"] as JsonObject,
        given: (item["given"] as JsonObject | undefined) ?? {},
      });
    }
  }
  return cases;
}

// Running

/**
 * Executes the case and returns the problems found; an empty list means that the case passed.
 *
 * @param extensions Standards registered in addition to the standards of the case (e.g. `algebra-1.0` for a Core
 * case): a formula that gives a value without an extension standard gives the same value with it
 * (docs/standards/README.md, "Overloads added by extension standards", "Syntax added by extension standards").
 */
export function runCase(testCase: ConformanceCase, extensions: readonly string[] = []): string[] {
  const environment = createEnvironment(testCase, extensions);
  const [name, expected] = Object.entries(testCase.expected)[0]!;
  const problems: string[] = [];
  switch (name) {
    case "errors":
      compareValidation(new Validator().validate(testCase.formula, environment).errors, expected as Json[], problems);
      break;
    case "results": {
      const results = executeAll(testCase, environment);
      const items = expected as Json[];
      if (results.length !== items.length) {
        problems.push(`${results.length} iterations were executed, ${items.length} expected.`);
      }
      for (let i = 0; i < Math.min(results.length, items.length); i++) {
        compareOutcome(results[i]!, items[i]!, `iteration ${i}: `, problems);
      }
      break;
    }
    case "result":
      compareOutcome(executeSingle(testCase, environment), expected, "", problems);
      break;
    case "metadata": {
      const reading = Executor.create().readMetadata(testCase.formula, environment);
      if (!reading.successful) {
        problems.push(`The metadata reading failed: ${reading.error.name}: ${reading.error.message}`);
      } else if (!valueEquals(reading.metadata, expected)) {
        problems.push(`Expected the metadata ${JSON.stringify(expected)}, got ${serialize(reading.metadata)}.`);
      }
      break;
    }
    case "warnings": {
      const executor = Executor.create();
      const prepared = executor.prepare(testCase.formula, createContext(testCase, environment, executor));
      if (prepared instanceof ExecutionResult) {
        problems.push(`The preparation failed: ${prepared.error.name}: ${prepared.error.message}`);
        break;
      }
      const codes = prepared.warnings.map((warning) => warning.code);
      if (JSON.stringify(codes) !== JSON.stringify(expected)) {
        problems.push(
          `Expected the warnings ${JSON.stringify(expected)}, got ` +
            JSON.stringify(prepared.warnings.map((warning) => warning.toString())),
        );
      }
      break;
    }
    case "error": {
      const result = executeSingle(testCase, environment);
      const { code, message } = expected as { code: string; message?: string };
      if (result.successful) problems.push(`Expected ${code}, but the execution succeeded with ${result.toString()}.`);
      else if (result.error.name !== code)
        problems.push(`Expected ${code}, got ${result.error.name}: ${result.error.message}`);
      else if (message !== undefined && message !== result.error.message) {
        problems.push(`Expected the message "${message}", got "${result.error.message}".`);
      }
      break;
    }
    case "definition":
    case "invalid":
    case "parameters":
    case "problems":
    case "outputs":
    case "matches":
    case "signals":
      runModelCase(testCase, environment, name, expected, problems);
      break;
    default:
      problems.push(`Unknown expected outcome "${name}".`);
  }
  return problems;
}

const contextType = (testCase: ConformanceCase): string => testCase.context["type"] as string;

function executeSingle(testCase: ConformanceCase, environment: Environment): ExecutionResult {
  if (contextType(testCase) === "Default") return Executor.create().execute(testCase.formula, environment);
  // A single outcome of an iterated context: the first failed iteration, or the last one
  const results = executeAll(testCase, environment);
  return results.find((r) => !r.successful) ?? results.at(-1)!;
}

function executeAll(testCase: ConformanceCase, environment: Environment): readonly ExecutionResult[] {
  const executor = Executor.create();
  const context = testCase.context;
  const created = createContext(testCase, environment, executor);
  if (created instanceof TimeContext) {
    const frames = (context["frames"] as JsonObject[]).map((frame) => ({
      timeSeconds: frame["time_s"] as number,
      deltaSeconds: frame["dtime_s"] as number,
      ...(typeof frame["now"] === "number" ? { now: frame["now"] } : {}),
    }));
    return executor.executeFrames(testCase.formula, created, frames, false).results;
  }
  if (created instanceof IterationContext) return executor.executeIterations(testCase.formula, created, false).results;
  return [executor.execute(testCase.formula, created)];
}

/** The context of a case. */
function createContext(testCase: ConformanceCase, environment: Environment, executor: Executor): Context {
  const context = testCase.context;
  switch (contextType(testCase)) {
    case "Default":
      return Context.create(environment);
    case "Iteration":
      return IterationContext.create(environment, context["n"] as number);
    case "Time":
      return TimeContext.create(environment);
    default:
      return createStockContext(context, environment, executor);
  }
}

function createStockContext(context: JsonObject, environment: Environment, executor: Executor): StockContext {
  const candles = (context["candles"] as JsonObject[]).map(readCandle);
  const parameters = context["parameters"] === undefined ? undefined : (toValue(context["parameters"]).raw as IObject);
  const options = stockOptions(context, executor);
  switch (context["type"]) {
    case "Stock":
      return StockContext.create(environment, candles, options);
    case "Indicator": {
      const source = context["source"] as (number | null)[] | undefined;
      return IndicatorContext.create(environment, candles, options, parameters, source);
    }
    case "Pattern":
      return PatternContext.create(environment, candles, options, parameters);
    case "Strategy":
      return StrategyContext.create(environment, candles, options, parameters);
    default:
      throw new Error(`Unknown context type "${String(context["type"])}".`);
  }
}

/** `timeframe`, `instrument`, `timeframe_length` and `timeframes` of a Stock context (stock-1.2). */
function stockOptions(context: JsonObject, executor: Executor): StockContextOptions {
  const timeframes = context["timeframes"] as Record<string, JsonObject> | undefined;
  return {
    executor,
    timeframe: (context["timeframe"] as string | undefined) ?? null,
    instrument: (context["instrument"] as string | undefined) ?? null,
    ...(typeof context["timeframe_length"] === "number" ? { timeframeLength: context["timeframe_length"] } : {}),
    ...(timeframes === undefined
      ? {}
      : {
          timeframes: Object.fromEntries(
            Object.entries(timeframes).map(([name, data]): [string, TimeframeCandles] => [
              name,
              { length: data["length"] as number, candles: (data["candles"] as JsonObject[]).map(readCandle) },
            ]),
          ),
        }),
  };
}

function readCandle(candle: JsonObject): Candle {
  const optional = (key: string): number | null => (typeof candle[key] === "number" ? candle[key] : null);
  return {
    open: candle["open"] as number,
    high: candle["high"] as number,
    low: candle["low"] as number,
    close: candle["close"] as number,
    volume: optional("volume"),
    time: optional("time"),
  };
}

// Formula models (docs/implementation/formula_models.md)

function runModelCase(
  testCase: ConformanceCase,
  environment: Environment,
  name: string,
  expected: Json,
  problems: string[],
): void {
  let definition: IndicatorDefinition | PatternDefinition | StrategyDefinition;
  try {
    definition = Definition.fromFormula(testCase.formula, environment);
  } catch (error) {
    if (!(error instanceof InvalidDefinitionError)) throw error;
    if (name !== "invalid") problems.push(`The formula is not a definition: ${error.reason}: ${error.message}`);
    else if (error.reason !== expected) problems.push(`Expected the reason ${String(expected)}, got ${error.reason}.`);
    return;
  }
  const given = toValue(testCase.given).raw as IObject;
  switch (name) {
    case "invalid":
      problems.push(`Expected an invalid definition (${String(expected)}), got a ${definition.kind}.`);
      return;
    case "definition": {
      const actual = {
        kind: definition.kind,
        id: definition.id,
        name: definition.name,
        category: definition.category ?? null,
        parameters: definition.parameters.map((spec) => spec.key),
        outputs: definition instanceof IndicatorDefinition ? (definition.outputs?.map((o) => o.key) ?? null) : null,
        checks: definition instanceof StrategyDefinition ? (definition.checks?.map((c) => c.key) ?? null) : null,
      };
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        problems.push(`Expected the definition ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
      }
      return;
    }
    case "parameters":
    case "problems": {
      const normalization = definition.normalize(given, environment);
      if (name === "parameters") {
        if (normalization.parameters === undefined) {
          problems.push(`Expected parameters, got the problems ${JSON.stringify(normalization.problems)}.`);
        } else if (!valueEquals(Value.object(normalization.parameters), expected)) {
          problems.push(
            `Expected ${JSON.stringify(expected)}, got ${serialize(Value.object(normalization.parameters))}.`,
          );
        }
      } else {
        const actual = normalization.problems.map(({ key, code }) => ({ key, code }));
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          problems.push(`Expected the problems ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
        }
      }
      return;
    }
  }
  const chart = {
    ...stockOptions(testCase.context, Executor.create()),
    candles: (testCase.context["candles"] as JsonObject[]).map(readCandle),
  };
  const instance = definition.instance(given, environment);
  const run = instance.compute(environment, chart);
  if (!run.successful) {
    problems.push(`The run failed: ${run.error.name}: ${run.error.message}`);
    return;
  }
  let actual: unknown;
  if ("outputs" in run) actual = Object.fromEntries(run.outputs);
  else if ("matches" in run) actual = run.matches;
  else {
    actual = run.signals.map((signal) => ({
      index: signal.index,
      time: signal.time,
      signal: signal.signal,
      ...(signal.reason === undefined ? {} : { reason: signal.reason }),
      ...(signal.checks === undefined ? {} : { checks: signal.checks }),
      ...(Object.keys(signal.extra).length === 0 ? {} : { extra: signal.extra }),
    }));
  }
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    problems.push(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}.`);
  }
}

// Environment

function createEnvironment(testCase: ConformanceCase, extensions: readonly string[]): Environment {
  const environment = Environment.create();
  const standards = [...testCase.standards, ...extensions];
  if (standards.some((s) => s.startsWith("stock-"))) {
    const registry = registerStock(environment).registry;
    if (testCase.registry !== undefined) {
      addDefinitions(testCase.registry, "indicators", registry.indicators);
      addDefinitions(testCase.registry, "patterns", registry.patterns);
    }
  }
  if (standards.some((s) => s.startsWith("algebra-"))) registerAlgebra(environment);
  if (standards.some((s) => s.startsWith("units-"))) registerUnits(environment);
  // Deterministic tests: NOW is 0 unless the case gives it
  environment.setNow(0);
  const changes = testCase.environment;
  if (changes === undefined) return environment;
  for (const [name, value] of Object.entries((changes["constants"] as JsonObject | undefined) ?? {})) {
    environment.setConstant(name, toValue(value));
  }
  for (const [name, value] of Object.entries((changes["variables"] as JsonObject | undefined) ?? {})) {
    // The value may have a wrong type on purpose, to test the validation
    environment.removeProperty(name);
    environment.initVariable(name, toValue(value));
  }
  for (const name of (changes["omit"] as string[] | undefined) ?? []) environment.removeProperty(name);
  return environment;
}

function addDefinitions(registry: JsonObject, part: string, collection: FormulaCollection): void {
  for (const definition of (registry[part] as JsonObject[] | undefined) ?? []) {
    const parameters = Object.entries((definition["parameters"] as JsonObject | undefined) ?? {}).map(
      ([name, value]) => [name, toValue(value)] as const,
    );
    collection.add(definition["id"] as string, readFormula(definition["formula"]!), Object.fromEntries(parameters));
  }
}

// Values

/** JSON value as a FormuLang value; an object with the `$type` key has that extended type. */
export function toValue(json: Json): IValue {
  if (json === null) return Value.null();
  switch (typeof json) {
    case "boolean":
      return Value.boolean(json);
    case "number":
      return Value.number(json);
    case "string":
      return Value.text(json);
  }
  if (Array.isArray(json)) return Value.array(json.map(toValue));
  const object = new FlObject();
  let type: string | undefined;
  for (const [key, value] of Object.entries(json)) {
    if (key === "$type") type = value as string;
    else object.initVariable(key, toValue(value));
  }
  return Value.object(object, type);
}

function compareOutcome(result: ExecutionResult, expected: Json, prefix: string, problems: string[]): void {
  if (expected !== null && typeof expected === "object" && !Array.isArray(expected) && "$error" in expected) {
    const code = expected["$error"] as string;
    if (result.successful) problems.push(`${prefix}expected ${code}, got ${result.toString()}.`);
    else if (result.error.name !== code) {
      problems.push(`${prefix}expected ${code}, got ${result.error.name}: ${result.error.message}`);
    }
    return;
  }
  if (!result.successful) {
    problems.push(`${prefix}expected ${JSON.stringify(expected)}, got ${result.error.name}: ${result.error.message}`);
    return;
  }
  if (!valueEquals(result.value, expected)) {
    problems.push(`${prefix}expected ${JSON.stringify(expected)}, got ${result.toString()}.`);
  }
}

/**
 * Numbers are equal if they differ by at most `1e-9` times the larger absolute value (or by `1e-12` near 0).
 * Object keys are compared in order. Delegates are not compared.
 */
export function valueEquals(actual: IValue, expected: Json): boolean {
  if (expected === null) return actual.type.base === TypeNames.Null;
  switch (typeof expected) {
    case "boolean":
      return actual.raw === expected;
    case "number": {
      if (actual.type.base !== TypeNames.Number || typeof actual.raw !== "number") return false;
      const scale = Math.max(Math.abs(actual.raw), Math.abs(expected));
      return Math.abs(actual.raw - expected) <= (scale < 1e-3 ? 1e-12 : 1e-9 * scale);
    }
    case "string":
      return actual.type.base === TypeNames.Text && actual.raw === expected;
  }
  if (Array.isArray(expected)) {
    if (actual.type.base !== TypeNames.Array) return false;
    const elements = actual.raw as readonly IValue[];
    return elements.length === expected.length && elements.every((e, i) => valueEquals(e, expected[i]!));
  }
  if (actual.type.base === TypeNames.Delegate) return true;
  if (actual.type.base !== TypeNames.Object) return false;
  const object = actual.raw as IObject;
  const properties = Object.entries(expected).filter(([key]) => key !== "$type");
  const type = expected["$type"] as string | undefined;
  return (
    actual.type.extended === type &&
    object.keys.length === properties.length &&
    object.keys.every((key, i) => key === properties[i]![0]) &&
    properties.every(([key, value]) => valueEquals(object.getProperty(key)!.getValue(), value))
  );
}

function compareValidation(errors: readonly IError[], expected: Json[], problems: string[]): void {
  if (errors.length !== expected.length) {
    problems.push(
      `Expected ${expected.length} validation errors, got ${errors.length}: ` +
        errors.map((e) => `${e.name}: ${e.message}`).join("; "),
    );
  }
  for (let i = 0; i < Math.min(errors.length, expected.length); i++) {
    const { code, message } = expected[i] as { code: string; message?: string };
    if (errors[i]!.name !== code) problems.push(`Error ${i}: expected ${code}, got ${errors[i]!.name}.`);
    if (message !== undefined && message !== errors[i]!.message) {
      problems.push(`Error ${i}: expected "${message}", got "${errors[i]!.message}".`);
    }
  }
}
