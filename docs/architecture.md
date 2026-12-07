# Architecture

## Modules

```
formulang-ts/abstractions  ◄──  formulang-ts (core)  ◄──  formulang-ts/stock
      (interfaces)              (Core standard,           formulang-ts/algebra
                                 pipeline, facade)        formulang-ts/units
                                                          (extension standards)
```

FormuLang-TS is one npm package with five entry points (subpath exports). Each entry point is built as an ES module and as CommonJS, with shared chunks, so the classes of the core are the same objects in every entry point (`instanceof` works across them).

| Entry point | Sources | Depends on | Responsibility |
| :---------- | :------ | :--------- | :------------- |
| `formulang-ts/abstractions` | `src/abstractions` | - | Contracts shared by every module (interfaces and `as const` enumerations only). A host application or an extension can depend only on them. |
| `formulang-ts` | `src/core`, `src/facade` | abstractions | Implementation of the [Core standard](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/core/README.md) and of the execution pipeline (`src/core`), and the JavaScript facade (`src/facade`). |
| `formulang-ts/stock` | `src/stock` | abstractions, core | Implementation of the [Stock standard](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/stock/README.md). |
| `formulang-ts/algebra` | `src/algebra` | abstractions, core | Implementation of the [Algebra standard](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/algebra/README.md). |
| `formulang-ts/units` | `src/units` | abstractions, core | Implementation of the [Units standard](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/units/README.md). |

The direction of the dependencies is checked by ESLint (`no-restricted-imports` in [eslint.config.js](../eslint.config.js)): abstractions import nothing, the core imports neither extensions nor the facade, the facade does not import extensions, and the extensions do not import each other. Every extension standard gets its own `src/<name>` folder and entry point, so a host bundles only the standards it uses (the package has `"sideEffects": false`).

## Folders

| Folder | Content |
| :----- | :------ |
| `src/abstractions` | `primitives.ts` (`IValue`, `IType`, `IContainer`, `IObject`, `IError`), `functions.ts` (`IFunction`, `IProcedure`, `ILambda`, `IFunctionOverload`, `IArgumentTemplate`), `operators.ts`, `processing.ts` (stage interfaces, results, tokens, expression nodes), `structures.ts` (`IEnvironment`, `IContext`, `IStandard`, `IAbstractTree`) |
| `src/core/primitives` | `Value` (factories), `Types`, `Container` / `Variable` / `Constant` / `ComputedConstant`, `FlObject`, `FlError`, `VariableReference` |
| `src/core/functions` | `FlFunction`, `Procedure`, `FunctionOverload`, `ArgumentTemplate` and argument matching |
| `src/core/processing` | `Validator`, `Cleaner`, `Tokenizer`, `Parser`, expression nodes, `Evaluator` and `Lambda`, `Executor`, stage results |
| `src/core/structures` | `Environment`, `Context`, `IterationContext`, `Standard`, `StandardVersion`, `AbstractTree` |
| `src/core/standards` | `CoreStandard`, the Core functions by category (`functions/`), the procedures, helpers of function definitions |
| `src/core/serialization` | `serialize`, `SerializationOptions` |
| `src/core/validation` | `IdentifierValidator`, `NumberValidator` |
| `src/core/utils` | character classes, number formatting and decimal rounding |
| `src/core/errors.ts`, `operators.ts` | `Errors` (factory of the Core errors), the operator table |
| `src/facade` | `evaluate`, `Engine`, conversion between FormuLang and JavaScript values |
| `src/stock` | `Candle`, `StockStandard` and `registerStock`, the Stock context types, `FormulaRegistry`, `CANDLE`, `IS_BULLISH`, `IS_BEARISH`, `LOAD_INDICATOR` and `LOAD_PATTERN`, `StockExecutor` |
| `src/algebra` | `AlgebraStandard` and `registerAlgebra`, vectors and matrices (`shape.ts`), the element-wise overloads, the elimination, the Algebra functions |
| `src/units` | `UnitsStandard` and `registerUnits`, the unit catalog, `UnitSystem` and `UnitExpression` (unit expressions), `convert`, quantities, the custom units, the overloads of the Core functions, the Units functions and `QUANTITY_EQUALITY` |

