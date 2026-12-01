// Value.freezeValues: values and their arrays are frozen only when it is set (tests/setup.ts sets it for the tests).
import { afterEach, describe, expect, it } from "vitest";
import { Environment, Executor, Value } from "../../src/index.js";

const initial = Value.freezeValues;
afterEach(() => {
  Value.freezeValues = initial;
});

const run = (formula: string): string => Executor.create().execute(formula, Environment.create()).value.toString();

describe("Value.freezeValues", () => {
  it("freezes the values and the arrays made by Value.array when it is set", () => {
    Value.freezeValues = true;
    const value = Value.array([Value.number(1)]);
    const elements = value.raw as Value[];
    expect(Object.isFrozen(value)).toBe(true);
    expect(Object.isFrozen(elements)).toBe(true);
    expect(Object.isFrozen(elements[0])).toBe(true);
    expect(() => elements.push(Value.number(2))).toThrow(TypeError);
    expect(() => ((value as { raw: unknown }).raw = [])).toThrow(TypeError);
  });

  it("leaves them as they are when it is not set", () => {
    Value.freezeValues = false;
    const value = Value.array([Value.number(1)]);
    expect(Object.isFrozen(value)).toBe(false);
    expect(Object.isFrozen(value.raw)).toBe(false);
  });

  it("does not change the expression of a Number, which is formatted when it is first read", () => {
    for (const freeze of [true, false]) {
      Value.freezeValues = freeze;
      expect(Value.number(0.5).expression).toBe("0.5");
    }
  });

  it("does not change the check of the element types of long arrays", () => {
    for (const freeze of [true, false]) {
      Value.freezeValues = freeze;
      expect(run("AVG(SEQ(100))")).toBe("49.5");
      // The same long array checked twice: a Text element never matches Array<Number | Null>
      expect(run('$a = APPEND(SEQ(99), "a")\n[ISERR(SUM($a)), ISERR(SUM($a)), LEN($a)]')).toBe("[true, true, 100]");
      expect(run("$a = APPEND(SEQ(99), null)\n[SUM($a), SUM($a)]")).toBe("[null, null]");
    }
  });
});
