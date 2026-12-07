import { describe, expect, it } from "vitest";
import {
  ArgumentTemplate,
  Context,
  Environment,
  type ExecutionResult,
  Executor,
  FlObject,
  type IObject,
  type IValue,
  TypeNames,
  Types,
  Validator,
  Value,
  numberToString,
} from "../../src/index.js";
import { registerAlgebra } from "../../src/algebra/index.js";
import {
  QUANTITY_TYPE,
  QuantityType,
  type UnitExpression,
  UnitSystem,
  UnitsStandard,
  UnitsWarningCode,
  convert,
  registerUnits,
} from "../../src/units/index.js";

// Units 1.0: the examples of the documents of the standard (docs/standards/units) that the JSON conformance tests
// (tests/conformance/spec/units/units.json) do not cover, and the tokenization of the unit literals.

function unitsEnvironment(customUnits?: readonly Record<string, unknown>[]): Environment {
  const environment = Environment.create();
  registerUnits(environment);
  if (customUnits !== undefined) {
    const objects = customUnits.map((unit) => {
      const object = new FlObject();
      for (const [key, value] of Object.entries(unit)) {
        object.initVariable(
          key,
          value === null
            ? Value.null()
            : typeof value === "number"
              ? Value.number(value)
              : typeof value === "boolean"
                ? Value.boolean(value)
                : Value.text(value as string),
        );
      }
      return Value.object(object);
    });
    environment.setConstant("CUSTOM_UNITS", Value.array(objects));
  }
  return environment;
}

const execute = (formula: string, environment = unitsEnvironment()): ExecutionResult =>
  Executor.create().execute(formula, environment);

/** A result in the notation of the documentation: `750cm`, `0.25 1/s`, a Number, or the name of an Error. */
function show(value: IValue): string {
  if (value.type.base === TypeNames.Error) return (value.raw as { name: string }).name;
  if (value.type.base === TypeNames.Number) return numberToString(value.raw as number);
  if (value.type.extended === QUANTITY_TYPE) {
    const object = value.raw as IObject;
    const number = numberToString(object.getProperty("value")!.getValue().raw as number);
    const unit = object.getProperty("unit")!.getValue().raw as string;
    return `${number}${unit.startsWith("1/") ? " " : ""}${unit}`;
  }
  if (value.type.base === TypeNames.Array) return `[${(value.raw as IValue[]).map(show).join(", ")}]`;
  return value.toString();
}

/** Numbers are compared with the tolerance of the conformance tests (the documents show them without rounding errors). */
function expectShown(actual: string, expected: string): void {
  const number = /^(-?[0-9.]+(?:e[-+]?[0-9]+)?)( ?)(.*)$/;
  const a = number.exec(actual);
  const e = number.exec(expected);
  if (a === null || e === null || a[3] !== e[3] || actual.startsWith("[")) {
    expect(actual).toBe(expected);
    return;
  }
  const x = Number(a[1]);
  const y = Number(e[1]);
  expect(Math.abs(x - y), `${actual} is not ${expected}`).toBeLessThanOrEqual(
    1e-9 * Math.max(Math.abs(x), Math.abs(y)),
  );
}

const cases = (rows: readonly (readonly [string, string])[]): void =>
  it.each(rows)("%j → %s", (formula, expected) => expectShown(show(execute(formula).value), expected));

describe("Registration", () => {
  it("adds units-1.0, the type, the constant and the syntax", () => {
    const environment = unitsEnvironment();
    expect(environment.supports(UnitsStandard.identifier)).toBe(true);
    expect(environment.extendedTypes).toContain(QUANTITY_TYPE);
    expect(environment.getProperty("CUSTOM_UNITS")?.getValue().toString()).toBe("[]");
    expect(environment.hasSyntax("unitLiterals")).toBe(true);
    expect(() => registerUnits(environment)).toThrow();
  });

  it("works together with Algebra: a quantity element is an OPERATION_ERROR", () => {
    const environment = unitsEnvironment();
    registerAlgebra(environment);
    expect(show(execute("[1m, 2m] * 2", environment).value)).toBe("OPERATION_ERROR");
    expect(show(execute("MAP([1m, 2m], (x) => x * 2)", environment).value)).toBe("[2m, 4m]");
    expect(show(execute("2m * 3m", environment).value)).toBe("6m^2");
  });
});

