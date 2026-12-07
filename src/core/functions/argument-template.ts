import type { IArgumentTemplate } from "../../abstractions/functions.js";
import type { IError, IType, IValue } from "../../abstractions/primitives.js";
import type { IEnvironment } from "../../abstractions/structures.js";
import { Errors } from "../errors.js";
import { TypeNames, Types } from "../primitives/types.js";
import { isLongValueArray } from "../primitives/value.js";

export interface ArgumentTemplateOptions {
  /** The argument may be omitted. */
  readonly optional?: boolean;
  /** The template is applied to the rest of the arguments. */
  readonly multiple?: boolean;
  /** The argument (with an element type: every element) may also be `null`, e.g. `Number, Null`. */
  readonly nullable?: boolean;
}

/** Immutable {@link IArgumentTemplate}. Create templates with the static factories. */
export class ArgumentTemplate implements IArgumentTemplate {
  private constructor(
    readonly name: string,
    readonly type: IType,
    readonly elementType: IType | undefined,
    readonly anyType: boolean,
    readonly multiple: boolean,
    readonly optional: boolean,
    readonly nullable: boolean,
    readonly alternatives: readonly IType[] = [],
  ) {
    Object.freeze(this);
  }

  /**
   * An argument of one of several types, e.g. `ArgumentTemplate.oneOf("a", [Types.of("Object", "Units.Quantity"),
   * Types.Number, Types.Text], { nullable: true })` for `a <Units.Quantity | Number | Text | Null>`.
   *
   * @throws {RangeError} if no type is given.
   */
  static oneOf(name: string, types: readonly IType[], options: ArgumentTemplateOptions = {}): ArgumentTemplate {
    const [type, ...alternatives] = types;
    if (type === undefined) throw new RangeError("An argument template needs a type.");
    return new ArgumentTemplate(
      name,
      type,
      undefined,
      false,
      options.multiple ?? false,
      options.optional ?? false,
      options.nullable ?? false,
      Object.freeze([...alternatives]),
    );
  }

  /** An argument of the type, e.g. `ArgumentTemplate.of("a", Types.Number)`. */
  static of(name: string, type: IType, options: ArgumentTemplateOptions = {}): ArgumentTemplate {
    return new ArgumentTemplate(
      name,
      type,
      undefined,
      false,
      options.multiple ?? false,
      options.optional ?? false,
      options.nullable ?? false,
    );
  }

  /** An Array whose every element has the base type, e.g. `Array<Number>`. */
  static arrayOf(
    name: string,
    elementType: IType,
    options: Omit<ArgumentTemplateOptions, "multiple"> = {},
  ): ArgumentTemplate {
    return new ArgumentTemplate(
      name,
      Types.Array,
      elementType,
      false,
      false,
      options.optional ?? false,
      options.nullable ?? false,
    );
  }

  /** An argument of any type, including an Error. */
  static any(name: string, options: Omit<ArgumentTemplateOptions, "nullable"> = {}): ArgumentTemplate {
    return new ArgumentTemplate(
      name,
      Types.Undefined,
      undefined,
      true,
      options.multiple ?? false,
      options.optional ?? false,
      false,
    );
  }

  /** `...name? <Type>` */
  toString(): string {
    const orNull = this.nullable ? ` | ${TypeNames.Null}` : "";
    const type = this.anyType
      ? "Any"
      : this.elementType !== undefined
        ? `Array<${this.elementType.base}${orNull}>`
        : `${[this.type, ...this.alternatives].map((t) => t.extended ?? t.base).join(" | ")}${orNull}`;
    return `${this.multiple ? "..." : ""}${this.name}${this.optional ? "?" : ""} <${type}>`;
  }
}

/**
 * Rules of argument collection templates (docs/implementation/argument_collection_template.md):
 * only the last template can be multiple, and required templates stand before the optional ones.
 */
export function validateTemplates(templates: readonly IArgumentTemplate[]): IError {
  for (let i = 0; i < templates.length; i++) {
    const template = templates[i]!;
    if (template.multiple && i !== templates.length - 1) {
      return Errors.argumentError("Only the last argument template can be multiple.");
    }
    if (i > 0 && templates[i - 1]!.optional && !template.optional) {
      return Errors.argumentError("All required argument templates must stand before the optional ones.");
    }
  }
  return Errors.success();
}

// An array of a value cannot change (its elements are immutable values), so the element types of a long one (e.g. a
// series of candles passed in every iteration) are checked once for every element type
const checkedElements = new WeakMap<readonly IValue[], Map<string, boolean>>();

