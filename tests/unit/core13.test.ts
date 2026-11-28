import { describe, expect, it } from "vitest";
import { ArgumentTemplate, CoreStandard, Environment, Types, Value } from "../../src/index.js";
import { matchesTemplate } from "../../src/core/functions/argument-template.js";
import { expectResult, run } from "../helpers.js";

// Core 1.3: the examples of the documents of the standard that the JSON conformance tests
// (tests/conformance/spec/core/functions/core13.json) do not cover.

const cases = (rows: readonly (readonly [string, string])[]): void =>
  it.each(rows)("%j → %s", (formula, expected) => expectResult(run(formula), expected));

describe("Missing values (docs/standards/core/README.md, Missing values)", () => {
  cases([
    ["null < null", "false"],
    ["null <= null", "false"],
    ["1 > null", "false"],
    ["null >= 1", "false"],
    ["null == 1", "false"],
    ["null - null", "null"],
    ["null * null", "null"],
    ["1 / null", "null"],
    ["null / null", "null"],
    ["ABS(-null)", "null"],
    ['null + "a"', "ARGUMENT_ERROR"],
    ['null < "a"', "ARGUMENT_ERROR"],
    ["MOD(null, 2)", "ARGUMENT_ERROR"],
    ["POW(null, 2)", "ARGUMENT_ERROR"],
    ["null || false", "ARGUMENT_ERROR"],
    // The short circuit of core-1.2 does not change: a true after null decides (I26)
    ["null || true", "true"],
    ["null && false", "false"],
    ["!null", "ARGUMENT_ERROR"],
    ["IFERR(1 + null, 0)", "null"],
    ["ISERR(null * 2 > 0)", "false"],
    // A Text or a Boolean with null still matches no overload
    ["true + null", "ARGUMENT_ERROR"],
  ]);
});

describe("Aggregates with null (MIN.md, MAX.md, SUM.md, AVG.md)", () => {
  cases([
    ["MIN([4, null, 9])", "null"],
    ["MAX([4, null, 9])", "null"],
    ["MAX([4, 5, 7, 9])", "9"],
    ["MIN([null])", "null"],
    ["SUM([])", "0"],
    ["SUM([null])", "null"],
    ["SUM([1, 2, 3])", "6"],
    ["AVG([null])", "null"],
    ["AVG([1, 2, 3])", "2"],
    ['MAX([4, "5"])', "ARGUMENT_ERROR"],
    ['SUM([1, "a", null])', "ARGUMENT_ERROR"],
    ['SUM([1, ERROR("x")])', "[CUSTOM_ERROR (1)] x"],
    // Two numbers or many numbers do not accept null
    ["MIN(1, null)", "ARGUMENT_ERROR"],
    ["MAX(1, 2, null)", "ARGUMENT_ERROR"],
    // PROD, MEDIAN and the other aggregates do not change
    ["PROD([1, null])", "ARGUMENT_ERROR"],
    ["MEDIAN([1, null])", "ARGUMENT_ERROR"],
    ["MEDIAN([])", "OPERATION_ERROR"],
  ]);

  describe("with a handler", () => {
    cases([
      ["MIN([], (e) => e)", "null"],
      ["MAX([], (e) => e)", "null"],
      ["MAX([1, 2], (e) => IF(e == 1, null, e))", "null"],
      ["MIN([3, 1, 2], (e) => e * 2)", "2"],
      // Every element is computed: an Error or a wrong result after a null result is still returned
      ['MIN([1, 2], (e) => IF(e == 1, null, ERROR("x")))', "[CUSTOM_ERROR (1)] x"],
      ['MAX([1, 2], (e) => IF(e == 1, null, "a"))', "OPERATION_ERROR"],
      ["MIN([1, 2], (a, b) => a)", "ARGUMENT_ERROR"],
    ]);
  });
});

describe("GET (docs/standards/core/functions/GET.md)", () => {
  cases([
    ["[10, 20, 30][5]", "INVALID_INDEX_ERROR"],
    ["GET([10, 20, 30], 5, 0)", "0"],
    ["GET([10, 20, 30], -1, null)", "null"],
    ['GET({name: "Ada"}, "age", 0)', "0"],
    ['GET({name: "Ada"}, "name", 0)', "Ada"],
    ["null.close", "null"],
    ['null["close"]', "null"],
    ['GET(null, "close")', "null"],
    ["$x = null\n$x.close", "null"],
    ["$x = null\n$x.a.b", "null"],
    ['GET(null, "close", 1)', "ARGUMENT_ERROR"],
    ['GET({ a: 1 }, "a", ERROR("x"))', "1"],
    ["GET([1, 2], 0, 9)", "1"],
    ['{name: "Ada"}["first name"]', "INVALID_KEY_ERROR"],
  ]);

  it("follows @array_indexing for the fallback", () => {
    expectResult(run("@array_indexing = 1\nGET([1, 2], 0, 9)"), "9");
    expectResult(run("@array_indexing = 1\nGET([1, 2], 2, 9)"), "2");
  });
});