describe("Quantities (README.md#quantities)", () => {
  cases([
    ["$a = 250cm\n$a.value", "250"],
    ["$a = 250cm\n$a.unit", "cm"],
    ["$a = 250cm\n$a + 5m", "750cm"],
    ['CONVERT(250cm, "in")', "98.42519685039372in"],
    ["ISOBJ(5m)", "true"],
    ['ISQTY({ value: 5, unit: "m" })', "false"],
  ]);

  it("is serialized like an Object with its class", () => {
    const result = execute("@include_object_class = true\nTEXT(250cm)");
    expect(result.value.raw).toBe('[Units.Quantity] { value: 250, unit: "cm" }');
  });
});

describe("Unit literals (README.md#unit-literals)", () => {
  cases([
    ["250cm", "250cm"],
    ["1.5kg", "1.5kg"],
    ["30min", "30min"],
    ["100km / 2h", "50km/h"],
    ["(2m)^2", "4m^2"],
    ["2m*3m", "6m^2"],
    ["5m.value", "5"],
    ["1e3m", "1000m"],
    ["1E3m", "1000m"],
    ["1_000kg", "1000kg"],
    ["5em", "UNKNOWN_SYMBOL_ERROR"],
    ["5 m", "SYNTAX_ERROR"],
    ["0x10m", "SYNTAX_ERROR"],
    ["10m/x", "UNKNOWN_SYMBOL_ERROR"],
    ["10m / 2", "5m"],
    ["10m/2", "5m"],
    ["2m^-1", "2 1/m"],
    ["2m ^ 2", "4m^2"],
    ["[1m, 2km]", "[1m, 2km]"],
    ["MAX(1m, 120cm, 0.5m)", "120cm"],
    ["10m<#comment#>/s", "UNKNOWN_SYMBOL_ERROR"],
  ]);

  it("a space around / divides (conformance I38)", () => {
    // The clean-up removes the spaces next to operators; the suffix takes "/" only without them
    expect(show(execute("$s = 2s\n10m / $s").value)).toBe("5m/s");
    expect(show(execute("10m / s").value)).toBe("UNKNOWN_SYMBOL_ERROR");
    expect(show(execute("10m/s").value)).toBe("10m/s");
  });

  it("names the unit literal after / in the UNKNOWN_SYMBOL_ERROR", () => {
    expect(execute("10m/x").error.message).toBe('Unit "x" is not defined. To divide by x, write "10m / x".');
    expect(execute("5xyz").error.message).toBe('Unit "xyz" is not defined.');
  });

  it("is a SYNTAX_ERROR without Units, with a message that names the standard", () => {
    const result = execute("$a = 1\n$b = 250cm", Environment.create());
    expect(result.error.name).toBe("SYNTAX_ERROR");
    expect(result.error.message).toBe(
      '"250cm" at line 2 is a number with a unit, which requires the "units-1.0" standard. ' +
        'Otherwise, put an operator between "250" and "cm".',
    );
    expect(execute("(5 m)", Environment.create()).error.message).not.toContain("units-1.0");
  });

  it("is a SYNTAX_ERROR before a REQUIRE of the formula without Units", () => {
    const result = execute('REQUIRE "units-1.0+"\n250cm', Environment.create());
    expect(result.error.name).toBe("SYNTAX_ERROR");
  });
});