Names that would hide a JavaScript global get the prefix `Fl`: `FlError`, `FlObject`, `FlFunction`. Interfaces keep the `I` prefix of FormuLang.NET (`IValue`), so an interface and its implementation (`Value`) can be imported together.

### Extension standards

An extension standard is registered in an environment by a function of its entry point (`registerStock`, `registerAlgebra`, `registerUnits`). Besides its identifiers, types and functions (`Environment.registerStandard`), it can change the environment through hooks of the core, so the core never imports it:

| Hook | Used by |
| :--- | :------ |
| `Environment.extendFunction` – overloads added after the overloads of a function ([Overloads added by extension standards](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/README.md#overloads-added-by-extension-standards)); the new `FlFunction` replaces the old one in this environment only | Algebra (`ADD`, `SUB`, `MUL`, `DIV`, `NEG`), Units (17 functions) |
| `FunctionOverload` with an `OverloadGuard`, `ArgumentTemplate.oneOf` | Units (`SUM([1m, 2m])`, `COMPATIBLE`) |
| `Environment.enableSyntax` read by the `Executor` for the `TokenizationOptions` ([Syntax added by extension standards](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/README.md#syntax-added-by-extension-standards)) | Units (unit literals) |
| `Environment.registerEnvironmentCheck`, `registerWarningCheck`, `registerMetadataChecker` | Units (`CUSTOM_UNITS`, `QUANTITY_EQUALITY`), Stock (the `stock` key) |

`Environment.functionsRevision` changes with every registered or extended function; prepared formulas, the parsers of the executor and the compiled sequences of the evaluator are prepared again when it changes.

## Execution pipeline

The standard calls the whole process **execution**; **evaluation** is only its fifth stage. `Executor` runs the stages in order.

| # | Stage | Interface | Core implementation | Output |
| :-: | :---- | :-------- | :------------------ | :----- |
| | [Pre-execution](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/pre-execution.md) | `IContext.preExecute` | `Context.create`, `Context.preExecute` | context with copies of the environment variables |
| 1 | [Validation](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/validation.md) | `IValidator` | `Validator` | every error found, at once |
| 2 | [Metadata reading](https://github.com/Adisoreq/FormuLang/blob/main/docs/core/metadata.md#metadata-reading) | - | `readMetadata` | metadata Object, formula with the block replaced by white space |
| 3 | [Clean-up](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/cleanup.md) | `ICleaner` | `Cleaner` | cleaned text |
| 4 | [Tokenization](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/tokenization.md) | `ITokenizer` | `Tokenizer` | tokens |
| 5 | [Parsing](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/parsing.md) | `IParser` | `Parser` | one tree and parsing queue per sequence, primitive map |
| 6 | [Evaluation](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/evaluation.md) | `IEvaluator` | `Evaluator` | value of the last sequence, or the aborting Error |
| 7 | [Finalization](https://github.com/Adisoreq/FormuLang/blob/main/docs/semantics/finalization.md) | - | `Executor` | `ExecutionResult` |

The pipeline stops at the first stage that fails. Validation is the only stage that reports every problem it finds.

Stages 1 - 5 are the **preparation** (`Executor.prepare`): it gives a `PreparedFormula` with the parsed sequences, the metadata and the warnings (`warnings.ts`). A **hot execution** (`Executor.evaluate`, every iteration of `executeIterations`) evaluates a prepared formula again. The clean-up keeps the original position of every character (`Cleaner.cleanUpWithPositions`), so the tokens, the warnings and the parsing error of a line that starts with a binary operator have the lines and columns of the original formula.

### Formula models

`src/core/model/parameters.ts` (parameter specifications and their normalization) and `src/stock/model` (definitions, instances, runs) implement the [formula models](https://github.com/Adisoreq/FormuLang/blob/main/docs/implementation/formula_models.md) of the standard. A definition is read from the metadata only and does not depend on an environment; a run creates the Stock context of its kind and uses the executor, the resumed iterations and the checks of `StockExecutor` (`indicatorResultsError`, ...), so a run gives the same results as `LOAD_INDICATOR` or `StockExecutor`. Display settings, the order model and storage stay in the host application.

### Memory

`ContextMemory` (`src/core/structures/memory.ts`) collects the writes of `STORE` and `CLEAR`. The evaluator records the range of the writes made by every call node of a sequence (also through the lambdas it invokes); when the sequence is complete, the writes of the nodes that are not on the selected path (a branch of `IF` that is not selected, an argument of `AND` / `OR` after the deciding one) are discarded. The executor applies the remaining writes after the finalization, or drops them if the result is an Error.

### Parsing

`Parser` is a Pratt parser that follows [Core Parsing](https://github.com/Adisoreq/FormuLang/blob/main/docs/standards/core/semantics/parsing.md). Operators are translated while the tree is built, so the tree contains only these nodes (discriminated by `kind`, see `IExpressionNode` in the abstractions):

| Node | Kind | Example key |
| :--- | :--- | :---------- |
| `LiteralNode` | Value | `4`, `"text"`, `true` |
| `VariableNode` | Variable | `$a`, `@array_indexing` |
| `ConstantNode` | Constant | `PI`, `ABS` (a function used as a Delegate) |
| `ParameterNode` | Parameter | `e` inside a lambda body |
| `CallNode` | FunctionCall | `ADD(POW($a,2),POW($b,2))` |
| `LambdaNode` | Lambda | `(e)=>MUL(e,2)`; its body is a separate `Sequence` |

The key of a node is its canonical form, used as the key of the primitive map. The parser needs the procedures of the environment (to parse `SET $x 100` without parentheses), so `Parser.forEnvironment(environment)` creates it; the `Executor` keeps one parser per environment while its functions do not change.

### Evaluation

`Evaluator` traverses the parsing queue of every sequence bottom-up (highest level first). It works only with the interfaces of the abstractions (`IParsingResult`, `IExpressionNode`), so it can evaluate the result of any `IParser`. The values are kept per node of the current queue. A call is resolved by name in the environment (`IEnvironment.getFunction`); the first argument of `SET`, `INIT` and `COND_SET` (`IProcedure.takesVariable`) is passed as a `VariableReference` instead of being read.

Every sequence is compiled once for every environment into JavaScript closures, so a formula executed for every candle or element is not interpreted again. A sequence with only side-effect-free functions (apart from an assignment at its root) and without writes to the memory, or with one write and no `IF`, `AND` or `OR`, becomes a tree of closures: every node computes its children and then itself, and the branch of an `IF` with a Boolean condition that is not selected is skipped. The order of these nodes cannot change a result. Any other sequence follows the parsing queue with the values in an array, and tracks the writes to the memory of every call. The functions defined when the sequence is compiled are resolved once (a function cannot be redefined; an extension standard that adds overloads changes `functionsRevision`, so the sequence is compiled again); the others are looked up in every call. `tests/unit/evaluator-differential.test.ts` compares the results, the memory and the order of side effects with the tree interpreter of 1.3.0 (`tests/support/tree-evaluator.ts`), and `npm run bench` measures formulas executed for every candle.

A lambda expression evaluates to a `Lambda` delegate that captures the scope it was created in, so its body can read context variables and the parameters of enclosing lambdas. Functions receive the `IContext` of the execution, because the environment variables a formula changes (e.g. `@array_indexing = 1`) exist only in the context.

### Numbers

Numbers are JavaScript `number`s (IEEE 754 binary64), like `double` in FormuLang.NET. Where JavaScript differs from .NET, the library reproduces the results of the reference implementation ([number-format.ts](../src/core/utils/number-format.ts)):

- numbers are serialized without exponent notation: the shortest round-trip notation, or 15 significant digits for numbers that would need an exponent (≥ 10^17 or < 10^-4);
- `ROUND`, `CEIL`, `FLOOR`, `TRUNC` and `@decimal_place` round the decimal representation of the number with 15 significant digits (like `System.Decimal`), so `ROUND(1.005, 2)` is `1.01`, and midpoints are rounded away from zero;
- `-0` never appears in a result.

### Context types

The host application chooses the context a formula runs in (pre-execution, step 1); the formula does not select it. `Context` is the Default Context of the Core standard. A context type with its own data derives from `Context` and overrides `loadContextData()` (pre-execution step 2, run once per context). The host updates such constants between executions with `setConstant`, which a formula cannot do. `IterationContext` and `TimeContext` (Core) and the Stock contexts (`StockContext`, `IndicatorContext`, `PatternContext`, `StrategyContext`) derive from it. `NOW` is a constant of the context, set in the pre-execution: by every execution of a Default Context, once before the first iteration of an Iteration Context, and for every frame of a Time Context (`Executor.createFrameRunner` parses the formula once and executes one frame per `nextFrame`).

## Design rules

- **Errors are values.** Formula errors are returned as Error values (`Value.error(...)`), never thrown. Exceptions are reserved for programming errors of the host application (e.g. registering a function twice, an invalid argument template, an invalid candle).
- **Abstractions first.** A new concept of the standard gets an interface in `src/abstractions` before it gets an implementation.
- **One standard, one module.** Code that belongs to an extension standard does not go into the core.
- **Standard identifiers come from the standard.** Error codes and names, operator spellings and binding powers, function signatures and standard identifiers (`core-1.0`) are copied from the standard documents; see [Development](development.md#keeping-the-library-in-sync-with-the-standard).
- **Same results as the reference implementation.** Behavior that the standard leaves open is decided as in FormuLang.NET, and listed in [Conformance](conformance.md#implementation-choices).
- **Immutable values.** Values, types, errors, tokens and stage results are immutable; only containers (variables) and objects change. The properties of a value are `readonly` and the array of an Array value is `readonly IValue[]`; no function changes them, but they are frozen only with `Value.freezeValues = true` (the tests set it in `tests/setup.ts`): V8 creates frozen values more slowly and runs every operation on a frozen array several times slower.

## Design patterns

| Pattern | Where |
| :------ | :---- |
| Strategy | The stages of the pipeline behind interfaces, replaceable with `Executor.with*()` (open/closed and dependency inversion: the executor depends on the interfaces only). |
| Builder | Fluent configuration of `Executor`. |
| Factory | `Value.number/text/...`, `Errors.*`, `Types.*`, `ArgumentTemplate.of/arrayOf/any`, `Context.create`, `Environment.create`. |
| Composite | Expression trees; `FlObject` is the base of objects, contexts and environments. |
| Template method | `Context.loadContextData()` and `preExecute()`. |
| Registry | Functions and standards of the `Environment`, `FormulaRegistry`. |
| Facade | `evaluate()` and `Engine` over the pipeline API. |
| Interpreter | Pratt parser and evaluator over the expression tree. |
| Table-driven definitions | The Core functions are declared as data (name, overloads with templates and implementations), grouped by category. |
| Result object | Every stage returns a result with `error` and `successful` instead of throwing. |

## Differences from FormuLang.NET

The behavior of formulas is the same; the API follows the conventions of TypeScript:

- camelCase members, `undefined` instead of `null` for a missing value, `as const` objects instead of enums;
- interfaces only where C# has them as contracts; `IProcedure` and the discriminated expression nodes are added, so the evaluator and the parser do not depend on concrete classes;
- stages are stateless instances; values and stage results are immutable;
- `IObject.getProperty` returns `undefined` for a missing key instead of throwing;
- the extension methods of the Stock standard are functions (`registerStock`, `getFormulaRegistry`) and the `StockExecutor` class;
- the clock of `NOW` is a function (`Environment.clock`, `Date.now` by default) instead of a `TimeProvider`;
- the JavaScript facade (`evaluate`, `Engine`) has no counterpart in FormuLang.NET.
