// ExecutionOptions of the executions in many iterations or frames, and the boolean stopOnError of 1.3.0.
import { describe, expect, it } from "vitest";
import {
  Environment,
  Executor,
  IterationContext,
  TimeContext,
  type ExecutionOptionsArgument,
} from "../../src/index.js";
import { PatternContext, StockExecutor, StrategyContext, registerStock, type Candle } from "../../src/stock/index.js";

// The iteration with I == 1 results in an Error
const FAILING = "IF(I == 1, 1 / 0, I)";

const candles: Candle[] = [1, 2, 3, 4].map((close) => ({ open: close, high: close, low: close, close }));

function stock(): Environment {
  const environment = Environment.create();
  registerStock(environment);
  return environment;
}

const iterate = (options?: ExecutionOptionsArgument): number =>
  Executor.create().executeIterations(FAILING, IterationContext.create(Environment.create(), 4), options).results
    .length;

describe("Execution options", () => {
  it("stop at the first Error by default", () => {
    expect(iterate()).toBe(2);
    expect(iterate({})).toBe(2);
    expect(iterate({ stopOnError: true })).toBe(2);
  });

  it("continue after an Error with stopOnError: false, with null as PREV", () => {
    const context = IterationContext.create(Environment.create(), 3);
    const run = Executor.create().executeIterations("IF(I == 1, 1 / 0, PREV)", context, { stopOnError: false });
    expect(run.results.map((r) => r.value.toString())).toEqual(["null", run.results[1]!.value.toString(), "null"]);
    expect(run.results[1]!.successful).toBe(false);
  });

  it("accept the boolean of 1.3.0", () => {
    expect(iterate(true)).toBe(2);
    expect(iterate(false)).toBe(4);
  });

  it("apply to resumed iterations", () => {
    const executor = Executor.create();
    const context = IterationContext.create(Environment.create(), 2);
    executor.executeIterations(FAILING, context, { stopOnError: false });
    context.extend(4);
    expect(executor.resumeIterations("IF(I == 2, 1 / 0, I)", context, { stopOnError: false }).results).toHaveLength(2);
  });

  it("apply to frames", () => {
    const frames = [0, 1, 2].map((t) => ({ timeSeconds: t, deltaSeconds: 1 }));
    const run = (options?: ExecutionOptionsArgument): number =>
      Executor.create().executeFrames(
        "IF(TIME_S == 1, 1 / 0, TIME_S)",
        TimeContext.create(Environment.create()),
        frames,
        options,
      ).results.length;
    expect(run()).toBe(2);
    expect(run({ stopOnError: false })).toBe(3);
    expect(run(false)).toBe(3);
  });

  it("apply to patterns and strategies", () => {
    const executor = new StockExecutor();
    const environment = stock();
    const pattern = (options?: ExecutionOptionsArgument): number =>
      executor.executePattern(FAILING, PatternContext.create(environment, candles), options).iterations.results.length;
    expect(pattern()).toBe(2);
    expect(pattern({ stopOnError: false })).toBe(4);
    const strategy = (options?: ExecutionOptionsArgument): number =>
      executor.executeStrategy(FAILING, StrategyContext.create(environment, candles), options).signals.length;
    expect(strategy({ stopOnError: false })).toBe(4);
    expect(strategy(false)).toBe(4);
  });
});
