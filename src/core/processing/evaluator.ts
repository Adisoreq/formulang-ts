import type { IFunction, IFunctionOverload, ILambda } from "../../abstractions/functions.js";
import type { IError, IType, IValue } from "../../abstractions/primitives.js";
import { ContainerType, FunctionType, PrimitiveType } from "../../abstractions/primitives.js";
import type {
  ICallExpression,
  IEvaluator,
  IExpressionNode,
  ILambdaExpression,
  IParsingResult,
  ISequence,
  IVariableExpression,
} from "../../abstractions/processing.js";
import { ExpressionKind, VariableScope } from "../../abstractions/processing.js";
import type { IContext, IEnvironment } from "../../abstractions/structures.js";
import { Errors } from "../errors.js";
import { FlFunction, Procedure, isProcedure } from "../functions/function.js";
import { TypeNames, Types } from "../primitives/types.js";
import { Value, isFailure } from "../primitives/value.js";
import { VariableReference } from "../primitives/variable-reference.js";
import { suppressErrors } from "../structures/context-variables.js";
import { ContextMemory } from "../structures/memory.js";
import { functionsRevision } from "../structures/revision.js";
import { EvaluationResult } from "./results.js";

/**
 * Parameters of the lambdas being invoked; a lambda body can read the parameters of enclosing lambdas. A name given
 * twice in one parameter list is the last one.
 */
class Scope {
  constructor(
    private readonly names: readonly string[],
    private readonly values: readonly IValue[],
    private readonly parent: Scope | undefined,
  ) {}

  lookup(name: string): IValue | undefined {
    const names = this.names;
    for (let i = names.length - 1; i >= 0; i--) if (names[i] === name) return this.values[i];
    return this.parent?.lookup(name);
  }
}

/** A compiled sequence: evaluates the sequence in a context, with the parameters of the enclosing lambdas. */
type SequenceRun = (context: IContext, scope: Scope | undefined) => IValue;

/** A compiled node of a tree-compiled sequence: computes the value of the node and of its children. */
type NodeRun = (context: IContext, scope: Scope | undefined) => IValue;

/**
 * Evaluation stage (docs/semantics/evaluation.md): traverses the parsing queue of every sequence bottom-up.
 * An Error at the root of a sequence aborts the execution, unless `@suppress_errors` is `true`; then the result
 * of the sequence is `null`. The result of the formula is the value of the last sequence.
 *
 * The values computed during evaluation are kept per node of the current queue (conformance D2).
 *
 * Every sequence is compiled once for every environment into JavaScript closures, so a formula executed for every
 * candle or element does not interpret the tree again (see {@link compileSequence}). The order of evaluation and the
 * results are those of the parsing queue.
 */
export class Evaluator implements IEvaluator {
  evaluate(formula: IParsingResult, context: IContext): EvaluationResult {
    let last: IValue | undefined;
    const environment = context.environment;
    for (const sequence of formula.sequences) {
      let result = compiled(sequence, environment, true)(context, undefined);
      if (isFailure(result)) {
        if (!suppressErrors(context)) return new EvaluationResult(result, result.raw as IError);
        result = Value.null();
      }
      last = result;
    }
    return new EvaluationResult(last ?? Value.success());
  }
}

// Compilation
//
// A sequence is compiled in one of two ways, chosen by the same analysis as the order of evaluation:
//
// - A **tree**: when the sequence has only side-effect-free functions (apart from an assignment at its root) and no
//   writes to the memory, every node is a closure that computes its children and then itself. The order of the nodes
//   cannot change a result then, and the branch of an `IF` with a Boolean condition that is not selected is skipped
//   (docs/standards/core/functions/IF.md, "Performance").
// - A **queue**: any other sequence follows the parsing queue (or, when it may skip branches, the selected path) with
//   the values kept per node, and the writes to the memory are tracked per call, so the writes of the nodes that are
//   not on the selected path are discarded.

const compiledSequences = new WeakMap<
  ISequence,
  {
    readonly environment: IEnvironment;
    readonly revision: number;
    readonly formulaSequence: boolean;
    readonly run: SequenceRun;
  }
>();

