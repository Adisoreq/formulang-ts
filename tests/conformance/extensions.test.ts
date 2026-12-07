import { describe, expect, it } from "vitest";
import { ALGEBRA_IDENTIFIER } from "../../src/algebra/index.js";
import { UNITS_IDENTIFIER } from "../../src/units/index.js";
import { loadCases, runCase, supportedStandards } from "./spec-runner.js";

// Overloads and syntax added by extension standards (docs/standards/README.md): every formula that gives a value
// without an extension standard gives the same value with it. The Core and Stock cases of the conformance tests run
// in an environment that also supports Algebra and Units, and must give the same outcomes. A case whose formula
// results in an Error may give a value with them (e.g. `[1] + [2]` with Algebra), so it is not compared.

const extensions = [ALGEBRA_IDENTIFIER, UNITS_IDENTIFIER];

// The known deviations of spec.test.ts
const skipped = new Set(["stock.context.005"]);

const cases = loadCases().filter(
  (c) =>
    !c.standards.some((s) => s.startsWith("algebra-") || s.startsWith("units-")) &&
    c.standards.every((s) => supportedStandards.has(s)) &&
    !skipped.has(c.id) &&
    !("error" in c.expected),
);

describe("Core and Stock cases with Algebra and Units", () => {
  it("covers the Core cases", () => {
    expect(cases.filter((c) => c.file.startsWith("core/")).length).toBeGreaterThan(100);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s", (id, testCase) => {
    expect(runCase(testCase, extensions), `${id} (${testCase.file})\nFormula:\n${testCase.formula}`).toEqual([]);
  });
});