describe("Unit expressions and the canonical form (README.md#canonical-form)", () => {
  const canonical = (text: string): string => (UnitSystem.builtIn.parse(text) as UnitExpression).canonical;
  it.each([
    ["km / h", "km/h"],
    ["m*m", "m^2"],
    ["s^-1", "1/s"],
    ["m/s/s", "m/s^2"],
    ["kg*m*s^-2", "kg*m/s^2"],
    ["m/s*kg", "m*kg/s"],
    ["m/m", ""],
    ["m/cm", "m/cm"],
    ["1/s", "1/s"],
    ["1", ""],
    ["", ""],
  ])("%j → %j", (text, expected) => expect(canonical(text)).toBe(expected));

  cases([
    ['QTY(1, "m^0")', "OPERATION_ERROR"],
    ['QTY(1, "s*1")', "OPERATION_ERROR"],
    ['QTY(1, "m/")', "OPERATION_ERROR"],
    ['QTY(1, "2m")', "OPERATION_ERROR"],
    ['QTY(1, "C")', "1C"],
    ['QTY(1, "C/s")', "OPERATION_ERROR"],
    ['QTY(1, "m*F")', "OPERATION_ERROR"],
    ['QTY(1, "W/m^2/K")', "1W/m^2/K"],
    ['QTY(1, "nm")', "1nm"],
    ['QTY(1, "ms")', "1ms"],
    ['QTY(1, "cd")', "1cd"],
    ['QTY(1, "ha")', "1ha"],
    ['QTY(1, "Pa")', "1Pa"],
    ['QTY(1, "mph")', "1mph"],
    ['QTY(1, "MiB")', "1MiB"],
    ['QTY(1, "Mim")', "UNKNOWN_SYMBOL_ERROR"],
    ['QTY(1, "kmin")', "UNKNOWN_SYMBOL_ERROR"],
  ]);
});

describe("Conversion (README.md#conversion)", () => {
  const unit = (text: string): UnitExpression => UnitSystem.builtIn.parse(text) as UnitExpression;
  it.each([
    [5, "m", "cm", false, 500],
    [100, "km/h", "m/s", false, 27.777777777777775],
    [20, "C", "F", false, 67.99999999999994],
    [20, "C", "F", true, 36],
  ] as const)("%d from %s to %s (difference: %s) is %d", (value, from, to, difference, expected) => {
    expect(convert(value, unit(from), unit(to), difference)).toBe(expected);
  });

  cases([
    ['CONVERT(1mi, "km")', "1.609344km"],
    ['CONVERT(300K, "C")', "26.85C"],
    ['CONVERT(1kWh, "J")', "3600000J"],
    ['CONVERT(5kg * 9.81m/s^2, "N")', "49.05N"],
    ['CONVERT(1GiB, "MB")', "1073.741824MB"],
    ['CONVERT(2ha, "m^2")', "20000m^2"],
    ['CONVERT(1, "lb", "kg")', "0.45359237"],
    ['CONVERT(100, "C", "F")', "212"],
    ['CONVERT(3, "ft", "cm")', "91.44"],
    ['CONVERT(65, "mph", "km/h")', "104.60736"],
    ['CONVERT(1, "m", "kg")', "OPERATION_ERROR"],
    ['CONVERT(null, "xyz")', "UNKNOWN_SYMBOL_ERROR"],
    ['CONVERT(null, "m", "s")', "null"],
    ['CONVERT(1e308, "km", "nm")', "OPERATION_ERROR"],
    ['CONVERT(1psi, "Pa")', "6894.757293168361Pa"],
    ['CONVERT(1L, "cm^3")', "1000cm^3"],
    ['CONVERT(1bar, "kPa")', "100kPa"],
  ]);
});