describe("APPEND, INSERT, PUT, REMOVE, CONCAT of arrays", () => {
  cases([
    ['APPEND([], "a")', '["a"]'],
    ["APPEND([1], null)", "[1, null]"],
    ["APPEND(1, 2)", "ARGUMENT_ERROR"],
    ["INSERT([2, 3], 0, 1)", "[1, 2, 3]"],
    ["INSERT([1, 2], -1, 0)", "INVALID_INDEX_ERROR"],
    ["INSERT([1, 2], 0.5, 0)", "INVALID_INDEX_ERROR"],
    ["INSERT([], 0, 1)", "[1]"],
    ["PUT([1], 0, null)", "[null]"],
    ["PUT([], 0, 1)", "INVALID_INDEX_ERROR"],
    ["REMOVE([1, 2, 3], 2)", "[1, 2]"],
    ["$a = [1, 2, 3]\nREMOVE($a, LEN($a) - 1)", "[1, 2]"],
    [
      "$a = [1, 2, 3]\n$b = REMOVE($a, 0)\n$c = PUT($a, 0, 9)\n$d = INSERT($a, 0, 0)\n[$a, $b, $c, $d]",
      "[[1, 2, 3], [2, 3], [9, 2, 3], [0, 1, 2, 3]]",
    ],
    ["CONCAT([], [1])", "[1]"],
    ["CONCAT([[1]], [[2]])", "[[1], [2]]"],
    ['CONCAT([1], "a")', "ARGUMENT_ERROR"],
    ['CONCAT("foo", "bar")', "foobar"],
  ]);

  it("follows @array_indexing", () => {
    expectResult(run("@array_indexing = 1\nPUT([1, 2], 1, 9)"), "[9, 2]");
    expectResult(run("@array_indexing = 1\nREMOVE([1, 2], 2)"), "[1]");
    expectResult(run("@array_indexing = 1\nINSERT([1, 2], 3, 3)"), "[1, 2, 3]");
    expectResult(run("@array_indexing = 1\nINSERT([1, 2], 0, 0)"), "INVALID_INDEX_ERROR");
  });
});

describe("Object functions (VALUES.md, ENTRIES.md, FROM_ENTRIES.md, PUT.md, REMOVE.md, MERGE.md)", () => {
  cases([
    ["ENTRIES({})", "[]"],
    ["$o = { a: true, b: false }\nMAP(FILTER(ENTRIES($o), (e) => e[1]), (e) => e[0])", '["a"]'],
    ["ALL(VALUES({ a: true, b: false }), (c) => c)", "false"],
    ["SUM(VALUES({ trend: 2, entry: 1 }))", "3"],
    ["$o = { a: 1, b: 2 }\nMAP(KEYS($o), (k) => $o[k]) == VALUES($o)", "true"],
    ['FROM_ENTRIES(MAP([20, 50], (p) => ["period" + TEXT(p), p * 2]))', "{ period20: 40, period50: 100 }"],
    ["FROM_ENTRIES([])", "{ }"],
    ['FROM_ENTRIES([[1, "a"]])', "ARGUMENT_ERROR"],
    ['FROM_ENTRIES(["a"])', "ARGUMENT_ERROR"],
    ['FROM_ENTRIES([["a", 1], ERROR("x")])', "[CUSTOM_ERROR (1)] x"],
    ["$o = { a: 1, b: 2 }\nFROM_ENTRIES(ENTRIES($o)) == $o", "true"],
    ['PUT({ a: 1, b: 2 }, "a", 3)', "{ a: 3, b: 2 }"],
    ['REMOVE({ a: 1 }, "a")', "{ }"],
    ['$o = { a: 1 }\n$p = PUT($o, "b", 2)\n$r = REMOVE($o, "a")\n[$o, $p, $r]', "[{ a: 1 }, { a: 1, b: 2 }, { }]"],
    ["MERGE({ a: 1 }, { b: 2 })", "{ a: 1, b: 2 }"],
    ["MERGE({ a: 1 }, { b: 2 }, { c: 3 }, { a: 4 })", "{ a: 4, b: 2, c: 3 }"],
    ["MERGE({ a: 1 }, { b: 2 }, 3)", "ARGUMENT_ERROR"],
    // MERGE of one object is not an overload ("more than two arguments")
    ["MERGE({ a: 1 })", "ARGUMENT_ERROR"],
  ]);
});

describe("Definitions of core-1.3", () => {
  it("lists core-1.0 - core-1.3 in STANDARDS", () => {
    expect(CoreStandard.identifier).toBe("core-1.3");
    expect(run("STANDARDS")).toBe('["core-1.0", "core-1.1", "core-1.2", "core-1.3"]');
    expect(run('REQUIRE "core-1.3+"').startsWith("[SUCCESS")).toBe(true);
  });

  it("defines the functions of core-1.3", () => {
    const defined = new Set(CoreStandard.instance.namedFunctions.map((f) => f.name));
    const added = ["APPEND", "INSERT", "PUT", "REMOVE", "VALUES", "ENTRIES", "FROM_ENTRIES"];
    expect(added.filter((name) => !defined.has(name))).toEqual([]);
  });

  it("has argument templates that also accept null", () => {
    const environment = Environment.create();
    const number = ArgumentTemplate.of("a", Types.Number, { nullable: true });
    const numbers = ArgumentTemplate.arrayOf("numbers", Types.Number, { nullable: true });
    expect(number.toString()).toBe("a <Number | Null>");
    expect(numbers.toString()).toBe("numbers <Array<Number | Null>>");
    expect(matchesTemplate(Value.null(), number, environment)).toBe(true);
    expect(matchesTemplate(Value.number(1), number, environment)).toBe(true);
    expect(matchesTemplate(Value.text("1"), number, environment)).toBe(false);
    expect(matchesTemplate(Value.null(), numbers, environment)).toBe(false);
    expect(matchesTemplate(Value.array([Value.number(1), Value.null()]), numbers, environment)).toBe(true);
    expect(ArgumentTemplate.of("a", Types.Number).nullable).toBe(false);
  });
});
