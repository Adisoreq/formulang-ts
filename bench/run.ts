/**
 * Benchmark of formulas executed for every candle (Iteration Contexts of the Stock standard).
 *
 *   npm run bench                    all cases, 10 000 candles
 *   npm run bench -- 2000 rsi ema    2 000 candles, only the cases whose name contains "rsi" or "ema"
 *
 * Every case reports the time per candle (the shortest of the runs) and, where a plain TypeScript implementation exists, how
 * many times slower the formula is. The results of the formulas are checked against the plain implementations, so a
 * faster evaluator that computes something else fails here.
 */
import {
  Environment,
  Executor,
  FlObject,
  Value,
  type IValue,
  type IObject,
  type IPreparedFormula,
  type IEvaluator,
} from "../src/index.js";
import { TreeEvaluator } from "../tests/support/tree-evaluator.js";
import { PreparedFormula } from "../src/core/processing/results.js";
import {
  IndicatorContext,
  PatternContext,
  StockExecutor,
  StrategyContext,
  registerStock,
  type Candle,
} from "../src/stock/index.js";

// Candles: a deterministic random walk

function candles(count: number): Candle[] {
  let seed = 42;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const result: Candle[] = [];
  let close = 100;
  for (let i = 0; i < count; i++) {
    const open = close;
    close = Math.max(1, open * (1 + (random() - 0.5) * 0.04));
    const high = Math.max(open, close) * (1 + random() * 0.01);
    const low = Math.min(open, close) * (1 - random() * 0.01);
    result.push({ open, high, low, close, volume: Math.round(random() * 1000), time: i * 86_400_000 });
  }
  return result;
}

// Formulas (the samples of the web preview)

const SMA = `$period = PARAMETERS.period
$skip = I < $period
IF($skip, null, AVG(RANGE(CLOSE, I - $period, I)))`;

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

const RSI = `$p = PARAMETERS.period
$n = I - @array_indexing
$change = IF($n == 0, 0, SOURCE[I] - SOURCE[I - 1])
$gain = MAX($change, 0)
$loss = MAX(-$change, 0)
$sumGain = RECALL("sumGain", 0) + $gain
$sumLoss = RECALL("sumLoss", 0) + $loss
STORE("sumGain", $sumGain)
STORE("sumLoss", $sumLoss)
$avgGain = IF($n < $p, null, IF($n == $p, $sumGain / $p, (RECALL("avgGain") * ($p - 1) + $gain) / $p))
$avgLoss = IF($n < $p, null, IF($n == $p, $sumLoss / $p, (RECALL("avgLoss") * ($p - 1) + $loss) / $p))
STORE("avgGain", $avgGain)
STORE("avgLoss", $avgLoss)
IF(ISNULL($avgGain), null, IF($avgLoss == 0, 100, 100 - 100 / (1 + $avgGain / $avgLoss)))`;

const BOLLINGER = `$period = PARAMETERS.period
$k = PARAMETERS.deviations
$window = RANGE(SOURCE, MAX(I - $period + 1, @array_indexing), I)
$complete = AND(LEN($window) == $period, LEN(FILTER($window, (e) => ISNULL(e))) == 0)
$mean = IF($complete, AVG($window), 0)
$sd = IF($complete, SQRT(AVG(MAP($window, (e) => (e - $mean) ^ 2))), 0)
IF($complete, { upper: $mean + $k * $sd, middle: $mean, lower: $mean - $k * $sd }, null)`;

const TYPICAL = `(HIGH[I] + LOW[I] + CLOSE[I]) / 3`;

const HAMMER = `$c = CANDLES[I]
$body = ABS($c.close - $c.open)
$range = $c.high - $c.low
$lower = MIN($c.open, $c.close) - $c.low
$upper = $c.high - MAX($c.open, $c.close)
AND($range > 0, AND($lower >= PARAMETERS.shadow * $body, $upper <= PARAMETERS.max_upper * $range))`;

const MOMENTUM = `$n = 10
$t = 0.06
$now = IF(I < $n, 0, (CLOSE[I] - CLOSE[I - $n]) / CLOSE[I - $n])
$before = IF(I < $n + 1, 0, (CLOSE[I - 1] - CLOSE[I - 1 - $n]) / CLOSE[I - 1 - $n])
IF(AND(ABS($now) > $t, ABS($before) <= $t), SIGN($now), NEUTRAL)`;