describe("Arithmetic (README.md#arithmetic)", () => {
  cases([
    ["2m * 3m", "6m^2"],
    ["10N * 2m", "20N*m"],
    ["1kWh / 1J", "3600000"],
    ["20C * 2", "40C"],
    ["20C * 1m", "OPERATION_ERROR"],
    ["1 / 20C", "OPERATION_ERROR"],
    ["5m / 0", "OPERATION_ERROR"],
    ["5m / 0s", "OPERATION_ERROR"],
    ["1 / 0s", "OPERATION_ERROR"],
    ["5m * null", "null"],
    ["null / 5m", "null"],
    ["2 * 5m", "10m"],
    ["1e308m * 10", "OPERATION_ERROR"],
    ["-5C", "-5C"],
    ["ABS(-5C)", "5C"],
    ["-(2m)", "-2m"],
    ["ROUND(1.2345km, 2)", "1.23km"],
    ["ROUND(1.5m)", "2m"],
    ["(3m)^2", "9m^2"],
    ["(2km/h)^2", "4km^2/h^2"],
    ["SQRT(16m^2)", "4m"],
    ["(4m^2)^0.5", "2m"],
    ["(5m)^0", "1"],
    ["(2m)^-1", "0.5 1/m"],
    ["(8m)^(1/3)", "OPERATION_ERROR"],
    ["SQRT(9m)", "OPERATION_ERROR"],
    ["SQRT(-4m^2)", "OPERATION_ERROR"],
    ["(20C)^2", "OPERATION_ERROR"],
    ["5m ^ 2m", "ARGUMENT_ERROR"],
    ["5m % 2", "ARGUMENT_ERROR"],
    ["$mass = 1200kg\n$mass * (100km/h)^2 / 2", "6000000kg*km^2/h^2"],
    ['ROUND(CONVERT(1200kg * (100km/h)^2 / 2, "kJ"), 1)', "463kJ"],
  ]);
});

describe("Temperatures (README.md#temperatures)", () => {
  cases([
    ["20C + 10K", "30C"],
    ["20C + 10C", "30C"],
    ["30C - 20C", "10C"],
    ["68F - 20C", "32F"],
    ['CONVERT(20C, "F")', "68F"],
    ["20C > 60F", "true"],
    ["AVG([20C, 86F])", "25C"],
  ]);
});

describe("Comparisons (README.md#comparisons)", () => {
  cases([
    ["1m > 50cm", "true"],
    ["1km <= 1000m", "true"],
    ["1kg > 1m", "OPERATION_ERROR"],
    ["null > 1m", "false"],
    ["1m < null", "false"],
    ["1m > 1", "OPERATION_ERROR"],
    ["100cm == 1m", "false"],
    ["100cm <= 1m && 100cm >= 1m", "true"],
    ["100cm != 1m", "true"],
  ]);
});

describe("Aggregates (README.md#aggregates)", () => {
  cases([
    ["SUM([1km, 500m, 250m])", "1.75km"],
    ["AVG([20C, 22C, 27C])", "23C"],
    ["MIN([2kg, 1500g])", "1500g"],
    ["MAX([1m, 100cm])", "1m"],
    ["SUM([1m, 1s])", "OPERATION_ERROR"],
    ["SUM([1m, null])", "null"],
    ["MIN(1m, null)", "ARGUMENT_ERROR"],
    ["MIN(2m, 1m, 3m)", "1m"],
    // Other arrays keep the Core overloads and errors
    ["SUM([1, 2])", "3"],
    ["SUM([null, null])", "null"],
    ["SUM([])", "0"],
    ["MIN([])", "null"],
    ['SUM([1m, "a"])', "ARGUMENT_ERROR"],
    ["SUM([1m, 2])", "ARGUMENT_ERROR"],
  ]);
});

