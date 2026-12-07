// The compiled evaluator against the tree interpreter of 1.3.0 (tests/support/tree-evaluator.ts): the same results,
// errors, memory and order of side effects, for the formulas of the web preview in every context type and for
// formulas written to reach the rules of the evaluation order.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  Environment,
  Evaluator,
  Executor,
  FlObject,
  IterationContext,
  TimeContext,
  Value,
  hostFunction,
  type IEvaluator,
  type IObject,
  type IValue,
} from "../../src/index.js";
import {
  IndicatorContext,
  PatternContext,
  StrategyContext,
  registerStock,
  type Candle,
} from "../../src/stock/index.js";
import { registerAlgebra } from "../../src/algebra/index.js";
import { registerUnits } from "../../src/units/index.js";
import { TreeEvaluator } from "../support/tree-evaluator.js";

const FORMULAS = fileURLToPath(new URL("../../samples/web-preview/data/formulas/", import.meta.url));

function formulaFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? formulaFiles(path) : name.endsWith(".fl") ? [path] : [];
  });
}

const read = (relative: string): string => readFileSync(join(FORMULAS, relative), "utf8");

function candles(count: number): Candle[] {
  let seed = 7;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const result: Candle[] = [];
  let close = 100;
  for (let i = 0; i < count; i++) {
    const open = close;
    close = Math.max(1, open * (1 + (random() - 0.5) * 0.06));
    const high = Math.max(open, close) * (1 + random() * 0.01);
    const low = Math.min(open, close) * (1 - random() * 0.01);
    result.push({ open, high, low, close, volume: Math.round(random() * 1000), time: i * 86_400_000 });
  }
  return result;
}

const CANDLES = candles(120);

const PARAMETERS: Record<string, number> = {
  period: 14,
  deviations: 2,
  short_period: 12,
  long_period: 26,
  signal_period: 9,
  shadow: 2,
  max_upper: 0.1,
  max_lower: 0.1,
  oversold: 30,
  threshold: 0.5,
  trend: 20,
  count: 5,
};

function parameters(): IObject {
  return FlObject.from(Object.entries(PARAMETERS).map(([key, value]) => [key, Value.number(value)] as const));
}

/**
 * An environment like the one of the web preview (with Algebra and Units), with a host function that records its
 * calls.
 */
function environment(calls: string[]): Environment {
  const environment = Environment.create();
  environment.setNow(1_764_547_200_000);
  const registry = registerStock(environment).registry;
  registerAlgebra(environment);
  registerUnits(environment);
  const defaults = { period: 14, short_period: 12, long_period: 26, signal_period: 9, deviations: 2 };
  registry.indicators.add("SMA", read("indicator/sma.fl"), defaults);
  registry.indicators.add("EMA", read("indicator/ema.fl"), defaults);
  registry.indicators.add("RSI", read("indicator/rsi.fl"), defaults);
  registry.indicators.add("MACD", read("indicator/macd.fl"), defaults);
  registry.indicators.add("BOLLINGER", read("indicator/bollinger.fl"), defaults);
  registry.patterns.add("ENGULFING", read("pattern/bullish-engulfing.fl"), {});
  environment.registerFunction(
    hostFunction("RECORD", (...args: unknown[]) => {
      calls.push(args.map((a) => JSON.stringify(a)).join(","));
      return args[0] ?? null;
    }),
  );
  return environment;
}

function show(value: IValue): string {
  return `${value.type.toString()} ${value.toString()}`;
}

function memory(context: IterationContext): string {
  return context.memory
    .entries()
    .map(([key, value]) => `${key}=${show(value)}`)
    .join(";");
}

/** Everything a formula gives in every context type with an evaluator: results, memory and the calls of RECORD. */
function trace(formula: string, evaluator: IEvaluator): string[] {
  const calls: string[] = [];
  const env = environment(calls);
  const executor = Executor.create().withEvaluator(evaluator);
  const out: string[] = [];
  out.push("default: " + show(executor.execute(formula, env).value));

  const iteration = IterationContext.create(env, 25);
  out.push(...executor.executeIterations(formula, iteration, false).results.map((r) => "iteration: " + show(r.value)));
  out.push("memory: " + memory(iteration));

  const contexts: [string, IterationContext][] = [
    ["indicator", IndicatorContext.create(env, CANDLES, executor, parameters())],
    ["pattern", PatternContext.create(env, CANDLES, executor, parameters())],
    ["strategy", StrategyContext.create(env, CANDLES, executor, parameters())],
  ];
  for (const [name, context] of contexts) {
    out.push(...executor.executeIterations(formula, context, false).results.map((r) => `${name}: ${show(r.value)}`));
    out.push("memory: " + memory(context));
  }

  const time = TimeContext.create(env);
  const frames = Array.from({ length: 10 }, (_, i) => ({ timeSeconds: i / 4, deltaSeconds: 0.25, now: 1000 * i }));
  out.push(...executor.executeFrames(formula, time, frames, false).results.map((r) => "time: " + show(r.value)));
  out.push(...calls.map((call) => "RECORD " + call));
  return out;
}