// The functions are resolved when a sequence is compiled, so it is compiled again when the functions of the
// environment change (e.g. an extension standard adds overloads)
function compiled(sequence: ISequence, environment: IEnvironment, formulaSequence: boolean): SequenceRun {
  const known = compiledSequences.get(sequence);
  const revision = functionsRevision(environment);
  if (
    known !== undefined &&
    known.environment === environment &&
    known.revision === revision &&
    known.formulaSequence === formulaSequence
  ) {
    return known.run;
  }
  const run = compileSequence(sequence, environment, formulaSequence);
  compiledSequences.set(sequence, { environment, revision, formulaSequence, run });
  return run;
}

function compileSequence(sequence: ISequence, environment: IEnvironment, formulaSequence: boolean): SequenceRun {
  const skips = skipsBranches(sequence, environment);
  const pure = skips || isPureSequence(sequence, environment, { hasIf: false });
  if (pure && (!writesMemory(sequence.root, environment) || writesOnceOnEveryPath(sequence.root, environment))) {
    return compileTree(sequence.root, environment, formulaSequence);
  }
  return compileQueue(sequence, environment, formulaSequence, skips);
}

// Tree

function compileTree(node: IExpressionNode, environment: IEnvironment, root: boolean): NodeRun {
  switch (node.kind) {
    case ExpressionKind.FunctionCall:
      return compileTreeCall(node, environment);
    case ExpressionKind.Lambda:
      return compileLambda(node, environment);
    default:
      return compileLeaf(node, root);
  }
}

function compileTreeCall(node: ICallExpression, environment: IEnvironment): NodeRun {
  const resolved = environment.getFunction(node.name);
  const children = node.children;
  // The variable argument of SET, INIT and COND_SET is the variable itself, not its value
  const reference =
    resolved !== undefined &&
    isProcedure(resolved) &&
    resolved.takesVariable &&
    children[0]?.kind === ExpressionKind.Variable
      ? new VariableReference(children[0].scope, children[0].name).toValue()
      : undefined;
  const runs = children.map((child, i) =>
    i === 0 && reference !== undefined ? () => reference : compileTree(child, environment, false),
  );
  const invoke = invoker(node, resolved);

  if (node.name === IF_NAME && runs.length === 3) {
    const [condition, then, otherwise] = runs as [NodeRun, NodeRun, NodeRun];
    return (context, scope) => {
      const value = condition(context, scope);
      // IF(true, then, else) returns then, IF(false, then, else) returns else, unchanged
      if (value.type.base === TypeNames.Boolean) return (value.raw === true ? then : otherwise)(context, scope);
      return invoke([value, then(context, scope), otherwise(context, scope)], context);
    };
  }
  switch (runs.length) {
    case 0:
      return (context) => invoke([], context);
    case 1: {
      const [a] = runs as [NodeRun];
      return (context, scope) => invoke([a(context, scope)], context);
    }
    case 2: {
      const [a, b] = runs as [NodeRun, NodeRun];
      return (context, scope) => invoke([a(context, scope), b(context, scope)], context);
    }
    case 3: {
      const [a, b, c] = runs as [NodeRun, NodeRun, NodeRun];
      return (context, scope) => invoke([a(context, scope), b(context, scope), c(context, scope)], context);
    }
    default:
      return (context, scope) => {
        const args = new Array<IValue>(runs.length);
        for (let i = 0; i < runs.length; i++) args[i] = runs[i]!(context, scope);
        return invoke(args, context);
      };
  }
}

/**
 * Invokes the function of a call. A function that is not defined when the sequence is compiled is looked up in every
 * call (it may be added to the environment later); a defined one cannot change (`registerFunction`).
 */
function invoker(
  node: ICallExpression,
  resolved: IFunction | undefined,
): (args: IValue[], context: IContext) => IValue {
  if (resolved !== undefined) return (args, context) => resolved.invoke(args, context);
  return (args, context) => {
    const fn = context.environment.getFunction(node.name);
    if (fn === undefined) {
      return Value.error(Errors.unknownSymbolError(`Function "${node.name}" is not defined.`), node.key);
    }
    return fn.invoke(args, context);
  };
}

