/**
 * Functions added in `core-1.3`: the array functions `APPEND`, `INSERT`, `PUT`, `REMOVE` and the object functions
 * `VALUES`, `ENTRIES`, `FROM_ENTRIES`, `PUT`, `REMOVE`. They return a new array or object and never change their
 * arguments. The other `core-1.3` changes (missing values, `GET` with a fallback, `CONCAT` of arrays, `MERGE` of many
 * objects) are overloads of the existing functions.
 *
 * @module
 */
import type { IObject, IValue } from "../../../abstractions/primitives.js";
import type { IContext } from "../../../abstractions/structures.js";
import type { FlFunction } from "../../functions/function.js";
import { FlObject } from "../../primitives/object.js";
import { TypeNames } from "../../primitives/types.js";
import { Value } from "../../primitives/value.js";
import { numberToString } from "../../serialization/serializer.js";
import { IdentifierValidator } from "../../validation/validators.js";
import {
  A,
  T,
  anyArg,
  argumentError,
  arr,
  arrayArg,
  arrayIndexing,
  fn,
  invalidIndexError,
  invalidKeyError,
  isError,
  isWhole,
  num,
  numberArg,
  obj,
  objectArg,
  overload,
  resolveIndex,
  textArg,
  txt,
} from "../helpers.js";

const notIdentifier = (key: string): IValue => invalidKeyError(`Key "${key}" is not a valid identifier.`);
const missingKey = (key: string): IValue => invalidKeyError(`Key "${key}" does not exist.`);

/** `INSERT(array, index, value)`: docs/standards/core/functions/INSERT.md. The index may be the length. */
function insert(array: readonly IValue[], index: number, value: IValue, context: IContext): IValue {
  const at = index - arrayIndexing(context);
  if (!isWhole(at) || at < 0 || at > array.length) {
    return invalidIndexError(`Index ${numberToString(index)} is not a valid index of the array.`);
  }
  return A([...array.slice(0, at), value, ...array.slice(at)]);
}

/** `PUT(array, index, value)`: docs/standards/core/functions/PUT.md */
function putElement(array: readonly IValue[], index: number, value: IValue, context: IContext): IValue {
  const at = resolveIndex(index, array.length, context);
  if (typeof at !== "number") return at;
  const copy = [...array];
  copy[at] = value;
  return A(copy);
}

/** `REMOVE(array, index)`: docs/standards/core/functions/REMOVE.md */
function removeElement(array: readonly IValue[], index: number, context: IContext): IValue {
  const at = resolveIndex(index, array.length, context);
  if (typeof at !== "number") return at;
  return A([...array.slice(0, at), ...array.slice(at + 1)]);
}

const entriesOf = (object: IObject): [string, IValue][] =>
  object.keys.map((key) => [key, object.getProperty(key)!.getValue()]);

/** `PUT(object, key, value)`: `MERGE(object, { key: value })`, without an extended type. */
function putKey(object: IObject, key: string, value: IValue): IValue {
  if (!IdentifierValidator.validate(key)) return notIdentifier(key);
  const entries = entriesOf(object);
  const existing = entries.findIndex(([k]) => k === key);
  if (existing < 0) entries.push([key, value]);
  else entries[existing] = [key, value];
  return Value.object(FlObject.from(entries));
}

/** `REMOVE(object, key)`: docs/standards/core/functions/REMOVE.md */
function removeKey(object: IObject, key: string): IValue {
  if (!object.hasKey(key)) return missingKey(key);
  return Value.object(FlObject.from(entriesOf(object).filter(([k]) => k !== key)));
}

/**
 * `FROM_ENTRIES(entries)`: docs/standards/core/functions/FROM_ENTRIES.md. An element that is not a pair with a Text
 * key is an `ARGUMENT_ERROR` (an Error element is returned instead), checked for every element before the keys.
 */
function fromEntries(entries: readonly IValue[]): IValue {
  for (const entry of entries) {
    if (isError(entry)) return entry;
    const pair = entry.type.base === TypeNames.Array ? arr(entry) : undefined;
    if (pair === undefined || pair.length !== 2 || pair[0]!.type.base !== TypeNames.Text) {
      return argumentError('An element of "FROM_ENTRIES" is not a pair [key, value] with a Text key.');
    }
  }
  const values = new Map<string, IValue>();
  for (const entry of entries) {
    const [key, value] = arr(entry) as [IValue, IValue];
    const name = txt(key);
    if (!IdentifierValidator.validate(name)) return notIdentifier(name);
    // A repeated key keeps its first position and gets the value of its last pair
    values.set(name, value);
  }
  return Value.object(FlObject.from(values));
}

export const core13Functions = (): FlFunction[] => [
  // Arrays
  fn(
    "APPEND",
    overload((a) => A([...arr(a[0]), a[1]!]), arrayArg("array"), anyArg("value")),
  ),
  fn(
    "INSERT",
    overload((a, c) => insert(arr(a[0]), num(a[1]), a[2]!, c), arrayArg("array"), numberArg("index"), anyArg("value")),
  ),
  fn(
    "PUT",
    overload(
      (a, c) => putElement(arr(a[0]), num(a[1]), a[2]!, c),
      arrayArg("array"),
      numberArg("index"),
      anyArg("value"),
    ),
    overload((a) => putKey(obj(a[0]), txt(a[1]), a[2]!), objectArg("object"), textArg("key"), anyArg("value")),
  ),
  fn(
    "REMOVE",
    overload((a, c) => removeElement(arr(a[0]), num(a[1]), c), arrayArg("array"), numberArg("index")),
    overload((a) => removeKey(obj(a[0]), txt(a[1])), objectArg("object"), textArg("key")),
  ),

  // Objects
  fn(
    "VALUES",
    overload((a) => A(entriesOf(obj(a[0])).map(([, value]) => value)), objectArg("object")),
  ),
  fn(
    "ENTRIES",
    overload((a) => A(entriesOf(obj(a[0])).map(([key, value]) => A([T(key), value]))), objectArg("object")),
  ),
  fn(
    "FROM_ENTRIES",
    overload((a) => fromEntries(arr(a[0])), arrayArg("entries")),
  ),
];