function expectSame(formula: string): void {
  const compiled = trace(formula, new Evaluator());
  const reference = trace(formula, new TreeEvaluator());
  expect(compiled).toEqual(reference);
}

// Every case runs a formula in every context type with two evaluators (a recursive lambda reaches the depth of 256
// invocations in every execution, because IF computes both branches), so it may take seconds on a busy machine
const TIMEOUT = 30_000;

describe("Compiled evaluator", { timeout: TIMEOUT }, () => {
  describe("gives the results of the tree interpreter for the formulas of the web preview", () => {
    for (const path of formulaFiles(FORMULAS)) {
      const name = path.slice(FORMULAS.length).replaceAll("\\", "/");
      it(name, () => expectSame(readFileSync(path, "utf8")));
    }
  });

  describe("gives the same results with values and arrays that are not frozen (Value.freezeValues)", () => {
    for (const path of formulaFiles(FORMULAS)) {
      const name = path.slice(FORMULAS.length).replaceAll("\\", "/");
      it(name, () => {
        const formula = readFileSync(path, "utf8");
        const frozen = Value.freezeValues;
        try {
          Value.freezeValues = true;
          const withFrozen = trace(formula, new Evaluator());
          Value.freezeValues = false;
          expect(trace(formula, new Evaluator())).toEqual(withFrozen);
        } finally {
          Value.freezeValues = frozen;
        }
      });
    }
  });

  describe("keeps the order of evaluation and the writes to the memory", () => {
    const cases = [
      // Side effects in the order of the parsing queue, also in the branches of IF
      "RECORD(1) + RECORD(2, RECORD(3)) * RECORD(4)",
      'IF(I > 3, RECORD("then", I), RECORD("else", I))',
      '$x = IF(RECORD(I) > 2, 1, 2)\n$x + RECORD("x", $x)',
      "IF(1, RECORD(1), RECORD(2))",
      // Writes on the selected path only
      'IF(I > 2, STORE("a", I), STORE("b", I))\nRECALL("a", 0) + RECALL("b", 0)',
      'AND(I > 3, STORE("c", I))\nOR(I > 3, STORE("d", I))\n[RECALL("c"), RECALL("d")]',
      'IF(I, STORE("e", 1), STORE("f", 2))',
      // Two writes on different levels: the deeper one is evaluated first in the queue
      '[STORE("g", 1), [STORE("g", 2)]]\nRECALL("g")',
      'STORE("h", RECALL("h", 0) + 1)\nRECALL("h")',
      'MAP([1, 2, 3], (x) => STORE("m" + TEXT(x), x * I))\nRECALL("m2")',
      'IF(I > 1, MAP([1, 2], (x) => IF(x > 1, STORE("n", x), CLEAR("n"))), 0)\nRECALL("n", -1)',
      'STORE("p", I)\nCLEAR("p")\nSTORE("q", I)\n[RECALL("p"), RECALL("q")]',
      'IF(I > 2, 1 / 0, STORE("r", I))',
      // Variables, lambdas and scopes
      "$f = (x) => (y) => x + y + I\n$g = $f(10)\n$g(5)",
      "$a = 1\n$a = $a + 1\n$b\n$b = 3\n$a * $b",
      "@array_indexing = 1\nI",
      "$x = (a, a) => a\n$x(1, 2)",
      "((x) => x * 2)(I)",
      "REDUCE(SEQ(5), (acc, e) => acc + e * I, 0)",
      "$rec = (n) => IF(n <= 0, 0, n + $rec(n - 1))\n$rec(10)",
      "PREV + 1",
      "LEN(HISTORY)",
      "UNKNOWN_FUNCTION(1)",
      "$missing + 1",
      "@suppress_errors = true\n1 / 0\n2",
      // Algebra and Units: added overloads and unit literals
      "[I, 1] * 2 + [1, null]",
      "NORM([I, 3]) + DOT([1, 2], [I, I])",
      'IF(I > 2, 1m + 50cm, CONVERT(2km, "m"))',
      'STORE("d", RECALL("d", 0m) + 1m)\nRECALL("d", 0m) > 3m',
      "$q = I * 1m\n$q == 2m",
      "SUM(MAP(SEQ(3), (x) => x * 1kg))",
    ];
    for (const formula of cases) it(JSON.stringify(formula), () => expectSame(formula));
  });
});