function elementsMatch(elements: readonly IValue[], base: string, nullable: boolean): boolean {
  if (!isLongValueArray(elements)) return scanElements(elements, base, nullable);
  const key = nullable ? `${base}?` : base;
  let checks = checkedElements.get(elements);
  const known = checks?.get(key);
  if (known !== undefined) return known;
  const result = scanElements(elements, base, nullable);
  if (checks === undefined) checkedElements.set(elements, (checks = new Map()));
  checks.set(key, result);
  return result;
}

function scanElements(elements: readonly IValue[], base: string, nullable: boolean): boolean {
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i]!.type.base;
    if (element !== base && !(nullable && element === TypeNames.Null)) return false;
  }
  return true;
}

/** Whether a value matches an argument template (docs/implementation/argument_template.md). */
export function matchesTemplate(value: IValue, template: IArgumentTemplate, environment: IEnvironment): boolean {
  if (template.anyType) return true;
  const nullable = template.nullable === true;
  if (template.elementType !== undefined) {
    return (
      value.type.base === TypeNames.Array &&
      Array.isArray(value.raw) &&
      elementsMatch(value.raw as readonly IValue[], template.elementType.base, nullable)
    );
  }
  if (nullable && value.type.base === TypeNames.Null) return true;
  if (matchesType(value.type, template.type, environment)) return true;
  return template.alternatives?.some((type) => matchesType(value.type, type, environment)) ?? false;
}

function matchesType(valueType: IType, templateType: IType, environment: IEnvironment): boolean {
  // Without an extended type the base types must match: every extended type derives from Object
  if (!templateType.hasExtension()) return valueType.base === templateType.base;
  // With an extended type: the same extended type or a type derived from it
  if (!valueType.hasExtension() || valueType.base !== templateType.base) return false;
  if (valueType.extended === templateType.extended) return true;
  const tree = environment.extendedTypeTree;
  const node = tree.getNode(valueType.extended!);
  const ancestor = tree.getNode(templateType.extended!);
  return node !== undefined && ancestor !== undefined && node.isDescendantOf(ancestor);
}

/** Whether the arguments match an argument collection template. Every argument must be consumed. */
export function matchesTemplates(
  values: readonly IValue[],
  templates: readonly IArgumentTemplate[],
  environment: IEnvironment,
): boolean {
  let a = 0;
  for (const template of templates) {
    if (template.multiple) {
      let consumed = 0;
      for (; a < values.length; a++, consumed++) {
        if (!matchesTemplate(values[a]!, template, environment)) return false;
      }
      if (consumed === 0 && !template.optional) return false;
      continue;
    }
    if (a >= values.length) {
      if (!template.optional) return false;
      continue;
    }
    if (!matchesTemplate(values[a]!, template, environment)) return false;
    a++;
  }
  return a === values.length;
}

/** Matches arguments against an argument collection template, as {@link matchesTemplates}. */
export type TemplatesMatcher = (values: readonly IValue[], environment: IEnvironment) => boolean;

/**
 * @internal A function that gives the result of {@link matchesTemplates} for the templates. Templates of one
 * argument each, of a base type or of any type (the operators and most functions), are compared without the general
 * rules.
 */
export function templatesMatcher(templates: readonly IArgumentTemplate[]): TemplatesMatcher {
  const simple = templates.every(
    (t) =>
      t instanceof ArgumentTemplate &&
      !t.multiple &&
      !t.optional &&
      t.elementType === undefined &&
      t.alternatives.length === 0 &&
      (t.anyType || !t.type.hasExtension()),
  );
  if (!simple) return (values, environment) => matchesTemplates(values, templates, environment);
  const count = templates.length;
  // The base type of every argument; undefined for any type
  const bases = templates.map((t) => (t.anyType ? undefined : t.type.base));
  const nullable = templates.map((t) => t.nullable === true);
  if (nullable.every((n) => !n) && bases.every((b) => b !== undefined)) {
    if (count === 1) {
      const [a] = bases as [string];
      return (values) => values.length === 1 && values[0]!.type.base === a;
    }
    if (count === 2) {
      const [a, b] = bases as [string, string];
      return (values) => values.length === 2 && values[0]!.type.base === a && values[1]!.type.base === b;
    }
  }
  return (values) => {
    if (values.length !== count) return false;
    for (let i = 0; i < count; i++) {
      const base = bases[i];
      if (base === undefined) continue;
      const actual = values[i]!.type.base;
      if (actual !== base && !(nullable[i] && actual === TypeNames.Null)) return false;
    }
    return true;
  };
}
