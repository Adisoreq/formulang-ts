<div align="center">

<img src="./raw/images/icons/monogram.svg" height="50" alt="FormuLang-TS monogram">


# Changelog

</div>

All notable changes of **FormuLang-TS**. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the library uses [Semantic Versioning](https://semver.org).

## [1.4.0] - 2026-12-07

**Supported standards:** `core-1.3`, `stock-1.3`, and the new extension standards `algebra-1.0` and `units-1.0` ([`Adisoreq/FormuLang@f20abbd`](https://github.com/Adisoreq/FormuLang/tree/f20abbd)). FormuLang.NET implements neither of them yet, so the choices that the standards leave open are listed in [Conformance](docs/conformance.md#implementation-choices) (I38 - I46) to be agreed with it. A formula whose result is a value without Algebra and Units gives the same value with them.

Faster execution of formulas run for every candle or element; the results, the errors, the memory and the order of side effects are the same as in `1.3.0`. Values and their arrays are not frozen by default (see `Value.freezeValues`).

### Added — Algebra and Units
- `formulang-ts/algebra`: the Algebra standard (`registerAlgebra`, `AlgebraStandard`): the element-wise arithmetic of Arrays with `+`, `-`, `*`, `/` and the unary `-` (`[1, 2] * [3, 4]` is `[3, 8]`), and `ZEROS`, `IDENTITY`, `SHAPE`, `ISVEC`, `ISMAT`, `COLUMN`, `DOT`, `CROSS`, `NORM`, `NORMALIZE`, `MATMUL`, `TRANSPOSE`, `TRACE`, `DET`, `INVERSE`, `SOLVE` (the elimination of the standard step by step: `eliminate`, `backSubstitute`).
- `formulang-ts/units`: the Units standard (`registerUnits`, `UnitsStandard`): the type `Units.Quantity`, unit literals (`250cm`, `100km/h`, `9.81m/s^2`), dimensions carried through `*`, `/` and `^` (`100km / 2h` is `50km/h`), the conversion of the standard, temperatures, the overloads of `ADD`, `SUB`, `MUL`, `DIV`, `NEG`, `ABS`, `ROUND`, `POW`, `SQRT`, `LES`, `LEQ`, `GRE`, `GEQ`, `MIN`, `MAX`, `SUM`, `AVG`, the functions `QTY`, `CONVERT`, `ISQTY`, `COMPATIBLE`, `EQUIV`, the custom units of the host application (`CUSTOM_UNITS`, with its environment check) and the warning `QUANTITY_EQUALITY`. The catalog, the prefixes, `UnitSystem`, `UnitExpression` and `convert` are exported.
- Overloads added by extension standards: `Environment.extendFunction(name, overloads)` adds overloads to a function of one environment, checked after the overloads it has. `Environment.functionsRevision` (optional `IEnvironment.functionsRevision`) changes with every added or extended function, so prepared formulas, parsers and compiled sequences are prepared again.
- Syntax added by extension standards: `Environment.enableSyntax` / `hasSyntax` (`SyntaxFeature.unitLiterals`), `TokenizationOptions` (`unitSuffixes`, `follows`) as the second argument of `ITokenizer.tokenize`, `IToken.unit`, `ICallExpression.literal` (the literal a call was written as), `CleanUpPositions.follows`.
- Extension hooks: `Environment.registerEnvironmentCheck` (`EnvironmentCheck`), `Environment.registerWarningCheck` (`WarningCheck`); `FunctionOverload` with an `OverloadGuard` (an overload that matches only some values of its types); `ArgumentTemplate.oneOf` and `IArgumentTemplate.alternatives` (several base types, e.g. `<Units.Quantity | Number | Text | Null>`).
- `EngineOptions.extensions`: registration functions of extension standards, e.g. `createEngine({ extensions: [registerAlgebra, registerUnits] })`.
- The conformance tests are synced with `Adisoreq/FormuLang@f20abbd` (`algebra/algebra.json`, `units/units.json`); the Core and Stock cases also run with Algebra and Units (`tests/conformance/extensions.test.ts`). Known deviation D5: `units.arithmetic.010` expects `30cm * 2m` to be `60cm^2`, the algorithm gives `6000cm^2`.

### Changed — Algebra and Units
- A syntax error of a formula with a number directly followed by a letter (`250cm` without Units) has the message of `core-1.3` that names `units-1.0`; the code is still `SYNTAX_ERROR` (I40).

### Changed
- Values and the arrays of Array values are no longer frozen by default: V8 creates frozen values more slowly and runs every operation on a frozen array several times slower (e.g. `RANGE`, `AVG` and `MAP`). Their properties are still `readonly` and their arrays `readonly IValue[]`, and no function changes them. `Value.freezeValues = true` freezes them again, e.g. in the tests of a host application. Errors, types and argument templates are still frozen.
- The evaluator compiles every sequence once for every environment into JavaScript closures instead of interpreting the tree in every execution. A sequence of side-effect-free functions (without writes to the memory, or with one write and no `IF`, `AND` or `OR`) is a tree of closures; any other one follows the parsing queue as before. The functions defined when a sequence is compiled are resolved once.
- An overload whose templates are of one base type or of any type is matched without the general rules; the element types of an array of 64 or more elements are checked once for every element type (e.g. `CLOSE` passed in every iteration).
- An iteration does not copy the keys of the context and of the environment: the variables are removed only if there are any, and the environment variables are copied again only if the keys of the environment or the copies changed (`FlObject.revision`, internal).
- The Objects of `CANDLES` are created when `CANDLES` is first read; `OPEN`, `HIGH`, `LOW`, `CLOSE`, `VOLUME` and `TIME` are made from the candles directly.
- `I`, `SUCCESS`, `null`, `true`, `false` and the extended types (e.g. `Object<Stock.Candle>`) are not created again for every use (they are immutable).
- The parameters of a lambda are kept in an array instead of a `Map`.

### Added
- `Value.freezeValues` (`false` by default): every value and every array made by `Value.array` is frozen, so a change by the host application throws an exception. The tests of the library set it (`tests/setup.ts`).
- `ExecutionOptions` (`{ stopOnError }`) for `Executor.executeIterations`, `resumeIterations` and `executeFrames`, and for `StockExecutor.executePattern` and `executeStrategy`, so options can be added without more positional arguments. A boolean is still accepted as `stopOnError` (`ExecutionOptionsArgument`).
- `npm run bench`: the time per candle of indicators, a pattern and strategies, compared with plain TypeScript implementations (`bench/run.ts`).
- Tests that compare the compiled evaluator with the tree interpreter of `1.3.0` (`tests/unit/evaluator-differential.test.ts`).

## [1.3.0] - 2026-11-28

**Supported standards:** `core-1.3`, `stock-1.3` ([`Adisoreq/FormuLang@f4dfc3e`](https://github.com/Adisoreq/FormuLang/tree/f4dfc3e); backward compatible with `core-1.0` - `core-1.2` and `stock-1.0` - `stock-1.2`). Formulas whose result is a value in `1.2` give the same value; only formulas whose result was an Error can give a value now (also inside `IFERR` and `ISERR`). FormuLang.NET does not implement `1.3` yet, so the choices that the standard leaves open are listed in [Conformance](docs/conformance.md#implementation-choices) (I33 - I37) to be agreed with it.

### Added
- `core-1.3` missing values: `<`, `<=`, `>`, `>=` (`LES`, `LEQ`, `GRE`, `GEQ`) with `null` on either side are `false`; `+`, `-`, `*`, `/`, unary `-` (`ADD`, `SUB`, `MUL`, `DIV`, `NEG`) and `ABS` with `null` are `null` (`null / 0` too); a key of `null` (`null.close`, `GET(null, key)`) is `null`.
- `core-1.3` `GET(array, index, fallback)` and `GET(object, key, fallback)`; the operator `array[index]` still gives `INVALID_INDEX_ERROR`.
- `core-1.3` functions that return a copy and never change their arguments: `APPEND`, `INSERT`, `PUT` and `REMOVE` (of arrays and of objects), `VALUES`, `ENTRIES`, `FROM_ENTRIES`, `CONCAT(array1, array2)` and `MERGE` of more than two objects.
- `stock-1.3` `SIGNAL_SCORE(buy, sell, weights?)`: `SCORE(buy) - SCORE(sell)` from `-1` to `1`, of Objects or Arrays, with one Object of weights for the keys of both sides (`createSignalScoreFunction`).
- Argument templates that also accept `null` (`Number, Null` of the standard): `ArgumentTemplateOptions.nullable` for `ArgumentTemplate.of` and `ArgumentTemplate.arrayOf`, and the optional `IArgumentTemplate.nullable`; `toString()` gives `<Number | Null>` and `<Array<Number | Null>>`.
- Web preview: the examples _Missing values_ (Default Context) and _Buy and sell conditions_ (Strategy Context, `SIGNAL_SCORE` without warm-up checks); the reference shows the functions of `1.3`.

### Changed
- `core-1.3`: `MIN`, `MAX`, `SUM` and `AVG` of an array with a `null` element are `null` (not skipped), also with a handler of `MIN` / `MAX` that returns `null`; `MIN([])` and `MAX([])` are `null` instead of an `OPERATION_ERROR`. `AVG([])` is still an `OPERATION_ERROR`.
- `stock-1.3`: `SCORE` accepts `null` conditions, counted as conditions that are not met (`SCORE([true, null])` is `0.5`).
- The version of the standards is `core-1.3` and `stock-1.3`; `STANDARDS` is `["core-1.0", "core-1.1", "core-1.2", "core-1.3"]` (and `"stock-1.0"` - `"stock-1.3"`). `registerStock` requires `core-1.3+`; `CoreStandard.compatibleIdentifiers` and `STOCK_COMPATIBLE_IDENTIFIERS` list the `1.2` versions too.
- The conformance tests are synced with `Adisoreq/FormuLang@f4dfc3e` (`core13.json`, `stock13.json`).

## [1.2.0] - 2026-11-27

**Supported standards:** `core-1.2`, `stock-1.2` ([`Adisoreq/FormuLang@5325f1a`](https://github.com/Adisoreq/FormuLang/tree/5325f1a); backward compatible with `core-1.0`, `core-1.1`, `stock-1.0` and `stock-1.1`). FormuLang.NET does not implement `1.2` yet, so the choices that the standard leaves open are listed in [Conformance](docs/conformance.md#implementation-choices) (I25 - I31) to be agreed with it.

### Added
- Formula models ([FormuLang docs/implementation/formula_models.md](https://github.com/Adisoreq/FormuLang/blob/main/docs/implementation/formula_models.md)), so host applications do not repeat the code of indicators, patterns and strategies:
  - Core: `ParameterSpec` (read from the `parameters` of the metadata), `normalizeParameters` (defaults, types, `min` / `max`, `options`, unknown keys; `ParameterProblemCode`), `parametersKey`.
  - Stock: `Definition.fromFormula` with `IndicatorDefinition` (outputs), `PatternDefinition` and `StrategyDefinition` (labels of the checks), `InvalidDefinitionError` with its reason; `definition.normalize` and `definition.instance(given)` (JavaScript or FormuLang values, `ParameterError`), `instanceFromJSON` / `toJSON`; `instance.compute(environment, chart)` gives the `IndicatorSeries` (outputs by key), the `PatternSeries` or the `StrategySignals` (`Signal` with `reason`, `checks` and the other keys); `instance.live(...)` with `start`, `append` (resumed iterations) and `saveState` / `restoreState`; `FormulaRegistry.addDefinition`.
  - Identifiers of the registry may contain `-` (`isFormulaId`), like the `id` of the metadata: `registry.indicators.add("macd-ema200", ...)`, `LOAD_INDICATOR("macd-ema200")`.
  - `IterationContext.saveState` / `restoreState` (`IterationState`), `IndicatorContext.appendCandles(candles, source)`, `metadataTypeWarnings`, `indicatorResultsError`, `patternResultError`, `strategyResultError`; `StockExecutor` accepts prepared formulas.
- `core-1.2` memory of the Iteration and Time Contexts: the procedures `STORE(key, value)` and `CLEAR(key)` / `CLEAR()` and the function `RECALL(key, fallback?)`. The writes are applied after the iteration (`ContextMemory.commit`), only on the selected path of `IF`, `AND` and `OR`, and only if the iteration did not result in an Error. `IContext.memory`, `ContextMemory` (`entries`, `load` for the host application).
- `core-1.2` `HISTORY` constant of the Iteration Context (`IterationContext.history`).
- `core-1.2` short circuit of `AND` / `OR` (and `&&` / `||`): the first `false` / `true` decides the result, and the arguments after it are discarded; `AND(...values)` and `OR(...values)` with more than two arguments.
- `core-1.2` metadata blocks `<@ { ... } @>`: `readMetadata(formula)`, `Executor.readMetadata`, `MetadataResult`; the metadata is a part of the prepared formula.
- `core-1.2` warnings `UNUSED_VALUE`, `CONTINUED_LINE`, `METADATA_TYPE`, `METADATA_CONTEXT` (`IWarning`, `Warning`, `WarningCode`), in `PreparedFormula.warnings` and `ExecutionResult.warnings`, with the line and column of the original formula; checks of extension keys with `Environment.registerMetadataChecker` (`MetadataChecks`). A line that starts with a binary operator is a `SYNTAX_ERROR` with the message of the standard.
- `core-1.2` execution modes: `Executor.prepare` returns a `PreparedFormula` (an `IPreparedFormula`), `Executor.evaluate(prepared, context)` is a hot execution; `executeIterations`, `createFrameRunner` and `executeFrames` accept a prepared formula.
- `core-1.2` resumed iterations: `IterationContext.extend(count)`, `completedIterations`, `lastResult`, `Executor.resumeIterations`; `StockContext.appendCandles`.
- `Context.contextTypeNames` and `Context.finalizeResult`; `Token.line` / `column` (`IToken.line` / `column`); `Cleaner.cleanUpWithPositions`; `Validator.validateEnvironment`; `ProcedureOptions.writesMemoryOnly`.
- `stock-1.2` constants `TIMEFRAME` and `INSTRUMENT`, and `PARAMETERS` in the Strategy Context (`StrategyContext.create(environment, candles, options, parameters)`, `completeParameters`).
- `stock-1.2` signal objects `{ signal, reason?, checks?, ... }` of strategies (`StrategyResult.signalObjects`, `signalObjectProblem`).
- `stock-1.2` other timeframes: `StockContextOptions` (`timeframe`, `instrument`, `timeframeLength`, `timeframes`), `LOAD_CANDLES`, the options overloads of `LOAD_INDICATOR` (`source`, `timeframe`, `output`, `align`) and `LOAD_PATTERN` (`timeframe`, `align`).
- `stock-1.2` series functions `READY`, `CROSSOVER`, `CROSSUNDER`, `HIGHEST`, `LOWEST`, `RISING`, `FALLING`, `BARS_SINCE`, `VALUE_WHEN`, and the strategy function `SCORE`.
- `stock-1.2` metadata: the check of the `stock` key, `FormulaDefinition.fromFormula` and `FormulaRegistry.addFormula` (definitions read from the metadata).

### Changed
- The version of the standards is `core-1.2` and `stock-1.2`; `STANDARDS` is `["core-1.0", "core-1.1", "core-1.2"]` (and `"stock-1.0"`, `"stock-1.1"`, `"stock-1.2"`). `registerStock` requires `core-1.2+`.
- The third argument of `StockContext.create`, `IndicatorContext.create`, `PatternContext.create` and `StrategyContext.create` is an `Executor` or `StockContextOptions`.
- `StockExecutor.executeStrategy` accepts signal objects; the error of another result says "neither a Number nor a signal object".

## [1.1.0] - 2026-11-25

**Supported standards:** `core-1.1`, `stock-1.1` (backward compatible with `core-1.0` and `stock-1.0`). Faster execution of formulas run for every candle or element (Iteration Context); the results of `1.0` formulas are the same.

### Added
- `core-1.1`: delegate calls `$f(x)`, `f(x)` for a lambda parameter, `$o.f(x)`, `$a[0](x)`, `((x) => x)(1)`, translated by the parser into the new function `CALL`; the invocation depth is limited to 256 (`MAX_INVOCATION_DEPTH`), and a too deep invocation (or a stack overflow) is an `OPERATION_ERROR` instead of a thrown `RangeError`.
- `core-1.1` functions: `FIRST`, `LAST`, `IFNULL`, `IFERR`, `ISINT`, `ISEVEN`, `ISODD`, `MEDIAN`, `VAR_P`, `VAR_S`, `STDEV_P`, `STDEV_S`, `MERGE`; the `precision` of `ROUND`, `FLOOR`, `CEIL` and `TRUNC` is optional.
- `stock-1.1` functions: `LAG(series, offset?)` and `WINDOW(series, length, handler?)` (`createLagFunction`, `createWindowFunction`).
- `STANDARDS` lists the earlier compatible versions too (`["core-1.0", "core-1.1"]`, then `"stock-1.0"`, `"stock-1.1"`), so `REQUIRE "core-1.0"` keeps working (`CoreStandard.compatibleIdentifiers`, `StockStandard.compatibleIdentifiers`, `STOCK_COMPATIBLE_IDENTIFIERS`).
- `FunctionOptions.sideEffectFree` (`new FlFunction(name, overloads, type, { sideEffectFree })`, `hostFunction(name, implementation, { sideEffectFree })`): a function that only computes its result. All Core and Stock functions are side-effect free; functions of the host application are not, unless they set it.

### Changed
- The evaluator skips the branch of `IF` that is not selected when every function of the sequence (or of the value of an assignment, e.g. `$x = IF(...)`) is side-effect free and the condition is a **Boolean**. The selected value and the errors are the same as with both branches computed; a function with side effects, a procedure or a delegate from a variable keeps the computation of both branches. An indicator such as RSI or EMA with a first value computed by `IF(ISNULL(PREV), ...)` runs about 3-6 times faster.
- The expression of a Number created by `Value.number(value)` is formatted when it is first read, not when the value is created.
- `IterationContext.beginIteration` runs the pre-execution once instead of twice, keeps the copies of the environment variables that the formula did not change, and reuses the `PREV` constant.
- `LOAD_INDICATOR` checks the elements of a source once for every array (never for `CLOSE`) instead of in every call, and compares the elements of a source as numbers instead of serializing them to text, to find a series that is already computed.

## [1.0.0] - 2026-11-23

First release of the library.

**Supported standards:** `core-1.0`, `stock-1.0` ([`Adisoreq/FormuLang@c40e08a`](https://github.com/Adisoreq/FormuLang/tree/c40e08a)); same results as FormuLang.NET 1.0.0.

### Added
- Execution pipeline of the standard: pre-execution, validation, clean-up, tokenization, parsing (Pratt parser), evaluation and finalization, with replaceable stages (`Executor.with*`).
- Core standard `core-1.0`: all functions and procedures (including `FORMAT` and the time functions), operators, lambdas, objects, scoped comments `<# ... #>`, Unicode texts (characters are code points), serialization variables, `NOW` and `time_offset`, the Default, Iteration and Time Contexts (`Executor.createFrameRunner`, `executeFrames`).
- Stock standard `stock-1.0` (`formulang-ts/stock`): `Stock.Candle`, `CANDLE`, `IS_BULLISH`, `IS_BEARISH`, `LOAD_INDICATOR` and `LOAD_PATTERN` with the formula registry (`FormulaRegistry`), the Stock, Indicator, Pattern and Strategy contexts and `StockExecutor`.
- JavaScript facade: `evaluate`, `createEngine` / `Engine`, conversion between FormuLang and JavaScript values, host functions.
- Interfaces of every module in `formulang-ts/abstractions`.
- Conformance tests ported from FormuLang.NET and the JSON conformance tests of the standard (`scripts/sync-conformance.mjs`), samples (calculator CLI, web preview), documentation, CI and the npm release workflow.