const CROSSOVER = `$fast = LOAD_INDICATOR("SMA", { period: 10 })
$slow = LOAD_INDICATOR("SMA", { period: 30 })
IF(CROSSOVER($fast, $slow), BUY, IF(CROSSUNDER($fast, $slow), SELL, NEUTRAL))`;

// Plain TypeScript implementations (the same definitions as the formulas)

type Series = (number | null)[];

function plainSma(c: readonly Candle[], period: number): Series {
  // RANGE(CLOSE, I - period, I) has period + 1 elements
  return c.map((_, i) => {
    if (i < period) return null;
    let sum = 0;
    for (let j = i - period; j <= i; j++) sum += c[j]!.close;
    return sum / (period + 1);
  });
}

function plainEma(c: readonly Candle[], period: number): Series {
  const alpha = 2 / (period + 1);
  const result: Series = [];
  let prev: number | null = null;
  for (let i = 0; i < c.length; i++) {
    let value: number | null = null;
    if (prev !== null) value = alpha * c[i]!.close + (1 - alpha) * prev;
    else if (i + 1 >= period) {
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += c[j]!.close;
      value = sum / period;
    }
    result.push(value);
    prev = value;
  }
  return result;
}

function plainRsi(c: readonly Candle[], p: number): Series {
  const result: Series = [];
  let sumGain = 0;
  let sumLoss = 0;
  let avgGain: number | null = null;
  let avgLoss: number | null = null;
  for (let n = 0; n < c.length; n++) {
    const change = n === 0 ? 0 : c[n]!.close - c[n - 1]!.close;
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    sumGain += gain;
    sumLoss += loss;
    if (n < p) avgGain = avgLoss = null;
    else if (n === p) {
      avgGain = sumGain / p;
      avgLoss = sumLoss / p;
    } else {
      avgGain = (avgGain! * (p - 1) + gain) / p;
      avgLoss = (avgLoss! * (p - 1) + loss) / p;
    }
    result.push(avgGain === null ? null : avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss!));
  }
  return result;
}

function plainTypical(c: readonly Candle[]): Series {
  return c.map((x) => (x.high + x.low + x.close) / 3);
}

// Cases

interface Case {
  readonly name: string;
  /** Runs the formula over the candles and returns the numbers of the results (null for others). */
  readonly formula: (setup: Setup) => Series;
  readonly plain?: (c: readonly Candle[]) => Series;
}

interface Setup {
  readonly environment: Environment;
  readonly stock: StockExecutor;
  readonly executor: Executor;
  readonly candles: readonly Candle[];
  readonly prepared: Map<string, IPreparedFormula>;
}

function params(entries: Record<string, number>): IObject {
  return FlObject.from(Object.entries(entries).map(([k, v]) => [k, Value.number(v)] as const));
}

function prepared(setup: Setup, formula: string, context: Parameters<Executor["prepare"]>[1]): IPreparedFormula {
  let known = setup.prepared.get(formula);
  if (known === undefined) {
    const result = setup.executor.prepare(formula, context);
    if (!(result instanceof PreparedFormula)) throw new Error(`The formula does not prepare: ${result.value}`);
    setup.prepared.set(formula, (known = result));
  }
  return known;
}

function numbers(values: readonly IValue[]): Series {
  return values.map((v) => (typeof v.raw === "number" ? v.raw : null));
}

function indicator(formula: string, parameters: Record<string, number>): (setup: Setup) => Series {
  return (setup) => {
    const context = IndicatorContext.create(setup.environment, setup.candles, setup.executor, params(parameters));
    const result = setup.stock.executeIndicator(prepared(setup, formula, context), context);
    if (!Array.isArray(result.raw)) throw new Error(`The indicator failed: ${result}`);
    return numbers(result.raw as IValue[]);
  };
}

function pattern(formula: string, parameters: Record<string, number>): (setup: Setup) => Series {
  return (setup) => {
    const context = PatternContext.create(setup.environment, setup.candles, setup.executor, params(parameters));
    const result = setup.stock.executePattern(prepared(setup, formula, context), context);
    if (!result.successful) throw new Error(`The pattern failed: ${result.error}`);
    return result.indices;
  };
}

