import { describe, expect, it } from "vitest";
import { Environment, Executor } from "../../src/index.js";
import {
  type Candle,
  StockContext,
  type StockContextOptions,
  StockExecutor,
  StockStandard,
  StrategyContext,
  registerStock,
} from "../../src/stock/index.js";

// Stock 1.3: the examples of the documents of the standard (docs/standards/stock) that the JSON conformance tests
// (tests/conformance/spec/stock/stock13.json) do not cover.

// docs/standards/stock/examples/indicator_examples.md, Examples 2 and 3
const EMA = `$period = PARAMETERS.period
$alpha = 2 / ($period + 1)
$x = SOURCE[I]

$window = RANGE(SOURCE, MAX(I - $period + 1, @array_indexing), I)
$complete = AND(LEN($window) == $period, LEN(FILTER($window, (e) => ISNULL(e))) == 0)

IF(ISNULL($x),
   null,
   IF(NOT(ISNULL(PREV)),
      $alpha * $x + (1 - $alpha) * PREV,
      IF($complete, AVG($window), null)))`;

const MACD = `$short = LOAD_INDICATOR("EMA", { period: PARAMETERS.short_period }, SOURCE)
$long = LOAD_INDICATOR("EMA", { period: PARAMETERS.long_period }, SOURCE)
$line = MAP($short, (s, i) => IF(OR(ISNULL(s), ISNULL($long[i])), null, s - $long[i]))
$macd = $line[I]
$signal = LOAD_INDICATOR("EMA", { period: PARAMETERS.signal_period }, $line)[I]
IF(OR(ISNULL($macd), ISNULL($signal)),
   null,
   { macd: $macd, signal: $signal, histogram: $macd - $signal })`;

function candles(closes: readonly number[], length = 900_000): Candle[] {
  return closes.map((close, i) => ({ open: close - 0.5, high: close + 0.5, low: close - 1, close, time: i * length }));
}

function environment(): Environment {
  const env = Environment.create();
  env.setNow(0);
  const registry = registerStock(env).registry;
  registry.indicators.add("EMA", EMA, { period: 14 });
  registry.indicators.add("MACD", MACD, { short_period: 2, long_period: 3, signal_period: 2 });
  return env;
}

const CLOSES = [5, 4, 3, 2, 3, 4, 5, 6, 7, 6, 5, 4];

// docs/standards/stock/examples/strategy_examples.md, Example 8 (the period of the EMA is a parameter)
const MACD_EMA200 = `<@ {
  id: "macd-ema200",
  name: "MACD + EMA200",
  context: "Stock.Strategy",
  parameters: {
    emaPeriod: { type: "Number", default: 200, min: 1, description: "Period of the trend EMA" }
  },
  stock: {
    checks: {
      aboveEma: "Price above the EMA", macdCrossUp: "MACD crosses the signal upwards", macdBelowZero: "MACD below 0",
      belowEma: "Price below the EMA", macdCrossDown: "MACD crosses the signal downwards", macdAboveZero: "MACD above 0"
    }
  }
} @>
REQUIRE "stock-1.3+"

$ema = LOAD_INDICATOR("EMA", { period: PARAMETERS.emaPeriod })
$macd = LOAD_INDICATOR("MACD", { }, { output: "macd" })
$signal = LOAD_INDICATOR("MACD", { }, { output: "signal" })

$buy = {
  aboveEma: CLOSE[I] > $ema[I],
  macdCrossUp: CROSSOVER($macd, $signal),
  macdBelowZero: $macd[I] < 0
}
$sell = {
  belowEma: CLOSE[I] < $ema[I],
  macdCrossDown: CROSSUNDER($macd, $signal),
  macdAboveZero: $macd[I] > 0
}

{ signal: SIGNAL_SCORE($buy, $sell), checks: MERGE($buy, $sell) }`;