describe("Functions", () => {
  cases([
    ['QTY(9.81, "m / s^2")', "9.81m/s^2"],
    ['QTY(-40, "C")', "-40C"],
    ['QTY(1, "m/cm")', "100"],
    ['ISQTY(QTY(20, "N*m"))', "true"],
    ["ISQTY(2m / 50cm)", "false"],
    ["ISQTY(null)", "false"],
    ['ISQTY(ERROR("x"))', "CUSTOM_ERROR"],
    ['COMPATIBLE(1kWh, "J")', "true"],
    ['COMPATIBLE(100km/h, "mph")', "true"],
    ['COMPATIBLE("N", "kg*m/s^2")', "true"],
    ['COMPATIBLE("C", "K")', "true"],
    ['COMPATIBLE(5m, "s")', "false"],
    ["COMPATIBLE(5m, 5)", "false"],
    ['COMPATIBLE(4, "")', "true"],
    ['COMPATIBLE(null, "m")', "false"],
    ['COMPATIBLE(null, "xyz")', "UNKNOWN_SYMBOL_ERROR"],
    ['COMPATIBLE(5m, "xyz")', "UNKNOWN_SYMBOL_ERROR"],
    ["COMPATIBLE(5m, true)", "ARGUMENT_ERROR"],
    ["COMPATIBLE({ a: 1 }, 5)", "ARGUMENT_ERROR"],
    ["EQUIV(100cm, 1m)", "true"],
    ["EQUIV(1m, 100cm)", "true"],
    ["EQUIV(1kWh, 3.6MJ)", "true"],
    ["EQUIV(0.1m + 0.2m, 30cm, 1e-9m)", "true"],
    ["EQUIV(20C, 68F)", "false"],
    ["EQUIV(20C, 68F, 0.001)", "true"],
    ["EQUIV(1m, 1.01m, 2cm)", "true"],
    ["EQUIV(2m / 50cm, 4)", "true"],
    ["EQUIV(1kg, 1m)", "false"],
    ["EQUIV(null, 1m)", "false"],
    ["EQUIV(1m, 1m, 1s)", "OPERATION_ERROR"],
    ["EQUIV(1m, 1m, -1)", "OPERATION_ERROR"],
    ["EQUIV(1, 1, 1m)", "OPERATION_ERROR"],
    ['EQUIV({ value: 1, unit: "m" }, 1m)', "ARGUMENT_ERROR"],
  ]);

  it("describes the template of several types", () => {
    const template = ArgumentTemplate.oneOf("a", [QuantityType, Types.Number, Types.Text], { nullable: true });
    expect(template.toString()).toBe("a <Units.Quantity | Number | Text | Null>");
  });
});

describe("Examples (examples/units_examples.md)", () => {
  cases([
    ['CONVERT(250g + 0.1kg + 4oz, "kg")', "0.4633980925kg"],
    ["4.7GB / (100Mbit/s)", "376s"],
  ]);

  it("Example 6 without CONVERT", () => {
    const environment = unitsEnvironment([{ symbol: "PLN", name: "zloty" }]);
    const formula = "$price = 0.95PLN/kWh\n$power = 2kW\n$time = 3.5h\n";
    expectShown(show(execute(`${formula}$power * $time * $price`, environment).value), "6.65kW*h*PLN/kWh");
    expectShown(show(execute(`${formula}CONVERT($power * $time * $price, "PLN")`, environment).value), "6.65PLN");
  });
});