function strategy(formula: string): (setup: Setup) => Series {
  return (setup) => {
    const context = StrategyContext.create(setup.environment, setup.candles, setup.executor);
    const result = setup.stock.executeStrategy(prepared(setup, formula, context), context);
    if (!result.successful) throw new Error(`The strategy failed: ${result.error}`);
    return [...result.signals];
  };
}

const CASES: readonly Case[] = [
  { name: "typical", formula: indicator(TYPICAL, {}), plain: plainTypical },
  { name: "sma-20", formula: indicator(SMA, { period: 20 }), plain: (c) => plainSma(c, 20) },
  { name: "ema-20", formula: indicator(EMA, { period: 20 }), plain: (c) => plainEma(c, 20) },
  { name: "rsi-14", formula: indicator(RSI, { period: 14 }), plain: (c) => plainRsi(c, 14) },
  { name: "bollinger-20", formula: indicator(BOLLINGER, { period: 20, deviations: 2 }) },
  { name: "hammer", formula: pattern(HAMMER, { shadow: 2, max_upper: 0.1 }) },
  { name: "momentum", formula: strategy(MOMENTUM) },
  { name: "crossover", formula: strategy(CROSSOVER) },
];

// Running

function same(a: Series, b: Series): boolean {
  return (
    a.length === b.length &&
    a.every((x, i) => {
      const y = b[i]!;
      return x === y || (x !== null && y !== null && Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)));
    })
  );
}

/** The shortest time of the runs, in milliseconds (the run least disturbed by other programs). */
function time(run: () => unknown, budgetMs: number): number {
  run(); // warm-up
  let best = Infinity;
  let runs = 0;
  const started = performance.now();
  do {
    const t = performance.now();
    run();
    best = Math.min(best, performance.now() - t);
    runs++;
  } while (performance.now() - started < budgetMs || runs < 5);
  return best;
}

function main(): void {
  const args = process.argv.slice(2);
  const count = Number(args.find((a) => /^\d+$/.test(a)) ?? 10_000);
  const filters = args.filter((a) => !/^\d+$/.test(a) && !a.startsWith("--"));
  const evaluatorName = args.find((a) => a.startsWith("--evaluator="))?.slice("--evaluator=".length);

  const environment = Environment.create();
  const registry = registerStock(environment).registry;
  registry.indicators.add("SMA", SMA, { period: 20 });
  const executor = Executor.create();
  if (evaluatorName === "tree") executor.withEvaluator(new TreeEvaluator() as IEvaluator);
  const setup: Setup = {
    environment,
    stock: new StockExecutor(executor),
    executor,
    candles: candles(count),
    prepared: new Map(),
  };

  console.log(`${count} candles, Node ${process.version}${evaluatorName ? `, evaluator: ${evaluatorName}` : ""}\n`);
  console.log(
    "case".padEnd(14) +
      "µs/candle".padStart(11) +
      "ms/run".padStart(10) +
      "plain µs".padStart(11) +
      "× plain".padStart(10),
  );
  let failed = false;
  for (const c of CASES) {
    if (filters.length > 0 && !filters.some((f) => c.name.includes(f))) continue;
    const result = c.formula(setup);
    let plainCell = "";
    let ratioCell = "";
    const ms = time(() => c.formula(setup), 1500);
    if (c.plain !== undefined) {
      const expected = c.plain(setup.candles);
      if (!same(result, expected)) {
        failed = true;
        console.log(`${c.name}: the result differs from the plain implementation`);
      }
      const plainMs = time(() => c.plain!(setup.candles), 300);
      plainCell = ((plainMs * 1000) / count).toFixed(3);
      ratioCell = (ms / plainMs).toFixed(0) + "×";
    }
    console.log(
      c.name.padEnd(14) +
        ((ms * 1000) / count).toFixed(2).padStart(11) +
        ms.toFixed(1).padStart(10) +
        plainCell.padStart(11) +
        ratioCell.padStart(10),
    );
  }
  if (failed) process.exitCode = 1;
}

main();