function compileLeaf(node: IExpressionNode, root: boolean): NodeRun {
  switch (node.kind) {
    case ExpressionKind.Value: {
      const value = node.value;
      return () => value;
    }
    case ExpressionKind.Variable:
      if (root && node.scope === VariableScope.Context) {
        const name = node.name;
        return (context) => readOrDeclare(name, context);
      }
      return (context) => readVariable(node, context);
    case ExpressionKind.Constant: {
      const name = node.name;
      return (context) => readConstant(name, context);
    }
    case ExpressionKind.Parameter: {
      const name = node.name;
      return (_, scope) =>
        scope?.lookup(name) ?? Value.error(Errors.unknownSymbolError(`Lambda parameter "${name}" has no value.`), name);
    }
    default:
      throw new TypeError(`Unexpected node "${node.key}".`);
  }
}

function compileLambda(node: ILambdaExpression, environment: IEnvironment): NodeRun {
  // The body is compiled when the lambda is first created, so a body that is never reached costs nothing
  let body: SequenceRun | undefined;
  return (context, scope) => {
    body ??= compiled(node.body, environment, false);
    return Value.delegate(new Lambda(node, body, context, scope), node.key);
  };
}

// Queue

/** A node of a queue-compiled sequence; its value is kept in the slot `index` of the values of the sequence. */
interface QueueNode {
  readonly node: IExpressionNode;
  readonly index: number;
  readonly children: readonly QueueNode[];
  /** The value of a leaf or a lambda. */
  readonly leaf: NodeRun | undefined;
  readonly invoke: ((args: IValue[], context: IContext) => IValue) | undefined;
  /** The variable argument of SET, INIT and COND_SET. */
  readonly reference: IValue | undefined;
}

/**
 * Writes to the memory of the context (core-1.2) made while a sequence is evaluated: the range of the collected
 * writes made by every call node, so the writes of the nodes that are not on the selected path can be discarded.
 */
class WriteTracker {
  writes: Map<QueueNode, readonly [number, number]> | undefined;

  constructor(readonly memory: ContextMemory) {}
}

function compileQueue(
  sequence: ISequence,
  environment: IEnvironment,
  formulaSequence: boolean,
  skips: boolean,
): SequenceRun {
  const nodes = new Map<IExpressionNode, QueueNode>();
  const build = (node: IExpressionNode): QueueNode => {
    const known = nodes.get(node);
    if (known !== undefined) return known;
    const children = node.children.map(build);
    let leaf: NodeRun | undefined;
    let invoke: QueueNode["invoke"];
    let reference: IValue | undefined;
    if (node.kind === ExpressionKind.FunctionCall) {
      const fn = environment.getFunction(node.name);
      invoke = invoker(node, fn);
      const first = node.children[0];
      if (fn !== undefined && isProcedure(fn) && fn.takesVariable && first?.kind === ExpressionKind.Variable) {
        reference = new VariableReference(first.scope, first.name).toValue();
      }
    } else if (node.kind === ExpressionKind.Lambda) {
      leaf = compileLambda(node, environment);
    } else {
      leaf = compileLeaf(node, formulaSequence && node === sequence.root);
    }
    const compiledNode: QueueNode = { node, index: nodes.size, children, leaf, invoke, reference };
    nodes.set(node, compiledNode);
    return compiledNode;
  };
  const root = build(sequence.root);
  const queue = sequence.queue.map((node) => nodes.get(node) ?? build(node));
  const count = nodes.size;

  return (context, scope) => {
    const values = new Array<IValue | undefined>(count);
    const memory = context.memory;
    const tracker = memory instanceof ContextMemory ? new WriteTracker(memory) : undefined;
    let value: IValue;
    if (skips) {
      value = evaluateSelected(root, values, context, scope, tracker);
    } else {
      for (const node of queue) values[node.index] = evaluateQueueNode(node, values, context, scope, tracker);
      value = values[root.index]!;
    }
    if (tracker?.writes !== undefined) discardUnselectedWrites(root, values, tracker);
    return value;
  };
}

function evaluateQueueNode(
  node: QueueNode,
  values: (IValue | undefined)[],
  context: IContext,
  scope: Scope | undefined,
  tracker: WriteTracker | undefined,
): IValue {
  if (node.leaf !== undefined) return node.leaf(context, scope);
  const children = node.children;
  const args = new Array<IValue>(children.length);
  for (let i = 0; i < children.length; i++) {
    args[i] = i === 0 && node.reference !== undefined ? node.reference : values[children[i]!.index]!;
  }
  if (tracker === undefined) return node.invoke!(args, context);
  const before = tracker.memory.pendingCount;
  const value = node.invoke!(args, context);
  const after = tracker.memory.pendingCount;
  if (after > before) (tracker.writes ??= new Map()).set(node, [before, after]);
  return value;
}

