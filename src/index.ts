/**
 * FormuLang-TS: implementation of the FormuLang standard (Core 1.3) and of its execution pipeline.
 *
 * - `formulang-ts` – the Core standard, the pipeline and the JavaScript facade (`evaluate`, `createEngine`);
 * - `formulang-ts/abstractions` – the interfaces shared by every module;
 * - `formulang-ts/stock` – the Stock extension standard (Stock 1.3);
 * - `formulang-ts/algebra` – the Algebra extension standard (Algebra 1.0);
 * - `formulang-ts/units` – the Units extension standard (Units 1.0).
 *
 * @packageDocumentation
 */
export * from "./core/index.js";
export * from "./facade/index.js";
export { ContainerType, FunctionType, PrimitiveType } from "./abstractions/primitives.js";
export { ContextType } from "./abstractions/structures.js";
export { ExpressionKind, SyntaxFeature, TokenType, VariableScope, WarningCode } from "./abstractions/processing.js";
export { Associativity, OperatorType } from "./abstractions/operators.js";
export type * from "./abstractions/index.js";