describe("Strategies without warm-up checks (docs/standards/stock/examples/strategy_examples.md)", () => {
  it("gives a signal from -1 to 1 without an Error during the warm-up (Example 8)", () => {
    const context = StrategyContext.create(environment(), candles(CLOSES));
    const result = new StockExecutor().executeStrategy(MACD_EMA200, context);
    expect(result.successful, result.error.toString()).toBe(true);
    // The default EMA period 200 has no value on 12 candles: only the MACD conditions can be met
    expect(result.signals.every((s) => s !== null && s >= -1 && s <= 1)).toBe(true);
    const checks = result.signalObjects.map((o) => o!.keys);
    expect(checks[0]).toEqual(["signal", "checks"]);
    const first = result.signalObjects[0]!.getProperty("checks")!.getValue().toString();
    expect(first).toBe(
      "{ aboveEma: false, macdCrossUp: false, macdBelowZero: false, belowEma: false, macdCrossDown: false, macdAboveZero: false }",
    );
    expect(result.signals[0]).toBe(0);
  });

  it("weights the conditions of both sides with one Object (Example 9)", () => {
    const formula = `$ema = LOAD_INDICATOR("EMA", { period: 3 })
$buy = { aboveEma: CLOSE[I] > $ema[I], rising: CLOSE[I] > GET(CLOSE, I - 1, null) }
$sell = { belowEma: CLOSE[I] < $ema[I], falling: CLOSE[I] < GET(CLOSE, I - 1, null) }
SIGNAL_SCORE($buy, $sell, { aboveEma: 2, belowEma: 2 })`;
    const context = StrategyContext.create(environment(), candles([1, 2, 3, 4, 3, 2]));
    const result = new StockExecutor().executeStrategy(formula, context);
    expect(result.successful, result.error.toString()).toBe(true);
    // EMA(3) = [null, null, 2, 3, 3, 2.5]
    expect(result.signals).toEqual([0, 1 / 3, 1, 1, -1 / 3, -1]);
  });

  it("applies a filter of both sides to the result (Example 9)", () => {
    const formula = `$isVolatile = WINDOW(CLOSE, 3, AVG) > 2
IF($isVolatile, SIGNAL_SCORE([CLOSE[I] > 2], [CLOSE[I] < 2]), NEUTRAL)`;
    const context = StrategyContext.create(environment(), candles([1, 2, 3, 4]));
    expect(new StockExecutor().executeStrategy(formula, context).signals).toEqual([0, 0, 0, 1]);
  });
});

describe("SCORE and SIGNAL_SCORE (docs/standards/stock/functions)", () => {
  const run = (formula: string): string => Executor.create().execute(formula, environment()).value.toString();

  it.each([
    ["SIGNAL_SCORE({ a: true, b: false }, { c: true, d: false }, { a: 3, d: 3 })", "0.5"],
    ["SIGNAL_SCORE({ a: true }, { b: 1 }, { a: 1 })", "ARGUMENT_ERROR"],
    ['SIGNAL_SCORE({ a: true }, { b: false }, { a: "1" })', "ARGUMENT_ERROR"],
    ["SIGNAL_SCORE([true, 1], [])", "ARGUMENT_ERROR"],
    ["SIGNAL_SCORE([true, null], [null])", "0.5"],
    ["SIGNAL_SCORE({ a: true })", "ARGUMENT_ERROR"],
    ['SIGNAL_SCORE({ a: ERROR("x") }, { })', "[CUSTOM_ERROR (1)] x"],
    ["SIGNAL_SCORE({ a: true }, { b: false }, { a: 0 })", "0"],
    ["SCORE([null, null])", "0"],
    ["SCORE({ a: null }, { a: 2 })", "0"],
    ["SCORE([true, null], [1, 3])", "0.25"],
  ])("%j → %s", (formula, expected) => {
    const actual = run(formula);
    if (expected.endsWith("_ERROR")) expect(actual.startsWith(`[${expected} (`), actual).toBe(true);
    else expect(actual).toBe(expected);
  });

  it("is a part of stock-1.3", () => {
    expect(StockStandard.identifier).toBe("stock-1.3");
    expect(StockStandard.requiredCore).toBe("core-1.3+");
    expect(run('REQUIRE "stock-1.3+"').startsWith("[SUCCESS")).toBe(true);
  });
});

describe("Indicators with missing values (docs/standards/stock/functions/LAG.md)", () => {
  it("gives null instead of an Error for the change from the previous close", () => {
    const context = StockContext.create(environment(), candles([1, 2, 3]));
    const results = Executor.create()
      .executeIterations("CLOSE[I] - LAG(CLOSE)", context, false)
      .results.map((r) => r.toString());
    expect(results).toEqual(["null", "1", "1"]);
  });

  it("compares a key of null as false in a Stock Context", () => {
    const options: StockContextOptions = { timeframe: "15m" };
    const context = StockContext.create(environment(), candles([1]), options);
    expect(Executor.create().executeIterations("null.close > 1", context, false).results[0]!.toString()).toBe("false");
  });
});