/**
 * Evaluates a node after its children, top-down, and only the selected branch of an `IF` whose condition is a
 * Boolean. A condition of another type goes to `IF` with both branches, as in the queue.
 */
function evaluateSelected(
  node: QueueNode,
  values: (IValue | undefined)[],
  context: IContext,
  scope: Scope | undefined,
  tracker: WriteTracker | undefined,
): IValue {
  const known = values[node.index];
  if (known !== undefined) return known;
  const children = node.children;
  if (node.node.kind === ExpressionKind.FunctionCall && node.node.name === IF_NAME && children.length === 3) {
    const condition = evaluateSelected(children[0]!, values, context, scope, tracker);
    if (condition.type.base === TypeNames.Boolean) {
      const selected = children[condition.raw === true ? 1 : 2]!;
      const value = evaluateSelected(selected, values, context, scope, tracker);
      values[node.index] = value;
      return value;
    }
  }
  for (const child of children) evaluateSelected(child, values, context, scope, tracker);
  const value = evaluateQueueNode(node, values, context, scope, tracker);
  values[node.index] = value;
  return value;
}

// Memory writes on the selected path only (docs/core/context.md, "Memory", rule 2)
//
// All the arguments of IF, AND and OR are computed before the call, so a STORE or CLEAR in a branch of IF that is not
// selected, or in an argument of AND / OR after the deciding one, is executed too. Its write is collected with the
// call node that made it (also through a lambda invoked by the call), and discarded when the sequence is complete.

const AND_NAME = "AND";
const OR_NAME = "OR";

function discardUnselectedWrites(
  root: QueueNode,
  values: readonly (IValue | undefined)[],
  tracker: WriteTracker,
): void {
  const selected = new Set<QueueNode>();
  markSelected(root, values, selected);
  for (const [node, [from, to]] of tracker.writes!) {
    if (!selected.has(node)) tracker.memory.discard(from, to);
  }
}

/**
 * Marks the nodes on the selected path: the condition of `IF` and its selected branch (none for a condition that is
 * not a Boolean, because `IF` then selects no branch), the arguments of `AND` / `OR` up to the deciding one, and
 * every child of the other nodes.
 */
function markSelected(node: QueueNode, values: readonly (IValue | undefined)[], selected: Set<QueueNode>): void {
  selected.add(node);
  const expression = node.node;
  if (expression.kind !== ExpressionKind.FunctionCall) return;
  const children = node.children;
  if (expression.name === IF_NAME && children.length === 3) {
    markSelected(children[0]!, values, selected);
    const condition = values[children[0]!.index];
    if (condition?.type.base === TypeNames.Boolean) {
      markSelected(children[condition.raw === true ? 1 : 2]!, values, selected);
    }
    return;
  }
  if ((expression.name === AND_NAME || expression.name === OR_NAME) && children.length >= 2) {
    const deciding = expression.name === OR_NAME;
    for (const child of children) {
      markSelected(child, values, selected);
      const value = values[child.index];
      if (value?.type.base === TypeNames.Boolean && value.raw === deciding) return;
    }
    return;
  }
  for (const child of children) markSelected(child, values, selected);
}

// Skipping the branch of IF that is not selected (an optimization with the same result)
//
// IF receives both branches computed (docs/standards/core/functions/IF.md), so a branch that is not selected is
// computed only for its side effects, and its value (even an Error) is discarded. In a sequence where every function
// is side-effect free, the branch has no effects either, so it can be skipped, and the order of the nodes cannot
// change a result. Only these sequences are evaluated top-down; the others follow the queue.

const IF_NAME = "IF";

/**
 * Whether the sequence has an `IF` and only side-effect-free functions, apart from an assignment at its root
 * (e.g. `$x = IF(...)`).
 */
function skipsBranches(sequence: ISequence, environment: IEnvironment): boolean {
  const state = { hasIf: false };
  return isPureSequence(sequence, environment, state) && state.hasIf;
}