describe("Custom units (README.md#custom-units)", () => {
  const custom = [
    { symbol: "pallet", name: "pallet" },
    { symbol: "box", unit: "pallet", factor: 0.025 },
    { symbol: "EUR", name: "euro" },
    { symbol: "PLN", unit: "EUR", factor: 0.23 },
    { symbol: "hp", unit: "W", factor: 745.6998715822702 },
  ];

  it.each([
    ['CONVERT(120box, "pallet")', "3pallet"],
    ['CONVERT(100PLN, "EUR")', "23EUR"],
    ["$price = 12EUR / 1pallet\n$price * 40box", "12EUR"],
    ['CONVERT(1hp, "kW")', "0.7456998715822702kW"],
    ['COMPATIBLE(1EUR, "pallet")', "false"],
  ])("%j → %s", (formula, expected) => {
    expectShown(show(execute(formula, unitsEnvironment(custom)).value), expected);
  });

  const problems = (units: readonly Record<string, unknown>[]): string[] =>
    new Validator().validateEnvironment(unitsEnvironment(units)).errors.map((e) => `${e.name}: ${e.message}`);

  it("accepts valid custom units", () => {
    expect(problems(custom)).toEqual([]);
  });

  it.each([
    [[{ symbol: "m" }], "the symbol is a unit of the catalog"],
    [[{ symbol: "kpallet" }, { symbol: "pallet", prefixes: true }], ""],
    [[{ symbol: "Mibit" }], "the symbol is a unit of the catalog"],
    [[{ symbol: "x1" }], 'no "symbol" of letters only'],
    [[{ name: "x" }], 'no "symbol" of letters only'],
    [[{ symbol: "a" }, { symbol: "a" }], "repeated"],
    [[{ symbol: "box", unit: "pallet" }], '"unit" is not valid'],
    [[{ symbol: "box", unit: "m^3", factor: -1 }], "greater than 0"],
    [[{ symbol: "box", factor: 2 }], "must be 1"],
    [[{ symbol: "warm", unit: "C" }], "offset"],
    [[{ symbol: "box", unit: 5 }], "neither a Text nor null"],
    [[{ symbol: "box", prefixes: "yes" }], "not a Boolean"],
    [[{ symbol: "box", name: 5 }], "not a Text"],
  ])("%j: %s", (units, problem) => {
    const errors = problems(units);
    if (problem === "") expect(errors).toEqual([]);
    else expect(errors.join("\n")).toContain(problem);
  });

  it("reports an element that is not an Object", () => {
    const environment = unitsEnvironment();
    environment.setConstant("CUSTOM_UNITS", Value.array([Value.number(1)]));
    expect(new Validator().validateEnvironment(environment).errors[0]?.message).toContain("is not an Object");
  });

  it("a custom unit with prefixes, and a later unit in its unit", () => {
    const environment = unitsEnvironment([
      { symbol: "pallet", prefixes: true },
      { symbol: "truck", unit: "kpallet", factor: 0.033 },
    ]);
    expectShown(show(execute('CONVERT(1truck, "pallet")', environment).value), "33pallet");
  });
});

describe("QUANTITY_EQUALITY (README.md#warnings)", () => {
  const warnings = (formula: string): string[] => {
    const environment = unitsEnvironment();
    const prepared = Executor.create().prepare(formula, Context.create(environment));
    return "warnings" in prepared ? prepared.warnings.map((w) => w.toString()) : [];
  };

  it("points out == with a unit literal", () => {
    expect(warnings("$a = 1m\n$a == 100cm")).toEqual([
      `${UnitsWarningCode.QuantityEquality} (line 2, column 1): "==" compares quantities with their units, so ` +
        "100cm == 1m is false. Use EQUIV(a, b) to compare quantities in different units.",
    ]);
  });

  it("points out != and <> in a lambda", () => {
    expect(warnings("MAP([1m], (x) => x <> 1m)")).toHaveLength(1);
    expect(warnings("$a = 1m\n$b = 2m\n$a != $b")).toEqual([]);
    expect(warnings('$a = 1m\n$a == QTY(1, "m")')).toEqual([]);
  });

  it("does not exist without Units", () => {
    const prepared = Executor.create().prepare("$a = 1\n$a == 1", Context.create(Environment.create()));
    expect("warnings" in prepared ? prepared.warnings : []).toEqual([]);
  });
});

describe("Functions extended by a standard after a formula was prepared", () => {
  it("prepares the formula again", () => {
    const environment = Environment.create();
    const executor = Executor.create();
    const prepared = executor.prepare("[1] + [2]", Context.create(environment));
    expect("parsing" in prepared).toBe(true);
    expect(show(executor.evaluate(prepared as never, Context.create(environment)).value)).toBe("ARGUMENT_ERROR");
    registerAlgebra(environment);
    const result = executor.evaluate(prepared as never, Context.create(environment));
    expect(show(result.value)).toBe("[3]");
  });

  it("keeps the type of a quantity of the host application", () => {
    const object = new FlObject();
    object.initVariable("value", Value.number(2));
    object.initVariable("unit", Value.text("km"));
    const environment = unitsEnvironment();
    environment.setConstant("DISTANCE", Value.object(object, QUANTITY_TYPE));
    expect(show(execute('CONVERT(DISTANCE, "m")', environment).value)).toBe("2000m");
  });
});