/** Whether the sequence has only side-effect-free functions, apart from an assignment at its root. */
function isPureSequence(sequence: ISequence, environment: IEnvironment, state: { hasIf: boolean }): boolean {
  const root = sequence.root;
  const rootFunction = root.kind === ExpressionKind.FunctionCall ? environment.getFunction(root.name) : undefined;
  return root.kind === ExpressionKind.FunctionCall &&
    rootFunction !== undefined &&
    isProcedure(rootFunction) &&
    rootFunction.takesVariable &&
    root.children[0]?.kind === ExpressionKind.Variable
    ? root.children.slice(1).every((child) => isSideEffectFree(child, environment, state))
    : isSideEffectFree(root, environment, state);
}

function isSideEffectFree(node: IExpressionNode, environment: IEnvironment, state: { hasIf: boolean }): boolean {
  switch (node.kind) {
    case ExpressionKind.Value:
    case ExpressionKind.Variable:
    case ExpressionKind.Constant:
    case ExpressionKind.Parameter:
      return true;
    case ExpressionKind.Lambda:
      return isSideEffectFree(node.body.root, environment, state);
    case ExpressionKind.FunctionCall: {
      const fn = environment.getFunction(node.name);
      // STORE and CLEAR are allowed: their writes in a branch that is not selected are discarded anyway
      if (!(fn instanceof FlFunction) || !(fn.sideEffectFree || (fn instanceof Procedure && fn.writesMemoryOnly))) {
        return false;
      }
      if (node.name === IF_NAME) state.hasIf = true;
      return node.children.every(
        // A delegate argument is invoked by the function: it must be a lambda (checked as a node) or a side-effect-free
        // named function, not a delegate from a variable whose body is not known here
        (child, i) =>
          (!takesDelegate(fn, i) || isKnownDelegate(child, environment)) && isSideEffectFree(child, environment, state),
      );
    }
  }
}

/**
 * Whether a side-effect-free tree (also the bodies of its lambdas) calls a procedure that writes to the memory
 * (`STORE`, `CLEAR`). Only these writes can happen in it, so without them nothing has to be tracked.
 */
function writesMemory(node: IExpressionNode, environment: IEnvironment): boolean {
  switch (node.kind) {
    case ExpressionKind.Lambda:
      return writesMemory(node.body.root, environment);
    case ExpressionKind.FunctionCall: {
      const fn = environment.getFunction(node.name);
      if (fn instanceof Procedure && fn.writesMemoryOnly) return true;
      return node.children.some((child) => writesMemory(child, environment));
    }
    default:
      return false;
  }
}

/**
 * Whether a side-effect-free tree has one call that writes to the memory (also in the body of a lambda) and no `IF`,
 * `AND` or `OR` outside of the lambdas, e.g. `STORE("sum", $sum)`. Its writes are then never discarded, and there are
 * no other writes to order them with (`RECALL` reads only the memory of the previous iterations), so it can be
 * evaluated as a tree.
 */
function writesOnceOnEveryPath(root: IExpressionNode, environment: IEnvironment): boolean {
  let writes = 0;
  const count = (node: IExpressionNode, inLambda: boolean): boolean => {
    if (node.kind === ExpressionKind.Lambda) return count(node.body.root, true);
    if (node.kind !== ExpressionKind.FunctionCall) return true;
    if (!inLambda && (node.name === IF_NAME || node.name === AND_NAME || node.name === OR_NAME)) return false;
    const fn = environment.getFunction(node.name);
    if (fn instanceof Procedure && fn.writesMemoryOnly) writes++;
    return node.children.every((child) => count(child, inLambda));
  };
  return count(root, false) && writes === 1;
}

function takesDelegate(fn: FlFunction, position: number): boolean {
  return fn.overloads.some((overload) => {
    const template = overload.template;
    const last = template[template.length - 1];
    const at = template[position] ?? (last?.multiple ? last : undefined);
    return at !== undefined && !at.anyType && at.type.base === TypeNames.Delegate;
  });
}

function isKnownDelegate(node: IExpressionNode, environment: IEnvironment): boolean {
  if (node.kind === ExpressionKind.Lambda || node.kind === ExpressionKind.Value) return true;
  if (node.kind !== ExpressionKind.Constant) return false;
  const fn = environment.getFunction(node.name);
  return fn === undefined || (fn instanceof FlFunction && fn.sideEffectFree);
}

// Reading variables (docs/semantics/evaluation.md, "Direct extraction")

/** A `$x` that is a whole sequence: reads the variable, or declares it without a value. */
function readOrDeclare(name: string, context: IContext): IValue {
  const container = context.getProperty(name);
  if (container !== undefined) return container.getValue();
  if (context.environment.hasKey(name) || context.environmentVariables.hasKey(name)) {
    return Value.error(
      Errors.invalidIdentifierError(`"${name}" symbol is already defined by environment.`),
      "$" + name,
    );
  }
  context.initVariable(name, Value.undefined("$" + name));
  return Value.success("$" + name);
}

function readVariable(node: IVariableExpression, context: IContext): IValue {
  if (node.scope === VariableScope.Environment) {
    return (
      context.environmentVariables.getProperty(node.name)?.getValue() ??
      Value.error(Errors.environmentError(`Environment variable "${node.name}" is not defined.`), "@" + node.name)
    );
  }
  return (
    context.getProperty(node.name)?.getValue() ??
    Value.error(Errors.unknownSymbolError(`Variable "${node.name}" is not defined.`), "$" + node.name)
  );
}

/** A context constant, an environment constant, or a named function used as a Delegate (conformance I9). */
function readConstant(name: string, context: IContext): IValue {
  const own = context.getProperty(name);
  if (own?.containerType === ContainerType.Constant) return own.getValue();
  const environment = context.environment.getProperty(name);
  if (environment?.containerType === ContainerType.Constant) return environment.getValue();
  const fn = context.environment.getFunction(name);
  if (fn !== undefined) return Value.delegate(fn, name);
  return Value.error(Errors.unknownSymbolError(`Constant "${name}" is not defined.`), name);
}

/** Maximum number of lambda invocations running one inside another (docs/semantics/evaluation.md). */
export const MAX_INVOCATION_DEPTH = 256;

// Lambda invocations running one inside another; JavaScript runs one execution at a time on a thread
let invocationDepth = 0;

/**
 * Delegate created by a lambda expression. It captures the scope it was created in, so its body can read
 * context variables and the parameters of enclosing lambdas (conformance I12).
 */
export class Lambda implements ILambda {
  readonly primitiveType = PrimitiveType.Function;
  readonly functionType = FunctionType.Lambda;
  readonly overloads: readonly IFunctionOverload[] = [];

  /** @internal */
  constructor(
    private readonly node: ILambdaExpression,
    private readonly body: SequenceRun,
    private readonly context: IContext,
    private readonly scope: Scope | undefined,
  ) {}

  get name(): string {
    return this.node.key;
  }

  get expression(): string {
    return this.node.key;
  }

  get type(): IType {
    return Types.Delegate;
  }

  get parameters(): readonly string[] {
    return this.node.parameters;
  }

  get canAccessValue(): boolean {
    return true;
  }

  get canUpdateValue(): IError {
    return Errors.operationError("A lambda function cannot be changed.");
  }

  getValue(): IValue {
    return Value.delegate(this, this.name);
  }

  setValue(_value: IValue): IError {
    return this.canUpdateValue;
  }

  /** Evaluates the body with the arguments bound to the parameters; `ARGUMENT_ERROR` for a wrong count. */
  invoke(parameters: readonly IValue[], _context: IContext): IValue {
    const expected = this.parameters.length;
    if (parameters.length !== expected) {
      return Value.error(
        Errors.argumentError(`The lambda expects ${expected} argument(s), but ${parameters.length} were given.`),
        this.name,
      );
    }
    // docs/semantics/evaluation.md, "Invocation depth": a deeper invocation is an OPERATION_ERROR, never a stack overflow
    if (invocationDepth >= MAX_INVOCATION_DEPTH) {
      return Value.error(
        Errors.operationError(
          `Lambda invocations are nested more than ${MAX_INVOCATION_DEPTH} deep (a recursion that does not stop?).`,
        ),
        this.name,
      );
    }
    invocationDepth++;
    try {
      // A copy: a lambda created in the body keeps the scope, and the caller may reuse its array of arguments
      return this.body(this.context, new Scope(this.parameters, parameters.slice(), this.scope));
    } catch (error) {
      // A small stack (e.g. a worker) could overflow before the limit: an Error is still better than an exception
      if (error instanceof RangeError) {
        return Value.error(Errors.operationError("Lambda invocations are nested too deep for the stack."), this.name);
      }
      throw error;
    } finally {
      invocationDepth--;
    }
  }

  toString(): string {
    return `(${this.parameters.join(", ")}) => any`;
  }
}
